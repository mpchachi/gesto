/** A single landmark in normalized image coordinates (MediaPipe convention). */
export interface Pt {
  x: number;
  y: number;
  z: number;
}

/** One camera frame worth of tracking output. `hand` is null when no hand is visible. */
export interface Frame {
  /** Timestamp in milliseconds. */
  t: number;
  /** 21 landmarks, or null. */
  hand: Pt[] | null;
  /** Detection confidence 0..1 (handedness score). */
  score?: number;
  /**
   * Image width / height. MediaPipe normalizes x by width and y by height, so on a 16:9
   * camera raw distances and angles are skewed; the engine rescales x by this. Default 1.
   */
  aspect?: number;
}

export type GestureId = 'pinch' | 'thumbsUp' | 'swipeTab' | 'swipeSpace' | 'swipeThree' | 'pointer';

export type SwipeDir = 'left' | 'right' | 'up' | 'down';
export type SwipeKind = 'two-finger' | 'palm' | 'three';

/** A finished sweep of the hand, as measured (used for personal calibration). */
export interface Stroke {
  kind: SwipeKind | 'other';
  /** dominant-axis travel, in frame heights */
  dist: number;
  /** peak speed, frame heights per second */
  peak: number;
  dir: SwipeDir;
  ms: number;
}

export type GestureEvent =
  | { type: 'pinch-start'; t: number }
  | { type: 'pinch-end'; t: number; cancelled: boolean }
  | { type: 'thumbs-up'; t: number }
  | { type: 'swipe'; t: number; kind: SwipeKind; dir: SwipeDir }
  /** pointer mode: index fingertip mapped to the screen (0..1), mirrored to the user's view */
  | { type: 'pointer'; t: number; x: number; y: number; active: boolean }
  | { type: 'click'; t: number }
  /** three fingers held up (index, middle, ring), hand still: Mission Control */
  | { type: 'three'; t: number }
  /** a closed fist held: go back (closes Mission Control when Gesto opened it) */
  | { type: 'fist'; t: number }
  | { type: 'hand'; t: number; present: boolean };

export type Pose = 'none' | 'open' | 'two' | 'three' | 'fist' | 'point' | 'thumbsUp' | 'pinch' | 'other';

export interface EngineConfig {
  /** Flip X so directions are from the user's point of view (front camera). */
  mirror: boolean;
  enabled: Record<GestureId, boolean>;
  /** 0 = strict (fewer false positives), 1 = loose (triggers more easily). */
  sensitivity: Record<GestureId, number>;
  /** Personal calibration from the user's own sweeps (overrides the default thresholds). */
  calibration?: { dist: number; peak: number } | null;
}

export interface EngineState {
  handPresent: boolean;
  pose: Pose;
  /** 0..1, how closed the pinch is. */
  pinchStrength: number;
  pinching: boolean;
  /** Palm center in user space (0..1), for overlay visuals. */
  center: { x: number; y: number } | null;
  /** Pointer mode active (index finger pointing). */
  pointing: boolean;
}

export const LM = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
} as const;

/** Bone connections, for drawing the hand skeleton. */
export const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export const DEFAULT_CONFIG: EngineConfig = {
  mirror: true,
  enabled: { pinch: true, thumbsUp: true, swipeTab: true, swipeSpace: true, swipeThree: true, pointer: true },
  sensitivity: { pinch: 0.5, thumbsUp: 0.5, swipeTab: 0.5, swipeSpace: 0.5, swipeThree: 0.5, pointer: 0.5 },
  calibration: null,
};
