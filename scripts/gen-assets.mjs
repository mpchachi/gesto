// Generates every raster asset from code, so the brand stays consistent and reproducible:
//   src-tauri/icons/app-icon.png   (1024, input for `tauri icon`)
//   src-tauri/icons/tray/*.png     (menu bar template icons)
//   src-tauri/dmg/background.png   (drag-to-Applications window)
//   landing/public/og.png          (social card)
//   public/brand/mark.png
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const save = (path, canvas) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, canvas.toBuffer('image/png'));
  console.log('wrote', path);
};

const CORAL = '#FF7A45';
const PINK = '#FF3D6E';

/** Continuous-corner "squircle" path (superellipse approximation used by macOS icons). */
function squircle(ctx, x, y, w, h, r) {
  const k = 0.55; // bezier handle
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.bezierCurveTo(x + w - r * (1 - k) * 0.3, y, x + w, y + r * (1 - k) * 0.3, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.bezierCurveTo(x + w, y + h - r * (1 - k) * 0.3, x + w - r * (1 - k) * 0.3, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.bezierCurveTo(x + r * (1 - k) * 0.3, y + h, x, y + h - r * (1 - k) * 0.3, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.bezierCurveTo(x, y + r * (1 - k) * 0.3, x + r * (1 - k) * 0.3, y, x + r, y);
  ctx.closePath();
}

/**
 * The Gesto mark: index finger and thumb converging into a pinch, with the "spark" between.
 * Drawn in a 100×100 box.
 */
function mark(ctx, { stroke = 13, color = '#fff', spark = true, sparkColor = color, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = stroke;
  // index finger, from upper-left sweeping down to the pinch point
  ctx.beginPath();
  ctx.moveTo(24, 18);
  ctx.bezierCurveTo(40, 22, 58, 34, 62, 50);
  ctx.stroke();
  // thumb, from lower-left rising to meet it
  ctx.beginPath();
  ctx.moveTo(20, 84);
  ctx.bezierCurveTo(34, 82, 52, 74, 58, 64);
  ctx.stroke();
  if (spark) {
    ctx.fillStyle = sparkColor;
    ctx.beginPath();
    ctx.arc(78, 57, stroke * 0.62, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ───────────────────────────── app icon ─────────────────────────────
{
  const S = 1024;
  const c = createCanvas(S, S);
  const ctx = c.getContext('2d');
  const inset = 100;
  const size = S - inset * 2;
  // soft drop shadow like Big Sur icons
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 12;
  squircle(ctx, inset, inset, size, size, 186);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();

  ctx.save();
  squircle(ctx, inset, inset, size, size, 186);
  ctx.clip();
  const g = ctx.createLinearGradient(inset, inset, inset + size, inset + size);
  g.addColorStop(0, '#FF9A52');
  g.addColorStop(0.5, CORAL);
  g.addColorStop(1, PINK);
  ctx.fillStyle = g;
  ctx.fillRect(inset, inset, size, size);
  // top highlight
  const hl = ctx.createRadialGradient(S * 0.35, inset, 0, S * 0.35, inset, size * 0.9);
  hl.addColorStop(0, 'rgba(255,255,255,0.35)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(inset, inset, size, size);
  // bottom depth
  const dp = ctx.createLinearGradient(0, inset + size * 0.55, 0, inset + size);
  dp.addColorStop(0, 'rgba(120,0,40,0)');
  dp.addColorStop(1, 'rgba(120,0,40,0.22)');
  ctx.fillStyle = dp;
  ctx.fillRect(inset, inset, size, size);

  // mark with a soft glow
  ctx.translate(inset + size * 0.16, inset + size * 0.14);
  ctx.scale((size * 0.7) / 100, (size * 0.7) / 100);
  ctx.shadowColor = 'rgba(255,255,255,0.55)';
  ctx.shadowBlur = 40;
  mark(ctx, { stroke: 12.5, color: '#fff', sparkColor: '#FFF3C4' });
  ctx.restore();
  save('src-tauri/icons/app-icon.png', c);

  // flat mark for the web UI
  const m = createCanvas(256, 256);
  const mctx = m.getContext('2d');
  mctx.scale(2.56, 2.56);
  mark(mctx, { stroke: 12, color: '#000' });
  save('public/brand/mark.png', m);
}

// ──────────────────────────── tray icons ────────────────────────────
// Template images: black + alpha only; macOS tints them for light/dark menu bars.
{
  const S = 44;
  const draw = (name, fn) => {
    const c = createCanvas(S, S);
    const ctx = c.getContext('2d');
    fn(ctx);
    save(`src-tauri/icons/tray/${name}.png`, c);
  };
  const markAt = (ctx, opts, ox = 4, oy = 4, scale = 0.36) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    mark(ctx, { color: '#000', stroke: 11, ...opts });
    ctx.restore();
  };
  draw('idle', (ctx) => markAt(ctx, { alpha: 1 }));
  draw('hand', (ctx) => {
    markAt(ctx, {});
    // ring around the spark: "I see your hand"
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(4 + 78 * 0.36, 4 + 57 * 0.36, 8, 0, Math.PI * 2);
    ctx.stroke();
  });
  draw('dictating', (ctx) => {
    markAt(ctx, { spark: false }, 0, 4, 0.34);
    ctx.fillStyle = '#000';
    const bars = [8, 16, 11];
    bars.forEach((h, i) => {
      const x = 30 + i * 5;
      ctx.beginPath();
      ctx.roundRect(x, 22 - h / 2, 3, h, 1.5);
      ctx.fill();
    });
  });
  draw('paused', (ctx) => {
    markAt(ctx, { alpha: 0.45 });
    ctx.strokeStyle = '#000';
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(8, 38);
    ctx.lineTo(38, 6);
    ctx.stroke();
  });
}

// ─────────────────────────── DMG background ──────────────────────────
{
  const W = 660;
  const H = 420;
  for (const [suffix, k] of [['', 1], ['@2x', 2]]) {
    const c = createCanvas(W * k, H * k);
    const ctx = c.getContext('2d');
    ctx.scale(k, k);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#FFFBF7');
    g.addColorStop(1, '#FFF1EA');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // faint glow behind the app slot
    const glow = ctx.createRadialGradient(180, 220, 0, 180, 220, 160);
    glow.addColorStop(0, 'rgba(255,122,69,0.18)');
    glow.addColorStop(1, 'rgba(255,122,69,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    // title
    ctx.fillStyle = '#1D1D1F';
    ctx.font = '600 22px "SF Pro Display", "Helvetica Neue", Arial';
    ctx.textAlign = 'center';
    ctx.fillText('Instala Gesto', W / 2, 64);
    ctx.fillStyle = '#6E6E73';
    ctx.font = '400 14px "SF Pro Text", "Helvetica Neue", Arial';
    ctx.fillText('Arrastra el icono a la carpeta Aplicaciones', W / 2, 90);
    // arrow
    ctx.strokeStyle = CORAL;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.setLineDash([2, 9]);
    ctx.beginPath();
    ctx.moveTo(262, 220);
    ctx.quadraticCurveTo(330, 196, 396, 220);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(384, 208);
    ctx.lineTo(399, 221);
    ctx.lineTo(381, 229);
    ctx.stroke();
    // footer
    ctx.fillStyle = '#A1A1A6';
    ctx.font = '400 11.5px "SF Pro Text", "Helvetica Neue", Arial';
    ctx.fillText('Todo se procesa en tu Mac · el vídeo nunca sale de él', W / 2, H - 34);
    save(`src-tauri/dmg/background${suffix}.png`, c);
  }
}

// ──────────────────────────── social card ────────────────────────────
{
  const W = 1200;
  const H = 630;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0B0B0C';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.78, H * 0.5, 0, W * 0.78, H * 0.5, 420);
  glow.addColorStop(0, 'rgba(255,122,69,0.45)');
  glow.addColorStop(1, 'rgba(255,61,110,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W * 0.66, H * 0.22);
  ctx.scale(3.6, 3.6);
  mark(ctx, { stroke: 11, color: '#fff', sparkColor: '#FFD9A8' });
  ctx.restore();
  ctx.fillStyle = '#fff';
  ctx.font = '700 84px "SF Pro Display", "Helvetica Neue", Arial';
  ctx.fillText('Gesto', 80, 250);
  ctx.font = '400 40px "SF Pro Display", "Helvetica Neue", Arial';
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.fillText('Controla tu Mac', 80, 330);
  ctx.fillText('con la mano.', 80, 380);
  ctx.font = '400 24px "SF Pro Text", "Helvetica Neue", Arial';
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText('Pellizca para dictar · 👍 para enviar · desliza para cambiar de pestaña', 80, 520);
  save('landing/public/og.png', c);
}
