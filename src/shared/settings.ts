import type { GestureId } from '../engine/types';
import type { AppRef } from '../platform/bridge';

export interface Settings {
  onboarded: boolean;
  enabled: Record<GestureId, boolean>;
  sensitivity: Record<GestureId, number>;
  /** hold: Fn held while pinching · toggle: Fn tapped on each pinch */
  dictationMode: 'hold' | 'toggle';
  /** content follows the hand (like a trackpad) */
  naturalSwipe: boolean;
  pauseShortcut: string;
  launchAtLogin: boolean;
  excludedApps: AppRef[];
  showOverlay: boolean;
  sounds: boolean;
  cameraId: string | null;
  /** Personal sweep calibration (frame heights, frame heights/s), from Ajustes › Practicar. */
  calibration: { dist: number; peak: number } | null;
}

export const DEFAULTS: Settings = {
  onboarded: false,
  // The two-finger tab swipe proved hard to perform and rarely useful: off by default.
  enabled: { pinch: true, thumbsUp: true, swipeTab: false, swipeSpace: true, swipeThree: true, pointer: true },
  sensitivity: { pinch: 0.5, thumbsUp: 0.5, swipeTab: 0.5, swipeSpace: 0.5, swipeThree: 0.5, pointer: 0.5 },
  dictationMode: 'hold',
  naturalSwipe: true,
  pauseShortcut: 'Alt+Command+G',
  launchAtLogin: true,
  excludedApps: [],
  showOverlay: true,
  sounds: true,
  cameraId: null,
  calibration: null,
};

const KEY = 'gesto.settings.v1';
type Listener = (s: Settings) => void;
const listeners = new Set<Listener>();

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULTS),
      ...parsed,
      enabled: { ...DEFAULTS.enabled, ...parsed.enabled },
      sensitivity: { ...DEFAULTS.sensitivity, ...parsed.sensitivity },
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

let current = read();

/** Windows share localStorage (same origin), so a write in Settings reaches the overlay. */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    current = read();
    listeners.forEach((f) => f(current));
  });
}

export const settings = {
  get(): Settings {
    return current;
  },
  update(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) {
    const p = typeof patch === 'function' ? patch(current) : patch;
    current = { ...current, ...p };
    localStorage.setItem(KEY, JSON.stringify(current));
    listeners.forEach((f) => f(current));
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  reset() {
    current = structuredClone(DEFAULTS);
    localStorage.setItem(KEY, JSON.stringify(current));
    listeners.forEach((f) => f(current));
  },
};
