import { HandFilter, OneEuro } from './filter';
import { classifyPose, computeFeatures, type Features } from './features';
import {
  DEFAULT_CONFIG,
  LM,
  type EngineConfig,
  type EngineState,
  type Frame,
  type GestureEvent,
  type Pose,
  type Stroke,
  type SwipeDir,
  type SwipeKind,
} from './types';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Timing constants (ms). */
export const TIMING = {
  /** a deep, clean pinch (tips touching) confirms fast; a borderline one must hold longer */
  pinchDwellDeep: 35,
  pinchDwell: 90,
  pinchRelease: 60,
  thumbsDwell: 90,
  thumbsRearm: 200,
  handLost: 250,
  /** a sweep must reach its distance within this time */
  strokeMax: 900,
  /** after a swipe, the hand coming back is ignored for this long */
  oppositeBlock: 1200,
  /** minimum gap between any two swipes */
  swipeRefractory: 250,
  actionCooldown: 350,
  /** how long the index must point before the cursor takes over */
  pointerEnter: 300,
  /** grace before leaving pointer mode (the OK sign changes the pose for a moment) */
  pointerExit: 380,
};

/**
 * Default sweep thresholds, in FRAME HEIGHTS (the camera picture is the user's "screen"):
 * a deliberate sweep moves the palm ~1/5 of the picture, peaking above 0.85 picture-heights per
 * second (a lazy half-second sweep peaks ~1, a quick flick 3+). What separates it from moving
 * the hand around is the rest of the stroke: calm onset, hand shape formed first, straight path.
 */
export const SWEEP = { dist: 0.15, peak: 0.85 };

interface Sample {
  t: number;
  /** palm centre (wrist + knuckles): stable whatever the fingers do; x in frame heights */
  x: number;
  y: number;
  kind: SwipeKind | 'other';
}

interface StrokeState {
  start: Sample;
  last: Sample;
  peak: number;
  kinds: (SwipeKind | 'other')[];
  fired: boolean;
  oscillating: boolean;
  slowSince: number | null;
  /** frames where the hand was pointing (index only) */
  points: number;
  /** how long the hand had been calm (moving slowly, not necessarily still) before this sweep */
  calm: number;
  /** how long the sweeping hand shape (open palm / three fingers) had been held before it */
  shaped: number;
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
  private pinchIsClick = false;
  private pinchRelease: number | null = null;
  private pinchStrength = 0;

  // thumbs up
  private thumbsSince: number | null = null;
  private thumbsFired = false;
  private thumbsAwaySince: number | null = null;

  // sweeps
  private prev: Sample | null = null;
  private stroke: StrokeState | null = null;
  private lastStrokeEnd: { t: number; reversal: boolean; dist: number } | null = null;
  private lastSwipe: { dir: SwipeDir; t: number; peak: number } | null = null;
  private lastAction = -Infinity;
  private appearedAt = -Infinity;
  private calmSince: number | null = null;
  private shapeSince: number | null = null;
  private shapeKind: SwipeKind | 'other' = 'other';
  /** recent finished strokes, to recognise waving */
  private recent: { start: number; t: number; dir: SwipeDir; dist: number; reversal: boolean }[] = [];
  /** the last finished sweep, measured (for calibration) */
  lastStroke: Stroke | null = null;

  // pointer
  private pointing = false;
  private pointSince: number | null = null;
  private notPointSince: number | null = null;
  private px = new OneEuro(1.2, 6);
  private py = new OneEuro(1.2, 6);
  private cursor: { x: number; y: number } | null = null;
  private lastC: { x: number; y: number; t: number } | null = null;
  private statics = {
    three: { since: null as number | null, away: null as number | null, fired: false },
    fist: { since: null as number | null, away: null as number | null, fired: false },
  };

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
      pointing: this.pointing,
    };
  }

  /** Force-end an active pinch (e.g. when the app is paused). */
  cancel(t: number): GestureEvent[] {
    const out: GestureEvent[] = [];
    if (this.pinchActive && !this.pinchIsClick) out.push({ type: 'pinch-end', t, cancelled: true });
    if (this.pointing) out.push({ type: 'pointer', t, x: this.cursor?.x ?? 0.5, y: this.cursor?.y ?? 0.5, active: false });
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
      // The hand left the picture: on a laptop camera that is how many sweeps end.
      // (a single dropped frame is tracker noise, not the hand leaving)
      if (this.present && this.stroke && !this.pinchActive && t - this.lastSeen > 90) this.endStroke(t, false, out, true);
      if (this.present && t - this.lastSeen > TIMING.handLost) {
        if (this.pinchActive && !this.pinchIsClick) out.push({ type: 'pinch-end', t, cancelled: false });
        if (this.pointing) out.push({ type: 'pointer', t, x: this.cursor?.x ?? 0.5, y: this.cursor?.y ?? 0.5, active: false });
        this.resetHand();
        this.present = false;
        out.push({ type: 'hand', t, present: false });
      }
      return out;
    }

    if (!this.present || t - this.lastSeen > TIMING.handLost) {
      this.resetHand();
      this.appearedAt = t;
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

    // palm speed (frame heights / s), used to keep pointing and sweeping apart
    const palmSpeed = this.lastC ? Math.hypot(f.center.x - this.lastC.x, f.center.y - this.lastC.y) / Math.max(0.001, (t - this.lastC.t) / 1000) : 0;
    this.lastC = { x: f.center.x, y: f.center.y, t };
    this.stepPointer(pose, f, raw, k, t, out, palmSpeed);
    this.stepPinch(f, t, out);
    if (!this.pinchActive && !this.pointing) {
      this.stepStatic(pose, f, palmSpeed, t, out);
      this.stepThumbs(pose, f, t, out);
      this.stepSweep(pose, f, t, out);
    } else {
      this.stroke = null;
      this.prev = null;
    }
    return out;
  }

  private resetHand() {
    this.filter.reset();
    this.pinchCandidate = null;
    this.pinchActive = false;
    this.pinchIsClick = false;
    this.pinchRelease = null;
    this.pinchStrength = 0;
    this.thumbsSince = null;
    this.thumbsFired = false;
    this.thumbsAwaySince = null;
    this.prev = null;
    this.stroke = null;
    this.calmSince = null;
    this.shapeSince = null;
    this.shapeKind = 'other';
    this.pointing = false;
    this.pointSince = null;
    this.notPointSince = null;
    this.px.reset();
    this.py.reset();
    this.cursor = null;
    this.lastC = null;
    for (const s of Object.values(this.statics)) Object.assign(s, { since: null, away: null, fired: false });
    this.lastFeatures = null;
    this.lastPose = 'none';
  }

  // ───────────────────────────── pointer ─────────────────────────────

  /**
   * Index finger pointing → the cursor follows the fingertip. The central part of the camera
   * picture maps to the whole screen, so small, comfortable movements reach every corner.
   * While the thumb closes on the index (the OK / click), the cursor is frozen so the click
   * lands where you were pointing.
   */
  private stepPointer(pose: Pose, _f: Features, raw: { x: number; y: number }[], aspect: number, t: number, out: GestureEvent[], speed: number) {
    if (!this.config.enabled.pointer) return;
    const isPoint = pose === 'point';
    // A fast hand is sweeping, not pointing: pointing never blocks a swipe.
    if (this.pointing && speed > 0.9 && !this.pinchActive) {
      this.pointing = false;
      this.pointSince = null;
      out.push({ type: 'pointer', t, x: this.cursor?.x ?? 0.5, y: this.cursor?.y ?? 0.5, active: false });
      return;
    }
    if (!this.pointing) {
      if (isPoint && !this.pinchActive && speed < 0.5) {
        this.pointSince ??= t;
        if (t - this.pointSince >= TIMING.pointerEnter) {
          this.pointing = true;
          this.notPointSince = null;
          this.px.reset();
          this.py.reset();
        }
      } else this.pointSince = null;
      if (!this.pointing) return;
    } else if (!isPoint && !this.pinchActive && this.pinchStrength < 0.4) {
      this.notPointSince ??= t;
      // another clear gesture ends pointing at once; in-between shapes (the OK) get a grace period
      const clear = pose === 'thumbsUp' || pose === 'open' || pose === 'fist' || pose === 'three' || pose === 'two';
      if (t - this.notPointSince >= (clear ? 70 : TIMING.pointerExit)) {
        this.pointing = false;
        this.pointSince = null;
        out.push({ type: 'pointer', t, x: this.cursor?.x ?? 0.5, y: this.cursor?.y ?? 0.5, active: false });
        return;
      }
    } else this.notPointSince = null;

    // Freeze while a click is forming, so the OK does not drag the cursor.
    if (this.pinchActive || this.pinchStrength > 0.45 || (!isPoint && this.cursor)) {
      if (this.cursor) out.push({ type: 'pointer', t, ...this.cursor, active: true });
      return;
    }
    const tip = raw[LM.INDEX_TIP];
    const nx = tip.x / aspect; // 0..1 across the picture, already mirrored
    const ny = tip.y;
    const sens = this.config.sensitivity.pointer;
    // active region: the central part of the picture (bigger sensitivity → smaller region)
    const half = 0.32 - 0.1 * sens;
    const x = clamp01((nx - (0.5 - half)) / (2 * half));
    const y = clamp01((ny - (0.42 - half * 0.75)) / (2 * half * 0.75));
    this.cursor = { x: this.px.filter(x, t), y: this.py.filter(y, t) };
    out.push({ type: 'pointer', t, ...this.cursor, active: true });
  }

  // ───────────────────────────── pinch ─────────────────────────────

  private stepPinch(f: Features, t: number, out: GestureEvent[]) {
    const s = this.config.sensitivity.pinch;
    const enter = 0.22 + 0.12 * s;
    const exit = enter + 0.16;
    this.pinchStrength = 1 - clamp01((f.pinchDist - 0.1) / (exit + 0.25 - 0.1));
    const clickMode = this.pointing;
    if (!this.config.enabled.pinch && !clickMode) {
      if (this.pinchActive && !this.pinchIsClick) {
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
          // While pointing, the OK is a click; otherwise a pinch is dictation.
          this.pinchIsClick = clickMode;
          out.push(clickMode ? { type: 'click', t } : { type: 'pinch-start', t });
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
          if (!this.pinchIsClick) out.push({ type: 'pinch-end', t, cancelled: false });
          this.pinchIsClick = false;
        }
      } else {
        this.pinchRelease = null;
      }
    }
  }

  // ───────────────────────── static poses ─────────────────────────

  /** Three fingers held up → 'three'; a fist held → 'fist'. Once per pose, hand roughly still. */
  private stepStatic(pose: Pose, f: Features, speed: number, t: number, out: GestureEvent[]) {
    // A deliberate three is crisp: three fingers fully straight, the pinky clearly folded. A relaxed
    // hand (fingers progressively curled) is not.
    const [i, m, r, p] = f.ext;
    const crispThree = pose === 'three' && i > 0.85 && m > 0.85 && r > 0.82 && p < 0.45 && r - p > 0.45;
    const hold = (k: 'three' | 'fist', ms: number) => {
      const st = this.statics[k];
      const on = k === 'three' ? crispThree : pose === 'fist';
      if (on && speed < 0.6) {
        st.away = null;
        st.since ??= t;
        if (!st.fired && t - st.since >= ms) {
          st.fired = true;
          this.lastAction = t;
          out.push({ type: k, t });
        }
      } else {
        st.since = null;
        st.away ??= t;
        if (t - st.away >= 250) st.fired = false;
      }
    };
    if (this.config.enabled.swipeThree) hold('three', 350);
    hold('fist', 220);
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

  // ───────────────────────────── sweeps ─────────────────────────────
  //
  // A sweep is a "stroke": a continuous movement of the palm centre, from when it starts
  // moving until it stops or turns back. What makes it a gesture is only how far and how
  // fast the palm travels across the picture and in which direction — not stillness before,
  // not a perfect hand shape, not staying inside the frame. Two things are rejected:
  //   • oscillation (waving): a stroke that starts by turning back from a previous stroke;
  //   • the return stroke: the opposite direction right after a swipe.

  private kindOf(pose: Pose, f: Features): SwipeKind | 'other' {
    if (pose === 'three') return 'three';
    if (pose === 'two') return 'two-finger';
    // Blur and a half-folded thumb are normal mid-sweep: 3+ long fingers out is an open palm.
    if (pose === 'open' || f.ext.filter((e) => e > 0.6).length >= 3) return 'palm';
    return 'other';
  }

  private thresholds(kind: SwipeKind) {
    const id = kind === 'palm' ? 'swipeSpace' : kind === 'three' ? 'swipeThree' : 'swipeTab';
    const sens = this.config.sensitivity[id];
    const base = this.config.calibration ?? SWEEP;
    const k = 1.3 - 0.6 * sens; // 0 → ×1.3 (strict) · 0.5 → ×1 · 1 → ×0.7
    return { id, dist: base.dist * k, peak: base.peak * k };
  }

  private stepSweep(pose: Pose, f: Features, t: number, out: GestureEvent[]) {
    const sample: Sample = { t, x: f.center.x, y: f.center.y, kind: this.kindOf(pose, f) };
    const prev = this.prev;
    this.prev = sample;
    if (!prev) return;
    const dt = Math.max(1, t - prev.t) / 1000;
    const vx = (sample.x - prev.x) / dt;
    const vy = (sample.y - prev.y) / dt;
    const speed = Math.hypot(vx, vy); // frame heights per second

    const START = 0.35;
    const STOP = 0.22;
    const calm = this.calmSince === null ? 0 : prev.t - this.calmSince;
    const shaped = this.shapeSince === null || this.shapeKind === 'other' ? 0 : prev.t - this.shapeSince;
    if (sample.kind !== this.shapeKind) {
      this.shapeKind = sample.kind;
      this.shapeSince = t;
    }
    if (speed < START) this.calmSince ??= t;
    else this.calmSince = null;

    if (!this.stroke) {
      if (speed > START) {
        const e = this.lastStrokeEnd;
        this.stroke = {
          start: prev,
          last: sample,
          peak: speed,
          kinds: [prev.kind, sample.kind],
          fired: false,
          // waving: this stroke begins by turning back from a sizeable previous one
          oscillating: !!e && e.reversal && t - e.t < 300 && e.dist > 0.06,
          slowSince: null,
          calm,
          shaped,
          points: pose === 'point' ? 1 : 0,
        };
        this.tryFire(t, out, 1);
      }
      return;
    }

    const s = this.stroke;
    const dx = sample.x - s.start.x;
    const dy = sample.y - s.start.y;
    // turned back?
    if (Math.hypot(dx, dy) > 0.03 && vx * dx + vy * dy < 0 && speed > STOP) {
      this.endStroke(t, true, out, false);
      // the reversal itself starts a new stroke
      this.stroke = {
        start: prev,
        last: sample,
        peak: speed,
        kinds: [sample.kind],
        fired: false,
        oscillating: true,
        slowSince: null,
        calm: 0,
        shaped: 0,
        points: pose === 'point' ? 1 : 0,
      };
      return;
    }
    s.last = sample;
    s.kinds.push(sample.kind);
    if (pose === 'point') s.points++;
    s.peak = Math.max(s.peak, speed);
    if (speed < STOP) {
      s.slowSince ??= t;
      if (t - s.slowSince >= 70) {
        this.endStroke(t, false, out, false);
        return;
      }
    } else s.slowSince = null;
    this.tryFire(t, out, 1);
  }

  /**
   * Decide whether the current stroke is a swipe. Permissive by design: the WRIST decides.
   * Any hand shape, no pause before, the hand may leave the picture. Only two things are
   * filtered out: the slow, relaxed return of the hand after a swipe, and rapid waving.
   * `partial` < 1: the hand left the frame, accept a shorter (horizontal) sweep.
   */
  private tryFire(t: number, out: GestureEvent[], partial: number) {
    const s = this.stroke;
    if (!s || s.fired) return;
    if (t - s.start.t > TIMING.strokeMax) return;
    const counts = { palm: 0, three: 0, 'two-finger': 0, other: 0 };
    for (const k of s.kinds) counts[k]++;
    const n = s.kinds.length;
    // Moving a pointing finger is using the pointer, not sweeping.
    if (s.points / n > 0.5) return;
    // Waving: continuous back-and-forth, each stroke starting right as the previous one ends.
    if (this.waving(s.start.t)) return;
    const kind: SwipeKind = counts.three / n >= 0.4 ? 'three' : counts['two-finger'] / n >= 0.6 ? 'two-finger' : 'palm';
    const th = this.thresholds(kind);
    if (!this.config.enabled[th.id as 'swipeSpace']) return;

    const dx = s.last.x - s.start.x;
    const dy = s.last.y - s.start.y;
    let dir: SwipeDir | null = null;
    if (Math.abs(dx) >= th.dist * partial && Math.abs(dx) > 1.2 * Math.abs(dy)) dir = dx > 0 ? 'right' : 'left';
    // Vertical sweeps are not gestures any more: Mission Control is three fingers held up.
    if (!dir || s.peak < th.peak) return;
    // The hand has just entered the picture: entering is not a sweep.
    if (s.start.t - this.appearedAt < 120) return;

    const opposite: Record<SwipeDir, SwipeDir> = { left: 'right', right: 'left', up: 'down', down: 'up' };
    if (this.lastSwipe) {
      const since = t - this.lastSwipe.t;
      if (since < TIMING.swipeRefractory) return;
      if (this.lastSwipe.dir === opposite[dir]) {
        // waving: back and forth in a fraction of a second, without stopping
        if (since < 420) {
          s.fired = true;
          return;
        }
        // the relaxed return of the hand is slower than the swipe; a deliberate swipe back is not
        if (since < TIMING.oppositeBlock && s.peak < this.lastSwipe.peak * 0.8) {
          s.fired = true;
          return;
        }
      }
    }
    out.push({ type: 'swipe', t, kind: dir === 'left' || dir === 'right' ? (kind === 'two-finger' ? 'two-finger' : 'palm') : kind, dir });
    s.fired = true;
    this.lastSwipe = { dir, t, peak: s.peak };
    this.lastAction = t;
  }
  /** Back-and-forth with no pause: the last two strokes alternate and follow each other. */
  private waving(start: number): boolean {
    const r = this.recent.filter((x) => start - x.t < 1200 && x.dist > 0.04);
    if (r.length === 0) return false;
    const opp0 = (p: SwipeDir, q: SwipeDir) => (p === 'left' && q === 'right') || (p === 'right' && q === 'left');
    const last = r[r.length - 1];
    // a big movement the other way that flows straight into this one (a small wind-up is fine)
    if (last.dist > 0.05 && start - last.t < 220 && this.stroke && opp0(last.dir, this.stroke.last.x - this.stroke.start.x > 0 ? 'right' : 'left')) return true;
    if (r.length < 2) return false;
    const a = r[r.length - 2];
    const b = r[r.length - 1];
    const opp = (p: SwipeDir, q: SwipeDir) => (p === 'left' && q === 'right') || (p === 'right' && q === 'left');
    return opp(a.dir, b.dir) && b.start - a.t < 220 && start - b.t < 220;
  }

  private endStroke(t: number, reversal: boolean, out: GestureEvent[], exited: boolean) {
    const s = this.stroke;
    if (!s) return;
    if (exited) this.tryFire(t, out, 0.6);
    const dx = s.last.x - s.start.x;
    const dy = s.last.y - s.start.y;
    const horiz = Math.abs(dx) >= Math.abs(dy);
    const counts = { palm: 0, three: 0, 'two-finger': 0, other: 0 };
    for (const k of s.kinds) counts[k]++;
    const kind = (Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] ?? 'other') as Stroke['kind'];
    this.lastStroke = {
      kind,
      dist: horiz ? Math.abs(dx) : Math.abs(dy),
      peak: s.peak,
      dir: horiz ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
      ms: s.last.t - s.start.t,
    };
    this.lastStrokeEnd = { t, reversal, dist: Math.hypot(dx, dy) };
    this.recent.push({ start: s.start.t, t, dir: this.lastStroke.dir, dist: this.lastStroke.dist, reversal });
    this.recent = this.recent.filter((r) => t - r.t < 1000);
    this.stroke = null;
    if (exited) this.prev = null;
  }
}
