import { HAND_CONNECTIONS, LM, type EngineState, type Pt } from '../engine/types';

export interface HandViewOptions {
  /** draw as seen in a mirror (selfie view) */
  mirror?: boolean;
  color?: string;
  /** fit the hand to the canvas instead of using camera coordinates */
  fit?: boolean;
  lineWidth?: number;
}

/**
 * Draws a hand skeleton onto a canvas. Device-pixel aware, styled to look like part of the UI
 * (rounded bones, soft fingertips, a glowing "spark" that grows as the pinch closes).
 */
export class HandView {
  private ctx: CanvasRenderingContext2D;
  private fade = 0;
  private last: Pt[] | null = null;

  constructor(
    public canvas: HTMLCanvasElement,
    private opts: HandViewOptions = {},
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  setOptions(o: Partial<HandViewOptions>) {
    this.opts = { ...this.opts, ...o };
  }

  private resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return { w, h, dpr };
  }

  draw(hand: Pt[] | null, state?: Partial<EngineState>) {
    const { w, h, dpr } = this.resize();
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    if (hand) {
      this.last = hand;
      this.fade = Math.min(1, this.fade + 0.25);
    } else {
      this.fade = Math.max(0, this.fade - 0.08);
    }
    const pts = this.last;
    if (!pts || this.fade <= 0) return;

    const color = this.opts.color ?? getComputedStyle(this.canvas).color ?? '#fff';
    let map: (p: Pt) => [number, number];
    if (this.opts.fit) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of pts) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      }
      const span = Math.max(maxX - minX, maxY - minY) || 1;
      const k = (Math.min(w, h) * 0.82) / span;
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      map = (p) => [w / 2 + (this.opts.mirror ? -1 : 1) * (p.x - cx) * k, h / 2 + (p.y - cy) * k];
    } else {
      map = (p) => [(this.opts.mirror ? 1 - p.x : p.x) * w, p.y * h];
    }
    const lw = (this.opts.lineWidth ?? 3) * dpr;
    ctx.save();
    ctx.globalAlpha = this.fade;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.globalCompositeOperation = 'source-over';
    // bones
    ctx.lineWidth = lw;
    ctx.globalAlpha = this.fade * 0.55;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const [x1, y1] = map(pts[a]);
      const [x2, y2] = map(pts[b]);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    // joints
    ctx.globalAlpha = this.fade;
    ctx.fillStyle = color;
    for (let i = 0; i < 21; i++) {
      const [x, y] = map(pts[i]);
      const tip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.beginPath();
      ctx.arc(x, y, (tip ? 1.5 : 1) * lw * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
    // pinch spark between thumb and index tips
    const s = state?.pinchStrength ?? 0;
    if (s > 0.25) {
      const [tx, ty] = map(pts[LM.THUMB_TIP]);
      const [ix, iy] = map(pts[LM.INDEX_TIP]);
      const mx = (tx + ix) / 2;
      const my = (ty + iy) / 2;
      const r = lw * (1.2 + 3.2 * s) * (state?.pinching ? 1.25 : 1);
      const g = ctx.createRadialGradient(mx, my, 0, mx, my, r * 2.4);
      g.addColorStop(0, `rgba(255, 200, 140, ${0.95 * s})`);
      g.addColorStop(0.4, `rgba(255, 122, 69, ${0.55 * s})`);
      g.addColorStop(1, 'rgba(255, 61, 110, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(mx, my, r * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
