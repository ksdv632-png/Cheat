// Модель графа позицій: вузли (позиції), ребра (з даних технік), сусідство, пошук шляху (BFS).
// Чистий модуль: працює і в браузері, і в Node (для тестів з синтетичними наборами технік).
import { TECHNIQUES, POSITIONS, CATEGORIES } from '../data/index.js';
import { LAYOUT, FAMILIES, FAMILY_ORDER } from '../data/position-layout.js';
import { toRoleOf, LEARNED } from './techutil.js';

const CAT_ORDER = new Map(CATEGORIES.map((c, i) => [c.id, i]));
const NODE_H = 34;

export function nodeWidth(label) {
  return Math.max(92, Math.round(label.length * 7.7 + 44));
}

/**
 * @param {{techs?:object[], positions?:object[], layout?:object, filter?:{cats?:Set<string>|null, roles?:Set<string>|null}}} o
 */
export function buildModel({ techs = TECHNIQUES, positions = POSITIONS, layout = LAYOUT, filter = {} } = {}) {
  const cats = filter.cats && filter.cats.size ? filter.cats : null;
  const roles = filter.roles && filter.roles.size ? filter.roles : null;
  const passes = (t) => (!cats || cats.has(t.category)) && (!roles || roles.has(t.role));

  // ---- вузли ----
  const nodes = new Map();
  const extra = [];
  for (const p of positions) {
    const xy = layout.nodes[p.id];
    const label = p.name?.uk || p.id;
    const n = {
      id: p.id, pos: p, family: p.family, label, w: nodeWidth(label), h: NODE_H,
      x: xy?.x ?? 0, y: xy?.y ?? 0, placed: !!xy,
      allOut: [], allIn: [], out: [], in: [],
    };
    if (!xy) extra.push(n);
    nodes.set(p.id, n);
  }
  // Позиції без координат — у ряд «Інше» внизу полотна
  let height = layout.height;
  const clusters = layout.clusters.map((c) => ({ ...c, label: FAMILIES[c.family]?.uk || c.family }));
  if (extra.length) {
    const y = layout.height + 60;
    let x = 40;
    for (const n of extra) { n.x = x + n.w / 2; n.y = y; x += n.w + 24; }
    clusters.push({ family: 'other', x: 20, y: y - 45, w: Math.max(200, x - 20), h: 90, label: 'Інше' });
    height = y + 70;
  }

  // ---- ребра ----
  const groups = new Map();
  let orphans = 0;
  for (const t of techs) {
    if (!nodes.has(t.from) || !nodes.has(t.to)) { orphans++; continue; }
    nodes.get(t.from).allOut.push(t);
    nodes.get(t.to).allIn.push(t);
    if (!passes(t)) continue;
    nodes.get(t.from).out.push(t);
    nodes.get(t.to).in.push(t);
    const key = `${t.from}>${t.to}|${t.category}`;
    if (!groups.has(key)) groups.set(key, { key, from: t.from, to: t.to, cat: t.category, techs: [] });
    groups.get(key).techs.push(t);
  }
  const edges = [...groups.values()];
  for (const e of edges) e.count = e.techs.length;

  // «смуги» для ребер між однією парою позицій, щоб не накладались
  const pairs = new Map();
  for (const e of edges) {
    const pk = e.from < e.to ? `${e.from}~${e.to}` : `${e.to}~${e.from}`;
    if (!pairs.has(pk)) pairs.set(pk, []);
    pairs.get(pk).push(e);
  }
  for (const list of pairs.values()) {
    list.sort((a, b) => (CAT_ORDER.get(a.cat) ?? 99) - (CAT_ORDER.get(b.cat) ?? 99) || (a.from < b.from ? -1 : 1));
    list.forEach((e, i) => { e.lane = { i, n: list.length }; });
  }

  // ---- сусідство ----
  const adj = new Map([...nodes.keys()].map((id) => [id, { out: new Set(), in: new Set(), all: new Set() }]));
  for (const e of edges) {
    adj.get(e.from).out.add(e.to); adj.get(e.to).in.add(e.from);
    adj.get(e.from).all.add(e.to); adj.get(e.to).all.add(e.from);
  }

  return {
    nodes, edges, adj, clusters, width: layout.width, height, orphans,
    techCount: techs.length, edgeCount: edges.length,
    shown: edges.reduce((s, e) => s + e.count, 0),
  };
}

/** Порядок позицій для фокусу з клавіатури / списків: за кластерами, потім за назвою. */
export function orderedNodes(model) {
  const idx = (f) => { const i = FAMILY_ORDER.indexOf(f); return i < 0 ? 99 : i; };
  return [...model.nodes.values()].sort((a, b) => idx(a.family) - idx(b.family) || a.y - b.y || a.x - b.x);
}

// ---------------------------------------------------------------------------
// Пошук шляху: найкоротший ланцюжок технік між двома позиціями (BFS).
// strict=true — з урахуванням ролі бійця A (наступна техніка мусить починатись у ролі, у якій A опинився).
// ---------------------------------------------------------------------------
export function findPath(techs, from, to, { strict = true, status = () => 'new' } = {}) {
  if (from === to) return { steps: [], strict, same: true };
  const rank = (a, b) => {
    const la = LEARNED.has(status(a.id)) ? 0 : 1, lb = LEARNED.has(status(b.id)) ? 0 : 1;
    return (a.difficulty || 3) - (b.difficulty || 3) || la - lb || String(a.id).localeCompare(b.id);
  };
  const outs = new Map();
  for (const t of techs) {
    const k = strict ? `${t.from}|${t.role}` : t.from;
    if (!outs.has(k)) outs.set(k, []);
    outs.get(k).push(t);
  }
  for (const l of outs.values()) l.sort(rank);

  const starts = strict ? ['standing', 'top', 'bottom'].filter((r) => outs.has(`${from}|${r}`)).map((r) => `${from}|${r}`) : (outs.has(from) ? [from] : []);
  if (!starts.length) return null;

  const prev = new Map(starts.map((k) => [k, null]));
  const queue = [...starts];
  while (queue.length) {
    const k = queue.shift();
    for (const t of outs.get(k) || []) {
      const nk = t.to === 'tap' ? 'tap' : strict ? `${t.to}|${toRoleOf(t)}` : t.to;
      if (t.to === to) {
        // відновлюємо ланцюжок
        const steps = [{ tech: t }];
        let cur = k;
        while (prev.get(cur)) { const p = prev.get(cur); steps.unshift({ tech: p.tech }); cur = p.key; }
        for (const s of steps) {
          s.from = s.tech.from; s.to = s.tech.to;
          s.alts = techs.filter((x) => x !== s.tech && x.from === s.tech.from && x.to === s.tech.to && (!strict || x.role === s.tech.role)).sort(rank);
        }
        return { steps, strict };
      }
      if (nk === 'tap' || prev.has(nk)) continue;
      prev.set(nk, { key: k, tech: t });
      queue.push(nk);
    }
  }
  return null;
}

/** Шлях із запасним варіантом: спершу з урахуванням ролей, інакше — без них. */
export function findPathSmart(techs, from, to, status) {
  return findPath(techs, from, to, { strict: true, status }) || findPath(techs, from, to, { strict: false, status });
}
