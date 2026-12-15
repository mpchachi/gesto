/**
 * Real photos → real MediaPipe landmarks (tests/fixtures/mediapipe-real-hands.json).
 * Guards the classifier against the gap between the synthetic hand model and real hands.
 */
import { describe, expect, it } from 'vitest';
import { GestureEngine } from '../src/engine/engine';
import { classifyPose, computeFeatures } from '../src/engine/features';
import type { Frame, Pt } from '../src/engine/types';
import open from './fixtures/mediapipe-real-open-hands.json';
import real from './fixtures/mediapipe-real-hands.json';

type Sample = { w: number; h: number; hand: Pt[] };
const samples = real as unknown as Record<string, Sample>;

const square = (s: Sample) => s.hand.map((p) => ({ x: p.x * (s.w / s.h), y: p.y, z: p.z }));

describe('classifier on real MediaPipe landmarks', () => {
  const expected: Record<string, string> = {
    thumb_up: 'thumbsUp',
    victory: 'two',
    pointing_up: 'point',
    pointing_up_rotated: 'point',
    fist: 'fist',
  };
  for (const [name, pose] of Object.entries(expected)) {
    it(`${name} → ${pose}`, () => {
      const f = computeFeatures(square(samples[name]));
      expect(classifyPose(f), JSON.stringify({ ext: f.ext, thumb: f.thumb, ang: f.thumbUpAngle, above: f.thumbAbove })).toBe(pose);
    });
  }

  it('real open hands (any orientation) → open', () => {
    const o = open as unknown as { w: number; h: number; hands: Pt[][] };
    for (const hand of o.hands) {
      const f = computeFeatures(square({ w: o.w, h: o.h, hand }));
      expect(classifyPose(f)).toBe('open');
    }
  });

  it('a real open hand swept sideways is a palm swipe', () => {
    const o = open as unknown as { w: number; h: number; hands: Pt[][] };
    const hand = o.hands[0];
    const engine = new GestureEngine({ mirror: false });
    const frames: Frame[] = [];
    // in view for 500 ms, then a fast 250 ms sweep to the left
    for (let i = 0; i <= 32; i++) {
      const t = i * 33;
      const dx = t < 500 ? 0 : -Math.min(1, (t - 500) / 250) * 0.35;
      frames.push({ t, hand: hand.map((p) => ({ ...p, x: p.x + dx })), aspect: o.w / o.h });
    }
    const swipes = frames.flatMap((f) => engine.push(f)).filter((e) => e.type === 'swipe');
    expect(swipes).toEqual([expect.objectContaining({ kind: 'palm', dir: 'left' })]);
  });

  it('a real fist is never read as a pinch', () => {
    const f = computeFeatures(square(samples.fist));
    expect(f.pinchDist < 0.32 && f.thumbMiddle > f.pinchDist + 0.22 && f.indexReach > 1.12).toBe(false);
  });

  it('holding the real thumbs-up pose fires exactly one thumbs-up (with camera aspect handling)', () => {
    const s = samples.thumb_up;
    const engine = new GestureEngine({ mirror: true });
    const frames: Frame[] = Array.from({ length: 30 }, (_, i) => ({
      t: i * 33,
      // tiny tracker jitter
      hand: s.hand.map((p) => ({ x: p.x + Math.sin(i * 7.1) * 0.002, y: p.y + Math.cos(i * 3.3) * 0.002, z: p.z })),
      aspect: s.w / s.h,
    }));
    const events = frames.flatMap((f) => engine.push(f)).filter((e) => e.type !== 'hand');
    expect(events.map((e) => e.type)).toEqual(['thumbs-up']);
  });

  it('none of the real static poses triggers a dictation or a swipe', () => {
    for (const s of Object.values(samples).filter((v) => typeof v === 'object' && 'hand' in v)) {
      const engine = new GestureEngine({ mirror: true });
      const evs = Array.from({ length: 30 }, (_, i) => ({ t: i * 33, hand: s.hand, aspect: s.w / s.h })).flatMap((f) => engine.push(f));
      expect(evs.filter((e) => e.type === 'pinch-start' || e.type === 'swipe')).toEqual([]);
    }
  });

  it('a 16:9 camera does not break the classifier (same hand, stretched coordinates)', () => {
    // Simulate the same victory photo captured by a 16:9 camera: x is squeezed by MediaPipe's normalization.
    const s = samples.victory;
    const aspect = 16 / 9;
    const squeezed = square(s).map((p) => ({ ...p, x: p.x / aspect }));
    const engine = new GestureEngine({ mirror: false });
    engine.push({ t: 0, hand: squeezed, aspect });
    expect(engine.state.pose).toBe('two');
  });
});

describe('pointer on a real hand', () => {
  it('a real pointing hand activates the pointer and moves the cursor with the fingertip', () => {
    const s = samples.pointing_up;
    const engine = new GestureEngine({ mirror: true });
    const evs = Array.from({ length: 30 }, (_, i) => ({
      t: i * 33,
      // the hand drifts to the right over one second
      hand: s.hand.map((p) => ({ ...p, x: p.x + i * 0.004 })),
      aspect: s.w / s.h,
    })).flatMap((f) => engine.push(f));
    const ptr = evs.filter((e): e is Extract<typeof e, { type: 'pointer' }> => e.type === 'pointer' && e.active);
    expect(ptr.length).toBeGreaterThan(15);
    // image x grows ? mirrored user view moves left
    expect(ptr[ptr.length - 1].x).toBeLessThan(ptr[0].x);
    expect(evs.some((e) => e.type === 'click' || e.type === 'pinch-start' || e.type === 'swipe')).toBe(false);
  });
});
