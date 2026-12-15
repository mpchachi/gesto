/** Settings window, laid out like macOS System Settings: vibrant sidebar + grouped lists. */
import type { GestureId } from '../engine/types';
import { emitTo, helper, isTauri, onHelper, type AppRef, type Permissions } from '../platform/bridge';
import { icon } from '../shared/icons';
import { settings, type Settings } from '../shared/settings';
import { GESTURES } from './gestures';
import { PracticeSession, stopPractice } from './practice';
import { badge, button, chip, group, h, keycaps, popup, row, segmented, slider, toggle } from './ui';

export type Section = 'general' | 'gestures' | 'dictation' | 'privacy' | 'apps' | 'practice' | 'diagnostics' | 'about';

const NAV: { id: Section; label: string; symbol: string; color: string }[] = [
  { id: 'general', label: 'General', symbol: 'gearshape', color: '#8E8E93' },
  { id: 'gestures', label: 'Gestos', symbol: 'hand.raised.fill', color: '#FF7A45' },
  { id: 'dictation', label: 'Dictado', symbol: 'waveform', color: '#FF9F0A' },
  { id: 'practice', label: 'Practicar', symbol: 'play.fill', color: '#30D158' },
  { id: 'apps', label: 'Apps excluidas', symbol: 'nosign', color: '#FF453A' },
  { id: 'privacy', label: 'Privacidad', symbol: 'lock.shield.fill', color: '#0A84FF' },
  { id: 'diagnostics', label: 'Diagnóstico', symbol: 'stethoscope', color: '#64D2FF' },
  { id: 'about', label: 'Acerca de', symbol: 'info.circle', color: '#5E5CE6' },
];

const VERSION = '0.1.1';

export function settingsView(root: HTMLElement, initial: Section = 'general') {
  let section: Section = initial;
  const nav = h('nav', { class: 'sidebar', 'data-tauri-drag-region': true });
  const pane = h('main', { class: 'pane' });
  const title = h('h1', { class: 'pane-title', 'data-tauri-drag-region': true });
  const scroller = h('div', { class: 'pane-scroll' });
  pane.append(h('header', { class: 'pane-head', 'data-tauri-drag-region': true }, title), scroller);
  root.replaceChildren(h('div', { class: 'settings' }, nav, pane));

  nav.append(
    h('div', { class: 'sidebar-head', 'data-tauri-drag-region': true }),
    ...NAV.map((n) =>
      h(
        'button',
        { type: 'button', class: 'nav-item', dataset: { id: n.id }, onclick: () => show(n.id) },
        badge(n.symbol, n.color, 22),
        h('span', {}, n.label),
      ),
    ),
  );

  let unsub: (() => void)[] = [];

  function show(s: Section) {
    stopPractice();
    unsub.forEach((u) => u());
    unsub = [];
    section = s;
    nav.querySelectorAll<HTMLElement>('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.id === s));
    title.textContent = NAV.find((n) => n.id === s)!.label;
    scroller.scrollTop = 0;
    scroller.replaceChildren(...SECTIONS[s]((fn) => unsub.push(fn)));
    scroller.classList.remove('enter');
    void scroller.offsetWidth;
    scroller.classList.add('enter');
  }

  show(section);
  return { show, current: () => section, dispose: () => (stopPractice(), unsub.forEach((u) => u())) };
}

type Cleanup = (fn: () => void) => void;
const S = () => settings.get();
const set = (p: Partial<Settings>) => settings.update(p);

const SECTIONS: Record<Section, (cleanup: Cleanup) => Node[]> = {
  // ─────────────────────────────── General ───────────────────────────────
  general: () => {
    const login = toggle(S().launchAtLogin, async (v) => {
      set({ launchAtLogin: v });
      if (isTauri) {
        const a = await import('@tauri-apps/plugin-autostart');
        await (v ? a.enable() : a.disable()).catch(() => {});
      }
    });
    const pauseRow = row('Pausar y reanudar', shortcutRecorder(), { sub: 'Atajo global, funciona desde cualquier app.' });
    return [
      group(null, [
        row('Abrir al iniciar sesión', login),
        row('Mostrar la isla en la parte superior', toggle(S().showOverlay, (v) => set({ showOverlay: v })), {
          sub: 'Confirma cada gesto. El dictado se muestra siempre.',
        }),
        row('Sonidos', toggle(S().sounds, (v) => set({ sounds: v })), { sub: 'Un clic suave al reconocer un gesto.' }),
      ]),
      group('Atajo de teclado', [pauseRow]),
      group('Cámara', [row('Cámara', cameraPicker())], 'Gesto apaga la cámara cuando lo pausas, bloqueas la pantalla o cierras la tapa.'),
    ];
  },

  // ─────────────────────────────── Gestos ───────────────────────────────
  gestures: () => [
    ...GESTURES.map((g) =>
      group(null, [
        row(
          h('span', { class: 'g-head' }, h('b', {}, g.name), h('span', { class: 'arrow' }, '→'), h('span', {}, g.action)),
          toggle(S().enabled[g.id], (v) => set({ enabled: { ...S().enabled, [g.id]: v } })),
          { sub: g.how, icon: badge(g.symbol, g.color, 30), tall: true },
        ),
        row('Sensibilidad', sensitivity(g.id)),
      ]),
    ),
    group(null, [
      row(
        'Dirección de deslizamiento',
        segmented(
          [
            { value: 'natural', label: 'Natural' },
            { value: 'classic', label: 'Clásica' },
          ],
          S().naturalSwipe ? 'natural' : 'classic',
          (v) => set({ naturalSwipe: v === 'natural' }),
        ),
        { sub: 'Natural: el contenido sigue a la mano, como en el trackpad.' },
      ),
    ]),
  ],

  // ─────────────────────────────── Dictado ───────────────────────────────
  dictation: () => [
    h(
      'div',
      { class: 'privacy-hero' },
      icon('keyboard', { size: 30 }),
      h(
        'div',
        {},
        h('h2', {}, 'Tu dictado, con un pellizco'),
        h('p', {}, 'Gesto no transcribe nada: pulsa la tecla Fn por ti, y la app de dictado que ya usas hace el resto. Funciona con Wispr Flow, Superwhisper, MacWhisper o el Dictado de macOS.'),
      ),
    ),
    group(null, [
      row(
        'Cómo pulsa Fn',
        segmented(
          [
            { value: 'hold', label: 'Mantener' },
            { value: 'toggle', label: 'Pulsar' },
          ],
          S().dictationMode,
          (v) => set({ dictationMode: v }),
        ),
        { sub: 'Mantener: Fn pulsada mientras dura el pellizco (Wispr Flow, Superwhisper). Pulsar: un toque al empezar y otro al terminar (apps en modo alternar).' },
      ),
    ]),
    group(
      'Dictado de macOS',
      [row('Usar 🌐 / Fn como atajo', button('Abrir Teclado › Dictado', () => helper('openSettings', { pane: 'dictation' })), { sub: 'Si no usas otra app: activa Dictado y elige «Pulsar 🌐 dos veces» o «Mantener 🌐».' })],
      'Gesto nunca escucha tu micrófono.',
    ),
  ],
  // ─────────────────────────────── Practicar ───────────────────────────────
  practice: () => {
    const cards = GESTURES.map((g) =>
      h(
        'div',
        { class: 'pcard', dataset: { id: g.id }, style: { '--c': g.color } as any },
        h('div', { class: 'gcard-icon' }, icon(g.symbol, { size: 22 })),
        h('div', { class: 'gcard-name' }, g.name),
        h('div', { class: 'gcard-action' }, g.action),
        h('div', { class: 'pcard-count' }, '0'),
      ),
    );
    const counts: Record<string, number> = {};
    const hit = (id: GestureId, label?: string) => {
      const c = cards.find((x) => x.dataset.id === id)!;
      counts[id] = (counts[id] ?? 0) + 1;
      c.querySelector('.pcard-count')!.textContent = label ?? String(counts[id]);
      c.classList.remove('hit');
      void c.offsetWidth;
      c.classList.add('hit');
    };
    // ── personal calibration: the user's own sweeps set the thresholds ──
    const NEED = 3;
    let calibrating = false;
    let taken: { dist: number; peak: number }[] = [];
    let seen: unknown = null;
    const calStatus = h('div', { class: 'row-sub' });
    const calButton = button('Calibrar mis barridos', () => {
      calibrating = true;
      taken = [];
      calButton.disabled = true;
      calStatus.textContent = `Haz ${NEED} barridos a un lado con la mano abierta, como lo harías normalmente. 0/${NEED}`;
    });
    const describeCal = () => {
      const c = S().calibration;
      calStatus.textContent = c
        ? `Calibrado a tu mano: recorrido mínimo ${(c.dist * 100).toFixed(0)} % de la imagen, velocidad ${c.peak.toFixed(2)}.`
        : 'Usando valores por defecto. Calibra si algún barrido no se reconoce.';
    };
    describeCal();
    const pollStroke = () => {
      const st = session.brain.engine.lastStroke;
      if (!calibrating || !st || st === seen) return;
      seen = st;
      if ((st.dir !== 'left' && st.dir !== 'right') || st.dist < 0.08 || st.peak < 0.3) return;
      taken.push({ dist: st.dist, peak: st.peak });
      calStatus.textContent = `Bien. ${taken.length}/${NEED}`;
      if (taken.length >= NEED) {
        const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
        // thresholds well below the user's own typical sweep, within sane bounds
        const dist = Math.min(0.25, Math.max(0.08, med(taken.map((x) => x.dist)) * 0.6));
        const peak = Math.min(1.2, Math.max(0.4, med(taken.map((x) => x.peak)) * 0.5));
        set({ calibration: { dist, peak } });
        calibrating = false;
        calButton.disabled = false;
        calButton.textContent = 'Volver a calibrar';
        describeCal();
      }
    };
    const session = new PracticeSession({
      onFrame: () => pollStroke(),
      onGesture: (e) => {
        if (e.type === 'pinch-start') hit('pinch');
        if (e.type === 'thumbs-up') hit('thumbsUp');
        if (e.type === 'swipe') hit(e.kind === 'palm' ? 'swipeSpace' : e.kind === 'three' ? 'swipeThree' : 'swipeTab', e.dir === 'left' ? '←' : e.dir === 'right' ? '→' : e.dir === 'up' ? '↑' : '↓');
        if (e.type === 'click') hit('pointer');
        if (e.type === 'three') hit('swipeThree', '✓');
        if (e.type === 'fist') hit('swipeThree', '✊');
      },
    });
    void session.start().catch(() => {});
    return [
      h('p', { class: 'intro' }, 'Haz cada gesto frente a la cámara. Aquí no se pulsa nada en otras apps: es solo para practicar.'),
      h('div', { class: 'practice' }, h('div', { class: 'practice-cam' }, session.view), h('div', { class: 'practice-cards' }, ...cards)),
      group(
        'Calibración',
        [
          row(h('span', {}, 'Ajustar a tu mano', calStatus), h('div', { class: 'row-actions' }, calButton, button('Restablecer', () => (set({ calibration: null }), describeCal()), 'plain'))),
        ],
        'Gesto mide la amplitud y la velocidad de tus barridos y ajusta los umbrales a ellas.',
      ),
    ];
  },

  // ─────────────────────────────── Apps excluidas ───────────────────────────────
  apps: () => {
    const list = h('div', { class: 'group-box' });
    const render = () => {
      const apps = S().excludedApps;
      list.replaceChildren(
        ...(apps.length
          ? apps.map((a) =>
              row(a.name, button(icon('minus', { size: 12 }), () => set({ excludedApps: S().excludedApps.filter((x) => x.bundleId !== a.bundleId) }), 'plain', { 'aria-label': `Quitar ${a.name}` }), {
                sub: a.bundleId,
              }),
            )
          : [h('div', { class: 'empty' }, 'Gesto funciona en todas las apps.')]),
      );
    };
    render();
    const picker = h('div', { class: 'add-app' });
    const add = button(h('span', {}, icon('plus', { size: 12 }), ' Añadir app'), async () => {
      const running = await helper<AppRef[]>('runningApps').catch(() => [] as AppRef[]);
      const options = running.filter((r) => r.bundleId && !S().excludedApps.some((x) => x.bundleId === r.bundleId));
      picker.replaceChildren(
        popup([{ value: '', label: 'Elige una app abierta…' }, ...options.map((o) => ({ value: o.bundleId, label: o.name }))], '', (v) => {
          const app = options.find((o) => o.bundleId === v);
          if (app) set({ excludedApps: [...S().excludedApps, app] });
          picker.replaceChildren();
          render();
        }),
      );
    });
    return [
      h('section', { class: 'group' }, list, h('p', { class: 'group-footer' }, 'Mientras una de estas apps esté delante, Gesto no hace nada. Útil para juegos, videollamadas o presentaciones.')),
      h('div', { class: 'row-actions' }, add, picker),
    ];
  },

  // ─────────────────────────────── Privacidad ───────────────────────────────
  privacy: (cleanup) => {
    const perms = h('div', { class: 'group-box' });
    const render = (p: Permissions) => {
      const r = (label: string, kind: keyof Permissions, sym: string, color: string) =>
        row(label, p[kind] === 'granted' ? chip('Permitido', 'ok') : button('Abrir Ajustes', () => helper('openSettings', { pane: kind })), { icon: badge(sym, color, 26) });
      perms.replaceChildren(
        r('Cámara', 'camera', 'camera.fill', '#30D158'),
        r('Accesibilidad', 'accessibility', 'accessibility', '#0A84FF'),
      );
    };
    helper<Permissions>('permissions').then(render).catch(() => {});
    cleanup(onHelper('permissions', render));
    return [
      h(
        'div',
        { class: 'privacy-hero' },
        icon('lock.shield.fill', { size: 34 }),
        h('div', {}, h('h2', {}, 'Vídeo 100 % local'), h('p', {}, 'Cada fotograma se analiza en memoria y se descarta al instante. Gesto no guarda imágenes, no escucha tu micrófono, no tiene servidor y no envía analíticas. Es código abierto: compruébalo.')),
      ),
      h('section', { class: 'group' }, h('h3', { class: 'group-title' }, 'Permisos'), perms),
      group(null, [
        row('La cámara se apaga sola', null, { sub: 'Al pausar, bloquear la pantalla, cerrar la tapa o suspender el Mac. El LED verde te lo confirma.' }),
        row('Sin conexión', null, { sub: 'Solo se conecta a GitHub cuando tú buscas actualizaciones en Acerca de.' }),
      ]),
    ];
  },

  // ─────────────────────────────── Diagnóstico ───────────────────────────────
  diagnostics: (cleanup) => {
    const stats = h('div', { class: 'stats' });
    const pose = h('div', { class: 'stats' });
    let recording: { t: number; hand: unknown; score?: number }[] | null = null;
    const session = new PracticeSession({
      onFrame: (f, st) => {
        recording?.push({ t: Math.round(f.t), hand: f.hand, score: f.score });
        pose.replaceChildren(
          stat('Mano', st.handPresent ? 'Sí' : 'No'),
          stat('Postura', POSE_ES[st.pose] ?? st.pose),
          stat('Pellizco', `${Math.round(st.pinchStrength * 100)} %`),
        );
      },
    });
    void session.start().catch(() => {});
    const timer = window.setInterval(() => {
      const s = session.source.stats();
      stats.replaceChildren(stat('FPS', String(s.fps)), stat('Inferencia', `${s.inferenceMs.toFixed(1)} ms`), stat('Modo', MODE_ES[s.mode] ?? s.mode), stat('Motor', s.delegate === 'demo' ? 'Demo' : s.delegate));
    }, 500);
    cleanup(() => clearInterval(timer));
    const rec = button('Grabar 10 s de landmarks', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      recording = [];
      b.disabled = true;
      for (let i = 10; i > 0; i--) {
        b.textContent = `Grabando… ${i}`;
        await new Promise((r) => setTimeout(r, 1000));
      }
      const data = JSON.stringify({ version: 1, fps: 30, frames: recording });
      recording = null;
      await navigator.clipboard.writeText(data).catch(() => {});
      b.disabled = false;
      b.textContent = 'Copiado al portapapeles ✓';
    });
    return [
      h('div', { class: 'diag' }, h('div', { class: 'diag-cam' }, session.view), h('div', {}, stats, pose)),
      group(
        'Ayúdanos a mejorar',
        [row('Grabación para pruebas', rec, { sub: 'Solo coordenadas de 21 puntos de la mano, sin imagen. Pégalas en un issue de GitHub.' })],
        'Las grabaciones reales se añaden a tests/fixtures y el motor se valida contra ellas en cada cambio.',
      ),
      group(null, [row('Reiniciar ajustes', button('Restablecer…', () => confirm('¿Restablecer todos los ajustes?') && settings.reset(), 'danger'))]),
    ];
  },

  // ─────────────────────────────── Acerca de ───────────────────────────────
  about: (cleanup) => {
    const upd = h('div', { class: 'update' }, button('Buscar actualizaciones', () => void checkUpdates(upd), 'secondary'));
    const onTray = (m: any) => m?.action === 'checkUpdates' && void checkUpdates(upd);
    import('../platform/bridge').then(({ on }) => on('tray', onTray).then((u) => cleanup(u)));
    return [
      h(
        'div',
        { class: 'about' },
        h('img', { src: './brand/icon.png', class: 'about-icon', alt: '' }),
        h('h2', {}, 'Gesto'),
        h('p', { class: 'muted' }, `Versión ${VERSION}`),
        h('p', {}, 'Controla tu Mac con la mano. Libre y de código abierto (MIT).'),
        upd,
        h('div', { class: 'links' }, link('GitHub', 'https://github.com/mpchachi/gesto'), link('Informar de un problema', 'https://github.com/mpchachi/gesto/issues/new')),
      ),
    ];
  },
};

// ─────────────────────────────── helpers ───────────────────────────────

const POSE_ES: Record<string, string> = { none: '—', open: 'Mano abierta', two: 'Dos dedos', fist: 'Puño', point: 'Señalar', thumbsUp: 'Pulgar arriba', pinch: 'Pellizco', other: 'Otra' };
const MODE_ES: Record<string, string> = { active: 'Activo · 30 fps', idle: 'Reposo · solo si hay movimiento', off: 'Apagado' };

function stat(label: string, value: string) {
  return h('div', { class: 'stat' }, h('div', { class: 'stat-v' }, value), h('div', { class: 'stat-l' }, label));
}

function link(label: string, href: string) {
  return h('a', { href, target: '_blank', rel: 'noreferrer' }, label);
}

function sensitivity(id: GestureId) {
  return slider(S().sensitivity[id], (v) => set({ sensitivity: { ...S().sensitivity, [id]: v } }), { min: 'Estricto', max: 'Sensible', label: 'Sensibilidad' });
}

function cameraPicker() {
  const wrap = h('div', {}, popup([{ value: '', label: 'Automática' }], S().cameraId ?? '', () => {}));
  navigator.mediaDevices
    ?.enumerateDevices()
    .then((ds) => {
      const cams = ds.filter((d) => d.kind === 'videoinput');
      const opts = [{ value: '', label: 'Automática' }, ...cams.map((c, i) => ({ value: c.deviceId, label: c.label || `Cámara ${i + 1}` }))];
      wrap.replaceChildren(
        popup(opts, S().cameraId ?? '', (v) => {
          set({ cameraId: v || null });
          void emitTo('overlay', 'brain:restart');
        }),
      );
    })
    .catch(() => {});
  return wrap;
}

/** Click, then press the new combination. Esc cancels. */
function shortcutRecorder() {
  const show = h('button', { type: 'button', class: 'shortcut' }, keycaps(S().pauseShortcut));
  show.addEventListener('click', () => {
    show.classList.add('recording');
    show.replaceChildren(h('span', { class: 'muted' }, 'Pulsa el atajo…'));
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.key === 'Escape') return finish(S().pauseShortcut);
      const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Command'].filter(Boolean) as string[];
      const key = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : null;
      if (!key || mods.length === 0) return;
      finish([...mods, key].join('+'));
    };
    const finish = (acc: string) => {
      window.removeEventListener('keydown', onKey, true);
      show.classList.remove('recording');
      set({ pauseShortcut: acc });
      show.replaceChildren(keycaps(acc));
    };
    window.addEventListener('keydown', onKey, true);
  });
  return show;
}

async function checkUpdates(target: HTMLElement) {
  target.replaceChildren(h('span', { class: 'muted' }, 'Buscando…'));
  if (!isTauri) {
    target.replaceChildren(chip('Estás al día', 'ok'));
    return;
  }
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) {
      target.replaceChildren(chip('Estás al día', 'ok'));
      return;
    }
    target.replaceChildren(
      h('p', {}, `Nueva versión ${update.version} disponible.`),
      button(
        'Instalar y reiniciar',
        async (e) => {
          (e.currentTarget as HTMLButtonElement).disabled = true;
          await update.downloadAndInstall();
          const { relaunch } = await import('@tauri-apps/plugin-process');
          await relaunch();
        },
        'primary',
      ),
    );
  } catch {
    target.replaceChildren(chip('No se pudo comprobar', 'warn'));
  }
}
