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
  | 'app-windows';

export interface ActionFeedback {
  kind: ActionKind;
  /** text inserted, for dictation-end */
  text?: string;
  /** set when the action could not run */
  error?: string;
}

export interface BrainCallbacks {
  onFrame?(frame: Frame, state: EngineState, smoothed: Pt[] | null): void;
  onGesture?(e: GestureEvent): void;
  onAction?(a: ActionFeedback): void;
  onPartial?(text: string): void;
  onLevel?(level: number): void;
}

const COMBOS: Partial<Record<ActionKind, string>> = {
  send: 'return',
  'tab-next': 'cmd+shift+]',
  'tab-prev': 'cmd+shift+[',
  'space-next': 'ctrl+right',
  'space-prev': 'ctrl+left',
  'mission-control': 'ctrl+up',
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
    this.unsubs.push(onHelper('partial', (m) => this.cb.onPartial?.(m.text ?? '')));
    this.unsubs.push(onHelper('level', (m) => this.cb.onLevel?.(m.value ?? 0)));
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
    this.engine.setConfig({ enabled: { ...s.enabled }, sensitivity: { ...s.sensitivity } });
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
    }
  }

  private async perform(kind: ActionKind) {
    if (this.mode === 'practice') {
      this.cb.onAction?.({ kind });
      return;
    }
    if (this.excluded()) return;
    try {
      await helper('key', { combo: COMBOS[kind] });
      this.cb.onAction?.({ kind });
    } catch (err) {
      this.cb.onAction?.({ kind, error: (err as Error).message });
    }
  }

  private async startDictation() {
    if (this.mode === 'live' && this.excluded()) return;
    this.dictating = true;
    this.cb.onAction?.({ kind: 'dictation-start' });
    try {
      await helper('dictationStart', { locale: this.s.locale });
    } catch (err) {
      this.dictating = false;
      this.cb.onAction?.({ kind: 'dictation-cancel', error: (err as Error).message });
    }
  }

  private async finishDictation() {
    this.dictating = false;
    try {
      const r = await helper<{ text: string; inserted?: boolean; reason?: string }>(
        'dictationStop',
        { insert: true, space: this.s.trailingSpace },
        6000,
      );
      this.cb.onAction?.({
        kind: 'dictation-end',
        text: r?.text ?? '',
        error: r?.reason === 'accessibility' ? 'accessibility' : undefined,
      });
    } catch (err) {
      this.cb.onAction?.({ kind: 'dictation-end', text: '', error: (err as Error).message });
    }
  }

  private cancelDictation() {
    this.dictating = false;
    helper('dictationCancel').catch(() => {});
    this.cb.onAction?.({ kind: 'dictation-cancel' });
  }
}

export const ACTION_LABEL: Record<ActionKind, { text: string; symbol: string }> = {
  'dictation-start': { text: 'Escuchando…', symbol: 'waveform' },
  'dictation-end': { text: 'Insertado', symbol: 'text.cursor' },
  'dictation-cancel': { text: 'Dictado cancelado', symbol: 'xmark' },
  send: { text: 'Enviado', symbol: 'return' },
  'tab-next': { text: 'Pestaña siguiente', symbol: 'arrow.right.square' },
  'tab-prev': { text: 'Pestaña anterior', symbol: 'arrow.left.square' },
  'space-next': { text: 'Escritorio siguiente', symbol: 'rectangle.righthalf.inset.filled.arrow.right' },
  'space-prev': { text: 'Escritorio anterior', symbol: 'rectangle.lefthalf.inset.filled.arrow.left' },
  'mission-control': { text: 'Mission Control', symbol: 'rectangle.3.group' },
  'app-windows': { text: 'Ventanas de la app', symbol: 'macwindow.on.rectangle' },
};
