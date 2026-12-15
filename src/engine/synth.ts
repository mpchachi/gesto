/**
 * Synthetic landmark recordings.
 *
 * A small kinematic hand model (3D bones, orthographic projection, tracker-like noise and
 * dropouts) driven by scripted "performances": deliberate gestures plus lots of ordinary
 * hand movement in front of a laptop. Used by the test-suite, by the in-app demo/tutorial,
 * and by the landing page animation. Real recordings (Ajustes → Diagnóstico → Grabar)
 * use the exact same Frame format and can be dropped into tests/fixtures.
 */
import type { Frame, Pt, SwipeDir } from './types';

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface HandParams {
  /** curl 0..1 for index, middle, ring, pinky */
  curl: [number, number, number, number];
  /** 0 = thumb extended outward, 1 = tucked across the fingers */
  thumbCurl: number;
  /** 0..1 blend of the thumb tip towards the index tip (pinch) */
  pinch: number;
  /** palm center position in image space (0..1) */
  x: number;
  y: number;
  /** palm length (wrist → middle knuckle) in image units */
  size: number;
  /** in-plane rotation, degrees (0 = fingers up) */
  roll: number;
  /** rotation around the forearm, degrees (0 = palm facing camera) */
  yaw: number;
  /** tilt of the fingers towards the camera, degrees */
  pitch?: number;
  /** direction of the extended thumb in the palm plane, radians from the thumb side */
  thumbAngle?: number;
}

export const POSES: Record<string, Pick<HandParams, 'curl' | 'thumbCurl' | 'pinch' | 'roll' | 'yaw' | 'pitch' | 'thumbAngle'>> = {
  open: { curl: [0.04, 0.03, 0.05, 0.06], thumbCurl: 0.05, pinch: 0, roll: 0, yaw: 0 },
  relaxed: { curl: [0.3, 0.36, 0.42, 0.48], thumbCurl: 0.3, pinch: 0, roll: 0, yaw: 10 },
  fist: { curl: [1, 1, 1, 1], thumbCurl: 1, pinch: 0, roll: 0, yaw: 5 },
  point: { curl: [0.02, 1, 1, 1], thumbCurl: 0.85, pinch: 0, roll: 0, yaw: 5 },
  two: { curl: [0.03, 0.03, 1, 1], thumbCurl: 0.85, pinch: 0, roll: 0, yaw: 0 },
  three: { curl: [0.03, 0.03, 0.05, 1], thumbCurl: 0.85, pinch: 0, roll: 0, yaw: 0 },
  pinchOk: { curl: [0.36, 0.12, 0.15, 0.18], thumbCurl: 0.2, pinch: 1, roll: 0, yaw: 8 },
  pinchClosed: { curl: [0.4, 0.62, 0.7, 0.75], thumbCurl: 0.2, pinch: 1, roll: 0, yaw: 8 },
  thumbsUp: { curl: [1, 1, 1, 1], thumbCurl: 0, pinch: 0, roll: 90, yaw: 0, pitch: 45, thumbAngle: 0.2 },
};

const KNUCKLES: [number, number][] = [
  [0.32, 0.92],
  [0.08, 1.0],
  [-0.14, 0.94],
  [-0.34, 0.82],
];
const BONES: [number, number, number][] = [
  [0.42, 0.25, 0.2],
  [0.46, 0.28, 0.21],
  [0.43, 0.26, 0.2],
  [0.33, 0.2, 0.18],
];
const SPREAD = [0.1, 0.02, -0.06, -0.14];
const THUMB_CMC: V3 = [0.25, 0.22, 0.02];

type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const lerp3 = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const len3 = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** Build 21 landmarks in hand-local space (wrist at origin, fingers along +y, palm normal +z). */
export function handLocal(p: Pick<HandParams, 'curl' | 'thumbCurl' | 'pinch' | 'thumbAngle'>): V3[] {
  const pts: V3[] = new Array(21);
  pts[0] = [0, 0, 0];
  for (let f = 0; f < 4; f++) {
    const c = p.curl[f];
    const flex = [1.4 * c, 1.75 * c, 1.2 * c];
    let pos: V3 = [KNUCKLES[f][0], KNUCKLES[f][1], 0];
    const base = 5 + f * 4;
    pts[base] = pos;
    let cum = 0;
    for (let b = 0; b < 3; b++) {
      cum += flex[b];
      const sp = SPREAD[f] * (1 - c);
      const dir: V3 = [Math.sin(sp) * Math.cos(cum), Math.cos(sp) * Math.cos(cum), Math.sin(cum)];
      pos = add(pos, mul(dir, BONES[f][b]));
      pts[base + b + 1] = pos;
    }
  }
  // Thumb: blend between an extended direction, a tucked position and the index tip.
  const cmc = THUMB_CMC;
  const ta = p.thumbAngle ?? 0.75;
  const extDir: V3 = [Math.cos(ta), Math.sin(ta), 0.15];
  const n = len3(extDir);
  const ed: V3 = mul(extDir, 1 / n);
  const extTip = add(cmc, mul(ed, 0.91));
  const tucked: V3 = [0.02, 0.62, 0.32];
  let tip = lerp3(extTip, tucked, p.thumbCurl);
  if (p.pinch > 0) {
    const target = add(pts[8], [0.035, -0.02, 0.02]);
    tip = lerp3(tip, target, p.pinch);
  }
  const mcp = lerp3(add(cmc, mul(ed, 0.36)), add(cmc, [0.0, 0.3, 0.12]), p.thumbCurl * 0.5);
  const mid = lerp3(mcp, tip, 0.52);
  const along: V3 = add(tip, mul(mcp, -1));
  const L = len3(along) || 1;
  // bulge the IP joint outward when the thumb is bent
  const bend = Math.max(0, 0.55 - L) * 0.6;
  const outward: V3 = [along[1] / L, -along[0] / L, 0.0];
  const ip = add(mid, mul(outward, bend));
  pts[1] = cmc;
  pts[2] = mcp;
  pts[3] = ip;
  pts[4] = tip;
  return pts;
}

/** Project local hand into image coordinates. */
export function projectHand(p: HandParams): Pt[] {
  const local = handLocal(p);
  const yaw = (p.yaw * Math.PI) / 180;
  const roll = (p.roll * Math.PI) / 180;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const pitch = ((p.pitch ?? 0) * Math.PI) / 180;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  // palm center in local space, so (x, y) places the palm, not the wrist
  const pc: V3 = [0.0, 0.55, 0];
  return local.map((q) => {
    let x = q[0] - pc[0];
    let y = q[1] - pc[1];
    let z = q[2] - pc[2];
    // pitch around local x (fingers towards the camera)
    const y0 = y * cp - z * sp;
    const z0 = y * sp + z * cp;
    y = y0;
    z = z0;
    // yaw around local y
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    x = x1;
    z = z1;
    // roll in image plane
    const x2 = x * cr - y * sr;
    const y2 = x * sr + y * cr;
    return { x: p.x + x2 * p.size, y: p.y - y2 * p.size, z: -z * p.size };
  });
}

// ───────────────────────── performance scripting ─────────────────────────

export type LabelType = 'pinch' | 'thumbs-up' | 'swipe' | 'three';
export interface Label {
  type: LabelType;
  kind?: 'two-finger' | 'palm';
  dir?: SwipeDir;
  /** when the deliberate gesture begins */
  tStart: number;
  /** when the gesture is complete (pose formed / movement finished) — latency reference */
  tDone: number;
  /** when the gesture is over (pinch released, pose left) */
  tEnd: number;
}

interface Key {
  t: number;
  p: HandParams;
  visible: boolean;
  ease: 'smooth' | 'linear';
}

const NUMERIC: (keyof HandParams)[] = ['thumbCurl', 'pinch', 'x', 'y', 'size', 'roll', 'yaw', 'pitch', 'thumbAngle'];
const smooth = (k: number) => k * k * k * (k * (k * 6 - 15) + 10); // minimum-jerk

function mix(a: HandParams, b: HandParams, k: number): HandParams {
  const o = { ...a, curl: [0, 0, 0, 0] as [number, number, number, number] };
  for (let i = 0; i < 4; i++) o.curl[i] = a.curl[i] + (b.curl[i] - a.curl[i]) * k;
  for (const key of NUMERIC) (o as any)[key] = (a as any)[key] + ((b as any)[key] - (a as any)[key]) * k;
  return o;
}

export class Performer {
  t = 0;
  keys: Key[] = [];
  labels: Label[] = [];
  cur: HandParams;
  visible = true;
  r: () => number;

  constructor(seed: number, start?: Partial<HandParams>) {
    this.r = rng(seed);
    this.cur = { ...POSES.relaxed, curl: [...POSES.relaxed.curl] as any, pitch: 0, thumbAngle: 0.75, x: 0.5, y: 0.55, size: 0.15, ...start };
    this.keys.push({ t: 0, p: { ...this.cur }, visible: true, ease: 'smooth' });
  }

  private rand(a: number, b: number) {
    return a + (b - a) * this.r();
  }

  private key(dur: number, next: Partial<HandParams>, ease: Key['ease'] = 'smooth') {
    this.t += dur;
    this.cur = { ...this.cur, ...next, curl: (next.curl ? [...next.curl] : [...this.cur.curl]) as any };
    this.keys.push({ t: this.t, p: { ...this.cur }, visible: this.visible, ease });
  }

  /** Hold still with a little natural drift. */
  hold(dur: number, drift = 0.15) {
    const steps = Math.max(1, Math.round(dur / 400));
    for (let i = 0; i < steps; i++) {
      this.key(dur / steps, {
        x: this.cur.x + this.rand(-1, 1) * drift * this.cur.size * 0.3,
        y: this.cur.y + this.rand(-1, 1) * drift * this.cur.size * 0.3,
      });
    }
    return this;
  }

  pose(name: keyof typeof POSES, dur = 220, extra: Partial<HandParams> = {}) {
    const P = POSES[name];
    const jitter = (v: number) => Math.min(1, Math.max(0, v + this.rand(-0.06, 0.06)));
    this.key(dur, {
      curl: P.curl.map(jitter) as any,
      thumbCurl: jitter(P.thumbCurl),
      pinch: P.pinch,
      roll: P.roll + this.rand(-12, 12),
      yaw: P.yaw + this.rand(-10, 10),
      pitch: (P.pitch ?? 0) + this.rand(-8, 8),
      thumbAngle: P.thumbAngle ?? 0.75,
      ...extra,
    });
    return this;
  }

  moveTo(x: number, y: number, dur: number) {
    this.key(dur, { x, y });
    return this;
  }

  hide(dur: number) {
    this.visible = false;
    this.key(1, {});
    this.key(dur, {});
    return this;
  }

  show(x = this.rand(0.35, 0.65), y = this.rand(0.45, 0.65)) {
    this.visible = true;
    this.key(1, { x, y });
    return this;
  }

  // ─── deliberate gestures ───

  pinchHold(holdMs: number, closed = this.r() < 0.35) {
    this.pose('open', this.rand(180, 280)).hold(this.rand(120, 300));
    const tStart = this.t;
    this.pose(closed ? 'pinchClosed' : 'pinchOk', this.rand(150, 230));
    const tDone = this.t;
    this.hold(holdMs, 0.25);
    this.pose(this.r() < 0.5 ? 'open' : 'relaxed', this.rand(150, 230));
    this.labels.push({ type: 'pinch', tStart, tDone, tEnd: this.t });
    return this;
  }

  thumbsUp() {
    const tStart = this.t;
    this.pose('thumbsUp', this.rand(220, 320), { x: this.cur.x + this.rand(-0.02, 0.02) });
    const tDone = this.t;
    this.hold(this.rand(350, 600), 0.1);
    this.pose('relaxed', this.rand(220, 320));
    this.labels.push({ type: 'thumbs-up', tStart, tDone, tEnd: this.t });
    return this;
  }

  /** Three fingers shown and held (pinky folded as far as anatomy allows), then a fist. */
  threeShow() {
    const tStart = this.t;
    this.pose('three', this.rand(180, 260), { curl: [this.rand(0, 0.06), this.rand(0, 0.06), this.rand(0, 0.08), this.rand(0.7, 1)] as any });
    const tDone = this.t;
    this.hold(this.rand(500, 900), 0.05);
    this.labels.push({ type: 'three', tStart, tDone, tEnd: this.t });
    this.pose('fist', 220).hold(this.rand(300, 500), 0.05).pose('relaxed', 250);
    return this;
  }

  swipe(kind: 'two-finger' | 'palm', dir: SwipeDir, returnAfter = true) {
    const poseName = kind === 'palm' ? 'open' : 'two';
    this.pose(poseName, this.rand(180, 260)).hold(this.rand(180, 320), 0.05);
    const tStart = this.t;
    const ox = this.cur.x;
    const oy = this.cur.y;
    const distScales = this.rand(2.3, 3.6);
    const d = distScales * this.cur.size;
    const tx = dir === 'left' ? ox - d : dir === 'right' ? ox + d : ox + this.rand(-0.15, 0.15) * d;
    const ty = dir === 'up' ? oy - d : dir === 'down' ? oy + d : oy + this.rand(-0.15, 0.15) * d;
    this.moveTo(tx, ty, this.rand(200, 340));
    const tDone = this.t;
    this.hold(this.rand(160, 300), 0.05);
    this.labels.push({ type: 'swipe', kind, dir, tStart, tDone, tEnd: this.t });
    if (returnAfter) {
      this.pose('relaxed', this.rand(200, 300));
      this.moveTo(ox + this.rand(-0.03, 0.03), oy + this.rand(-0.03, 0.03), this.rand(700, 1100));
    }
    return this;
  }

  // ─── ordinary movement (must NOT trigger anything) ───

  wave() {
    // People raise the hand and start waving in one motion: there is no still "armed" phase.
    const ox = this.cur.x;
    this.key(this.rand(200, 300), { ...POSES.open, curl: [...POSES.open.curl] as any, pitch: 0, thumbAngle: 0.75, x: ox + 0.6 * this.cur.size, y: this.cur.y - 0.05 });
    const cycles = Math.round(this.rand(2, 4));
    for (let i = 0; i < cycles; i++) {
      this.moveTo(ox - this.rand(0.9, 1.5) * this.cur.size, this.cur.y, this.rand(180, 260));
      this.moveTo(ox + this.rand(0.9, 1.5) * this.cur.size, this.cur.y, this.rand(180, 260));
    }
    this.pose('relaxed', 250);
    this.moveTo(ox, this.cur.y + 0.05, 400);
    return this;
  }

  reposition() {
    this.pose(this.r() < 0.5 ? 'relaxed' : 'open', this.rand(200, 400), {});
    this.moveTo(this.rand(0.3, 0.7), this.rand(0.4, 0.7), this.rand(600, 1400));
    return this;
  }

  typing(dur: number) {
    // fingers flicker, hand mostly still, low in frame
    const steps = Math.round(dur / 120);
    for (let i = 0; i < steps; i++) {
      this.key(120, {
        curl: [this.rand(0.25, 0.7), this.rand(0.25, 0.7), this.rand(0.3, 0.75), this.rand(0.35, 0.8)] as any,
        thumbCurl: this.rand(0.2, 0.55),
        pinch: 0,
        x: this.cur.x + this.rand(-0.01, 0.01),
      });
    }
    return this;
  }

  scratch() {
    this.pose('relaxed', 250);
    const oy = this.cur.y;
    for (let i = 0; i < 4; i++) {
      this.key(110, { y: oy - 0.03, curl: [0.5, 0.55, 0.6, 0.65] as any });
      this.key(110, { y: oy + 0.01, curl: [0.3, 0.35, 0.4, 0.45] as any });
    }
    return this;
  }

  fidgetFist() {
    this.pose('fist', 300).hold(this.rand(500, 1200)).pose('relaxed', 300);
    return this;
  }

  pointAround() {
    this.pose('point', 250);
    for (let i = 0; i < 3; i++) this.moveTo(this.rand(0.3, 0.7), this.rand(0.35, 0.65), this.rand(300, 700));
    this.pose('relaxed', 250);
    return this;
  }

  rotateWrist() {
    this.key(500, { roll: this.rand(-50, 50), yaw: this.rand(-40, 60) });
    this.key(500, { roll: 0, yaw: 10 });
    return this;
  }

  reachForMouse() {
    this.pose('relaxed', 200);
    this.moveTo(this.cur.x + this.rand(0.15, 0.3), Math.min(0.98, this.cur.y + 0.3), this.rand(250, 400));
    this.hide(this.rand(600, 2000));
    this.show();
    this.pose('relaxed', 200);
    return this;
  }

  peaceSignPhoto() {
    // a "two" pose held but not swiped (e.g. peace sign / counting)
    this.pose('two', 250).hold(this.rand(500, 1000), 0.3).pose('relaxed', 250);
    return this;
  }

  /** Render frames at a given fps with tracker noise and dropouts. */
  render(fps = 30, opts: { noise?: number; dropout?: number; seed?: number } = {}): Frame[] {
    const noise = opts.noise ?? 0.0035;
    const dropout = opts.dropout ?? 0.015;
    const r = rng(opts.seed ?? 99);
    const gauss = () => {
      const u = Math.max(1e-9, r());
      const v = r();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    const frames: Frame[] = [];
    const dt = 1000 / fps;
    let k = 0;
    const end = this.keys[this.keys.length - 1].t;
    for (let t = 0; t <= end; t += dt) {
      while (k < this.keys.length - 2 && this.keys[k + 1].t < t) k++;
      const a = this.keys[k];
      const b = this.keys[Math.min(k + 1, this.keys.length - 1)];
      const span = Math.max(1e-6, b.t - a.t);
      const raw = Math.min(1, Math.max(0, (t - a.t) / span));
      const p = mix(a.p, b.p, b.ease === 'smooth' ? smooth(raw) : raw);
      const visible = b.visible && a.visible;
      const inFrame = p.x > -0.05 && p.x < 1.05 && p.y > -0.05 && p.y < 1.05;
      if (!visible || !inFrame || r() < dropout) {
        frames.push({ t, hand: null });
        continue;
      }
      const hand = projectHand(p).map((q) => ({
        x: q.x + gauss() * noise,
        y: q.y + gauss() * noise,
        z: q.z + gauss() * noise,
      }));
      frames.push({ t, hand, score: 0.85 + r() * 0.14 });
    }
    return frames;
  }
}

/**
 * A long realistic session: everyday hand movement in front of a laptop,
 * optionally interleaved with deliberate gestures.
 */
export function makeSession(seed: number, durationMs: number, withGestures: boolean) {
  const P = new Performer(seed, { size: 0.12 + rng(seed + 7)() * 0.1 });
  const r = rng(seed * 31 + 1);
  const neg: (() => void)[] = [
    () => P.wave(),
    () => P.reposition(),
    () => P.typing(800 + r() * 1500),
    () => P.scratch(),
    () => P.fidgetFist(),
    () => P.pointAround(),
    () => P.rotateWrist(),
    () => P.reachForMouse(),
    () => P.peaceSignPhoto(),
    () => P.hold(400 + r() * 1200, 0.3),
  ];
  const dirs: SwipeDir[] = ['left', 'right'];
  const pos: (() => void)[] = [
    () => P.pinchHold(500 + r() * 2000),
    () => P.thumbsUp(),
    () => P.swipe('two-finger', dirs[Math.floor(r() * 2)]),
    () => P.swipe('palm', dirs[Math.floor(r() * 2)]),
    () => P.threeShow(),
  ];
  while (P.t < durationMs) {
    if (withGestures && r() < 0.45) pos[Math.floor(r() * pos.length)]();
    else neg[Math.floor(r() * neg.length)]();
    // keep the hand roughly centred so scripted motions stay in frame
    if (P.cur.x < 0.3 || P.cur.x > 0.7 || P.cur.y < 0.35 || P.cur.y > 0.7) P.moveTo(0.5, 0.55, 500);
  }
  return P;
}
