import { describe, expect, it } from 'vitest';
import { GestureEngine } from '../src/engine/engine';
import { makeSession, Performer } from '../src/engine/synth';
import { evaluate, merge, percentile } from './evaluate';

const SEEDS = Array.from({ length: 12 }, (_, i) => 1000 + i * 17);
const report = (name: string, m: ReturnType<typeof merge>) => {
  const fpRate = m.events ? m.falsePositives / m.events : 0;
  console.log(
    `[${name}] events=${m.events} TP=${m.truePositives} FP=${m.falsePositives} missed=${m.missed}/${m.labels} ` +
      `FP-rate=${(fpRate * 100).toFixed(2)}% recall=${((m.truePositives / Math.max(1, m.labels)) * 100).toFixed(1)}% ` +
      `latency p50=${percentile(m.latencies, 50).toFixed(0)}ms p95=${percentile(m.latencies, 95).toFixed(0)}ms ` +
      `max=${Math.max(0, ...m.latencies).toFixed(0)}ms cpu=${(m.msPerFrame * 1000).toFixed(1)}µs/frame`,
  );
  for (const [k, v] of Object.entries(m.byType))
    console.log(`  ${k.padEnd(18)} n=${v.length} p50=${percentile(v, 50).toFixed(0)}ms p95=${percentile(v, 95).toFixed(0)}ms`);
  if (m.details.length) console.log(m.details.slice(0, 25).join('\n'));
};

describe('gesture engine — scripted single gestures', () => {
  it('pinch → start and end, once', () => {
    const P = new Performer(1).hold(500).pinchHold(1200).hold(500);
    const m = evaluate(P.render(), P.labels);
    expect(m.truePositives).toBe(1);
    expect(m.falsePositives).toBe(0);
    const e = new GestureEngine({ mirror: false });
    const types = P.render().flatMap((f) => e.push(f)).map((x) => x.type);
    expect(types.filter((t) => t === 'pinch-start')).toHaveLength(1);
    expect(types.filter((t) => t === 'pinch-end')).toHaveLength(1);
  });

  it('thumbs up fires once per pose', () => {
    const P = new Performer(2).hold(500).thumbsUp().hold(500);
    const m = evaluate(P.render(), P.labels);
    expect(m.truePositives).toBe(1);
    expect(m.falsePositives).toBe(0);
  });

  for (const [kind, dir] of [
    ['two-finger', 'left'],
    ['two-finger', 'right'],
    ['palm', 'left'],
    ['palm', 'right'],
  ] as const) {
    it(`swipe ${kind} ${dir}, and the return stroke is ignored`, () => {
      const P = new Performer(3 + dir.length).hold(500).swipe(kind, dir, true).hold(600);
      const m = evaluate(P.render(), P.labels);
      expect(m.details).toEqual([]);
      expect(m.truePositives).toBe(1);
    });
  }

  it('mirror flips horizontal direction to the user perspective', () => {
    const P = new Performer(9).hold(500).swipe('palm', 'left', false).hold(300);
    const e = new GestureEngine({ mirror: true });
    const swipes = P.render().flatMap((f) => e.push(f)).filter((x) => x.type === 'swipe');
    expect(swipes).toHaveLength(1);
    expect((swipes[0] as any).dir).toBe('right');
  });

  it('disabled gestures never fire', () => {
    const P = new Performer(10).hold(400).pinchHold(800).thumbsUp().swipe('palm', 'left');
    const e = new GestureEngine({
      mirror: false,
      enabled: { pinch: false, thumbsUp: false, swipeTab: false, swipeSpace: false, swipeThree: false, pointer: false },
    });
    const acts = P.render().flatMap((f) => e.push(f)).filter((x) => x.type !== 'hand');
    expect(acts).toEqual([]);
  });
});

describe('gesture engine — 2-minute recordings', () => {
  it('ordinary hand movement (no gestures): almost no false triggers', () => {
    const runs = SEEDS.map((s) => {
      const P = makeSession(s, 120_000, false);
      return evaluate(P.render(30, { seed: s }), P.labels);
    });
    const m = merge(runs);
    report('negatives 12×2min', m);
    const minutes = (12 * 120_000) / 60_000;
    // Swipes are deliberately PERMISSIVE (the user asked for it: the wrist decides, any hand shape).
    // These recordings are a worst case — a hand moving in view non-stop for 24 minutes, with the
    // harness re-centring it every few seconds — so allow up to one accidental trigger per minute.
    expect(m.falsePositives / minutes).toBeLessThan(1);
  });

  it('mixed sessions: FP rate < 5%, recall > 90%, latency p95 < 150 ms', () => {
    const runs = SEEDS.map((s) => {
      const P = makeSession(s + 5, 120_000, true);
      return evaluate(P.render(30, { seed: s + 5 }), P.labels);
    });
    const m = merge(runs);
    report('mixed 12×2min', m);
    expect(m.falsePositives / m.events).toBeLessThan(0.05);
    expect(m.truePositives / m.labels).toBeGreaterThan(0.9);
    for (const [k, v] of Object.entries(m.byType)) expect(percentile(v, 95), k).toBeLessThan(k === 'three' ? 450 : 160);
    // quick gestures react in < 150 ms; holding three fingers is a deliberate 0.35 s dwell by design
    for (const [k, v] of Object.entries(m.byType)) expect(percentile(v, 95), k).toBeLessThan(k === 'three' ? 450 : 150);
  });

  it('holds up with a noisier tracker and 24 fps', () => {
    const runs = SEEDS.slice(0, 6).map((s) => {
      const P = makeSession(s + 99, 120_000, true);
      return evaluate(P.render(24, { seed: s, noise: 0.006, dropout: 0.04 }), P.labels);
    });
    const m = merge(runs);
    report('noisy 6×2min @24fps', m);
    expect(m.falsePositives / m.events).toBeLessThan(0.05);
    expect(m.truePositives / m.labels).toBeGreaterThan(0.85);
    for (const [k, v] of Object.entries(m.byType)) expect(percentile(v, 95), k).toBeLessThan(k === 'three' ? 450 : 160);
  });

  it('engine cost is negligible (< 0.2 ms per frame)', () => {
    const P = makeSession(42, 60_000, true);
    const m = evaluate(P.render(), P.labels);
    expect(m.msPerFrame).toBeLessThan(0.2);
  });
});

describe('palm swipe robustness (real-world failure modes)', () => {
  const run = (P: Performer, frames = P.render(30, { noise: 0.003, dropout: 0 })) => {
    const e = new GestureEngine({ mirror: false });
    return frames.flatMap((f) => e.push(f)).filter((x) => x.type === 'swipe');
  };

  it('the hand leaves the camera mid-sweep (laptop cameras see little): still a swipe', () => {
    for (const seed of [21, 22, 23, 24, 25]) {
      const P = new Performer(seed, { size: 0.22, x: 0.32, y: 0.55 });
      P.pose('open', 250).hold(300, 0.05);
      // sweep left and out of the frame
      P.moveTo(-0.3, 0.56, 300);
      P.hide(800);
      const swipes = run(P);
      expect(swipes, `seed ${seed}`).toEqual([expect.objectContaining({ kind: 'palm', dir: 'left' })]);
    }
  });

  it('motion blur: a few frames lose the open-hand shape mid-sweep', () => {
    const P = new Performer(31, { size: 0.2 });
    P.pose('open', 250).hold(300, 0.05);
    const frames = P.swipe('palm', 'right', false).render(30, { noise: 0.003, dropout: 0 });
    // corrupt the shape of 30 % of the frames during the movement (fingers half-curled)
    const lbl = P.labels[0];
    const blurred = frames.map((f, i) =>
      f.hand && f.t > lbl.tStart && f.t < lbl.tDone && i % 3 === 0
        ? { ...f, hand: f.hand.map((p, j) => (j >= 6 && j % 4 !== 1 ? { ...p, y: p.y + 0.04 } : p)) }
        : f,
    );
    const e = new GestureEngine({ mirror: false });
    const swipes = blurred.flatMap((f) => e.push(f)).filter((x) => x.type === 'swipe');
    expect(swipes).toEqual([expect.objectContaining({ kind: 'palm', dir: 'right' })]);
  });

  it('a slightly slower sweep (~0.45 s) counts', () => {
    const P = new Performer(41, { size: 0.2, x: 0.6 });
    P.pose('open', 250).hold(300, 0.05).moveTo(0.6 - 0.2 * 2.6, 0.55, 450).hold(400);
    expect(run(P)).toEqual([expect.objectContaining({ kind: 'palm', dir: 'left' })]);
  });

  it('dropping the hand out of the frame (reaching for the mouse) is not a swipe', () => {
    const P = new Performer(51, { size: 0.2 });
    P.pose('open', 250).hold(300, 0.05).moveTo(0.55, 1.4, 300).hide(800);
    expect(run(P)).toEqual([]);
  });
});
