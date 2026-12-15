/**
 * The Brain: frames in → gestures → actions on the Mac.
 *
 * One instance runs in the overlay window for the whole life of the app ("live" mode).
 * The onboarding/tutorial screens run their own instance in "practice" mode, where
 * gestures light up the UI but never press keys in other apps.
 */
import { GestureEngine } from '../engine/engine';
import type { EngineState, Frame, GestureEvent, Pt } from '../engine/types';
import { helper, onHelper } from '../platform/bridge';
import { settings, type Settings } from '../shared/settings';
import type { FrameSource } from '../tracker/tracker';

export type ActionKind =
  | 'dictation-start'
  | 'dictation-end'
  | 'dictation-cancel'
  | 'send'
  | 'tab-next'
  | 'tab-prev'
  | 'space-next'
  | 'space-prev'
  | 'mission-control'
  | 'app-windows'
  | 'mission-exit'
  | 'click';

export interface ActionFeedback {
  kind: ActionKind;
  /** set when the action could not run */
  error?: string;
}

export interface BrainCallbacks {
  onFrame?(frame: Frame, state: EngineState, smoothed: Pt[] | null): void;
  onGesture?(e: GestureEvent): void;
  onAction?(a: ActionFeedback): void;
  /** cursor position (0..1) while pointing, null when pointing ends */
  onPointer?(p: { x: number; y: number } | null): void;
}

const COMBOS: Partial<Record<ActionKind, string>> = {
  send: 'return',
  'tab-next': 'cmd+shift+]',
  'tab-prev': 'cmd+shift+[',
  'space-next': 'ctrl+right',
  'space-prev': 'ctrl+left',
  'mission-control': 'ctrl+up',
  'mission-exit': 'escape',
  'app-windows': 'ctrl+down',
};

export class Brain {
  readonly engine: GestureEngine;
  private dictating = false;
  private frontmost = '';
  private unsubs: (() => void)[] = [];
  private s: Settings = settings.get();
  private lastHand: Pt[] | null = null;

  constructor(
    public source: FrameSource,
    private mode: 'live' | 'practice',
    private cb: BrainCallbacks = {},
    mirror = true,
  ) {
    this.engine = new GestureEngine({ mirror });
    this.applySettings(this.s);
    this.unsubs.push(settings.subscribe((s) => this.applySettings(s)));
    this.unsubs.push(onHelper('frontmostApp', (m) => (this.frontmost = m.bundleId ?? '')));
    helper('frontmostApp')
      .then((a) => (this.frontmost = a?.bundleId ?? ''))
      .catch(() => {});
    source.onFrame = (f) => this.push(f);
  }

  get isDictating() {
    return this.dictating;
  }

  get lastLandmarks() {
    return this.lastHand;
  }

  private applySettings(s: Settings) {
    this.s = s;
    this.engine.setConfig({ enabled: { ...s.enabled }, sensitivity: { ...s.sensitivity }, calibration: s.calibration });
  }

  setMirror(mirror: boolean) {
    this.engine.setConfig({ mirror });
  }

  async start() {
    await this.source.start();
  }

  /** Stops the camera. Anything in progress (dictation) is cancelled, never half-inserted. */
  stop() {
    this.source.stop();
    for (const e of this.engine.cancel(performance.now())) this.handle(e);
    if (this.dictating) this.cancelDictation();
  }

  dispose() {
    this.stop();
    this.unsubs.forEach((u) => u());
  }

  private push(f: Frame) {
    const events = this.engine.push(f);
    this.lastHand = f.hand;
    this.cb.onFrame?.(f, this.engine.state, f.hand);
    for (const e of events) this.handle(e);
  }

  private excluded(): boolean {
    return this.s.excludedApps.some((a) => a.bundleId && a.bundleId === this.frontmost);
  }

  private handle(e: GestureEvent) {
    this.cb.onGesture?.(e);
    switch (e.type) {
      case 'pinch-start':
        if (this.s.dictationMode === 'toggle' && this.dictating) void this.finishDictation();
        else if (!this.dictating) void this.startDictation();
        break;
      case 'pinch-end':
        if (e.cancelled) {
          if (this.dictating) this.cancelDictation();
        } else if (this.s.dictationMode === 'hold' && this.dictating) {
          void this.finishDictation();
        }
        break;
      case 'thumbs-up':
        void this.perform('send');
        break;
      case 'swipe': {
        // "natural": content follows the hand, like a trackpad → moving the hand left
        // brings in what is on the right (next tab / next Space).
        const nat = this.s.naturalSwipe;
        if (e.kind === 'two-finger') {
          if (e.dir === 'left') void this.perform(nat ? 'tab-next' : 'tab-prev');
          if (e.dir === 'right') void this.perform(nat ? 'tab-prev' : 'tab-next');
        } else {
          if (e.dir === 'left') void this.perform(nat ? 'space-next' : 'space-prev');
          if (e.dir === 'right') void this.perform(nat ? 'space-prev' : 'space-next');
          if (e.dir === 'up') void this.perform('mission-control');
          if (e.dir === 'down') void this.perform('app-windows');
        }
        break;
      }
      case 'pointer':
        this.cb.onPointer?.(e.active ? { x: e.x, y: e.y } : null);
        if (this.mode === 'live' && e.active && !this.excluded()) this.moveCursor(e.x, e.y, e.t);
        break;
      case 'click':
        // clicking a window in Mission Control opens it: Mission Control is closed now
        this.mcOpenedAt = null;
        void this.perform('click');
        break;
      case 'three':
        if (this.mcOpenedAt === null || e.t - this.mcOpenedAt > 60_000) {
          this.mcOpenedAt = e.t;
          void this.perform('mission-control');
        }
        break;
      case 'fist':
        // Only undoes what Gesto opened: a fist the rest of the time does nothing.
        if (this.mcOpenedAt !== null && e.t - this.mcOpenedAt < 60_000) {
          this.mcOpenedAt = null;
          void this.perform('mission-exit');
        }
        break;
    }
  }

  /** when Gesto opened Mission Control (three fingers), so a fist can close it */
  private mcOpenedAt: number | null = null;
  private lastMove = 0;
  /** At most ~60 cursor updates per second reach the helper. */
  private moveCursor(x: number, y: number, t: number) {
    if (t - this.lastMove < 15) return;
    this.lastMove = t;
    helper('mouseMove', { x, y }).catch(() => {});
  }

  private async perform(kind: ActionKind) {
    if (this.mode === 'practice') {
      this.cb.onAction?.({ kind });
      return;
    }
    if (this.excluded()) return;
    try {
      if (kind === 'click') await helper('click');
      else await helper('key', { combo: COMBOS[kind] });
      this.cb.onAction?.({ kind });
    } catch (err) {
      this.cb.onAction?.({ kind, error: (err as Error).message });
    }
  }

  /**
   * Dictation is delegated to the user's own tool (Wispr Flow, Superwhisper, macOS Dictation…):
   * hold mode keeps the Fn key down for as long as the pinch lasts; toggle mode taps it.
   */
  private async startDictation() {
    if (this.mode === 'live' && this.excluded()) return;
    this.dictating = true;
    this.cb.onAction?.({ kind: 'dictation-start' });
    try {
      if (this.s.dictationMode === 'hold') await helper('fn', { down: true });
      else await helper('fnTap');
    } catch (err) {
      this.dictating = false;
      this.cb.onAction?.({ kind: 'dictation-cancel', error: (err as Error).message });
    }
  }

  private async finishDictation() {
    this.dictating = false;
    try {
      if (this.s.dictationMode === 'hold') await helper('fn', { down: false });
      else await helper('fnTap');
      this.cb.onAction?.({ kind: 'dictation-end' });
    } catch (err) {
      this.cb.onAction?.({ kind: 'dictation-end', error: (err as Error).message });
    }
  }

  private cancelDictation() {
    this.dictating = false;
    // Never leave Fn stuck down; in toggle mode, a second tap stops the user's tool.
    helper(this.s.dictationMode === 'hold' ? 'fn' : 'fnTap', this.s.dictationMode === 'hold' ? { down: false } : {}).catch(() => {});
    this.cb.onAction?.({ kind: 'dictation-cancel' });
  }
}
export const ACTION_LABEL: Record<ActionKind, { text: string; symbol: string }> = {
  'dictation-start': { text: 'Dictando…', symbol: 'waveform' },
  'dictation-end': { text: 'Dictado enviado', symbol: 'text.cursor' },
  'dictation-cancel': { text: 'Dictado cancelado', symbol: 'xmark' },
  send: { text: 'Enviado', symbol: 'return' },
  'tab-next': { text: 'Pestaña siguiente', symbol: 'arrow.right.square' },
  'tab-prev': { text: 'Pestaña anterior', symbol: 'arrow.left.square' },
  'space-next': { text: 'Escritorio siguiente', symbol: 'rectangle.righthalf.inset.filled.arrow.right' },
  'space-prev': { text: 'Escritorio anterior', symbol: 'rectangle.lefthalf.inset.filled.arrow.left' },
  'mission-control': { text: 'Mission Control', symbol: 'rectangle.3.group' },
  'app-windows': { text: 'Ventanas de la app', symbol: 'macwindow.on.rectangle' },
  click: { text: 'Clic', symbol: 'cursorarrow.click' },
  'mission-exit': { text: 'De vuelta', symbol: 'arrow.uturn.backward' },
};
