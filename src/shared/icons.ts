/**
 * Icons are real SF Symbols on macOS: the native helper renders them to PNG and we use the
 * PNG as a CSS mask, so they take `currentColor` (accent color, dark mode, …).
 * In a browser (design review) a small set of hand-drawn SVG equivalents stands in.
 */
import { helper, isTauri } from '../platform/bridge';

const cache = new Map<string, Promise<string | null>>();

const FALLBACK: Record<string, string> = {
  'hand.raised.fill':
    '<path d="M8 21c-2.5-1.6-4-4.2-4-7.4V9.5a1.4 1.4 0 0 1 2.8 0V13h.7V5.2a1.4 1.4 0 0 1 2.8 0V12h.7V3.6a1.4 1.4 0 0 1 2.8 0V12h.7V5a1.4 1.4 0 0 1 2.8 0v9.6c0 3.9-2.9 7.4-6.8 7.4H9.8c-.6 0-1.2-.4-1.8-1z" fill="currentColor"/>',
  'hand.pinch':
    '<path d="M6 19c3-1 5.4-3 6.2-5.4M5 6c4 .6 7.4 3.5 8 7" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="17.5" cy="13" r="2.2" fill="currentColor"/>',
  'hand.thumbsup.fill':
    '<path d="M3 10h3.4v11H3zM8.4 21V10.2l4.3-6.5c.6-.9 2.1-.6 2.2.5.1.6 0 1.2-.2 1.8L13.6 9H19c1.3 0 2.2 1.2 1.9 2.4l-1.8 7.6c-.3 1.2-1.3 2-2.5 2z" fill="currentColor"/>',
  'hand.draw':
    '<path d="M4 12h12m0 0-4-4m4 4-4 4" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 5v14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  'hand.raised.fingers.spread':
    '<path d="M7 12V6.5M10.3 11V4M13.7 11V4.5M17 12.5V8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M5.5 12.5c0 5 2.6 8 6.5 8s6.5-3 6.5-7.5" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
  'hand.point.up.left.fill':
    '<path d="M9 13V4.5a1.5 1.5 0 0 1 3 0V11h.5a1.3 1.3 0 0 1 2.6 0v.5a1.3 1.3 0 0 1 2.6.4v.6a1.3 1.3 0 0 1 2.3.9V15c0 3.9-2.8 6-6.3 6h-1.2c-2 0-3.3-.8-4.6-2.6L5.3 15a1.4 1.4 0 0 1 2.3-1.6z" fill="currentColor"/>',
  'cursorarrow.click':
    '<path d="M9 8l9 4-4 1.3L12.7 17z" fill="currentColor"/><path d="M6 3.5 7 5.5M3 7l2 .8M3.5 11l2-.6M9.5 3l-.2 2.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  'rectangle.3.group':
    '<rect x="3" y="4" width="8" height="7" rx="1.6" fill="currentColor"/><rect x="13" y="4" width="8" height="7" rx="1.6" fill="currentColor"/><rect x="7" y="13" width="10" height="7" rx="1.6" fill="currentColor"/>',
  waveform:
    '<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  'text.cursor':
    '<path d="M9 4h6M9 20h6M12 4v16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  return: '<path d="M20 5v6a3 3 0 0 1-3 3H5m0 0 4-4m-4 4 4 4" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  'arrow.right.square':
    '<rect x="3" y="3" width="18" height="18" rx="4" stroke="currentColor" stroke-width="2" fill="none"/><path d="M8 12h8m-3-3 3 3-3 3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  'arrow.left.square':
    '<rect x="3" y="3" width="18" height="18" rx="4" stroke="currentColor" stroke-width="2" fill="none"/><path d="M16 12H8m3-3-3 3 3 3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  'rectangle.righthalf.inset.filled.arrow.right':
    '<rect x="2" y="5" width="16" height="14" rx="3" stroke="currentColor" stroke-width="2" fill="none"/><rect x="10" y="8" width="5" height="8" rx="1" fill="currentColor"/><path d="M20 9l2 3-2 3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  'rectangle.lefthalf.inset.filled.arrow.left':
    '<rect x="6" y="5" width="16" height="14" rx="3" stroke="currentColor" stroke-width="2" fill="none"/><rect x="9" y="8" width="5" height="8" rx="1" fill="currentColor"/><path d="M4 9l-2 3 2 3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  'macwindow.on.rectangle':
    '<rect x="6" y="3" width="15" height="12" rx="2.5" stroke="currentColor" stroke-width="2" fill="none"/><rect x="3" y="9" width="15" height="12" rx="2.5" fill="currentColor"/>',
  'arrow.uturn.backward':
    '<path d="M9 14 4 9l5-5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 9h10a6 6 0 0 1 0 12h-3" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>',
  xmark: '<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  checkmark: '<path d="M5 12.5 10 17 19 7" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  'checkmark.circle.fill':
    '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M7.5 12.5 10.5 15.5 16.5 9" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  'camera.fill':
    '<path d="M4 7h3l1.6-2h6.8L17 7h3a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-10A1.5 1.5 0 0 1 4 7z" fill="currentColor"/><circle cx="12" cy="13" r="3.6" fill="#fff" opacity=".9"/>',
  'mic.fill':
    '<rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  accessibility:
    '<circle cx="12" cy="4.6" r="2.2" fill="currentColor"/><path d="M4.5 8.5 12 10l7.5-1.5M12 10v5l-3.2 6M12 15l3.2 6" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  'chevron.up.chevron.down':
    '<path d="M7 9l5-5 5 5M7 15l5 5 5-5" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  'lock.shield.fill':
    '<path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z" fill="currentColor"/><rect x="9" y="11" width="6" height="5" rx="1" fill="#fff"/><path d="M10 11V9.5a2 2 0 0 1 4 0V11" stroke="#fff" stroke-width="1.5" fill="none"/>',
  gearshape:
    '<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" stroke="currentColor" stroke-width="2" fill="none"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  'slider.horizontal.3':
    '<path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="6" r="2.4" fill="currentColor"/><circle cx="16" cy="12" r="2.4" fill="currentColor"/><circle cx="10" cy="18" r="2.4" fill="currentColor"/>',
  'nosign':
    '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.2" fill="none"/><path d="M5.6 5.6l12.8 12.8" stroke="currentColor" stroke-width="2.2"/>',
  'stethoscope':
    '<path d="M6 3v6a4 4 0 0 0 8 0V3M10 13v2a5 5 0 0 0 10 0v-2" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="20" cy="11" r="2" fill="currentColor"/>',
  'info.circle':
    '<circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="2" fill="none"/><path d="M12 11v6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="7.5" r="1.3" fill="currentColor"/>',
  'pause.fill': '<rect x="6" y="4" width="4" height="16" rx="1.2" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1.2" fill="currentColor"/>',
  'play.fill': '<path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5z" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  minus: '<path d="M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  'video.slash.fill':
    '<rect x="2.5" y="7" width="13" height="10" rx="2" fill="currentColor"/><path d="M17 10.5 21.5 8v8L17 13.5z" fill="currentColor"/><path d="M3 3l18 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  'arrow.triangle.2.circlepath':
    '<path d="M4 11a8 8 0 0 1 14-4.5M20 13a8 8 0 0 1-14 4.5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M18 3v4h-4M6 21v-4h4" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  'exclamationmark.triangle.fill':
    '<path d="M12 3 2 20h20z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 9.5v5" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.1" fill="#fff"/>',
  'keyboard':
    '<rect x="2.5" y="6" width="19" height="12" rx="2.5" stroke="currentColor" stroke-width="2" fill="none"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
};

function svgDataUrl(name: string): string | null {
  const body = FALLBACK[name];
  if (!body) return null;
  // Elements drawn in #fff are cut-outs (like the lens of camera.fill): move them into an SVG mask.
  const parts = body.match(/<[^>]+\/>/g) ?? [];
  const solid = parts.filter((p) => !p.includes('#fff')).join('').replaceAll('currentColor', '#000');
  const cuts = parts.filter((p) => p.includes('#fff')).join('').replaceAll('#fff', '#000').replaceAll('currentColor', '#000');
  const svg = cuts
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><defs><mask id="c" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/>${cuts}</mask></defs><g mask="url(#c)">${solid}</g></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">${solid}</svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

function load(name: string, weight: string): Promise<string | null> {
  const key = `${name}:${weight}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      isTauri
        ? helper<{ png: string }>('symbol', { name, size: 48, weight })
            .then((r) => `url("data:image/png;base64,${r.png}")`)
            .catch(() => svgDataUrl(name))
        : Promise.resolve(svgDataUrl(name)),
    );
  }
  return cache.get(key)!;
}

/** Creates an icon element that renders the SF Symbol `name`, tinted with currentColor. */
export function icon(name: string, opts: { size?: number; weight?: string; className?: string } = {}): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = `sf ${opts.className ?? ''}`.trim();
  el.setAttribute('aria-hidden', 'true');
  const size = opts.size ?? 16;
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  void load(name, opts.weight ?? 'medium').then((url) => {
    if (!url) return;
    el.style.maskImage = url;
    el.style.webkitMaskImage = url;
  });
  return el;
}
