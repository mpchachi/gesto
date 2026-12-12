/**
 * First run, designed to take under a minute:
 *   1 Bienvenida (live demo) → 2 Permisos → 3 Calibración → 4 Primer dictado → 5 Listo
 */
import type { GestureEvent } from '../engine/types';
import { helper, invoke, isTauri, onHelper, type PermissionKind, type Permissions } from '../platform/bridge';
import { icon } from '../shared/icons';
import { settings } from '../shared/settings';
import { GESTURES } from './gestures';
import { PracticeSession, stopPractice } from './practice';
import { badge, button, chip, h } from './ui';

type Step = 'welcome' | 'permissions' | 'calibrate' | 'dictate' | 'done';
const STEPS: Step[] = ['welcome', 'permissions', 'calibrate', 'dictate', 'done'];

export function onboarding(root: HTMLElement, onFinish: () => void) {
  let step: Step = 'welcome';
  let perms: Permissions = { camera: 'notDetermined', microphone: 'notDetermined', speech: 'notDetermined', accessibility: 'notDetermined' };
  const cleanups: (() => void)[] = [];
  const t0 = performance.now();

  const shell = h('div', { class: 'onboarding' });
  const content = h('div', { class: 'ob-content' });
  const dots = h('div', { class: 'ob-dots' }, ...STEPS.map(() => h('span')));
  shell.append(h('div', { class: 'ob-drag', 'data-tauri-drag-region': true }), content, dots);
  root.replaceChildren(shell);

  helper<Permissions>('permissions')
    .then((p) => {
      perms = p;
      if (step === 'permissions') go('permissions');
    })
    .catch(() => {});
  cleanups.push(
    onHelper('permissions', (p) => {
      perms = { ...perms, ...p };
      if (step === 'permissions') renderPermissions();
    }),
  );

  function go(s: Step) {
    stopPractice();
    cleanups.splice(1).forEach((c) => c());
    step = s;
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i <= STEPS.indexOf(s)));
    content.classList.remove('enter');
    void content.offsetWidth;
    content.classList.add('enter');
    ({ welcome, permissions: renderPermissions, calibrate, dictate, done })[s]();
  }

  // ─────────────────────────────── 1 ───────────────────────────────
  function welcome() {
    const labels = GESTURES.map((g) =>
      h('li', { dataset: { id: g.id } }, icon(g.symbol, { size: 15 }), h('b', {}, g.name), h('span', {}, g.action)),
    );
    const list = h('ul', { class: 'demo-legend' }, ...labels);
    const flash = (id: string) => {
      const li = labels.find((l) => l.dataset.id === id);
      if (!li) return;
      li.classList.remove('hit');
      void li.offsetWidth;
      li.classList.add('hit');
    };
    const session = new PracticeSession(
      {
        onGesture: (e: GestureEvent) => {
          if (e.type === 'pinch-start') flash('pinch');
          if (e.type === 'thumbs-up') flash('thumbsUp');
          if (e.type === 'swipe') flash(e.kind === 'palm' ? 'swipeSpace' : 'swipeTab');
        },
      },
      { demo: true },
    );
    void session.start();
    content.replaceChildren(
      h(
        'div',
        { class: 'ob-hero' },
        h(
          'div',
          { class: 'ob-copy' },
          h('img', { class: 'ob-logo', src: './brand/mark.png', alt: '' }),
          h('h1', {}, 'Controla tu Mac ', h('em', {}, 'con la mano.')),
          h('p', { class: 'lead' }, 'Pellizca para dictar, levanta el pulgar para enviar y desliza para cambiar de pestaña. Sin tocar el teclado.'),
          list,
          h(
            'div',
            { class: 'ob-actions' },
            button('Empezar', () => go('permissions'), 'primary', { autofocus: true }),
            h('span', { class: 'muted' }, 'Menos de un minuto'),
          ),
        ),
        h('div', { class: 'ob-stage' }, session.view),
      ),
    );
  }

  // ─────────────────────────────── 2 ───────────────────────────────
  function permCard(kind: 'camera' | 'accessibility' | 'dictation') {
    const meta = {
      camera: { symbol: 'camera.fill', color: '#30D158', title: 'Cámara', why: 'Para ver tu mano. El vídeo se analiza en tu Mac y nunca se guarda ni se envía.' },
      accessibility: { symbol: 'accessibility', color: '#0A84FF', title: 'Accesibilidad', why: 'Para escribir el texto dictado y pulsar atajos en la app que estés usando.' },
      dictation: { symbol: 'mic.fill', color: '#FF9F0A', title: 'Micrófono y voz', why: 'Solo mientras pellizcas. La transcripción se hace en el propio Mac.' },
    }[kind];
    const statuses: PermissionKind[] = kind === 'dictation' ? ['microphone', 'speech'] : [kind];
    const granted = statuses.every((k) => perms[k] === 'granted');
    const denied = statuses.some((k) => perms[k] === 'denied' || perms[k] === 'restricted');
    const action = granted
      ? chip('Permitido', 'ok')
      : denied
        ? button('Abrir Ajustes', () => helper('openSettings', { pane: statuses.find((k) => perms[k] !== 'granted') }), 'secondary')
        : button(
            'Permitir',
            async (e) => {
              const b = e.currentTarget as HTMLButtonElement;
              b.disabled = true;
              b.textContent = 'Esperando…';
              for (const k of statuses) if (perms[k] !== 'granted') await helper('requestPermission', { kind: k }, 120_000).catch(() => {});
              const p = await helper<Permissions>('permissions').catch(() => perms);
              perms = { ...perms, ...p };
              if (kind === 'accessibility' && perms.accessibility !== 'granted') {
                // macOS opens System Settings; we keep watching and update live.
                b.textContent = 'Actívalo en Ajustes…';
              } else renderPermissions();
            },
            'primary',
          );
    return h(
      'div',
      { class: `perm ${granted ? 'granted' : ''}` },
      badge(meta.symbol, meta.color, 34),
      h('div', { class: 'perm-text' }, h('div', { class: 'perm-title' }, meta.title, kind === 'dictation' ? h('span', { class: 'optional' }, 'Opcional') : null), h('div', { class: 'perm-why' }, meta.why)),
      h('div', { class: 'perm-action' }, action),
    );
  }

  function renderPermissions() {
    const ready = perms.camera === 'granted' && perms.accessibility === 'granted';
    content.replaceChildren(
      h(
        'div',
        { class: 'ob-narrow' },
        h('h2', {}, 'Tres permisos, ', h('em', {}, 'nada sale de tu Mac.')),
        h('p', { class: 'lead' }, 'Gesto funciona sin conexión. No hay cuentas, ni servidores, ni analíticas.'),
        h('div', { class: 'perms' }, permCard('camera'), permCard('accessibility'), permCard('dictation')),
        h(
          'div',
          { class: 'ob-actions end' },
          button('Atrás', () => go('welcome'), 'plain'),
          button(ready ? 'Continuar' : 'Continuar sin todos', () => go('calibrate'), ready ? 'primary' : 'secondary', { disabled: perms.camera !== 'granted' && isTauri }),
        ),
      ),
    );
  }

  // ─────────────────────────────── 3 ───────────────────────────────
  function calibrate() {
    const steps = [
      { id: 'palm', text: 'Enseña la palma a la cámara', done: false },
      { id: 'pinch', text: 'Ahora pellizca (pulgar + índice)', done: false },
    ];
    const items = steps.map((s) => h('li', { dataset: { id: s.id } }, h('span', { class: 'check' }, icon('checkmark', { size: 12, weight: 'bold' })), s.text));
    let openSince = 0;
    const mark = (id: string) => {
      const s = steps.find((x) => x.id === id)!;
      if (s.done) return;
      s.done = true;
      items.find((i) => i.dataset.id === id)?.classList.add('done');
      if (steps.every((x) => x.done)) setTimeout(() => go('dictate'), 700);
    };
    const session = new PracticeSession({
      onFrame: (_f, st) => {
        if (st.pose === 'open') {
          openSince ||= performance.now();
          if (performance.now() - openSince > 500) mark('palm');
        } else openSince = 0;
      },
      onGesture: (e) => {
        if (e.type === 'pinch-start' && steps[0].done) mark('pinch');
      },
    });
    const status = h('p', { class: 'muted small' }, 'Abriendo la cámara…');
    session
      .start()
      .then(() => (status.textContent = 'Si no te ve, acércate un poco o mejora la luz.'))
      .catch(() => (status.textContent = 'No he podido abrir la cámara. Revisa el permiso en Ajustes del Sistema.'));
    content.replaceChildren(
      h(
        'div',
        { class: 'ob-split' },
        h('div', { class: 'ob-stage big' }, session.view),
        h(
          'div',
          { class: 'ob-copy' },
          h('h2', {}, 'Hola, ', h('em', {}, 'mano.')),
          h('p', { class: 'lead' }, 'Ponte cómodo, a un brazo de la pantalla.'),
          h('ul', { class: 'checklist' }, ...items),
          status,
          h('div', { class: 'ob-actions' }, button('Saltar', () => go('dictate'), 'plain')),
        ),
      ),
    );
  }

  // ─────────────────────────────── 4 ───────────────────────────────
  function dictate() {
    const area = h('textarea', { class: 'ob-textarea', placeholder: 'Aquí aparecerá lo que digas…', rows: 3 });
    const live = h('div', { class: 'ob-live' });
    const next = button('Siguiente', () => go('done'), 'secondary');
    const canDictate = perms.microphone === 'granted' && perms.speech === 'granted';
    const session = new PracticeSession({
      onAction: (a) => {
        if (a.kind === 'dictation-start') {
          area.focus();
          live.textContent = 'Escuchando…';
          live.classList.add('on');
        }
        if (a.kind === 'dictation-end') {
          live.classList.remove('on');
          if (a.text) {
            live.textContent = '';
            next.className = 'btn primary';
            next.textContent = '¡Perfecto! Siguiente';
          } else live.textContent = a.error ? 'Algo falló: revisa los permisos de dictado.' : 'No te he oído. Prueba otra vez.';
        }
        if (a.kind === 'dictation-cancel') live.classList.remove('on');
      },
      onPartial: (t) => (live.textContent = t),
    });
    void session.start().catch(() => {});
    content.replaceChildren(
      h(
        'div',
        { class: 'ob-split' },
        h('div', { class: 'ob-stage' }, session.view),
        h(
          'div',
          { class: 'ob-copy' },
          h('h2', {}, 'Tu primer ', h('em', {}, 'dictado.')),
          h('p', { class: 'lead' }, settings.get().dictationMode === 'hold' ? 'Pellizca y mantén mientras hablas. Suelta para escribir.' : 'Pellizca para empezar a hablar y otra vez para terminar.'),
          canDictate || !isTauri
            ? h('div', { class: 'ob-dictation' }, area, live)
            : h('p', { class: 'note' }, icon('exclamationmark.triangle.fill', { size: 14 }), ' Activa Micrófono y voz para dictar. Puedes hacerlo más tarde en Ajustes.'),
          h('div', { class: 'ob-actions' }, button('Atrás', () => go('calibrate'), 'plain'), next),
        ),
      ),
    );
    setTimeout(() => area.focus(), 300);
  }

  // ─────────────────────────────── 5 ───────────────────────────────
  function done() {
    const secs = Math.round((performance.now() - t0) / 1000);
    content.replaceChildren(
      h(
        'div',
        { class: 'ob-narrow' },
        h('h2', {}, 'Listo. ', h('em', {}, 'Así de fácil.')),
        h('p', { class: 'lead' }, `Configurado en ${secs} s. Gesto vive en la barra de menús, arriba a la derecha.`),
        h(
          'div',
          { class: 'gesture-grid' },
          ...GESTURES.map((g) =>
            h(
              'div',
              { class: 'gcard', style: { '--c': g.color } as any },
              h('div', { class: 'gcard-icon' }, icon(g.symbol, { size: 22 })),
              h('div', { class: 'gcard-name' }, g.name),
              h('div', { class: 'gcard-action' }, g.action),
            ),
          ),
        ),
        h('p', { class: 'muted small center' }, 'Pausa cuando quieras con ', h('kbd', {}, '⌥'), h('kbd', {}, '⌘'), h('kbd', {}, 'G'), ' o desde el icono de la barra de menús.'),
        h(
          'div',
          { class: 'ob-actions end' },
          button(
            'Empezar a usar Gesto',
            async () => {
              settings.update({ onboarded: true });
              if (isTauri) {
                const auto = await import('@tauri-apps/plugin-autostart');
                if (settings.get().launchAtLogin) await auto.enable().catch(() => {});
              }
              onFinish();
              if (isTauri) await invoke('hide_main');
            },
            'primary',
            { autofocus: true },
          ),
        ),
      ),
    );
  }

  go('welcome');
  return () => {
    stopPractice();
    cleanups.forEach((c) => c());
  };
}
