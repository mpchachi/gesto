import { HandFilter } from './filter';
import { classifyPose, computeFeatures, type Features } from './features';
import {
  DEFAULT_CONFIG,
  type EngineConfig,
  type EngineState,
  type Frame,
  type GestureEvent,
  type Pose,
  type SwipeDir,
} from './types';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Timing constants (ms). Tuned so pose-formed → event stays well under 150 ms. */
export const TIMING = {
  /** a deep, clean pinch (tips touching) confirms fast; a borderline one must hold longer */
  pinchDwellDeep: 35,
  pinchDwell: 90,
  pinchRelease: 60,
  thumbsDwell: 90,
  thumbsRearm: 200,
  handLost: 250,
  stillToArm: 110,
  swipeMaxDuration: 560,
  oppositeBlock: 1200,
  actionCooldown: 350,
};

interface Sample {
  t: number;
  x: number;
  y: number;
  scale: number;
  pose: Pose;
}

/**
 * Turns a stream of hand landmarks into discrete gesture events.
 * Pure and deterministic: no DOM, no timers, so it can be replayed from recordings in tests.
 */
export class GestureEngine {
  config: EngineConfig;
  private filter = new HandFilter(3.0, 0.8);
  private present = false;
  private lastSeen = -Infinity;
  private lastFeatures: Features | null = null;
  private lastPose: Pose = 'none';

  // pinch
  private pinchCandidate: number | null = null;
  private pinchActive = false;
  private pinchRelease: number | null = null;
  private pinchStrength = 0;

  // thumbs up
  private thumbsSince: number | null = null;
  private thumbsFired = false;
  private thumbsAwaySince: number | null = null;

  // swipes
  private samples: Sample[] = [];
  private stillSince: number | null = null;
  private armed = false;
  private armedPose: Pose = 'none';
  private segment: { start: Sample; poses: Pose[]; peak: number; last?: Sample } | null = null;
  private lastSwipe: { dir: SwipeDir; t: number } | null = null;
  private lastAction = -Infinity;

  constructor(config: Partial<EngineConfig> = {}) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      enabled: { ...DEFAULT_CONFIG.enabled, ...config.enabled },
      sensitivity: { ...DEFAULT_CONFIG.sensitivity, ...config.sensitivity },
    };
  }

  setConfig(config: Partial<EngineConfig>) {
    this.config = {
      ...this.config,
      ...config,
      enabled: { ...this.config.enabled, ...config.enabled },
      sensitivity: { ...this.config.sensitivity, ...config.sensitivity },
    };
  }

  get state(): EngineState {
    return {
      handPresent: this.present,
      pose: this.pinchActive ? 'pinch' : this.lastPose,
      pinchStrength: this.pinchStrength,
      pinching: this.pinchActive,
      center: this.present && this.lastFeatures ? this.lastFeatures.center : null,
    };
  }

  /** Force-end an active pinch (e.g. when the app is paused). */
  cancel(t: number): GestureEvent[] {
    const out: GestureEvent[] = [];
    if (this.pinchActive) out.push({ type: 'pinch-end', t, cancelled: true });
    this.resetHand();
    if (this.present) out.push({ type: 'hand', t, present: false });
    this.present = false;
    return out;
  }

  push(frame: Frame): GestureEvent[] {
    const out: GestureEvent[] = [];
    const { t } = frame;
    const valid = frame.hand && frame.hand.length === 21 && (frame.score ?? 1) >= 0.5;

    if (!valid) {
      if (this.present && !this.pinchActive) this.swipeOnExit(t, out);
      if (this.present && t - this.lastSeen > TIMING.handLost) {
        if (this.pinchActive) out.push({ type: 'pinch-end', t, cancelled: false });
        this.resetHand();
        this.present = false;
        out.push({ type: 'hand', t, present: false });
      }
      return out;
    }

    if (!this.present || t - this.lastSeen > TIMING.handLost) {
      this.resetHand();
      if (!this.present) out.push({ type: 'hand', t, present: true });
      this.present = true;
    }
    this.lastSeen = t;

    // Square pixels: rescale x by the aspect ratio, and mirror for the user's point of view.
    const k = frame.aspect ?? 1;
    const raw = frame.hand!.map((p) => ({ x: (this.config.mirror ? 1 - p.x : p.x) * k, y: p.y, z: p.z }));
    const hand = this.filter.apply(raw, t);
    const f = computeFeatures(hand);
    const pose = classifyPose(f);
    this.lastFeatures = f;
    this.lastPose = pose;

    this.stepPinch(f, t, out);
    if (!this.pinchActive) {
      this.stepThumbs(pose, f, t, out);
      this.stepSwipe(pose, f, t, out);
    } else {
      // Any motion while pinching must not count as a swipe later.
      this.armed = false;
      this.segment = null;
      this.stillSince = null;
    }
    return out;
  }

  private resetHand() {
    this.filter.reset();
    this.pinchCandidate = null;
    this.pinchActive = false;
    this.pinchRelease = null;
    this.pinchStrength = 0;
    this.thumbsSince = null;
    this.thumbsFired = false;
    this.thumbsAwaySince = null;
    this.samples = [];
    this.stillSince = null;
    this.armed = false;
    this.segment = null;
    this.lastFeatures = null;
    this.lastPose = 'none';
  }

  // ───────────────────────────── pinch ─────────────────────────────

  private stepPinch(f: Features, t: number, out: GestureEvent[]) {
    const s = this.config.sensitivity.pinch;
    const enter = 0.22 + 0.12 * s;
    const exit = enter + 0.16;
    this.pinchStrength = 1 - clamp01((f.pinchDist - 0.1) / (exit + 0.25 - 0.1));
    if (!this.config.enabled.pinch) {
      if (this.pinchActive) {
        out.push({ type: 'pinch-end', t, cancelled: true });
        this.pinchActive = false;
      }
      return;
    }
    // Guards against fists / relaxed curls where the thumb happens to rest on the index:
    // the middle finger must be clearly away from the thumb and the index must not be curled in.
    const shapeOk = f.thumbMiddle > f.pinchDist + 0.22 && f.indexReach > 1.12;

    if (!this.pinchActive) {
      if (f.pinchDist < enter && shapeOk) {
        this.pinchCandidate ??= t;
        const held = t - this.pinchCandidate;
        const deep = f.pinchDist < 0.15 && f.thumbMiddle > f.pinchDist + 0.3;
        if (held >= TIMING.pinchDwell || (deep && held >= TIMING.pinchDwellDeep)) {
          this.pinchActive = true;
          this.pinchRelease = null;
          this.lastAction = t;
          out.push({ type: 'pinch-start', t });
        }
      } else {
        this.pinchCandidate = null;
      }
    } else {
      const looseShape = f.thumbMiddle > f.pinchDist + 0.1;
      if (f.pinchDist > exit || !looseShape) {
        this.pinchRelease ??= t;
        if (t - this.pinchRelease >= TIMING.pinchRelease) {
          this.pinchActive = false;
          this.pinchCandidate = null;
          this.lastAction = t;
          out.push({ type: 'pinch-end', t, cancelled: false });
        }
      } else {
        this.pinchRelease = null;
      }
    }
  }

  // ─────────────────────────── thumbs up ───────────────────────────

  private stepThumbs(pose: Pose, f: Features, t: number, out: GestureEvent[]) {
    if (!this.config.enabled.thumbsUp) return;
    const s = this.config.sensitivity.thumbsUp;
    const strictOk = f.thumbAbove > 0.55 - 0.25 * s && f.thumbUpAngle < 28 + 16 * s;
    if (pose === 'thumbsUp' && strictOk) {
      this.thumbsAwaySince = null;
      this.thumbsSince ??= t;
      if (!this.thumbsFired && t - this.thumbsSince >= TIMING.thumbsDwell && t - this.lastAction > TIMING.actionCooldown) {
        this.thumbsFired = true;
        this.lastAction = t;
        out.push({ type: 'thumbs-up', t });
      }
    } else {
      this.thumbsSince = null;
      this.thumbsAwaySince ??= t;
      if (t - this.thumbsAwaySince >= TIMING.thumbsRearm) this.thumbsFired = false;
    }
  }

  // ───────────────────────────── swipes ────────────────────────────

  private stepSwipe(pose: Pose, f: Features, t: number, out: GestureEvent[]) {
// Real hands blur during a fast sweep and the thumb is often half-folded: for swipes, a hand
    // with at least three long fingers out counts as an open palm.
    const palm = pose === 'open' || f.ext.filter((e) => e > 0.78).length >= 3;
    const kind: Pose = palm ? 'open' : pose;
    const sample: Sample = { t, x: f.center.x, y: f.center.y, scale: f.scale, pose: kind };
    const prev = this.samples[this.samples.length - 1];
    this.samples.push(sample);
    if (this.samples.length > 40) this.samples.shift();
    if (!prev) return;

    const dt = Math.max(1, t - prev.t) / 1000;
    const sc = (sample.scale + prev.scale) / 2;
    const speed = Math.hypot(sample.x - prev.x, sample.y - prev.y) / sc / dt; // hand-scales per second

    // Arming needs a clear open palm (or V), held still; the lenient palm only counts mid-sweep.
    const swipePose = pose === 'open' || pose === 'two';
    const STILL = 1.8;

    if (speed < STILL) {
      // A motion that ended without becoming a swipe consumes the arming: the hand has to
      // settle again before the next swipe. This is what rejects waving.
      if (this.segment) this.armed = false;
      this.segment = null;
      if (swipePose) {
        this.stillSince ??= t;
        if (t - this.stillSince >= TIMING.stillToArm) {
          this.armed = true;
          this.armedPose = pose;
        }
      } else {
        this.stillSince = null;
        this.armed = false;
      }
      return;
    }

    this.stillSince = null;
    if (!this.armed) return;
    if (!this.segment) {
      this.segment = { start: { ...prev, pose: this.armedPose }, poses: [], peak: 0 };
    }
    const seg = this.segment;
    seg.poses.push(kind);
    seg.peak = Math.max(seg.peak, speed);
    seg.last = sample;

    if (t - seg.start.t > TIMING.swipeMaxDuration) {
      // Too slow to be a deliberate swipe: this is just moving the hand around.
      this.armed = false;
      this.segment = null;
      return;
    }
    this.trySwipe(t, sample, 1, out);
  }

  /**
   * The hand left the camera (or tracking dropped) in the middle of a sweep. On a laptop camera
   * that is how most real swipes end, so judge the sweep on what was seen before it vanished.
   */
  private swipeOnExit(t: number, out: GestureEvent[]) {
    const seg = this.segment;
    if (!seg || !seg.last || !this.armed) return;
    this.trySwipe(t, seg.last, 0.6, out);
    this.segment = null;
  }

  /** `partial` < 1 accepts a shorter sweep (used when the hand left the frame mid-swipe). */
  private trySwipe(t: number, sample: Sample, partial: number, out: GestureEvent[]) {
    const seg = this.segment;
    if (!seg) return;
    const kindPose = seg.start.pose;
    if (kindPose !== 'open' && kindPose !== 'two') return;
    // motion blur turns some frames into "other": only a clearly different pose breaks the swipe
    const consistent = seg.poses.filter((p) => p === kindPose || p === 'other').length / seg.poses.length;
    if (consistent < 0.6) return;

    const id = kindPose === 'open' ? 'swipeSpace' : 'swipeTab';
    if (!this.config.enabled[id]) return;
    const sens = this.config.sensitivity[id];
    const minDist = (1.5 - 0.6 * sens) * partial;
    const minPeak = 8.5 - 3 * sens;

    const scale = (seg.start.scale + sample.scale) / 2;
    const dx = (sample.x - seg.start.x) / scale;
    const dy = (sample.y - seg.start.y) / scale;
    let dir: SwipeDir | null = null;
    if (Math.abs(dx) > minDist && Math.abs(dx) > 1.6 * Math.abs(dy)) dir = dx > 0 ? 'right' : 'left';
    // Vertical sweeps never count when the hand left the frame: dropping the hand to reach the
    // mouse looks exactly like that.
    else if (kindPose === 'open' && partial === 1 && Math.abs(dy) > minDist * 0.9 && Math.abs(dy) > 1.6 * Math.abs(dx))
      dir = dy > 0 ? null : 'up'; // down was too easy to trigger by lowering the hand: not a gesture
    if (!dir || seg.peak < minPeak) return;

    const opposite: Record<SwipeDir, SwipeDir> = { left: 'right', right: 'left', up: 'down', down: 'up' };
    if (this.lastSwipe && this.lastSwipe.dir === opposite[dir] && t - this.lastSwipe.t < TIMING.oppositeBlock) {
      this.armed = false;
      this.segment = null;
      return;
    }
    if (t - this.lastAction < TIMING.actionCooldown) return;

    out.push({ type: 'swipe', t, kind: kindPose === 'open' ? 'palm' : 'two-finger', dir });
    this.lastSwipe = { dir, t };
    this.lastAction = t;
    this.armed = false;
    this.segment = null;
  }
}
