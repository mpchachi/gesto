import { LM, type Pose, type Pt } from './types';

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Characteristic hand size: mean wrist→knuckle distance. Makes features scale-invariant. */
export function handScale(h: Pt[]): number {
  return (
    (dist(h[LM.WRIST], h[LM.INDEX_MCP]) +
      dist(h[LM.WRIST], h[LM.MIDDLE_MCP]) +
      dist(h[LM.WRIST], h[LM.PINKY_MCP])) /
    3
  );
}

export function palmCenter(h: Pt[]): { x: number; y: number } {
  const ids = [LM.WRIST, LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP];
  let x = 0;
  let y = 0;
  for (const i of ids) {
    x += h[i].x;
    y += h[i].y;
  }
  return { x: x / ids.length, y: y / ids.length };
}

const FINGERS = [
  [LM.INDEX_MCP, LM.INDEX_PIP, LM.INDEX_DIP, LM.INDEX_TIP],
  [LM.MIDDLE_MCP, LM.MIDDLE_PIP, LM.MIDDLE_DIP, LM.MIDDLE_TIP],
  [LM.RING_MCP, LM.RING_PIP, LM.RING_DIP, LM.RING_TIP],
  [LM.PINKY_MCP, LM.PINKY_PIP, LM.PINKY_DIP, LM.PINKY_TIP],
] as const;

/**
 * Extension score 0 (curled) … 1 (straight) for a long finger.
 * Combines chain straightness (rotation-invariant) with how far the tip is from the wrist
 * relative to the knuckle (robust to foreshortening of a single bone).
 */
export function fingerExtension(h: Pt[], finger: 0 | 1 | 2 | 3): number {
  const [m, p, d, t] = FINGERS[finger];
  const chain = dist(h[m], h[p]) + dist(h[p], h[d]) + dist(h[d], h[t]);
  const straight = chain > 1e-6 ? dist(h[m], h[t]) / chain : 0;
  const reach = dist(h[LM.WRIST], h[t]) / Math.max(1e-6, dist(h[LM.WRIST], h[m]));
  const sScore = clamp01((straight - 0.45) / (0.92 - 0.45));
  const rScore = clamp01((reach - 1.05) / (1.65 - 1.05));
  // A curled finger projects to a few pixels, where straightness is pure tracker noise:
  // trust straightness only in proportion to how long the visible finger is.
  const visible = clamp01(chain / (0.8 * handScale(h)));
  return 0.65 * rScore + 0.35 * sScore * visible;
}

export function thumbExtension(h: Pt[]): number {
  const s = handScale(h);
  const chain = dist(h[LM.THUMB_MCP], h[LM.THUMB_IP]) + dist(h[LM.THUMB_IP], h[LM.THUMB_TIP]);
  const straight = chain > 1e-6 ? dist(h[LM.THUMB_MCP], h[LM.THUMB_TIP]) / chain : 0;
  const away = dist(h[LM.THUMB_TIP], h[LM.INDEX_MCP]) / s;
  return 0.5 * clamp01((straight - 0.7) / (0.97 - 0.7)) + 0.5 * clamp01((away - 0.35) / (0.75 - 0.35));
}

export interface Features {
  scale: number;
  center: { x: number; y: number };
  ext: [number, number, number, number];
  thumb: number;
  /** thumb tip ↔ index tip, in hand scales */
  pinchDist: number;
  /** thumb tip ↔ middle tip, in hand scales */
  thumbMiddle: number;
  /** index tip ↔ wrist relative to index knuckle ↔ wrist */
  indexReach: number;
  /** angle (deg) between thumb direction and screen-up */
  thumbUpAngle: number;
  /** how far the thumb tip sits above every other landmark, in hand scales */
  thumbAbove: number;
}

export function computeFeatures(h: Pt[]): Features {
  const scale = Math.max(1e-6, handScale(h));
  const ext: [number, number, number, number] = [
    fingerExtension(h, 0),
    fingerExtension(h, 1),
    fingerExtension(h, 2),
    fingerExtension(h, 3),
  ];
  const tx = h[LM.THUMB_TIP].x - h[LM.THUMB_MCP].x;
  const ty = h[LM.THUMB_TIP].y - h[LM.THUMB_MCP].y;
  const len = Math.hypot(tx, ty) || 1e-6;
  // screen up is -y
  const thumbUpAngle = (Math.acos(Math.max(-1, Math.min(1, -ty / len))) * 180) / Math.PI;
  let minOther = Infinity;
  for (let i = 0; i < 21; i++) {
    if (i >= LM.THUMB_CMC && i <= LM.THUMB_TIP) continue;
    minOther = Math.min(minOther, h[i].y);
  }
  return {
    scale,
    center: palmCenter(h),
    ext,
    thumb: thumbExtension(h),
    pinchDist: dist(h[LM.THUMB_TIP], h[LM.INDEX_TIP]) / scale,
    thumbMiddle: dist(h[LM.THUMB_TIP], h[LM.MIDDLE_TIP]) / scale,
    indexReach: dist(h[LM.WRIST], h[LM.INDEX_TIP]) / Math.max(1e-6, dist(h[LM.WRIST], h[LM.INDEX_MCP])),
    thumbUpAngle,
    thumbAbove: (minOther - h[LM.THUMB_TIP].y) / scale,
  };
}

const EXT = 0.68;
const CURL = 0.4;

/** Static pose classification from features. Pinch is decided by the engine (hysteresis). */
export function classifyPose(f: Features): Pose {
  const [i, m, r, p] = f.ext;
  const allCurled = i < CURL && m < CURL && r < CURL && p < CURL;
  // Seen from the side the curled fingers foreshorten badly, so thumbs-up only requires them
  // to be not extended; the thumb itself (extended, pointing up, highest point of the hand) carries it.
  const notExtended = i < 0.62 && m < 0.62 && r < 0.62 && p < 0.62;
  if (notExtended && f.thumb > 0.6 && f.thumbUpAngle < 40 && f.thumbAbove > 0.35) return 'thumbsUp';
  if (i > EXT && m > EXT && r > EXT && p > EXT && f.thumb > 0.45) return 'open';
  // three fingers (trackpad-style). Anatomy: most people cannot fold the pinky fully while the
  // ring finger stays straight, so the pinky only has to be clearly more bent than the ring.
  if (i > EXT && m > EXT && r > 0.6 && p < r - 0.3 && p < 0.55) return 'three';
  if (i > EXT && m > EXT && r < CURL && p < CURL) return 'two';
  if (i > EXT && m < CURL && r < CURL && p < CURL) return 'point';
  if (allCurled) return 'fist';
  return 'other';
}
