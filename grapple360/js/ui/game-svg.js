// Маленькі SVG-хелпери: елемент, кільце прогресу.
const NS = 'http://www.w3.org/2000/svg';

/** s('circle', {cx:10, r:4}, …діти) → SVGElement */
export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/**
 * Кільце прогресу. Повертає { el, arc, set(pct, color?) }.
 * Дуга починається зверху й іде за годинниковою стрілкою.
 */
export function ring({ size = 200, stroke = 14, pct = 0, color = 'var(--accent)', track = 'var(--surface-3)', label = '' } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, mid = size / 2;
  const arc = s('circle', {
    class: 'gm-ring-arc', cx: mid, cy: mid, r, fill: 'none', stroke: color, 'stroke-width': stroke, 'stroke-linecap': 'round',
    'stroke-dasharray': c, 'stroke-dashoffset': c * (1 - Math.min(1, Math.max(0, pct))), transform: `rotate(-90 ${mid} ${mid})`,
  });
  const el = s('svg', { class: 'gm-ring', viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: label ? 'img' : null, 'aria-label': label || null, 'aria-hidden': label ? null : 'true' },
    s('circle', { cx: mid, cy: mid, r, fill: 'none', stroke: track, 'stroke-width': stroke }), arc);
  return {
    el, arc, circumference: c,
    set(p, col) { arc.setAttribute('stroke-dashoffset', c * (1 - Math.min(1, Math.max(0, p)))); if (col) arc.setAttribute('stroke', col); },
  };
}
