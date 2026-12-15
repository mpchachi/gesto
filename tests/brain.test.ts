import { beforeEach, describe, expect, it } from 'vitest';

// Minimal browser globals for the settings store and the bridge's mock mode.
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as any).window ??= globalThis;
(globalThis as any).window.addEventListener ??= () => {};

const { Brain } = await import('../src/brain/brain');
const { settings } = await import('../src/shared/settings');
const { Performer } = await import('../src/engine/synth');
type ActionFeedback = import('../src/brain/brain').ActionFeedback;

/** Feeds a scripted performance through a live Brain and collects the actions it performs. */
async function run(script: (p: InstanceType<typeof Performer>) => void) {
  const P = new Performer(5, { size: 0.2 });
  script(P);
  const frames = P.render(30, { noise: 0.0015, dropout: 0 });
  const actions: ActionFeedback[] = [];
  const source = { start: async () => {}, stop: () => {}, running: true, onFrame: null as any, stats: () => ({}) as any, video: null };
  const brain = new Brain(source as any, 'live', { onAction: (a) => actions.push(a) }, false);
  await new Promise((r) => setTimeout(r, 60)); // frontmost app lookup (mock: Safari)
  for (const f of frames) source.onFrame(f);
  await new Promise((r) => setTimeout(r, 120)); // mock helper replies
  brain.dispose();
  return actions.map((a) => a.kind);
}

describe('Brain: gestures → actions on the Mac', () => {
  beforeEach(() => settings.reset());

  it('thumbs up sends (Return)', async () => {
    expect(await run((p) => p.hold(400).thumbsUp().hold(300))).toEqual(['send']);
  });

  it('two-finger tab swipe is off by default', async () => {
    expect(await run((p) => p.hold(400).swipe('two-finger', 'left').hold(300))).toEqual([]);
  });

  it('natural direction: hand left → next Space (and next tab when enabled), palm up → Mission Control', async () => {
    settings.update({ enabled: { ...settings.get().enabled, swipeTab: true } });
    expect(await run((p) => p.hold(400).swipe('two-finger', 'left').hold(300))).toEqual(['tab-next']);
    expect(await run((p) => p.hold(400).swipe('palm', 'left').hold(300))).toEqual(['space-next']);
  });

  it('three fingers open Mission Control; a fist goes back to where you were', async () => {
    expect(await run((p) => p.hold(400).threeShow().hold(300))).toEqual(['mission-control', 'mission-exit']);
  });

  it('a fist on its own does nothing', async () => {
    expect(await run((p) => p.hold(400).pose('fist', 250).hold(800).pose('relaxed', 250).hold(300))).toEqual([]);
  });

  it('classic direction flips horizontal swipes', async () => {
    settings.update({ naturalSwipe: false, enabled: { ...settings.get().enabled, swipeTab: true } });
    expect(await run((p) => p.hold(400).swipe('two-finger', 'left').hold(300))).toEqual(['tab-prev']);
  });

  it('hold mode: pinch starts dictation, release inserts it', async () => {
    const kinds = await run((p) => p.hold(400).pinchHold(900).hold(300));
    expect(kinds).toEqual(['dictation-start', 'dictation-end']);
  });

  it('toggle mode: first pinch starts, second pinch ends', async () => {
    settings.update({ dictationMode: 'toggle' });
    const kinds = await run((p) => p.hold(400).pinchHold(300).hold(600).pinchHold(300).hold(300));
    expect(kinds).toEqual(['dictation-start', 'dictation-end']);
  });

  it('excluded apps: nothing happens while they are in front', async () => {
    settings.update({ excludedApps: [{ bundleId: 'com.apple.Safari', name: 'Safari' }] });
    expect(await run((p) => p.hold(400).thumbsUp().swipe('palm', 'left').pinchHold(600).hold(300))).toEqual([]);
  });

  it('disabled gesture does nothing', async () => {
    settings.update({ enabled: { ...settings.get().enabled, thumbsUp: false } });
    expect(await run((p) => p.hold(400).thumbsUp().hold(300))).toEqual([]);
  });
});
