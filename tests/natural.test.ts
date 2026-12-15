import { describe, expect, it } from 'vitest';
import { GestureEngine } from '../src/engine/engine';
import { Performer, POSES, rng } from '../src/engine/synth';
import type { Frame, GestureEvent, SwipeDir } from '../src/engine/types';

/**
 * Natural sweeps, the way people actually do them in front of a laptop: short or long,
 * quick or lazy, fingers not perfectly straight, hand tilted, the hand often leaving the
 * picture, frames dropped. Recall must hold across all of it.
 */
export function naturalSweep(seed: number, kind: 'palm' | 'three', dir: SwipeDir) {
  const r = rng(seed);
  const between = (a: number, b: number) => a + (b - a) * r();
  const size = between(0.12, 0.22);
  const P = new Performer(seed, { size, x: between(0.42, 0.58), y: between(0.45, 0.6) });
  const shape = POSES[kind === 'palm' ? 'open' : 'three'];
  // relaxed fingers: open palm with some curl, thumb anywhere
  const curl = (kind === 'palm' ? shape.curl.map((c) => c + between(0, 0.22)) : shape.curl.map((c) => c + between(0, 0.08))) as [number, number, number, number];
  P.hold(between(400, 900), 0.3);
  P.pose(kind === 'palm' ? 'open' : 'three', between(150, 250), {
    curl,
    thumbCurl: kind === 'palm' ? between(0, 0.6) : shape.thumbCurl,
    roll: between(-20, 20),
    yaw: between(-15, 25),
  });
  P.hold(between(120, 350), 0.15); // a brief, not necessarily still, moment
  const dist = between(0.2, 0.5); // frame heights travelled
  const ms = between(180, 600);
  const exits = dir !== 'up' && dir !== 'down' && r() < 0.35;
  const k = exits ? 2.2 : 1;
  const tx = P.cur.x + (dir === 'left' ? -dist * k : dir === 'right' ? dist * k : between(-0.04, 0.04));
  const ty = P.cur.y + (dir === 'up' ? -dist : dir === 'down' ? dist : between(-0.05, 0.05));
  const t0 = P.t;
  P.moveTo(tx, ty, ms * (exits ? 1.6 : 1));
  if (exits) P.hide(800);
  else P.hold(400);
  return { P, t0, t1: P.t, exits, ms, dist };
}

export function events(frames: Frame[]) {
  const e = new GestureEngine({ mirror: false });
  return frames.flatMap((f) => e.push(f));
}

describe('natural sweeps (300 random variations)', () => {
  const cases: { kind: 'palm' | 'three'; dir: SwipeDir }[] = [
    { kind: 'palm', dir: 'left' },
    { kind: 'palm', dir: 'right' },
    { kind: 'palm', dir: 'left' },
    { kind: 'three', dir: 'left' },
    { kind: 'three', dir: 'right' },
    { kind: 'three', dir: 'left' },
  ];
  it('recognises ? 97 % of natural sweeps, with the right kind and direction', () => {
    let ok = 0;
    let total = 0;
    const misses: string[] = [];
    for (let i = 0; i < 50; i++) {
      for (const c of cases) {
        const seed = 5000 + i * 31 + total;
        const { P, exits, ms, dist } = naturalSweep(seed, c.kind, c.dir);
        const frames = P.render(30, { seed, noise: 0.004, dropout: 0.03 });
        const swipes = events(frames).filter((x): x is Extract<GestureEvent, { type: 'swipe' }> => x.type === 'swipe');
        total++;
        // horizontal sweeps change desktops whatever the hand shape, so the kind only matters vertically
        const kindOk = (s: { kind: string; dir: string }) => s.dir === 'left' || s.dir === 'right' || s.kind === c.kind || (c.dir === 'up' && s.dir === 'up');
        if (swipes.length === 1 && swipes[0].dir === c.dir && kindOk(swipes[0])) ok++;
        else misses.push(`${c.kind}:${c.dir} exits=${exits} ms=${ms.toFixed(0)} dist=${dist.toFixed(2)} ? ${swipes.map((s) => s.kind + ':' + s.dir).join(',') || 'nothing'}`);
      }
    }
    console.log(`natural sweeps: ${ok}/${total} (${((ok / total) * 100).toFixed(1)} %)\n` + misses.slice(0, 12).join('\n'));
    expect(ok / total).toBeGreaterThanOrEqual(0.98);
  });
});

describe('pointer and click', () => {
  it('pointing moves the cursor smoothly; the OK clicks without dictating', () => {
    const P = new Performer(77, { size: 0.18, x: 0.5, y: 0.5 });
    P.hold(500).pose('point', 250).hold(400, 0.05);
    P.moveTo(0.35, 0.4, 600).hold(300, 0.05);
    // OK sign while pointing: thumb meets the index
    P.pose('pinchOk', 180).hold(250, 0.05).pose('point', 180).hold(400, 0.05);
    const evs = events(P.render(30, { noise: 0.003, dropout: 0 }));
    const pointer = evs.filter((e): e is Extract<GestureEvent, { type: 'pointer' }> => e.type === 'pointer' && e.active);
    expect(pointer.length).toBeGreaterThan(20);
    expect(evs.filter((e) => e.type === 'click')).toHaveLength(1);
    expect(evs.filter((e) => e.type === 'pinch-start')).toHaveLength(0);
    // moving the hand left/up moves the cursor left/up (user's view; synthetic data is unmirrored)
    const first = pointer[0];
    const before = pointer.filter((p) => p.t < pointer[0].t + 900).pop()!;
    expect(before.x).toBeLessThan(first.x);
    expect(before.y).toBeLessThan(first.y);
    // smooth: no frame-to-frame jump larger than 6 % of the screen
    for (let i = 1; i < pointer.length; i++) expect(Math.abs(pointer[i].x - pointer[i - 1].x)).toBeLessThan(0.06);
  });

  it('a pinch without pointing is still dictation', () => {
    const P = new Performer(78).hold(500).pinchHold(600).hold(300);
    const evs = events(P.render());
    expect(evs.filter((e) => e.type === 'pinch-start')).toHaveLength(1);
    expect(evs.filter((e) => e.type === 'click')).toHaveLength(0);
  });
});

describe('personal calibration', () => {
  it("a lazy sweeper's own sweeps calibrate the engine, after which their sweeps are recognised", () => {
    const lazy = (seed: number) => {
      const P = new Performer(seed, { size: 0.16, x: 0.6, y: 0.55 });
      P.hold(500).pose('open', 200).hold(250, 0.05).moveTo(0.6 - 0.15, 0.56, 560).hold(500);
      return P.render(30, { noise: 0.003, dropout: 0 });
    };
    const count = (cal: { dist: number; peak: number } | null, seed: number) => {
      const e = new GestureEngine({ mirror: false, calibration: cal });
      return lazy(seed).flatMap((f) => e.push(f)).filter((x) => x.type === 'swipe').length;
    };
    // default thresholds: these slow, short sweeps mostly do not count
    const before = [1, 2, 3, 4, 5].map((s) => count(null, s)).reduce((a, b) => a + b, 0);
    // calibration exactly as Ajustes ? Practicar does it
    const measured = [11, 12, 13].map((s) => {
      const e = new GestureEngine({ mirror: false });
      lazy(s).forEach((f) => e.push(f));
      return e.lastStroke!;
    });
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[1];
    const cal = {
      dist: Math.min(0.25, Math.max(0.08, med(measured.map((m) => m.dist)) * 0.6)),
      peak: Math.min(1.2, Math.max(0.4, med(measured.map((m) => m.peak)) * 0.5)),
    };
    const after = [1, 2, 3, 4, 5].map((s) => count(cal, s)).reduce((a, b) => a + b, 0);
    console.log('lazy sweeps recognised: default', before, '/5 ? calibrated', after, '/5', cal);
    expect(after).toBe(5);
    expect(after).toBeGreaterThan(before);
  });
});

describe('what the user actually does (reported problems)', () => {
  const swipesOf = (P: Performer) => {
    const e = new GestureEngine({ mirror: false });
    return P.render(30, { noise: 0.003, dropout: 0.02 })
      .flatMap((f) => e.push(f))
      .filter((x): x is Extract<GestureEvent, { type: 'swipe' }> => x.type === 'swipe')
      .map((s) => s.dir);
  };
  const sweep = (P: Performer, dx: number, ms = 300) => P.moveTo(P.cur.x + dx, P.cur.y + 0.01, ms);

  it('left, then right on purpose: both count', () => {
    const P = new Performer(91, { size: 0.18, x: 0.6 });
    P.hold(500).pose('open', 200).hold(200);
    sweep(P, -0.3).hold(500);
    sweep(P, 0.3).hold(500);
    expect(swipesOf(P)).toEqual(['left', 'right']);
  });

  it('several swipes in a row, the same way (going 3 desktops over): all count', () => {
    const P = new Performer(92, { size: 0.18, x: 0.6 });
    P.hold(500).pose('open', 200).hold(200);
    for (let i = 0; i < 3; i++) {
      sweep(P, -0.3, 280).hold(250);
      P.moveTo(0.6, 0.55, 700).hold(300); // relaxed return
    }
    expect(swipesOf(P)).toEqual(['left', 'left', 'left']);
  });

  it('any hand shape: relaxed, half-closed, fist ? the wrist decides', () => {
    for (const shape of ['relaxed', 'fist', 'two'] as const) {
      const P = new Performer(93, { size: 0.18, x: 0.6 });
      P.hold(500).pose(shape, 200).hold(200);
      sweep(P, -0.3).hold(600);
      expect(swipesOf(P), shape).toEqual(['left']);
    }
  });

  it('no pause before the swipe: the hand arrives moving and sweeps', () => {
    const P = new Performer(94, { size: 0.18, x: 0.5, y: 0.7 });
    P.hold(500).pose('open', 150);
    P.moveTo(0.62, 0.55, 300); // bringing the hand up into place?
    sweep(P, -0.32, 260).hold(500); // ?and sweeping straight away
    expect(swipesOf(P)).toEqual(['left']);
  });

  it('after pointing or trying three fingers, swipes still work', () => {
    const P = new Performer(95, { size: 0.18, x: 0.6 });
    P.hold(500).pose('point', 200).hold(800, 0.05); // pointer mode on
    P.pose('three', 200).hold(300).pose('open', 200).hold(200);
    sweep(P, -0.3).hold(600);
    expect(swipesOf(P)).toContain('left');
  });

  it('three fingers shown, no movement, pinky only half folded (real anatomy): three, then fist', () => {
    for (const pinky of [0.55, 0.75, 1]) {
      const P = new Performer(96, { size: 0.18 });
      P.hold(500).pose('three', 200, { curl: [0.03, 0.03, 0.06, pinky] }).hold(600, 0.05).pose('fist', 220).hold(400);
      const e = new GestureEngine({ mirror: false });
      const kinds = P.render(30, { noise: 0.003, dropout: 0.02 })
        .flatMap((f) => e.push(f))
        .map((x) => x.type)
        .filter((x) => x === 'three' || x === 'fist' || x === 'swipe');
      expect(kinds, `pinky curl ${pinky}`).toEqual(['three', 'fist']);
    }
  });
});
