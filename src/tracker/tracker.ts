/**
 * Camera → MediaPipe Hands → Frame stream, with an adaptive duty cycle:
 *
 *   • hand visible        → every camera frame (≈30 fps)
 *   • no hand for 2.5 s   → camera drops to 10 fps; 4 times per second a 32×18 thumbnail is
 *                           diffed against the previous one, and MediaPipe only runs when
 *                           something moved (or every 2 s as a heartbeat)
 *
 * The camera (and its green LED) is only on between start() and stop().
 * Models and WASM are bundled with the app: nothing is fetched from the network.
 */
import type { Frame, Pt } from '../engine/types';

export interface TrackerStats {
  fps: number;
  /** total MediaPipe inferences run so far */
  inferences: number;
  inferenceMs: number;
  mode: 'active' | 'idle' | 'off';
  delegate: 'GPU' | 'CPU' | 'demo' | '—';
}

export interface FrameSource {
  start(): Promise<void>;
  stop(): void;
  readonly running: boolean;
  onFrame: ((f: Frame) => void) | null;
  stats(): TrackerStats;
  /** the <video> element, when there is a real camera (for previews) */
  readonly video: HTMLVideoElement | null;
}

// Stay in full-rate mode a while after the hand drops: raising it again responds instantly.
const IDLE_AFTER_MS = 2500;
const IDLE_INTERVAL_MS = 250;
const HEARTBEAT_MS = 2000;
/** with motion but no hand (someone at the desk), look for a hand at most this often */
const IDLE_DETECT_MS = 250;

/** Cheap motion detector on a tiny grayscale thumbnail. */
class MotionGate {
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private prev: Uint8ClampedArray | null = null;
  constructor(private w = 32, private h = 18) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  }
  /** true when enough of the image changed since the last call */
  moved(v: HTMLVideoElement): boolean {
    this.ctx.drawImage(v, 0, 0, this.w, this.h);
    const d = this.ctx.getImageData(0, 0, this.w, this.h).data;
    const prev = this.prev;
    this.prev = d;
    if (!prev) return true;
    let changed = 0;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      const b = prev[i] * 0.3 + prev[i + 1] * 0.59 + prev[i + 2] * 0.11;
      if (Math.abs(a - b) > 14) changed++;
    }
    // >2 % of the thumbnail: sensor noise stays well below, a hand entering is far above
    return changed / (this.w * this.h) > 0.02;
  }
  reset() {
    this.prev = null;
  }
}

type Landmarker = {
  detectForVideo(v: HTMLVideoElement | HTMLCanvasElement, t: number): {
    landmarks: { x: number; y: number; z: number }[][];
    handedness?: { score: number }[][];
  };
  close(): void;
};

let landmarkerPromise: Promise<{ lm: Landmarker; delegate: 'GPU' | 'CPU' }> | null = null;

/** Where models/ and mediapipe/ are served. App pages live at the root, so './' resolves there. */
export const assets = { base: '' };

async function loadLandmarker() {
  landmarkerPromise ??= (async () => {
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const base = assets.base || new URL('./', document.baseURI).href;
    const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe`);
    const make = (delegate: 'GPU' | 'CPU') =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate },
        runningMode: 'VIDEO',
        numHands: 1,
        // Lower than MediaPipe's defaults: fists, side-on and half-closed hands must be found too.
        minHandDetectionConfidence: 0.45,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      }) as unknown as Promise<Landmarker>;
    try {
      return { lm: await make('GPU'), delegate: 'GPU' as const };
    } catch {
      return { lm: await make('CPU'), delegate: 'CPU' as const };
    }
  })();
  return landmarkerPromise;
}

export class CameraTracker implements FrameSource {
  onFrame: ((f: Frame) => void) | null = null;
  video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private lm: Landmarker | null = null;
  private delegate: TrackerStats['delegate'] = '—';
  private lastHand = 0;
  private lastProcess = 0;
  private mode: TrackerStats['mode'] = 'off';
  private timer: number | null = null;
  private frameTimes: number[] = [];
  private inference = 0;
  private alive = false;
  private lastVideoTime = -1;
  private lastHeavy = 0;
  private inferences = 0;
  private gate: MotionGate | null = null;

  constructor(private deviceId: string | null = null) {}

  get running() {
    return this.alive;
  }

  async start() {
    if (this.alive) return;
    this.alive = true;
    const { lm, delegate } = await loadLandmarker();
    this.lm = lm;
    this.delegate = delegate;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        deviceId: this.deviceId ? { exact: this.deviceId } : undefined,
        width: { ideal: 640 },
        height: { ideal: 360 },
        frameRate: { ideal: 30, max: 30 },
        facingMode: 'user',
      },
    });
    if (!this.alive) {
      this.releaseStream();
      return;
    }
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.srcObject = this.stream;
    await v.play();
    this.video = v;
    this.mode = 'active';
    this.lastHand = performance.now();
    this.loop();
  }

  stop() {
    this.alive = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.releaseStream();
    this.mode = 'off';
  }

  private releaseStream() {
    // Stopping every track is what turns the camera LED off.
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
    }
    this.video = null;
  }

  stats(): TrackerStats {
    const now = performance.now();
    this.frameTimes = this.frameTimes.filter((t) => now - t < 1000);
    return { fps: this.frameTimes.length, inferences: this.inferences, inferenceMs: this.inference, mode: this.mode, delegate: this.delegate };
  }

  private setMode(mode: 'active' | 'idle') {
    if (mode === this.mode) return;
    this.mode = mode;
    const track = this.stream?.getVideoTracks()[0];
    // Lower the sensor frame rate while nobody is there: less USB/ISP work, less power.
    track?.applyConstraints({ frameRate: mode === 'idle' ? 10 : 30 }).catch(() => {});
  }

  private smallCanvas: HTMLCanvasElement | null = null;
  private small(v: HTMLVideoElement): HTMLCanvasElement {
    const c = (this.smallCanvas ??= document.createElement('canvas'));
    const w = 480; // enough resolution to find fists and side-on hands, not only flat palms
    const h = Math.round((w * (v.videoHeight || 9)) / (v.videoWidth || 16));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    c.getContext('2d')!.drawImage(v, 0, 0, w, h);
    return c;
  }

  private loop = () => {
    if (!this.alive || !this.video || !this.lm) return;
    const v = this.video;
    const now = performance.now();
    const idle = now - this.lastHand > IDLE_AFTER_MS;
    this.setMode(idle ? 'idle' : 'active');

    const due = !idle || now - this.lastProcess >= IDLE_INTERVAL_MS;
    if (due && v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      this.lastProcess = now;
      if (idle) {
        this.gate ??= new MotionGate();
        const moved = this.gate.moved(v);
        if ((!moved && now - this.lastHeavy < HEARTBEAT_MS) || now - this.lastHeavy < IDLE_DETECT_MS) {
          this.onFrame?.({ t: now, hand: null });
          this.timer = window.setTimeout(this.loop, IDLE_INTERVAL_MS);
          return;
        }
      } else this.gate?.reset();
      this.lastHeavy = now;
      this.inferences++;
      const t0 = performance.now();
      let res;
      try {
        // While idle, detect on a small copy: the palm detector downsamples anyway, and a
        // smaller upload is cheaper. Landmarks are normalized, so they map back unchanged.
        res = this.lm.detectForVideo(idle ? this.small(v) : v, now);
      } catch {
        res = { landmarks: [] };
      }
      this.inference = this.inference * 0.8 + (performance.now() - t0) * 0.2;
      this.frameTimes.push(now);
      const hand = res.landmarks?.[0] as Pt[] | undefined;
      if (hand) this.lastHand = now;
      const aspect = v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9;
      this.onFrame?.({ t: now, hand: hand ?? null, score: res.handedness?.[0]?.[0]?.score ?? 1, aspect });
    }
    // A plain timer, not requestVideoFrameCallback: the <video> is never attached to the DOM and
    // engines stop firing frame callbacks for unrendered videos after the first frame.
    this.timer = window.setTimeout(this.loop, idle ? IDLE_INTERVAL_MS : 1000 / 30);
  };
}

/**
 * Plays a scripted synthetic performance — used by the demo on the welcome screen,
 * the browser preview and the landing page.
 */
export class DemoSource implements FrameSource {
  onFrame: ((f: Frame) => void) | null = null;
  readonly video = null;
  private frames: Frame[] = [];
  private i = 0;
  private timer: number | null = null;
  private alive = false;
  private t0 = 0;

  constructor(private make: () => Frame[], private loopForever = true) {}

  get running() {
    return this.alive;
  }

  async start() {
    this.frames = this.make();
    this.i = 0;
    this.alive = true;
    this.t0 = performance.now();
    const tick = () => {
      if (!this.alive) return;
      const elapsed = performance.now() - this.t0;
      while (this.i < this.frames.length && this.frames[this.i].t <= elapsed) {
        const f = this.frames[this.i++];
        this.onFrame?.({ ...f, t: this.t0 + f.t });
      }
      if (this.i >= this.frames.length) {
        if (!this.loopForever) return this.stop();
        this.i = 0;
        this.t0 = performance.now() + 400;
      }
      this.timer = window.setTimeout(tick, 16);
    };
    tick();
  }

  stop() {
    this.alive = false;
    if (this.timer !== null) clearTimeout(this.timer);
  }

  stats(): TrackerStats {
    return { fps: 30, inferences: 0, inferenceMs: 0, mode: this.alive ? 'active' : 'off', delegate: 'demo' };
  }
}
