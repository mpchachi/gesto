import { describe, expect, it } from 'vitest';
import { classifyPose, computeFeatures } from '../src/engine/features';
import { POSES, projectHand } from '../src/engine/synth';

const place = (name: keyof typeof POSES, extra: object = {}) =>
  projectHand({ ...POSES[name], curl: [...POSES[name].curl] as any, x: 0.5, y: 0.5, size: 0.16, ...extra });

describe('static pose classification', () => {
  const cases: [keyof typeof POSES, string][] = [
    ['open', 'open'],
    ['fist', 'fist'],
    ['point', 'point'],
    ['two', 'two'],
    ['thumbsUp', 'thumbsUp'],
  ];
  for (const [pose, expected] of cases) {
    it(`${pose} → ${expected}`, () => {
      for (const roll of [-15, 0, 15]) {
        for (const yaw of [-15, 0, 15]) {
          const P = POSES[pose];
          const f = computeFeatures(place(pose, { roll: P.roll + roll, yaw: P.yaw + yaw }));
          expect(classifyPose(f), `roll ${roll} yaw ${yaw} ${JSON.stringify(f)}`).toBe(expected);
        }
      }
    });
  }

  it('pinch shapes put thumb and index tips together, middle finger away', () => {
    for (const name of ['pinchOk', 'pinchClosed'] as const) {
      const f = computeFeatures(place(name));
      expect(f.pinchDist).toBeLessThan(0.2);
      expect(f.thumbMiddle).toBeGreaterThan(f.pinchDist + 0.22);
      expect(f.indexReach).toBeGreaterThan(1.12);
    }
  });

  it('a fist is never a pinch', () => {
    const f = computeFeatures(place('fist'));
    const pinchLike = f.pinchDist < 0.32 && f.thumbMiddle > f.pinchDist + 0.22 && f.indexReach > 1.12;
    expect(pinchLike).toBe(false);
  });
});
