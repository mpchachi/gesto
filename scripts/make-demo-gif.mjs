// Renders .github/demo.gif for the README: the real gesture engine replaying a scripted hand,
// with the notch island and a chat window reacting to its events.
import { createCanvas } from '@napi-rs/canvas';
import gifenc from 'gifenc';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { build } from 'vite';

const { GIFEncoder, applyPalette, quantize } = gifenc;

await build({
  configFile: false,
  logLevel: 'error',
  build: {
    lib: { entry: resolve('scripts/demo-entry.ts'), formats: ['es'], fileName: 'demo' },
    outDir: 'build/gif',
    emptyOutDir: true,
    minify: false,
  },
});
const { GestureEngine, Performer, HAND_CONNECTIONS } = await import(pathToFileURL(resolve('build/gif/demo.js')).href);

const W = 720;
const H = 405;
const FPS = 15;
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');

const P = new Performer(11, { size: 0.24, x: 0.5, y: 0.56 });
P.hold(700).pinchHold(2200, false).hold(500).thumbsUp().hold(700).swipe('two-finger', 'left', false).hold(900);
const frames = P.render(30, { noise: 0.0012, dropout: 0 });
const engine = new GestureEngine({ mirror: false });

const PHRASE = '¡Claro! ¿El jueves a las cinco?';
const state = { island: 'idle', islandText: '', draft: '', sent: [], tab: 0, caption: '', toastUntil: 0, words: 0, dictStart: 0 };
const TABS = ['Laura', 'Equipo diseño', 'Mamá'];
const CONVOS = [['¿Te viene bien vernos esta semana?'], ['He subido la nueva versión del logo'], ['¿Vienes a comer el domingo?']];

function onEvent(e, t) {
  if (e.type === 'hand' && e.present && state.island === 'idle') state.island = 'hand';
  if (e.type === 'pinch-start') {
    state.island = 'dictating';
    state.dictStart = t;
    state.caption = 'Pellizca → dictar';
  }
  if (e.type === 'pinch-end') {
    state.draft = PHRASE;
    toast('Insertado', t);
  }
  if (e.type === 'thumbs-up') {
    state.sent.push(state.draft || PHRASE);
    state.draft = '';
    state.caption = 'Pulgar arriba → enviar';
    toast('Enviado', t);
  }
  if (e.type === 'swipe') {
    state.tab = (state.tab + 1) % TABS.length;
    state.sent = [];
    state.caption = 'Dos dedos y desliza → pestaña siguiente';
    toast('Pestaña siguiente', t);
  }
}
function toast(text, t) {
  state.island = 'toast';
  state.islandText = text;
  state.toastUntil = t + 1300;
}

const FONT = '"Segoe UI", "SF Pro Text", "Helvetica Neue", Arial';
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function draw(hand, st, t) {
  // background
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#3b2a5a');
  g.addColorStop(1, '#1b1430');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.15, 0, 0, W * 0.15, 0, 420);
  glow.addColorStop(0, 'rgba(255,178,122,0.75)');
  glow.addColorStop(1, 'rgba(255,178,122,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const glow2 = ctx.createRadialGradient(W * 0.95, H * 0.5, 0, W * 0.95, H * 0.5, 380);
  glow2.addColorStop(0, 'rgba(255,93,143,0.7)');
  glow2.addColorStop(1, 'rgba(255,93,143,0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // menu bar
  ctx.fillStyle = 'rgba(20,12,24,0.45)';
  ctx.fillRect(0, 0, W, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = `600 12px ${FONT}`;
  ctx.fillText('Mensajes', 30, 17);
  ctx.font = `12px ${FONT}`;
  ctx.fillText('Archivo   Edición   Ventana', 100, 17);
  ctx.fillText('10:24', W - 48, 17);

  // island
  if (st.island !== 'idle') {
    if (st.island === 'toast' && t > st.toastUntil) st.island = 'hand';
    const dict = st.island === 'dictating';
    const w = dict ? 330 : st.island === 'toast' ? 190 : 110;
    const h = dict ? 44 : 22;
    const x = (W - w) / 2;
    ctx.fillStyle = '#000';
    rr(x, 2, w, h, dict ? 18 : 11);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    if (dict) {
      const words = PHRASE.split(' ');
      const n = Math.min(words.length, Math.floor((t - st.dictStart) / 260));
      ctx.font = `500 14px ${FONT}`;
      ctx.fillText(n ? words.slice(0, n).join(' ') : 'Habla ahora…', W / 2 + 8, 29);
      // waveform
      const grad = ctx.createLinearGradient(x + 14, 0, x + 40, 0);
      grad.addColorStop(0, '#ff8a4c');
      grad.addColorStop(1, '#ff3d6e');
      ctx.fillStyle = grad;
      for (let i = 0; i < 5; i++) {
        const bh = 6 + Math.abs(Math.sin(t / 120 + i * 1.3)) * 12;
        rr(x + 16 + i * 5, 24 - bh / 2, 3, bh, 1.5);
        ctx.fill();
      }
      ctx.fillStyle = '#ff453a';
      ctx.beginPath();
      ctx.arc(x + w - 18, 24, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (st.island === 'toast') {
      ctx.font = `600 12px ${FONT}`;
      ctx.fillText(st.islandText, W / 2 + 6, 17);
      ctx.fillStyle = '#ff7a45';
      ctx.beginPath();
      ctx.arc(x + 18, 13, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(x + 16, 13, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff7a45';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + w - 16, 13, 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
  }

  // chat window
  const cx = 40;
  const cy = 66;
  const cw = 400;
  const ch = 290;
  ctx.fillStyle = 'rgba(250,250,252,0.96)';
  rr(cx, cy, cw, ch, 12);
  ctx.fill();
  ctx.fillStyle = '#e9e9ee';
  rr(cx, cy, cw, 34, [12, 12, 0, 0]);
  ctx.fill();
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(cx + 16 + i * 15, cy + 17, 5, 0, Math.PI * 2);
    ctx.fill();
  });
  let tx = cx + 76;
  TABS.forEach((name, i) => {
    ctx.font = `${i === st.tab ? 600 : 400} 12px ${FONT}`;
    const tw = ctx.measureText(name).width + 24;
    if (i === st.tab) {
      ctx.fillStyle = '#fafafc';
      rr(tx, cy + 8, tw, 26, [7, 7, 0, 0]);
      ctx.fill();
    }
    ctx.fillStyle = i === st.tab ? '#1d1d1f' : '#6e6e73';
    ctx.fillText(name, tx + 12, cy + 26);
    tx += tw + 4;
  });
  // messages
  ctx.font = `13px ${FONT}`;
  let my = cy + ch - 70;
  const bubbles = [...CONVOS[st.tab].map((m) => ({ m, out: false })), ...st.sent.map((m) => ({ m, out: true }))].reverse();
  for (const b of bubbles) {
    const bw = ctx.measureText(b.m).width + 24;
    const bx = b.out ? cx + cw - 14 - bw : cx + 14;
    ctx.fillStyle = b.out ? '#0a84ff' : '#e9e9eb';
    rr(bx, my - 22, bw, 30, 15);
    ctx.fill();
    ctx.fillStyle = b.out ? '#fff' : '#1d1d1f';
    ctx.fillText(b.m, bx + 12, my - 2);
    my -= 38;
  }
  // composer
  ctx.strokeStyle = '#d2d2d7';
  ctx.lineWidth = 1;
  rr(cx + 12, cy + ch - 44, cw - 24, 32, 16);
  ctx.stroke();
  ctx.fillStyle = '#1d1d1f';
  ctx.fillText(st.draft, cx + 26, cy + ch - 23);
  if (Math.floor(t / 500) % 2 === 0) {
    const caretX = cx + 26 + ctx.measureText(st.draft).width + 1;
    ctx.fillStyle = '#0a84ff';
    ctx.fillRect(caretX, cy + ch - 36, 1.5, 16);
  }

  // camera tile with skeleton
  const kx = 470;
  const ky = 150;
  const kw = 210;
  const kh = 158;
  ctx.fillStyle = '#17121e';
  rr(kx, ky, kw, kh, 14);
  ctx.fill();
  if (hand) {
    let minX = 1, minY = 1, maxX = 0, maxY = 0;
    for (const p of hand) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const span = Math.max(maxX - minX, maxY - minY);
    const k = (kh * 0.8) / span;
    const map = (p) => [kx + kw / 2 + (p.x - (minX + maxX) / 2) * k, ky + kh / 2 + (p.y - (minY + maxY) / 2) * k];
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const [x1, y1] = map(hand[a]);
      const [x2, y2] = map(hand[b]);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    ctx.fillStyle = '#fff';
    hand.forEach((p, i) => {
      const [x, y] = map(p);
      ctx.beginPath();
      ctx.arc(x, y, [4, 8, 12, 16, 20].includes(i) ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
    });
    if (st.engine.pinchStrength > 0.3) {
      const [ax, ay] = map(hand[4]);
      const [bx, by] = map(hand[8]);
      const mx = (ax + bx) / 2;
      const my2 = (ay + by) / 2;
      const r = 6 + 10 * st.engine.pinchStrength;
      const gg = ctx.createRadialGradient(mx, my2, 0, mx, my2, r * 2);
      gg.addColorStop(0, 'rgba(255,200,140,0.95)');
      gg.addColorStop(1, 'rgba(255,61,110,0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(mx, my2, r * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#4ee07a';
  ctx.font = `600 11px ${FONT}`;
  ctx.fillText('● local', kx + 10, ky + kh - 10);

  // caption
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `600 15px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(st.caption, kx + kw / 2, ky + kh + 34);
  ctx.textAlign = 'left';
}

const gif = GIFEncoder();
const step = 1000 / FPS;
let fi = 0;
const end = frames[frames.length - 1].t;
let lastHand = null;
for (let t = 0; t <= end; t += step) {
  while (fi < frames.length && frames[fi].t <= t) {
    const f = frames[fi++];
    engine.push(f).forEach((e) => onEvent(e, f.t));
    if (f.hand) lastHand = f.hand;
  }
  state.engine = engine.state;
  draw(lastHand, state, t);
  const { data } = ctx.getImageData(0, 0, W, H);
  const palette = quantize(data, 256);
  const index = applyPalette(data, palette);
  gif.writeFrame(index, W, H, { palette, delay: step });
}
gif.finish();
mkdirSync('.github', { recursive: true });
writeFileSync('.github/demo.gif', gif.bytes());
console.log(`wrote .github/demo.gif (${(gif.bytes().length / 1e6).toFixed(2)} MB)`);
