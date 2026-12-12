/**
 * Landing page. The hero demo is driven by Gesto's real gesture engine replaying a synthetic
 * hand performance — the same code and the same events as the app.
 */
import './style.css';
import { GestureEngine } from '../src/engine/engine';
import { Performer } from '../src/engine/synth';
import type { Frame, GestureEvent } from '../src/engine/types';
import { HandView } from '../src/shared/handview';

const REPO = 'mpchachi/gesto';
const INSTALL = `curl -fsSL https://raw.githubusercontent.com/${REPO}/main/install.sh | sh`;

// ───────────────────────────── copy command ─────────────────────────────
const copyBtn = document.getElementById('copy')!;
copyBtn.addEventListener('click', async () => {
  await navigator.clipboard.writeText(INSTALL).catch(() => {});
  copyBtn.classList.add('copied');
  copyBtn.querySelector('.copy-hint')!.textContent = 'Copiado ✓';
  setTimeout(() => {
    copyBtn.classList.remove('copied');
    copyBtn.querySelector('.copy-hint')!.textContent = 'Copiar';
  }, 1600);
});

// ───────────────────────────── live counters (real data) ─────────────────────────────
fetch(`https://api.github.com/repos/${REPO}`)
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    if (d?.stargazers_count != null) document.getElementById('stars')!.textContent = `★ ${d.stargazers_count.toLocaleString('es')}`;
  })
  .catch(() => {});
fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`)
  .then((r) => (r.ok ? r.json() : null))
  .then((rels) => {
    if (!Array.isArray(rels)) return;
    const n = rels.flatMap((r: any) => r.assets ?? []).filter((a: any) => a.name?.endsWith('.dmg')).reduce((s: number, a: any) => s + (a.download_count ?? 0), 0);
    if (n > 0) document.getElementById('downloads')!.textContent = ` · ${n.toLocaleString('es')} descargas`;
  })
  .catch(() => {});

// ───────────────────────────── demo ─────────────────────────────
const island = document.getElementById('island')!;
const iText = island.querySelector('.i-text') as HTMLElement;
const draft = document.getElementById('draft')!;
const chat = document.getElementById('chat')!;
const tabs = [...document.querySelectorAll<HTMLElement>('#tabs .tab')];
const caption = document.getElementById('caption')!;
const canvas = document.getElementById('hand') as HTMLCanvasElement;
const view = new HandView(canvas, { fit: true, lineWidth: 2.4, color: '#fff' });

const PHRASE = '¡Claro! ¿El jueves a las cinco?';
const CONVOS = [
  ['¿Te viene bien vernos esta semana? 🙂'],
  ['He subido la nueva versión del logo', '¿Qué os parece?'],
  ['¿Vienes a comer el domingo?'],
];

function script(): { frames: Frame[]; end: number } {
  const P = new Performer(11, { size: 0.24, x: 0.5, y: 0.56 });
  P.hold(900).pinchHold(2300, false).hold(700).thumbsUp().hold(900).swipe('two-finger', 'left', false).hold(1200);
  const frames = P.render(30, { noise: 0.0012, dropout: 0 });
  return { frames, end: frames[frames.length - 1].t };
}

let tab = 0;
let typer: number | undefined;
let toastTimer: number | undefined;

function setIsland(state: 'idle' | 'hand' | 'dictating' | 'toast', text = '') {
  island.dataset.state = state;
  iText.textContent = text;
}

function toast(text: string) {
  clearTimeout(toastTimer);
  setIsland('toast', text);
  toastTimer = window.setTimeout(() => setIsland('hand'), 1300);
}

function renderChat() {
  tabs.forEach((t, i) => t.classList.toggle('active', i === tab));
  chat.replaceChildren(...CONVOS[tab].map((m) => Object.assign(document.createElement('div'), { className: 'msg in', textContent: m })));
}

function reset() {
  tab = 0;
  draft.textContent = '';
  renderChat();
  setIsland('idle');
}

function onEvent(e: GestureEvent) {
  switch (e.type) {
    case 'hand':
      if (e.present && island.dataset.state === 'idle') setIsland('hand');
      break;
    case 'pinch-start': {
      caption.textContent = 'Pellizco → dictado';
      setIsland('dictating', '');
      const words = PHRASE.split(' ');
      let i = 0;
      clearInterval(typer);
      typer = window.setInterval(() => {
        if (i < words.length) iText.textContent = words.slice(0, ++i).join(' ');
      }, 260);
      break;
    }
    case 'pinch-end':
      clearInterval(typer);
      draft.textContent = PHRASE;
      toast('Insertado');
      break;
    case 'thumbs-up': {
      caption.textContent = 'Pulgar arriba → enviar';
      const text = draft.textContent || PHRASE;
      draft.textContent = '';
      const m = Object.assign(document.createElement('div'), { className: 'msg out pop', textContent: text });
      chat.append(m);
      toast('Enviado');
      break;
    }
    case 'swipe':
      caption.textContent = 'Dos dedos y desliza → pestaña siguiente';
      tab = (tab + 1) % tabs.length;
      renderChat();
      toast('Pestaña siguiente');
      break;
  }
}

function play() {
  const { frames, end } = script();
  let engine = new GestureEngine({ mirror: false });
  let t0 = performance.now();
  let i = 0;
  reset();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tick = () => {
    const now = performance.now() - t0;
    let last: Frame | null = null;
    while (i < frames.length && frames[i].t <= now) {
      last = frames[i++];
      engine.push(last).forEach(onEvent);
    }
    if (last) view.draw(last.hand, engine.state);
    if (now > end + 600) {
      engine = new GestureEngine({ mirror: false });
      t0 = performance.now();
      i = 0;
      reset();
      caption.textContent = 'Motor real de Gesto, reproduciendo una mano grabada';
    }
    if (!reduce || i < frames.length) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Only animate while visible (battery-friendly).
const io = new IntersectionObserver(
  (entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      play();
    }
  },
  { threshold: 0.2 },
);
io.observe(document.getElementById('mac')!);

// reveal on scroll
const reveal = new IntersectionObserver(
  (entries) =>
    entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add('in');
        reveal.unobserve(e.target);
      }
    }),
  { threshold: 0.15 },
);
document.querySelectorAll('.card, .facts > div, .story, .faq details, .final').forEach((el) => reveal.observe(el));
