/** Minimal DOM toolkit with macOS-style controls. No framework: fast, small, predictable. */
import { icon } from '../shared/icons';

type Child = Node | string | null | undefined | false;
type Props = Record<string, any>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) el.style.setProperty(sk, String(sv));
        else (el.style as any)[sk] = sv;
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') (el as any)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** NSSwitch-style toggle. */
export function toggle(value: boolean, onChange: (v: boolean) => void, label?: string) {
  const input = h('input', { type: 'checkbox', role: 'switch', checked: value, 'aria-label': label });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'switch' }, input, h('span', { class: 'knob' }));
}

/** Slider with tick labels at both ends. */
export function slider(value: number, onChange: (v: number) => void, opts: { min?: string; max?: string; label?: string } = {}) {
  const input = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(value), 'aria-label': opts.label });
  const paint = () => input.style.setProperty('--v', `${Number(input.value) * 100}%`);
  paint();
  input.addEventListener('input', () => {
    paint();
    onChange(Number(input.value));
  });
  return h(
    'div',
    { class: 'slider' },
    opts.min ? h('span', { class: 'tick' }, opts.min) : null,
    input,
    opts.max ? h('span', { class: 'tick' }, opts.max) : null,
  );
}

/** NSSegmentedControl. */
export function segmented<T extends string>(options: { value: T; label: string }[], value: T, onChange: (v: T) => void) {
  const wrap = h('div', { class: 'segmented', role: 'radiogroup' });
  const indicator = h('span', { class: 'seg-indicator' });
  wrap.append(indicator);
  const buttons = options.map((o) =>
    h(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': String(o.value === value),
        onclick: () => {
          value = o.value;
          sync();
          onChange(o.value);
        },
      },
      o.label,
    ),
  );
  wrap.append(...buttons);
  const sync = () => {
    const i = options.findIndex((o) => o.value === value);
    buttons.forEach((b, j) => b.setAttribute('aria-checked', String(i === j)));
    indicator.style.setProperty('--i', String(i));
    indicator.style.setProperty('--n', String(options.length));
  };
  sync();
  return wrap;
}

/** Pop-up button (native <select> styled like NSPopUpButton). */
export function popup(options: { value: string; label: string }[], value: string, onChange: (v: string) => void) {
  const sel = h('select', { class: 'popup' }, ...options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  sel.addEventListener('change', () => onChange(sel.value));
  return h('div', { class: 'popup-wrap' }, sel, h('span', { class: 'chev' }, icon('chevron.up.chevron.down', { size: 9, weight: 'bold' })));
}

export function button(label: string | Node, onClick: (e: MouseEvent) => void, kind: 'primary' | 'secondary' | 'plain' | 'danger' = 'secondary', extra: Props = {}) {
  return h('button', { type: 'button', class: `btn ${kind}`, onclick: onClick, ...extra }, label);
}

/** A grouped inset list, like System Settings. */
export function group(title: string | null, rows: Node[], footer?: string | Node) {
  return h(
    'section',
    { class: 'group' },
    title ? h('h3', { class: 'group-title' }, title) : null,
    h('div', { class: 'group-box' }, ...rows),
    footer ? h('p', { class: 'group-footer' }, footer) : null,
  );
}

export function row(label: string | Node, control: Node | null, opts: { sub?: string; icon?: Node; tall?: boolean } = {}) {
  return h(
    'div',
    { class: `row ${opts.tall ? 'tall' : ''}` },
    opts.icon ? h('div', { class: 'row-icon' }, opts.icon) : null,
    h('div', { class: 'row-label' }, h('div', { class: 'row-title' }, label), opts.sub ? h('div', { class: 'row-sub' }, opts.sub) : null),
    control ? h('div', { class: 'row-control' }, control) : null,
  );
}

/** Tinted rounded-square icon badge (System Settings sidebar style). */
export function badge(symbol: string, color: string, size = 26) {
  const b = h('span', { class: 'badge', style: { background: color, width: `${size}px`, height: `${size}px` } });
  b.append(icon(symbol, { size: Math.round(size * 0.6), weight: 'semibold' }));
  return b;
}

/** Keycap chips for shortcuts: "Alt+Command+G" → ⌥ ⌘ G */
export function keycaps(acc: string) {
  const map: Record<string, string> = { Alt: '⌥', Option: '⌥', Command: '⌘', Cmd: '⌘', CommandOrControl: '⌘', Shift: '⇧', Control: '⌃', Ctrl: '⌃' };
  return h('span', { class: 'keycaps' }, ...acc.split('+').map((k) => h('kbd', {}, map[k] ?? k.toUpperCase())));
}

export function chip(text: string, tone: 'ok' | 'warn' | 'neutral' | 'bad') {
  return h('span', { class: `chip ${tone}` }, text);
}
