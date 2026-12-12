/**
 * One Euro filter (Casiez et al. 2012): low lag when moving fast, smooth when still.
 * Used per landmark coordinate to remove tracker jitter before classification.
 */
class LowPass {
  private y: number | null = null;
  filter(x: number, alpha: number): number {
    this.y = this.y === null ? x : alpha * x + (1 - alpha) * this.y;
    return this.y;
  }
  last(): number | null {
    return this.y;
  }
  reset() {
    this.y = null;
  }
}

const alphaFor = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuro {
  private x = new LowPass();
  private dx = new LowPass();
  private lastT: number | null = null;

  constructor(
    private minCutoff = 1.4,
    private beta = 0.6,
    private dCutoff = 1.0,
  ) {}

  filter(value: number, tMs: number): number {
    if (this.lastT === null) {
      this.lastT = tMs;
      this.dx.filter(0, 1);
      return this.x.filter(value, 1);
    }
    const dt = Math.max(1e-3, (tMs - this.lastT) / 1000);
    this.lastT = tMs;
    const prev = this.x.last() ?? value;
    const d = (value - prev) / dt;
    const edx = this.dx.filter(d, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.x.filter(value, alphaFor(cutoff, dt));
  }

  reset() {
    this.x.reset();
    this.dx.reset();
    this.lastT = null;
  }
}

/**
 * Filters a full 21-point hand with ONE shared adaptive cutoff, driven by the speed of the
 * palm. Filtering every coordinate with its own cutoff makes each point lag differently
 * while the hand moves, which distorts the hand shape exactly during swipes.
 */
export class HandFilter {
  private prev: { x: number; y: number; z: number }[] | null = null;
  private lastT: number | null = null;
  private speed = new LowPass();
  private lastCenter: { x: number; y: number } | null = null;

  constructor(
    private minCutoff = 3.0,
    private beta = 0.8,
    private dCutoff = 1.0,
  ) {}

  apply(hand: { x: number; y: number; z: number }[], t: number) {
    if (!this.prev || this.lastT === null) {
      this.prev = hand.map((p) => ({ ...p }));
      this.lastT = t;
      this.lastCenter = {
        x: (hand[0].x + hand[5].x + hand[9].x + hand[13].x + hand[17].x) / 5,
        y: (hand[0].y + hand[5].y + hand[9].y + hand[13].y + hand[17].y) / 5,
      };
      this.speed.filter(0, 1);
      return this.prev.map((p) => ({ ...p }));
    }
    const dt = Math.max(1e-3, (t - this.lastT) / 1000);
    this.lastT = t;
    // palm speed in image units / s (wrist + knuckles are the most stable points)
    let cx = 0;
    let cy = 0;
    for (const i of [0, 5, 9, 13, 17]) {
      cx += hand[i].x / 5;
      cy += hand[i].y / 5;
    }
    const v = Math.hypot(cx - this.lastCenter!.x, cy - this.lastCenter!.y) / dt;
    this.lastCenter = { x: cx, y: cy };
    const sv = this.speed.filter(v, alphaFor(this.dCutoff, dt));
    const a = alphaFor(this.minCutoff + this.beta * sv * 10, dt);
    this.prev = hand.map((p, i) => ({
      x: a * p.x + (1 - a) * this.prev![i].x,
      y: a * p.y + (1 - a) * this.prev![i].y,
      z: a * p.z + (1 - a) * this.prev![i].z,
    }));
    return this.prev.map((p) => ({ ...p }));
  }

  reset() {
    this.prev = null;
    this.lastT = null;
    this.lastCenter = null;
    this.speed.reset();
  }
}