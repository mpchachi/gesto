/**
 * Overlay window: hosts the live Brain and renders the notch "island".
 *
 *  idle        → invisible (window alpha 0, camera at low duty cycle)
 *  presence    → compact pill/ears: hand icon + pinch progress ring
 *  dictating   → expands: live waveform + live transcript
 *  toast       → short confirmation of an action ("Enviado", "Pestaña siguiente"…)
 */
import '../styles/overlay.css';
import { ACTION_LABEL, Brain, type ActionFeedback } from '../brain/brain';
import { emitTo, helper, helperReadyPromise, invoke, isTauri, on, onHelper, type ScreenInfo } from '../platform/bridge';
import { icon } from '../shared/icons';
import { settings } from '../shared/settings';
import { sounds } from '../shared/sound';
import { CameraTracker, DemoSource, type FrameSource } from '../tracker/tracker';
import { makeSession } from '../engine/synth';
import type { EngineState } from '../engine/types';

type IslandState = 'idle' | 'presence' | 'dictating' | 'toast';
type PauseReason = 'user' | 'system' | 'practice';

const island = document.getElementById('island')!;
const left = document.getElementById('left')!;
const right = document.getElementById('right')!;
const body = document.getElementById('body')!;
const preview = !isTauri;
if (preview) document.body.classList.add('preview');

let screen: ScreenInfo = { width: 1440, height: 900, menuBarHeight: 24, notchWidth: 0 };
let state: IslandState = 'idle';
let brain: Brain | null = null;
let pauses = new Set<PauseReason>();
let toastTimer: number | undefined;
let idleTimer: number | undefined;
let lastTray = '';
let cameraError: string | null = null;

// ───────────────────────────── geometry ─────────────────────────────

const notch = () => screen.notchWidth > 0;

function frameFor(s: IslandState): { w: number; h: number } {
  const mb = Math.max(24, screen.menuBarHeight);
  if (notch()) {
    const n = screen.notchWidth;
    switch (s) {
      case 'dictating':
        return { w: Math.max(n + 96, 420), h: mb + 62 };
      case 'toast':
        return { w: n + 240, h: mb };
      default:
        return { w: n + 96, h: mb };
    }
  }
  switch (s) {
    case 'dictating':
      return { w: 420, h: 62 };
    case 'toast':
      return { w: 236, h: 38 };
    default:
      return { w: 128, h: 34 };
  }
}

let lastFrame = '';
function applyFrame(s: IslandState) {
  const { w, h } = frameFor(s);
  island.style.setProperty('--w', `${w}px`);
  island.style.setProperty('--h', `${h}px`);
  island.style.setProperty('--notch', `${screen.notchWidth}px`);
  island.style.setProperty('--mb', `${Math.max(24, screen.menuBarHeight)}px`);
  const key = `${w}x${h}`;
  if (key === lastFrame) return;
  lastFrame = key;
  if (isTauri) void invoke('overlay_frame', { width: w, height: h, animate: true, margin: notch() ? 0 : 6 });
}

function setAlpha(visible: boolean) {
  island.classList.toggle('shown', visible);
  if (isTauri) void invoke('overlay_alpha', { alpha: visible ? 1 : 0 });
}

function setState(s: IslandState) {
  if (s === state) return;
  state = s;
  island.dataset.state = s;
  applyFrame(s);
  render();
}

// ───────────────────────────── rendering ─────────────────────────────

const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
ring.setAttribute('viewBox', '0 0 20 20');
ring.classList.add('ring');
ring.innerHTML =
  '<circle cx="10" cy="10" r="7.5" class="track"/><circle cx="10" cy="10" r="7.5" class="fill" pathLength="100"/><circle cx="10" cy="10" r="3" class="dot"/>';

const handIcon = icon('hand.raised.fill', { size: 15, className: 'hand' });
const wave = document.createElement('canvas');
wave.className = 'wave';
const transcript = document.createElement('div');
transcript.className = 'transcript';
const hint = document.createElement('div');
hint.className = 'hint';
let toastIcon: HTMLElement = icon('return', { size: 15 });
const toastText = document.createElement('span');
toastText.className = 'toast-text';

function render() {
  left.replaceChildren();
  right.replaceChildren();
  body.replaceChildren();
  switch (state) {
    case 'presence':
      left.append(handIcon);
      right.append(ring);
      break;
    case 'dictating': {
      if (notch()) {
        left.append(icon('waveform', { size: 15, className: 'accent' }));
        right.append(recDot());
        body.append(wave, transcript, hint);
      } else body.append(wave, transcript, recDot(), hint);
      const s = settings.get();
      hint.textContent = s.dictationMode === 'hold' ? 'Suelta el pellizco para insertar' : 'Pellizca otra vez para terminar';
      break;
    }
    case 'toast':
      // With a notch the text sits in the right "ear"; without one, icon and text read as one label.
      if (notch()) {
        left.append(toastIcon);
        right.append(toastText);
      } else left.append(toastIcon, toastText);
      break;
  }
}

function recDot() {
  const d = document.createElement('span');
  d.className = 'rec';
  return d;
}

function showToast(text: string, symbol: string, kind: 'ok' | 'warn' = 'ok', ms = 1100) {
  if (!settings.get().showOverlay && kind === 'ok') return;
  clearTimeout(toastTimer);
  toastIcon = icon(symbol, { size: 15, className: kind === 'warn' ? 'warn' : 'accent' });
  toastText.textContent = text;
  setAlpha(true);
  if (state === 'toast') render();
  setState('toast');
  toastTimer = window.setTimeout(() => {
    setState(brain?.engine.state.handPresent ? 'presence' : 'idle');
    if (!brain?.engine.state.handPresent) scheduleHide();
  }, ms);
}

function scheduleHide() {
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    if (state === 'idle' || state === 'presence') {
      setState('idle');
      setAlpha(false);
    }
  }, 900);
}

// waveform: a smoothed rolling level history
const levels: number[] = new Array(40).fill(0);
let level = 0;
function drawWave() {
  if (state === 'dictating') {
    levels.push(level);
    levels.shift();
    level *= 0.86;
    const dpr = devicePixelRatio || 1;
    const W = (wave.width = wave.clientWidth * dpr);
    const H = (wave.height = wave.clientHeight * dpr);
    const g = wave.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    const n = 14;
    const bw = W / (n * 1.9);
    g.fillStyle = getComputedStyle(wave).color;
    for (let i = 0; i < n; i++) {
      const v = levels[levels.length - n + i] ?? 0;
      const bh = Math.max(bw, (0.18 + 0.82 * Math.min(1, v * 1.4)) * H * (0.55 + 0.45 * Math.sin(i * 1.3 + performance.now() / 260) ** 2));
      const x = i * bw * 1.9;
      g.beginPath();
      g.roundRect(x, (H - bh) / 2, bw, bh, bw / 2);
      g.fill();
    }
  }
  requestAnimationFrame(drawWave);
}
requestAnimationFrame(drawWave);

// ───────────────────────────── brain wiring ─────────────────────────────

function onFrame(st: EngineState) {
  if (st.handPresent) {
    clearTimeout(idleTimer);
    if (state === 'idle') {
      if (settings.get().showOverlay) {
        setAlpha(true);
        setState('presence');
      }
    }
    ring.style.setProperty('--p', String(Math.round(st.pinchStrength * 100)));
    ring.classList.toggle('on', st.pinching);
  } else if (state === 'presence') {
    scheduleHide();
  }
  updateTray(st);
}

function onAction(a: ActionFeedback) {
  const s = settings.get();
  const label = ACTION_LABEL[a.kind];
  if (a.error) {
    const msg =
      a.error === 'accessibility'
        ? 'Activa Accesibilidad'
        : a.error === 'onDeviceUnavailable'
          ? 'Descarga el idioma de dictado'
          : a.error === 'speechPermission' || a.error === 'microphonePermission'
            ? 'Permite micrófono y voz'
            : 'No se pudo completar';
    if (s.sounds) sounds.cancel();
    setAlpha(true);
    showToast(msg, 'exclamationmark.triangle.fill', 'warn', 2200);
    if (a.error === 'accessibility' || a.error.endsWith('Permission')) void invoke('show_main', { route: 'permissions' });
    if (a.error === 'onDeviceUnavailable') helper('openSettings', { pane: 'dictation' }).catch(() => {});
    return;
  }
  switch (a.kind) {
    case 'dictation-start':
      transcript.textContent = '';
      transcript.classList.add('empty');
      transcript.textContent = 'Habla ahora…';
      setAlpha(true);
      setState('dictating');
      if (s.sounds) sounds.listen();
      break;
    case 'dictation-end':
      if (s.sounds) sounds.done();
      if (a.text) showToast(trimLabel(a.text), 'text.cursor');
      else showToast('No te he oído', 'waveform', 'warn');
      break;
    case 'dictation-cancel':
      if (s.sounds) sounds.cancel();
      showToast(label.text, label.symbol, 'warn');
      break;
    default:
      if (s.sounds) sounds.tick();
      showToast(label.text, label.symbol);
  }
}

const trimLabel = (t: string) => (t.length > 26 ? `“${t.slice(0, 24).trim()}…”` : `“${t}”`);

function updateTray(st: EngineState | null) {
  if (!isTauri) return;
  const paused = pauses.has('user');
  const s = cameraError
    ? 'off'
    : brain?.isDictating
      ? 'dictating'
      : st?.handPresent
        ? 'hand'
        : 'idle';
  const key = `${s}:${paused}`;
  if (key === lastTray) return;
  lastTray = key;
  void invoke('set_tray_state', { state: s, paused });
}

function makeSource(): FrameSource {
  if (preview) {
    // Browser preview: a scripted hand so the island can be reviewed without a camera.
    return new DemoSource(() => makeSession(7, 60_000, true).render(30));
  }
  return new CameraTracker(settings.get().cameraId);
}

async function startBrain() {
  if (brain || pauses.size > 0) return;
  const source = makeSource();
  brain = new Brain(source, 'live', {
    onFrame: (_f, st) => onFrame(st),
    onAction,
    onPartial: (t) => {
      transcript.classList.remove('empty');
      transcript.textContent = t;
    },
    onLevel: (v) => (level = Math.max(level, v)),
  }, !preview);
  try {
    await brain.start();
    cameraError = null;
  } catch (err) {
    cameraError = (err as Error).name || 'camera';
    brain.dispose();
    brain = null;
    showToast('No puedo abrir la cámara', 'video.slash.fill', 'warn', 2600);
  }
  updateTray(null);
}

function stopBrain() {
  brain?.dispose();
  brain = null;
  setState('idle');
  setAlpha(false);
  updateTray(null);
}

function pause(reason: PauseReason) {
  const was = pauses.size;
  pauses.add(reason);
  if (was === 0) stopBrain();
  updateTray(null);
}

function resume(reason: PauseReason) {
  pauses.delete(reason);
  lastTray = '';
  if (pauses.size === 0) void maybeStart();
  else updateTray(null);
}

async function maybeStart() {
  const s = settings.get();
  if (!s.onboarded) return;
  if (!preview) {
    const p = await helper('permissions').catch(() => null);
    if (p && p.camera !== 'granted') {
      cameraError = 'permission';
      updateTray(null);
      return;
    }
  }
  await startBrain();
}

function togglePause() {
  if (pauses.has('user')) {
    resume('user');
    showToast('Gesto activo', 'play.fill');
  } else {
    pause('user');
    showToast('Gesto en pausa', 'pause.fill');
  }
}

// ───────────────────────────── pause shortcut ─────────────────────────────

let registered: string | null = null;
async function registerShortcut(acc: string) {
  if (!isTauri) return;
  const gs = await import('@tauri-apps/plugin-global-shortcut');
  if (registered) await gs.unregister(registered).catch(() => {});
  registered = null;
  if (!acc) return;
  try {
    await gs.register(acc, (e) => {
      if (e.state === 'Pressed') togglePause();
    });
    registered = acc;
  } catch (err) {
    console.warn('shortcut', err);
  }
}

// ───────────────────────────── boot ─────────────────────────────

async function boot() {
  screen = (await invoke<ScreenInfo>('screen_info').catch(() => screen)) ?? screen;
  document.body.classList.toggle('notch', notch());
  applyFrame('presence');
  setAlpha(false);
  await helperReadyPromise();

  // Accent color from the system (falls back to the brand coral).
  helper('accentColor')
    .then((r) => document.documentElement.style.setProperty('--accent', r.hex))
    .catch(() => {});
  onHelper('accentColor', (m) => document.documentElement.style.setProperty('--accent', m.hex));

  // Automatic pause: locked screen, display sleep, lid closed, fast user switching.
  for (const e of ['screenLocked', 'screensSleep', 'systemSleep', 'sessionInactive']) onHelper(e, () => pause('system'));
  for (const e of ['screenUnlocked', 'screensWake', 'systemWake', 'sessionActive']) onHelper(e, () => resume('system'));
  onHelper('permissions', (p) => {
    if (p.camera === 'granted' && cameraError === 'permission') {
      cameraError = null;
      void maybeStart();
    }
  });
  // The helper restarted: nothing to do, the bridge reconnects transparently.

  await on('tray', (m: any) => {
    if (m?.action === 'togglePause') togglePause();
  });
  // Onboarding / practice take the camera for themselves while open.
  await on('brain:pause', () => pause('practice'));
  await on('brain:resume', () => resume('practice'));
  await on('brain:restart', () => {
    stopBrain();
    void maybeStart();
  });

  let prev = settings.get();
  settings.subscribe((s) => {
    if (s.pauseShortcut !== prev.pauseShortcut) void registerShortcut(s.pauseShortcut);
    if (s.cameraId !== prev.cameraId && brain) {
      stopBrain();
      void maybeStart();
    }
    if (s.onboarded && !prev.onboarded) void maybeStart();
    prev = s;
  });
  await registerShortcut(settings.get().pauseShortcut);

  if (!settings.get().onboarded) {
    if (isTauri) await invoke('show_main', { route: 'onboarding' });
    if (preview) settings.update({ onboarded: true });
  }
  await maybeStart();
  void emitTo('main', 'overlay:ready');
}

void boot();

// Design review hook (browser preview only).
if (preview) (window as any).__island = { setState, setAlpha, showToast, transcript, stop: () => pause('user') };
