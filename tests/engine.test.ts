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
      `max=${Math.max(0, ...m.latencies).toFixed(0)}ms cpu=${(m.msPerFrame * 1000).toFixed(1)}Âµs/frame`,
  );
  for (const [k, v] of Object.entries(m.byType))
    console.log(`  ${k.padEnd(18)} n=${v.length} p50=${percentile(v, 50).toFixed(0)}ms p95=${percentile(v, 95).toFixed(0)}ms`);
  if (m.details.length) console.log(m.details.slice(0, 25).join('\n'));
};

describe('gesture engine â€” scripted single gestures', () => {
  it('pinch â†’ start and end, once', () => {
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
    ['palm', 'up'],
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
      enabled: { pinch: false, thumbsUp: false, swipeTab: false, swipeSpace: false },
    });
    const acts = P.render().flatMap((f) => e.push(f)).filter((x) => x.type !== 'hand');
    expect(acts).toEqual([]);
  });
});

describe('gesture engine â€” 2-minute recordings', () => {
  it('ordinary hand movement (no gestures): almost no false triggers', () => {
    const runs = SEEDS.map((s) => {
      const P = makeSession(s, 120_000, false);
      return evaluate(P.render(30, { seed: s }), P.labels);
    });
    const m = merge(runs);
    report('negatives 12Ã—2min', m);
    const minutes = (12 * 120_000) / 60_000;
    // at most one accidental trigger every ~8 minutes of ordinary movement
    expect(m.falsePositives / minutes).toBeLessThan(0.125);
  });

  it('mixed sessions: FP rate < 5%, recall > 90%, latency p95 < 150 ms', () => {
    const runs = SEEDS.map((s) => {
      const P = makeSession(s + 5, 120_000, true);
      return evaluate(P.render(30, { seed: s + 5 }), P.labels);
    });
    const m = merge(runs);
    report('mixed 12Ã—2min', m);
    expect(m.falsePositives / m.events).toBeLessThan(0.05);
    expect(m.truePositives / m.labels).toBeGreaterThan(0.9);
    expect(percentile(m.latencies, 95)).toBeLessThan(150);
    for (const v of Object.values(m.byType)) expect(percentile(v, 95)).toBeLessThan(150);
  });

  it('holds up with a noisier tracker and 24 fps', () => {
    const runs = SEEDS.slice(0, 6).map((s) => {
      const P = makeSession(s + 99, 120_000, true);
      return evaluate(P.render(24, { seed: s, noise: 0.006, dropout: 0.04 }), P.labels);
    });
    const m = merge(runs);
    report('noisy 6Ã—2min @24fps', m);
    expect(m.falsePositives / m.events).toBeLessThan(0.05);
    expect(m.truePositives / m.labels).toBeGreaterThan(0.85);
    expect(percentile(m.latencies, 95)).toBeLessThan(150);
  });

  it('engine cost is negligible (< 0.2 ms per frame)', () => {
    const P = makeSession(42, 60_000, true);
    const m = evaluate(P.render(), P.labels);
    expect(m.msPerFrame).toBeLessThan(0.2);
  });
});
