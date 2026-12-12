/**
 * A camera session owned by the Settings window (onboarding calibration, practice, diagnostics).
 * While it runs, the live overlay Brain is paused so the camera is never opened twice.
 */
import { Brain, type BrainCallbacks } from '../brain/brain';
import { Performer } from '../engine/synth';
import type { EngineState, Frame } from '../engine/types';
import { emitTo, isTauri } from '../platform/bridge';
import { HandView } from '../shared/handview';
import { settings } from '../shared/settings';
import { CameraTracker, DemoSource, type FrameSource } from '../tracker/tracker';
import { h } from './ui';

let active: PracticeSession | null = null;

/** Scripted demo for the browser preview / welcome screen: a little of every gesture. */
export function demoPerformance(seed = 3): Frame[] {
  const P = new Performer(seed, { size: 0.26, x: 0.5, y: 0.55 });
  P.hold(600).pinchHold(1600, false).hold(400).thumbsUp().hold(300).swipe('two-finger', 'left').hold(300).swipe('palm', 'up').hold(500);
  return P.render(30, { noise: 0.0015, dropout: 0 });
}

export class PracticeSession {
  readonly brain: Brain;
  readonly source: FrameSource;
  readonly view: HTMLElement;
  private handView: HandView;
  private raf = 0;
  private state: EngineState | null = null;
  readonly demo: boolean;

  constructor(cb: BrainCallbacks, opts: { demo?: boolean } = {}) {
    active?.stop();
    active = this;
    this.demo = opts.demo ?? !isTauri;
    this.source = this.demo ? new DemoSource(() => demoPerformance()) : new CameraTracker(settings.get().cameraId);
    const canvas = h('canvas', { class: 'skeleton' });
    this.view = h('div', { class: `livecam ${this.demo ? 'demo' : ''}` }, canvas, h('div', { class: 'livecam-badge' }, '● En local'));
    this.handView = new HandView(canvas, { mirror: !this.demo, lineWidth: 3.2, fit: this.demo });
    this.brain = new Brain(
      this.source,
      'practice',
      {
        ...cb,
        onFrame: (f, st, hand) => {
          this.state = st;
          cb.onFrame?.(f, st, hand);
        },
      },
      !this.demo,
    );
  }

  async start() {
    if (!this.demo) await emitTo('overlay', 'brain:pause');
    await this.brain.start();
    const video = this.source.video;
    if (video) {
      video.className = 'feed';
      this.view.prepend(video);
    }
    const loop = () => {
      this.handView.draw(this.brain.lastLandmarks, this.state ?? undefined);
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.brain.dispose();
    if (active === this) active = null;
    if (!this.demo) void emitTo('overlay', 'brain:resume');
  }
}

export function stopPractice() {
  active?.stop();
}
