// «Карта позицій» (#/positions): інтерактивний граф позицій греплінгу, панель технік, фільтри, «Покажи шлях».
import { h, icon, loadCSS, plural } from '../core/dom.js';
import { store } from '../core/store.js';
import { bus } from '../core/events.js';
import { setQuery } from '../core/router.js';
import { TECHNIQUES, POSITIONS, CATEGORIES, catById, posById } from '../data/index.js';
import { ROLES } from '../data/meta.js';
import { FAMILIES, FAMILY_ORDER } from '../data/position-layout.js';
import { PositionGraph } from '../ui/graph.js';
import { buildModel, findPathSmart } from '../ui/graph-model.js';
import { coverage, LEARNED, ROLE_ORDER, posName, techName, catColor } from '../ui/techutil.js';

const status = (id) => store.getProgress(id).status;
const diffDots = (n = 1) => h('span.dots-diff', { title: `Складність ${n}/5` }, [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= n ? 'on' : '' })));

export async function mount(el, { query = {} } = {}) {
  loadCSS('css/pages/positions.css');
  const mq = window.matchMedia('(max-width: 820px)');
  const st = {
    cats: new Set(), roles: new Set(), sel: posById(query.pos) ? query.pos : null, edge: null,
    view: mq.matches ? 'list' : 'map', flow: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    pathOpen: !!(query.from || query.to), from: posById(query.from) ? query.from : '', to: posById(query.to) ? query.to : '', model: null,
  };
  const cleanups = [];

  // ------------------------------------------------------------------ каркас
  const root = h('div.pos-page');
  const statsEl = h('p.pos-stats.muted');
  const tabs = h('div.tabs', { role: 'tablist', 'aria-label': 'Вигляд' },
    ['map', 'list'].map((v) => h('button', { role: 'tab', type: 'button', dataset: { v }, onclick: () => setView(v) }, v === 'map' ? 'Карта' : 'Список')));
  const catChips = h('div.pos-chips', { role: 'group', 'aria-label': 'Фільтр за категорією' }, CATEGORIES.map((c) =>
    h('button.chip', { type: 'button', 'aria-pressed': 'false', style: `--c:${c.color}`, dataset: { cat: c.id }, title: c.en, onclick: () => toggle(st.cats, c.id) }, h('span.dot'), c.uk)));
  const roleChips = h('div.pos-chips', { role: 'group', 'aria-label': 'Фільтр за роллю' }, ROLE_ORDER.map((r) =>
    h('button.chip', { type: 'button', 'aria-pressed': 'false', dataset: { role: r }, onclick: () => toggle(st.roles, r) }, ROLES[r])));
  const resetBtn = h('button.btn.small.ghost', { type: 'button', onclick: () => { st.cats.clear(); st.roles.clear(); applyFilters(); } }, icon('x', { size: 14 }), 'Скинути');
  const flowBtn = h('button.chip', { type: 'button', 'aria-pressed': String(st.flow), onclick: () => { st.flow = !st.flow; graph?.setFlow(st.flow); flowBtn.setAttribute('aria-pressed', String(st.flow)); } }, icon('zap', { size: 14 }), 'Потік');
  const pathBtn = h('button.btn.small', { type: 'button', 'aria-expanded': String(st.pathOpen), onclick: () => togglePath() }, icon('target', { size: 16 }), 'Покажи шлях');
  const toolbar = h('div.pos-toolbar',
    h('div.pos-tool-row', tabs, h('div.spacer'), flowBtn, pathBtn),
    h('div.pos-tool-row.filters', h('span.pos-flabel', 'Категорія'), catChips),
    h('div.pos-tool-row.filters', h('span.pos-flabel', 'Роль'), roleChips, resetBtn));

  // «Покажи шлях»
  const optGroups = () => FAMILY_ORDER.map((f) => h('optgroup', { label: FAMILIES[f].uk },
    POSITIONS.filter((p) => p.family === f).map((p) => h('option', { value: p.id }, p.name.uk))));
  const mkSel = (key, label) => {
    const s = h('select.select', { 'aria-label': label, onchange: () => { st[key] = s.value; runPath(); } }, h('option', { value: '' }, label + '…'), optGroups());
    s.value = st[key];
    return s;
  };
  const selFrom = mkSel('from', 'Звідки'), selTo = mkSel('to', 'Куди');
  const pathOut = h('div.pos-path-out');
  const pathBar = h('section.pos-pathbar.card', { 'aria-label': 'Пошук шляху між позиціями', hidden: !st.pathOpen },
    h('div.pos-pathrow',
      h('div.pos-pathsel', h('label', 'Старт'), selFrom),
      h('button.btn.icon.small', { type: 'button', title: 'Поміняти місцями', 'aria-label': 'Поміняти місцями', onclick: () => { [st.from, st.to] = [st.to, st.from]; selFrom.value = st.from; selTo.value = st.to; runPath(); } }, icon('repeat', { size: 16 })),
      h('div.pos-pathsel', h('label', 'Фініш'), selTo),
      h('button.btn.small.ghost', { type: 'button', onclick: () => { st.from = st.to = ''; selFrom.value = selTo.value = ''; runPath(); } }, 'Очистити')),
    pathOut);

  const graphHost = h('div.pos-graph');
  const legend = buildLegend();
  const mapCard = h('div.pos-map.card', graphHost, legend);
  const panel = h('aside.pos-panel.card', { 'aria-label': 'Деталі позиції', 'aria-live': 'polite' });
  const listEl = h('div.pos-list');
  const main = h('div.pos-main', mapCard, panel);

  root.append(
    h('div.pos-wrap',
      h('header.pos-head', h('span.eyebrow', 'Карта позицій'), h('h1', 'Як греплінг тече від позиції до позиції'),
        h('p', 'Кожна техніка — це стрілка: звідки вона починається і куди приводить. Обирай позицію, щоб побачити, що з неї можна зробити і як туди потрапити.'), statsEl),
      toolbar, pathBar, main, listEl));
  el.append(h('div.page.page-wide', root));

  // ------------------------------------------------------------------ граф
  let graph = null;
  try {
    graph = new PositionGraph(graphHost, {
      flow: st.flow,
      onSelect: (id) => selectPos(id),
      onEdge: (e) => selectEdge(e.key),
      onBackground: () => { if (st.sel || st.edge) selectPos(null); },
      edgeTip: (e) => h('div', h('b', `${posName(e.from)} → ${posName(e.to)}`),
        h('div.muted', catById(e.cat)?.uk || ''),
        h('ul', e.techs.slice(0, 5).map((t) => h('li', techName(t))), e.techs.length > 5 ? h('li', `…ще ${e.techs.length - 5}`) : null)),
    });
    graph.setStatusFn(status);
  } catch (e) { console.error('[positions] graph', e); }

  // ------------------------------------------------------------------ допоміжне
  function buildLegend() {
    return h('div.pos-legend',
      h('div.pos-leg-group', FAMILY_ORDER.map((f) => h('span.pos-leg', { style: `--c:${FAMILIES[f].color}` }, h('i.sw'), FAMILIES[f].uk))),
      h('div.pos-leg-group.notes',
        h('span', h('i.ln'), 'товщина лінії — скільки технік'),
        h('span', h('i.ring'), 'зелене кільце — вивчено'),
        h('span', h('i.num'), 'число — технік звідси'),
        h('span', 'колір лінії — категорія')));
  }
  const visible = (t) => (!st.cats.size || st.cats.has(t.category)) && (!st.roles.size || st.roles.has(t.role));
  const filtersOn = () => st.cats.size || st.roles.size;

  function toggle(set, v) { set.has(v) ? set.delete(v) : set.add(v); applyFilters(); }

  function applyFilters() {
    st.model = buildModel({ techs: TECHNIQUES, filter: { cats: st.cats, roles: st.roles } });
    for (const b of catChips.children) b.setAttribute('aria-pressed', String(st.cats.has(b.dataset.cat)));
    for (const b of roleChips.children) b.setAttribute('aria-pressed', String(st.roles.has(b.dataset.role)));
    resetBtn.hidden = !filtersOn();
    graph?.setModel(st.model);
    graph?.setStatusFn(status);
    if (st.sel) graph?.setSelected(st.sel);
    if (st.path?.steps) runPath(true);
    renderStats(); renderPanel(); renderList();
  }

  function renderStats() {
    const m = st.model, n = TECHNIQUES.length;
    const learned = TECHNIQUES.filter((t) => LEARNED.has(status(t.id))).length;
    statsEl.textContent = `${POSITIONS.length} ${plural(POSITIONS.length, 'позиція', 'позиції', 'позицій')} · ${n} ${plural(n, 'техніка', 'техніки', 'технік')} · ${m.edgeCount} ${plural(m.edgeCount, 'зв’язок', 'зв’язки', 'зв’язків')}`
      + (n ? ` · вивчено ${learned} з ${n}` : '') + (filtersOn() ? ` · показано ${m.shown}` : '');
  }

  function setView(v) {
    st.view = v;
    root.classList.toggle('is-list', v === 'list');
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.v === v));
    if (v === 'map') requestAnimationFrame(() => graph?._onResize());
  }

  function selectPos(id, { center = true } = {}) {
    st.sel = id; st.edge = null;
    graph?.setSelected(id, { center: false });
    if (id && center && st.view === 'map') graph?.centerOn(id, { minK: Math.max(graph.fitK * 1.15, 0.85) });
    renderPanel();
    syncList();
    setQuery({ pos: id || '' });
    if (id && st.view === 'map' && window.innerWidth < 1100) panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function selectEdge(key) {
    const e = st.model.edges.find((x) => x.key === key);
    if (!e) return;
    st.edge = e; st.sel = null;
    graph?.setSelectedEdge(key);
    renderPanel();
    setQuery({ pos: '' });
    if (window.innerWidth < 1100) panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // ------------------------------------------------------------------ рядки технік
  function techRow(t, { to = false, from = false } = {}) {
    const s = status(t.id);
    return h('a.pos-tech', { href: `#/technique/${t.id}`, style: `--c:${catColor(t.category)}` },
      h('span.pos-tech-dot'),
      h('span.pos-tech-main', h('b', techName(t)),
        h('small', [catById(t.category)?.uk, to ? `→ ${posName(t.to)}` : '', from ? `← ${posName(t.from)}` : ''].filter(Boolean).join(' · '))),
      diffDots(t.difficulty),
      LEARNED.has(s) ? icon('checkCircle', { size: 16, cls: 'ok' }) : s === 'learning' ? h('span.pos-learning', { title: 'У процесі' }) : null);
  }

  function groupedByRole(list, opts) {
    const wrap = h('div.pos-groups');
    for (const r of ROLE_ORDER) {
      const items = list.filter((t) => t.role === r);
      if (!items.length) continue;
      wrap.append(h('div.pos-group', h('h4', ROLES[r], h('span.muted', ` · ${items.length}`)), h('div.pos-techs', items.map((t) => techRow(t, opts)))));
    }
    return wrap;
  }

  function posDetail(n) {
    const cov = coverage(n.allOut, status);
    const roles = [...new Set(n.allOut.map((t) => t.role))];
    const rollRole = (r) => h('a.btn.small', { href: `#/roll?pos=${n.id}&role=${r}`, title: 'Почати ролл з цієї позиції' }, icon('dice', { size: 15 }), `Ролл ${ROLES[r].toLowerCase()}`);
    const d = h('div.pos-detail',
      n.pos.desc ? h('p.pos-desc', n.pos.desc) : null,
      n.id === 'tap' ? null : h('div.pos-cov',
        h('div.row', h('span', cov.total ? `Вивчено ${cov.done} з ${cov.total}` : 'Технік звідси ще немає'), h('span.muted', cov.total ? `${Math.round(cov.pct * 100)}%` : '')),
        h('div.meter', { style: `--v:${cov.pct}` }, h('i'))),
      h('div.pos-actions',
        h('button.btn.small', { type: 'button', onclick: () => setPathEnd('from', n.id) }, icon('arrowRight', { size: 15 }), 'Шлях звідси'),
        h('button.btn.small', { type: 'button', onclick: () => setPathEnd('to', n.id) }, icon('target', { size: 15 }), 'Шлях сюди'),
        n.id === 'tap' ? null : (roles.length ? roles : [n.family === 'stand' ? 'standing' : 'top']).slice(0, 3).map(rollRole)),
      h('h3.pos-sub', 'Що можна зробити звідси'),
      n.out.length ? groupedByRole(n.out, { to: true }) : h('p.muted.pos-none', n.allOut.length ? 'За поточним фільтром технік немає.' : n.id === 'tap' ? 'Це фінал — суперник здався.' : 'Техніки з цієї позиції ще не додані.'),
      h('h3.pos-sub', 'Як сюди потрапити'),
      n.in.length ? h('div.pos-techs', n.in.map((t) => techRow(t, { from: true }))) : h('p.muted.pos-none', n.allIn.length ? 'За поточним фільтром технік немає.' : 'Сюди ще не веде жодна техніка.'));
    return d;
  }

  // ------------------------------------------------------------------ бічна панель
  function renderPanel() {
    const m = st.model;
    panel.replaceChildren();
    if (st.edge) {
      const e = m.edges.find((x) => x.key === st.edge.key) || st.edge;
      panel.append(
        h('div.pos-phead', h('span.badge.cat', { style: `--c:${catColor(e.cat)}` }, catById(e.cat)?.uk), h('button.btn.icon.small.ghost', { type: 'button', 'aria-label': 'Закрити', onclick: () => selectPos(null) }, icon('x', { size: 16 }))),
        h('h2.pos-title', `${posName(e.from)} → ${posName(e.to)}`),
        h('p.muted', `${e.count} ${plural(e.count, 'техніка', 'техніки', 'технік')} на цьому переході`),
        h('div.pos-techs', e.techs.map((t) => techRow(t))),
        h('div.pos-actions', h('button.btn.small', { type: 'button', onclick: () => selectPos(e.from) }, `До «${posName(e.from)}»`), h('button.btn.small', { type: 'button', onclick: () => selectPos(e.to) }, `До «${posName(e.to)}»`)));
      return;
    }
    const n = st.sel && m.nodes.get(st.sel);
    if (n) {
      const fam = FAMILIES[n.family];
      panel.append(
        h('div.pos-phead', h('span.badge.cat', { style: `--c:${fam?.color}` }, fam?.uk || n.family), h('button.btn.icon.small.ghost', { type: 'button', 'aria-label': 'Закрити', onclick: () => selectPos(null) }, icon('x', { size: 16 }))),
        h('h2.pos-title', n.label), h('div.pos-en.muted', n.pos.name.en),
        posDetail(n));
      return;
    }
    // огляд
    const nodes = [...m.nodes.values()];
    const hubs = [...nodes].sort((a, b) => (b.allOut.length + b.allIn.length) - (a.allOut.length + a.allIn.length)).filter((n) => n.allOut.length + n.allIn.length).slice(0, 6);
    const gaps = nodes.filter((n) => n.id !== 'tap' && !n.allOut.length);
    panel.append(
      h('h2.pos-title', 'Обери позицію'),
      h('p.muted', 'Клікни по вузлу, щоб побачити техніки звідси та шляхи сюди. Наведи курсор — підсвітяться сусіди. Лінію можна клікнути, щоб побачити техніки переходу.'),
      h('ul.pos-hints', h('li', icon('orbit', { size: 15 }), 'Колесо миші / щипок — масштаб'), h('li', icon('hand', { size: 15 }), 'Перетягни — пересувати карту'), h('li', h('span.kbd', 'Tab'), ' та ', h('span.kbd', 'Enter'), ' — клавіатурою')),
      hubs.length ? h('div', h('h3.pos-sub', 'Найзв’язаніші позиції'), h('div.pos-chips.wrap', hubs.map((n) => h('button.chip', { type: 'button', style: `--c:${FAMILIES[n.family]?.color}`, onclick: () => selectPos(n.id) }, h('span.dot'), n.label, h('span.muted', ` ${n.allOut.length + n.allIn.length}`))))) : h('p.muted', 'Техніки ще не додані — карта наповниться разом із каталогом.'),
      gaps.length && TECHNIQUES.length ? h('div', h('h3.pos-sub', 'Позиції без технік'), h('div.pos-chips.wrap', gaps.map((n) => h('button.chip', { type: 'button', onclick: () => selectPos(n.id) }, n.label)))) : null);
  }

  // ------------------------------------------------------------------ список (мобільний фолбек)
  function renderList() {
    listEl.replaceChildren();
    const m = st.model;
    for (const f of FAMILY_ORDER) {
      const nodes = [...m.nodes.values()].filter((n) => n.family === f);
      if (!nodes.length) continue;
      listEl.append(h('section.pos-fam', { style: `--c:${FAMILIES[f].color}` },
        h('h3', h('span.sw'), FAMILIES[f].uk),
        nodes.map((n) => {
          const cov = coverage(n.allOut, status);
          const det = h('details.pos-acc', { dataset: { id: n.id }, open: st.sel === n.id },
            h('summary', h('span.pos-acc-name', h('b', n.label), h('small.muted', n.pos.name.en)),
              h('span.pos-acc-meta', n.out.length ? h('span.badge.accent', `${n.out.length}`) : h('span.muted', '—'), cov.total ? h('span.meter', { style: `--v:${cov.pct}` }, h('i')) : null)));
          let built = false;
          const build = () => { if (built) return; built = true; det.append(posDetail(n)); };
          det.addEventListener('toggle', () => { if (det.open) { build(); st.sel = n.id; graph?.setSelected(n.id); setQuery({ pos: n.id }); } });
          if (det.open) build();
          return det;
        })));
    }
  }
  function syncList() {
    const det = st.sel && listEl.querySelector(`details[data-id="${st.sel}"]`);
    if (det && !det.open) det.open = true;
  }

  // ------------------------------------------------------------------ «Покажи шлях»
  function togglePath(force) {
    st.pathOpen = force ?? !st.pathOpen;
    pathBar.hidden = !st.pathOpen;
    pathBtn.setAttribute('aria-expanded', String(st.pathOpen));
    pathBtn.classList.toggle('on', st.pathOpen);
    if (!st.pathOpen) { graph?.setPath(null); st.path = null; setQuery({ from: '', to: '' }); }
    else runPath();
  }
  function setPathEnd(which, id) {
    st[which] = id;
    selFrom.value = st.from; selTo.value = st.to;
    togglePath(true);
    runPath();
    pathBar.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function posChip(id) {
    const p = posById(id);
    return h('button.pos-pchip', { type: 'button', style: `--c:${FAMILIES[p?.family]?.color || '#888'}`, onclick: () => selectPos(id) }, h('i'), posName(id));
  }

  function runPath(keep = false) {
    const { from, to } = st;
    pathOut.replaceChildren();
    st.path = null;
    if (!keep) setQuery({ from, to });
    if (!from || !to) { graph?.setPath(null); pathOut.append(h('p.muted.pos-pathhint', 'Обери стартову й кінцеву позиції — покажу найкоротший ланцюжок технік. Можна й кнопками «Шлях звідси / сюди» на панелі позиції.')); return; }
    const res = findPathSmart(TECHNIQUES, from, to, status);
    st.path = res;
    if (!res || res.same) {
      graph?.setPath(null);
      pathOut.append(h('p.pos-nopath', icon('info', { size: 16 }), res?.same ? 'Це одна й та сама позиція.' : 'Шляху між цими позиціями серед наявних технік поки немає. Спробуй іншу пару — або додай техніки в каталог.'));
      return;
    }
    graph?.setPath(res.steps.map((s) => ({ from: s.from, to: s.to, cat: s.tech.category })));
    const chain = h('ol.pos-chain', h('li.pos-chain-node', posChip(from)));
    res.steps.forEach((s, i) => {
      const t = s.tech;
      chain.append(
        h('li.pos-chain-hop', h('span.pos-hop-n', i + 1),
          h('a.pos-hop', { href: `#/technique/${t.id}`, style: `--c:${catColor(t.category)}` }, h('i'), techName(t)),
          s.alts.length ? h('details.pos-alts', h('summary', `+${s.alts.length} ${plural(s.alts.length, 'варіант', 'варіанти', 'варіантів')}`), s.alts.map((a) => h('a', { href: `#/technique/${a.id}` }, techName(a)))) : null),
        h('li.pos-chain-node', posChip(s.to)));
    });
    const n = res.steps.length;
    pathOut.append(h('p.pos-pathsum', icon('target', { size: 16 }), `${n} ${plural(n, 'крок', 'кроки', 'кроків')}`, res.strict ? '' : h('span.muted', ' · без урахування ролей: переконайся, що ти в потрібній ролі')), chain);
    graph?.fit(true);
  }

  // ------------------------------------------------------------------ старт
  const onProgress = () => { graph?.refreshProgress(); renderStats(); renderPanel(); renderList(); };
  cleanups.push(bus.on('store:progress', onProgress));
  const onMq = () => { if (mq.matches && st.view === 'map') setView('list'); };
  mq.addEventListener?.('change', onMq);
  cleanups.push(() => mq.removeEventListener?.('change', onMq));

  applyFilters();
  setView(st.view);
  togglePathInit();
  if (st.sel) { graph?.setSelected(st.sel); renderPanel(); syncList(); }

  function togglePathInit() {
    pathBtn.classList.toggle('on', st.pathOpen);
    if (st.pathOpen) runPath(true); else pathOut.append(h('p.muted.pos-pathhint', 'Обери стартову й кінцеву позиції — покажу найкоротший ланцюжок технік.'));
  }

  return () => {
    cleanups.forEach((f) => { try { f(); } catch { /* ignore */ } });
    graph?.destroy();
  };
}
