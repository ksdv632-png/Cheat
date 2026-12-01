// SVG-граф позицій: вузли-пілюлі, ребра-криві за категоріями, панорама/зум, підсвітка сусідів, шлях, слід гри.
// Використовується і на сторінці «Карта позицій» (повний режим), і в симуляторі ролла (mini — міні-карта ліній).
import { loadCSS } from '../core/dom.js';
import { FAMILIES } from '../data/position-layout.js';
import { CATEGORIES } from '../data/meta.js';
import { orderedNodes } from './graph-model.js';

loadCSS('css/pages/graph.css');

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) el.setAttribute(k, v);
  for (const c of kids.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
let UID = 0;

const LANE_GAP = 34;
export const edgeWidth = (count) => Math.min(8, 1.5 + 1.5 * Math.log2(Math.max(1, count)));
const hashSign = (str) => { let x = 0; for (const c of str) x = (x * 31 + c.charCodeAt(0)) | 0; return x & 1 ? 1 : -1; };

/** Точка на межі прямокутника вузла в напрямку (tx,ty). */
function boundary(n, tx, ty, pad = 3, round = false) {
  const dx = tx - n.x, dy = ty - n.y;
  if (!dx && !dy) return [n.x, n.y];
  if (round) { const d = Math.hypot(dx, dy); return [n.x + (dx / d) * pad, n.y + (dy / d) * pad]; }
  const hw = n.w / 2 + pad, hh = n.h / 2 + pad;
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return [n.x + dx * t, n.y + dy * t];
}

const pillPath = (w, h) => { const r = h / 2; return `M${r},0 H${w - r} A${r},${r} 0 0 1 ${w - r},${h} H${r} A${r},${r} 0 0 1 ${r},0 Z`; };

/** Геометрія ребра між двома вузлами. Повертає { d, mx, my }. */
export function edgeGeometry(a, b, lane, { mini = false, extraOffset = 0 } = {}) {
  if (a === b) {
    const r = 24 + 12 * lane.i, top = a.y - a.h / 2;
    const x1 = a.x - 16, x2 = a.x + 16;
    return { d: `M${x1},${top} C${x1 - r * 0.7},${top - r * 1.7} ${x2 + r * 0.7},${top - r * 1.7} ${x2},${top}`, mx: a.x, my: top - r * 1.28, loop: true };
  }
  const canon = a.id < b.id ? [a, b] : [b, a];
  const vx = canon[1].x - canon[0].x, vy = canon[1].y - canon[0].y;
  const vd = Math.hypot(vx, vy) || 1;
  const nx = -vy / vd, ny = vx / vd;
  const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const bow = lane.n === 1 ? 0.07 * dist * hashSign(`${canon[0].id}${canon[1].id}`) : 0;
  const off = (lane.i - (lane.n - 1) / 2) * LANE_GAP + bow + extraOffset;
  const cx = (a.x + b.x) / 2 + nx * off, cy = (a.y + b.y) / 2 + ny * off;
  const pad = mini ? 11 : 3;
  const [sx, sy] = boundary(a, cx, cy, pad, mini);
  const [ex, ey] = boundary(b, cx, cy, pad + (mini ? 2 : 1), mini);
  return { d: `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`, mx: 0.25 * sx + 0.5 * cx + 0.25 * ex, my: 0.25 * sy + 0.5 * cy + 0.25 * ey };
}

export class PositionGraph {
  /**
   * @param {HTMLElement} container
   * @param {{mini?:boolean, controls?:boolean, flow?:boolean, label?:string,
   *   onSelect?:(id:string)=>void, onEdge?:(edge:object)=>void, onBackground?:()=>void, edgeTip?:(edge:object)=>Node|string}} opts
   */
  constructor(container, opts = {}) {
    this.opts = { mini: false, controls: true, flow: true, label: 'Карта позицій греплінгу', ...opts };
    this.mini = !!this.opts.mini;
    this.uid = ++UID;
    this.container = container;
    this.sel = null; this.hover = null; this.selEdge = null; this.pathSteps = null;
    this.view = { k: 1, x: 0, y: 0 };
    this.fitK = 1; this.userMoved = false;
    this.getStatus = () => 'new';
    this.nodeEls = new Map(); this.edgeEls = new Map();
    this._tween = 0;
    this._build();
  }

  // ---------------------------------------------------------------- побудова
  _build() {
    const { mini } = this;
    this.wrap = document.createElement('div');
    this.wrap.className = 'pg-wrap' + (mini ? ' pg-mini' : '');
    this.svg = s('svg', { class: 'pg' + (this.opts.flow ? ' pg-flow' : ''), role: 'group', 'aria-label': this.opts.label, tabindex: mini ? null : '0', 'data-mini': mini ? '1' : null });
    const defs = s('defs');
    for (const c of CATEGORIES) {
      defs.append(s('marker', { id: `pg${this.uid}-a-${c.id}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: mini ? 14 : 11, markerHeight: mini ? 14 : 11, markerUnits: 'userSpaceOnUse', orient: 'auto' },
        s('path', { d: 'M0,0.5 L10,5 L0,9.5 L2.6,5 z', fill: c.color })));
    }
    for (const [id, color] of [['me', 'var(--fighter-a)'], ['opp', 'var(--fighter-b)'], ['stay', 'var(--muted)'], ['path', 'var(--accent)']]) {
      defs.append(s('marker', { id: `pg${this.uid}-t-${id}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: mini ? 26 : 16, markerHeight: mini ? 26 : 16, markerUnits: 'userSpaceOnUse', orient: 'auto' },
        s('path', { d: 'M0,0.5 L10,5 L0,9.5 L2.6,5 z', fill: color })));
    }
    this.vp = s('g', { class: 'pg-vp' });
    this.layers = {
      clusters: s('g', { class: 'pg-clusters' }), edges: s('g', { class: 'pg-edges' }), path: s('g', { class: 'pg-path' }),
      trail: s('g', { class: 'pg-trail' }), nodes: s('g', { class: 'pg-nodes' }),
    };
    this.vp.append(this.layers.clusters, this.layers.edges, this.layers.path, this.layers.trail, this.layers.nodes);
    this.svg.append(defs, this.vp);
    this.tip = document.createElement('div');
    this.tip.className = 'pg-tip'; this.tip.hidden = true; this.tip.setAttribute('role', 'tooltip');
    this.wrap.append(this.svg, this.tip);
    if (this.opts.controls && !mini) this.wrap.append(this._controls());
    this.container.append(this.wrap);

    this._bindPan();
    this._ro = new ResizeObserver(() => this._onResize());
    this._ro.observe(this.wrap);
  }

  _controls() {
    const mk = (txt, label, fn, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pg-btn ' + cls; b.textContent = txt; b.title = label; b.setAttribute('aria-label', label);
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    const box = document.createElement('div');
    box.className = 'pg-ctrl';
    box.append(mk('+', 'Збільшити (+)', () => this.zoomBy(1.35)), mk('−', 'Зменшити (−)', () => this.zoomBy(1 / 1.35)), mk('⤢', 'Показати всю карту (0)', () => this.fit(true), 'fit'));
    return box;
  }

  /** Підставити модель (graph-model.buildModel). Вузли будуються один раз; ребра — щоразу. */
  setModel(model) {
    const first = !this.model;
    const nodeSetChanged = !this.model || this.model.nodes.size !== model.nodes.size || [...model.nodes.keys()].some((k) => !this.model.nodes.has(k));
    this.model = model;
    if (nodeSetChanged) this._buildStatic();
    else for (const n of model.nodes.values()) { const old = this.nodeEls.get(n.id); if (old) old.n = n; }
    this._syncNodeWidths();
    this._buildEdges();
    this._updateNodes();
    this._refreshHL();
    if (first) { this._onResize(true); }
  }

  _buildStatic() {
    const m = this.model;
    this.layers.clusters.replaceChildren();
    this.layers.nodes.replaceChildren();
    this.nodeEls.clear();
    for (const c of m.clusters) {
      const col = FAMILIES[c.family]?.color || '#7f8fab';
      const g = s('g', { class: 'cluster', 'data-family': c.family },
        s('rect', { x: c.x, y: c.y, width: c.w, height: c.h, rx: 20, fill: col, 'fill-opacity': 0.06, stroke: col, 'stroke-opacity': 0.28 }),
        s('text', { class: 'cluster-label', x: c.x + 16, y: c.y + 26, fill: col }, c.label));
      this.layers.clusters.append(g);
    }
    for (const n of orderedNodes(m)) {
      const fam = FAMILIES[n.family]?.color || '#7f8fab';
      const el = this.mini ? this._miniNode(n, fam) : this._fullNode(n, fam);
      this.layers.nodes.append(el.g);
      this.nodeEls.set(n.id, { n, ...el });
    }
  }

  _fullNode(n, fam) {
    const g = s('g', { class: 'node', tabindex: '0', role: 'button', 'data-id': n.id, 'data-family': n.family });
    const bg = s('rect', { class: 'node-bg', rx: 12, stroke: fam });
    const cov = s('path', { class: 'node-cov', pathLength: 100, 'stroke-dasharray': '0 100' });
    const dot = s('circle', { class: 'node-dot', cx: 15, cy: n.h / 2, r: 4.5, fill: fam });
    const label = s('text', { class: 'node-label', x: 27, y: n.h / 2 + 0.5 }, n.label);
    const badge = s('g', { class: 'node-badge' }, s('circle', { r: 9 }), s('text', { y: 0.5 }, '0'));
    g.append(bg, cov, dot, label, badge);
    this._bindNode(g, n);
    return { g, bg, cov, dot, label, badge };
  }

  _miniNode(n, fam) {
    const g = s('g', { class: 'node', 'data-id': n.id, 'data-family': n.family, transform: `translate(${n.x} ${n.y})` });
    const ring = s('circle', { class: 'node-ring', r: 26 });
    const dot = s('circle', { class: 'node-dot', r: 9, fill: fam });
    const label = s('text', { class: 'node-label', y: -17 }, n.label);
    g.append(ring, dot, label);
    return { g, ring, dot, label };
  }

  /** Ширина пілюлі = виміряна ширина тексту (щоб не залежати від шрифту користувача). */
  _syncNodeWidths() {
    if (this.mini) { for (const { n } of this.nodeEls.values()) { n.w = 0; n.h = 0; } return; }
    this._measured = true;
    for (const e of this.nodeEls.values()) {
      const n = this.model.nodes.get(e.n.id);
      e.n = n;
      let tw = 0;
      try { tw = e.label.getComputedTextLength(); } catch { tw = 0; }
      if (tw <= 4) this._measured = false;
      if (tw > 4) n.w = Math.max(88, Math.ceil(tw + 27 + 16));
      e.bg.setAttribute('width', n.w); e.bg.setAttribute('height', n.h);
      e.cov.setAttribute('d', pillPath(n.w, n.h));
      e.badge.setAttribute('transform', `translate(${n.w - 4} 3)`);
      e.g.setAttribute('transform', `translate(${n.x - n.w / 2} ${n.y - n.h / 2})`);
    }
  }

  _bindNode(g, n) {
    const id = n.id;
    g.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') { this.hover = id; this._refreshHL(); } });
    g.addEventListener('pointerleave', () => { if (this.hover === id) { this.hover = null; this._refreshHL(); } });
    g.addEventListener('focus', () => { this.hover = id; this._refreshHL(); });
    g.addEventListener('blur', () => { if (this.hover === id) { this.hover = null; this._refreshHL(); } });
    g.addEventListener('click', (e) => { e.stopPropagation(); if (this._suppress) return; this.opts.onSelect?.(id); });
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.opts.onSelect?.(id); }
    });
  }

  _buildEdges() {
    const m = this.model;
    const g = this.layers.edges;
    g.replaceChildren();
    this.edgeEls.clear();
    if (this.mini) return;
    for (const e of m.edges) {
      const a = m.nodes.get(e.from), b = m.nodes.get(e.to);
      const geo = edgeGeometry(a, b, e.lane);
      const color = CATEGORIES.find((c) => c.id === e.cat)?.color || '#7f8fab';
      const w = edgeWidth(e.count);
      const grp = s('g', { class: 'edge', 'data-key': e.key, 'data-from': e.from, 'data-to': e.to });
      const line = s('path', { class: 'edge-line', d: geo.d, stroke: color, 'stroke-width': w.toFixed(1), 'marker-end': `url(#pg${this.uid}-a-${e.cat})` });
      const flow = s('path', { class: 'edge-flow', d: geo.d, 'stroke-width': Math.max(1.4, Math.min(3, w * 0.55)).toFixed(1) });
      const hit = s('path', { class: 'edge-hit', d: geo.d, 'stroke-width': Math.max(14, w + 10) });
      grp.append(line, flow, hit);
      if (e.count > 1) grp.append(s('g', { class: 'edge-count', transform: `translate(${geo.mx.toFixed(1)} ${geo.my.toFixed(1)})` }, s('circle', { r: 9, fill: color }), s('text', { y: 0.5 }, e.count)));
      grp.addEventListener('pointerenter', (ev) => { if (ev.pointerType !== 'touch') this._showTip(e, ev); });
      grp.addEventListener('pointermove', (ev) => this._moveTip(ev));
      grp.addEventListener('pointerleave', () => this._hideTip());
      grp.addEventListener('click', (ev) => { ev.stopPropagation(); if (this._suppress) return; this.opts.onEdge?.(e); });
      g.append(grp);
      this.edgeEls.set(e.key, { e, g: grp });
    }
  }

  /** Оновити лічильники й кільця «покриття» на вузлах. */
  _updateNodes() {
    if (this.mini) return;
    for (const { n, g, cov, badge } of this.nodeEls.values()) {
      const nn = this.model.nodes.get(n.id) || n;
      const total = nn.allOut.length;
      const done = nn.allOut.filter((t) => ['learned', 'mastered'].includes(this.getStatus(t.id))).length;
      const pct = total ? (done / total) * 100 : 0;
      cov.setAttribute('stroke-dasharray', `${pct.toFixed(1)} ${(100 - pct).toFixed(1)}`);
      g.classList.toggle('is-empty', total === 0);
      g.classList.toggle('is-done', total > 0 && done === total);
      const shown = nn.out.length;
      badge.style.display = shown ? '' : 'none';
      badge.lastChild.textContent = String(shown);
      const filt = this.model.edges.length !== this.model.edgeCount || shown !== total;
      g.setAttribute('aria-label', `${nn.label}. Технік звідси: ${total}${total ? `, вивчено ${done}` : ''}. ${nn.allIn.length ? `Приходять: ${nn.allIn.length}.` : ''}${filt ? ' Фільтр активний.' : ''}`);
    }
  }

  /** Передати функцію статусу (id → 'new'|…) і перемалювати кільця покриття. */
  setStatusFn(fn) { this.getStatus = fn; this._updateNodes(); }
  refreshProgress() { this._updateNodes(); }

  // ---------------------------------------------------------------- підсвітка
  setSelected(id, { center = false } = {}) {
    this.sel = id || null; this.selEdge = null;
    for (const [k, e] of this.nodeEls) e.g.classList.toggle('is-sel', k === this.sel);
    this._refreshHL();
    if (center && id) this.centerOn(id);
  }
  setSelectedEdge(key) { this.selEdge = key || null; if (key) { this.sel = null; for (const e of this.nodeEls.values()) e.g.classList.remove('is-sel'); } this._refreshHL(); }
  setCurrent(id) {
    for (const [k, e] of this.nodeEls) e.g.classList.toggle('is-current', k === id);
  }

  _refreshHL() {
    const m = this.model;
    if (!m) return;
    let nodes = null, edges = null;
    if (this.pathSteps) {
      nodes = this._pathNodes; edges = new Set();
    } else if (this.selEdge && this.edgeEls.has(this.selEdge)) {
      const { e } = this.edgeEls.get(this.selEdge);
      nodes = new Set([e.from, e.to]); edges = new Set([e.key]);
    }
    const f = this.pathSteps ? null : (this.hover ?? this.sel);
    if (f && m.adj.has(f)) {
      nodes = new Set([f, ...m.adj.get(f).all]);
      edges = new Set(m.edges.filter((e) => e.from === f || e.to === f).map((e) => e.key));
    }
    this.svg.dataset.focus = nodes ? '1' : '';
    for (const [id, e] of this.nodeEls) e.g.classList.toggle('is-hl', !!nodes?.has(id));
    for (const [k, e] of this.edgeEls) e.g.classList.toggle('is-hl', !!edges?.has(k));
  }

  // ---------------------------------------------------------------- шлях («Покажи шлях»)
  /** steps: [{from, to, cat}] або null. */
  setPath(steps) {
    const layer = this.layers.path;
    layer.replaceChildren();
    this.pathSteps = steps && steps.length ? steps : null;
    this._pathNodes = new Set();
    if (this.pathSteps && this.model) {
      const seen = new Map();
      this.pathSteps.forEach((st, i) => {
        const a = this.model.nodes.get(st.from), b = this.model.nodes.get(st.to);
        if (!a || !b) return;
        this._pathNodes.add(st.from); this._pathNodes.add(st.to);
        const pk = a.id < b.id ? `${a.id}~${b.id}` : `${b.id}~${a.id}`;
        const idx = seen.get(pk) || 0; seen.set(pk, idx + 1);
        const geo = edgeGeometry(a, b, { i: a.id < b.id ? 0 : 1, n: 2 }, { extraOffset: idx * 30 });
        const color = CATEGORIES.find((c) => c.id === st.cat)?.color || '#ff7a3d';
        layer.append(
          s('path', { class: 'path-glow', d: geo.d, stroke: color }),
          s('path', { class: 'path-line', d: geo.d, stroke: color, 'marker-end': `url(#pg${this.uid}-t-path)` }),
          s('path', { class: 'path-flow', d: geo.d }),
          s('g', { class: 'path-num', transform: `translate(${geo.mx.toFixed(1)} ${geo.my.toFixed(1)})` }, s('circle', { r: 12 }), s('text', { y: 0.5 }, i + 1)),
        );
      });
    }
    this._refreshHL();
  }

  // ---------------------------------------------------------------- слід гри (mini)
  /** trail: [{from, to, kind:'me'|'opp'|'stay', n}] ; visited: Set id ; current: id */
  setTrail(trail, current) {
    const layer = this.layers.trail;
    layer.replaceChildren();
    const m = this.model;
    if (!m) return;
    const seenPair = new Map();
    const visited = new Set();
    trail.forEach((st) => {
      visited.add(st.from); visited.add(st.to);
      const a = m.nodes.get(st.from), b = m.nodes.get(st.to);
      if (!a || !b) return;
      if (a === b) {
        layer.append(s('circle', { class: `trail-stay trail-${st.kind}`, cx: a.x, cy: a.y, r: 19 }));
        return;
      }
      const pk = a.id < b.id ? `${a.id}~${b.id}` : `${b.id}~${a.id}`;
      const idx = seenPair.get(pk) || 0; seenPair.set(pk, idx + 1);
      const geo = edgeGeometry(a, b, { i: 0, n: 1 }, { mini: true, extraOffset: (a.id < b.id ? 1 : -1) * (idx * 34 + 18) });
      layer.append(
        s('path', { class: `trail trail-${st.kind}`, d: geo.d, 'marker-end': `url(#pg${this.uid}-t-${st.kind === 'stay' ? 'stay' : st.kind})` }),
        s('g', { class: `trail-num trail-${st.kind}`, transform: `translate(${geo.mx.toFixed(1)} ${geo.my.toFixed(1)})` }, s('circle', { r: 19 }), s('text', { y: 1 }, st.n)),
      );
    });
    if (current) visited.add(current);
    for (const [id, e] of this.nodeEls) {
      e.g.classList.toggle('is-visited', visited.has(id));
      e.g.classList.toggle('is-current', id === current);
    }
  }

  // ---------------------------------------------------------------- підказка над ребром
  _showTip(edge, ev) {
    if (!this.opts.edgeTip || this._dragging) return;
    const c = this.opts.edgeTip(edge);
    this.tip.replaceChildren(c.nodeType ? c : document.createTextNode(String(c)));
    this.tip.hidden = false;
    this._moveTip(ev);
  }
  _moveTip(ev) {
    if (this.tip.hidden) return;
    const r = this.wrap.getBoundingClientRect();
    let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 16;
    const tw = this.tip.offsetWidth, th = this.tip.offsetHeight;
    if (x + tw > r.width - 6) x = ev.clientX - r.left - tw - 14;
    if (y + th > r.height - 6) y = ev.clientY - r.top - th - 12;
    this.tip.style.transform = `translate(${Math.max(4, x)}px, ${Math.max(4, y)}px)`;
  }
  _hideTip() { this.tip.hidden = true; }

  // ---------------------------------------------------------------- панорама / зум
  _size() { return { w: this.wrap.clientWidth || 800, h: this.wrap.clientHeight || 520 }; }

  _apply() {
    const { k, x, y } = this.view;
    this.vp.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${k.toFixed(4)})`);
    this.svg.style.setProperty('--pg-k', k.toFixed(3));
  }

  _clamp(v) {
    const { w, h } = this._size();
    const W = (this.model?.width || 1000) * v.k, H = (this.model?.height || 700) * v.k, m = 70;
    v.x = Math.min(w - m, Math.max(m - W, v.x));
    v.y = Math.min(h - m, Math.max(m - H, v.y));
    return v;
  }

  _fitView() {
    const { w, h } = this._size();
    const W = this.model.width, H = this.model.height, pad = this.mini ? 4 : 14;
    const k = Math.max(0.2, Math.min((w - pad * 2) / W, (h - pad * 2) / H, 1.6));
    return { k, x: (w - W * k) / 2, y: (h - H * k) / 2 };
  }

  fit(animate = false) {
    if (!this.model) return;
    const v = this._fitView();
    this.fitK = v.k; this.userMoved = false;
    this._goto(v, animate);
  }

  _onResize(force = false) {
    if (!this.model) return;
    const { w, h } = this._size();
    if (w < 10 || h < 10) return;
    if (!this._measured && !this.mini) { this._syncNodeWidths(); this._buildEdges(); this._updateNodes(); this._refreshHL(); }
    if (force || !this.userMoved) { const v = this._fitView(); this.fitK = v.k; this.view = v; this._apply(); }
    else { this.fitK = this._fitView().k; this._clamp(this.view); this._apply(); }
  }

  _goto(target, animate = true, ms = 260) {
    cancelAnimationFrame(this._tween);
    if (!animate || reduceMotion()) { this.view = this._clamp({ ...target }); this._apply(); return; }
    const from = { ...this.view }, t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms), e = p * p * (3 - 2 * p);
      this.view = { k: from.k + (target.k - from.k) * e, x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e };
      this._clamp(this.view); this._apply();
      if (p < 1) this._tween = requestAnimationFrame(step);
    };
    this._tween = requestAnimationFrame(step);
  }

  zoomAt(factor, cx, cy, animate = false) {
    const { k, x, y } = this.view;
    const kmin = this.fitK * 0.6, kmax = Math.max(3, this.fitK * 4);
    const nk = Math.min(kmax, Math.max(kmin, k * factor));
    const f = nk / k;
    this.userMoved = true;
    this._goto({ k: nk, x: cx - (cx - x) * f, y: cy - (cy - y) * f }, animate);
  }
  zoomBy(factor) { const { w, h } = this._size(); this.zoomAt(factor, w / 2, h / 2, true); }

  /** Виставити вузол id у центр області (за потреби підвищити масштаб). */
  centerOn(id, { minK = 0, offsetX = 0 } = {}) {
    const n = this.model?.nodes.get(id);
    if (!n) return;
    const { w, h } = this._size();
    const k = Math.max(this.view.k, minK);
    this.userMoved = true;
    this._goto({ k, x: (w + offsetX) / 2 - n.x * k, y: h / 2 - n.y * k }, true);
  }

  _bindPan() {
    const svg = this.svg;
    const ptrs = new Map();
    let start = null, pinch = null;
    const local = (e) => { const r = this.wrap.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = local(e);
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.zoomAt(Math.exp(-dy * 0.0016), p.x, p.y, false);
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      ptrs.set(e.pointerId, local(e));
      if (ptrs.size === 1) start = { ...local(e), vx: this.view.x, vy: this.view.y, moved: false };
      else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        start = null; this._suppress = true;
      }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const p = local(e);
      ptrs.set(e.pointerId, p);
      if (pinch && ptrs.size >= 2) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        this.zoomAt(d / pinch.d, cx, cy, false);
        this.view.x += cx - pinch.cx; this.view.y += cy - pinch.cy; this._clamp(this.view); this._apply();
        pinch = { d, cx, cy };
      } else if (start) {
        const dx = p.x - start.x, dy = p.y - start.y;
        if (!start.moved && Math.hypot(dx, dy) > 5) {
          start.moved = true; this._suppress = true; this._dragging = true; this._hideTip();
          try { svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
          svg.classList.add('pg-panning');
        }
        if (start.moved) { this.userMoved = true; this.view.x = start.vx + dx; this.view.y = start.vy + dy; this._clamp(this.view); this._apply(); }
      }
    });
    const up = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (!ptrs.size) {
        start = null; this._dragging = false; svg.classList.remove('pg-panning');
        setTimeout(() => { this._suppress = false; }, 0);
      }
    };
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('dblclick', (e) => { if (e.target.closest?.('.node, .edge')) return; const p = local(e); this.zoomAt(1.6, p.x, p.y, true); });
    svg.addEventListener('click', (e) => { if (this._suppress) return; if (!e.target.closest?.('.node, .edge')) this.opts.onBackground?.(); });

    svg.addEventListener('keydown', (e) => {
      if (e.target !== svg) return;
      const step = 60;
      const pan = (dx, dy) => { this.userMoved = true; this.view.x += dx; this.view.y += dy; this._clamp(this.view); this._apply(); };
      if (e.key === '+' || e.key === '=') this.zoomBy(1.3);
      else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 1.3);
      else if (e.key === '0') this.fit(true);
      else if (e.key === 'ArrowLeft') pan(step, 0);
      else if (e.key === 'ArrowRight') pan(-step, 0);
      else if (e.key === 'ArrowUp') pan(0, step);
      else if (e.key === 'ArrowDown') pan(0, -step);
      else return;
      e.preventDefault();
    });
  }

  setFlow(on) { this.svg.classList.toggle('pg-flow', !!on); }

  destroy() {
    cancelAnimationFrame(this._tween);
    this._ro?.disconnect();
    this.wrap.remove();
  }
}
