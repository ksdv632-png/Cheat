// SVG-радар характеристик техніки (power / flexibility / speed / risk / technicality, шкала 0..5).
// Стилі — у css/pages/technique.css (класи .tp-radar*).
const NS = 'http://www.w3.org/2000/svg';

export const RADAR_AXES = [
  { key: 'power', label: 'Сила' },
  { key: 'flexibility', label: 'Гнучкість' },
  { key: 'speed', label: 'Швидкість' },
  { key: 'risk', label: 'Ризик' },
  { key: 'technicality', label: 'Техніка' },
];

const el = (name, attrs = {}, text) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};

/** Чи є в техніки радар (хоч одне числове поле). */
export const hasRadar = (r) => !!r && RADAR_AXES.some((a) => typeof r[a.key] === 'number');

/**
 * @param {Record<string, number>} radar  значення 0..5
 * @param {{ max?: number }} o
 * @returns {SVGSVGElement}
 */
export function renderRadar(radar, { max = 5 } = {}) {
  const W = 360, H = 285, cx = W / 2, cy = 140, R = 88;
  const n = RADAR_AXES.length;
  const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i, k) => [cx + Math.cos(ang(i)) * R * k, cy + Math.sin(ang(i)) * R * k];
  const val = (a) => Math.min(Math.max(Number(radar?.[a.key]) || 0, 0), max);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'tp-radar', role: 'img' });
  svg.setAttribute('aria-label', 'Характеристики: ' + RADAR_AXES.map((a) => `${a.label} ${val(a)} з ${max}`).join(', '));

  // кільця
  for (let r = 1; r <= max; r++) {
    const pts = RADAR_AXES.map((_, i) => pt(i, r / max).map((x) => x.toFixed(1)).join(',')).join(' ');
    svg.append(el('polygon', { points: pts, class: 'tp-radar-ring' + (r === max ? ' outer' : '') }));
  }
  // осі
  RADAR_AXES.forEach((_, i) => { const [x, y] = pt(i, 1); svg.append(el('line', { x1: cx, y1: cy, x2: x.toFixed(1), y2: y.toFixed(1), class: 'tp-radar-axis' })); });

  // область значень
  const g = el('g', { class: 'tp-radar-data' });
  g.style.transformOrigin = `${cx}px ${cy}px`;
  const poly = RADAR_AXES.map((a, i) => pt(i, val(a) / max).map((x) => x.toFixed(1)).join(',')).join(' ');
  g.append(el('polygon', { points: poly, class: 'tp-radar-area' }));
  RADAR_AXES.forEach((a, i) => {
    const [x, y] = pt(i, val(a) / max);
    const dot = el('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 4.2, class: 'tp-radar-dot' });
    dot.append(el('title', {}, `${a.label}: ${val(a)} з ${max}`));
    g.append(dot);
  });
  svg.append(g);

  // підписи
  RADAR_AXES.forEach((a, i) => {
    const [x, y] = pt(i, 1.2);
    const cos = Math.cos(ang(i));
    const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
    const t = el('text', { x: x.toFixed(1), y: (y - 2).toFixed(1), 'text-anchor': anchor, class: 'tp-radar-label' }, a.label);
    const v = el('text', { x: x.toFixed(1), y: (y + 14).toFixed(1), 'text-anchor': anchor, class: 'tp-radar-value' }, `${val(a)}/${max}`);
    svg.append(t, v);
  });
  return svg;
}
