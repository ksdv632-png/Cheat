// Каталог технік: пошук, фільтри, сортування, групування, сітка/список, синхронізація з URL.
import { h, icon, loadCSS, debounce, norm, plural, toast } from '../core/dom.js';
import { store } from '../core/store.js';
import { bus } from '../core/events.js';
import { navigate, setQuery, parseHash } from '../core/router.js';
import { TECHNIQUES, POSITIONS, CATEGORIES, BELTS, searchTechniques, catById } from '../data/index.js';
import { ROLES } from '../data/meta.js';
import { createCardScope, CAT_ICON } from '../ui/tech-card.js';

const SORTS = [
  ['cat', 'За категоріями'], ['name', 'За назвою (А–Я)'], ['diff', 'Спершу прості'],
  ['diffdesc', 'Спершу складні'], ['belt', 'За поясом'], ['recent', 'Нещодавно переглянуті'],
];
const FAMILIES = { stand: 'Стійка', guard: 'Гарди', top: 'Верхні позиції', back: 'Спина', scramble: 'Скремблінг', leg: 'Ноги', finish: 'Завершення' };
const GI_OPTS = [['gi', 'Gi'], ['nogi', 'No-Gi']];
const PANEL_GROUPS = ['belt', 'role', 'gi', 'diff'];

const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
const savedView = () => (store.setting('libView') === 'list' ? 'list' : 'grid');
const isDone = (id) => ['learned', 'mastered'].includes(store.getProgress(id).status);
const cnt = (n, a, b, c) => `${n} ${plural(n, a, b, c)}`;

function parse(q) {
  return {
    q: q.q || '', cat: list(q.cat), belt: list(q.belt), role: list(q.role), gi: list(q.gi), diff: list(q.diff),
    from: q.from || '', to: q.to || '', fav: q.fav === '1', done: q.done === '1',
    sort: SORTS.some((s) => s[0] === q.sort) ? q.sort : 'cat',
    view: q.view === 'list' || q.view === 'grid' ? q.view : savedView(), viewExplicit: !!q.view,
  };
}
function toQuery(S) {
  return {
    q: S.q.trim(), cat: S.cat.join(','), belt: S.belt.join(','), role: S.role.join(','), gi: S.gi.join(','), diff: S.diff.join(','),
    from: S.from, to: S.to, fav: S.fav ? '1' : '', done: S.done ? '1' : '', sort: S.sort === 'cat' ? '' : S.sort,
    view: S.viewExplicit ? S.view : '',
  };
}

function matches(t, S, qSet, skip = null) {
  if (qSet && !qSet.has(t)) return false;
  if (skip !== 'cat' && S.cat.length && !S.cat.includes(t.category)) return false;
  if (skip !== 'belt' && S.belt.length && !S.belt.includes(t.belt)) return false;
  if (skip !== 'role' && S.role.length && !S.role.includes(t.role)) return false;
  if (skip !== 'gi' && S.gi.length && !(t.gi === 'both' || S.gi.includes(t.gi))) return false;
  if (skip !== 'diff' && S.diff.length && !S.diff.includes(String(t.difficulty))) return false;
  if (skip !== 'from' && S.from && t.from !== S.from) return false;
  if (skip !== 'to' && S.to && t.to !== S.to) return false;
  if (skip !== 'fav' && S.fav && !store.isFavorite(t.id)) return false;
  if (skip !== 'done' && S.done && !isDone(t.id)) return false;
  return true;
}

const catIdx = (id) => { const i = CATEGORIES.findIndex((c) => c.id === id); return i < 0 ? 99 : i; };
const beltIdx = (id) => BELTS.findIndex((b) => b.id === id);
const byName = (a, b) => (a.name?.uk || '').localeCompare(b.name?.uk || '', 'uk');
const SORT_FN = {
  cat: (a, b) => catIdx(a.category) - catIdx(b.category) || a.difficulty - b.difficulty || byName(a, b),
  name: byName,
  diff: (a, b) => a.difficulty - b.difficulty || byName(a, b),
  diffdesc: (a, b) => b.difficulty - a.difficulty || byName(a, b),
  belt: (a, b) => beltIdx(a.belt) - beltIdx(b.belt) || a.difficulty - b.difficulty || byName(a, b),
  recent: (a, b) => store.getProgress(b.id).last - store.getProgress(a.id).last || byName(a, b),
};
function relevance(t, words) {
  const uk = norm(t.name?.uk), en = norm(t.name?.en), tags = norm((t.tags || []).join(' '));
  let s = 0;
  for (const w of words) s += uk.startsWith(w) || en.startsWith(w) ? 6 : uk.includes(w) || en.includes(w) ? 4 : tags.includes(w) ? 2 : 1;
  return s;
}

export async function mount(el, { query = {} } = {}) {
  loadCSS('css/pages/library.css');
  const S = parse(query);
  const scope = createCardScope();
  const cardEls = new Map();
  const cardFor = (t) => { let c = cardEls.get(t.id); if (!c) { c = scope.card(t); cardEls.set(t.id, c); } return c; };
  const offs = [];
  let current = [];
  let filtersOpen = window.innerWidth >= 900 && PANEL_GROUPS.some((g) => S[g].length) || !!(S.from || S.to || S.fav || S.done);

  // ---------- каркас ----------
  const root = h('div.page.lib');
  const randomBtn = h('button.btn.primary', { type: 'button', onclick: randomTech }, icon('dice', { size: 18 }), 'Випадкова техніка');
  root.append(h('header.page-head.lib-head',
    h('div',
      h('span.eyebrow', 'Каталог'),
      h('h1', 'Техніки'),
      h('p', 'Усі прийоми в 3D. Шукай за назвою, фільтруй за категорією, поясом і позицією — посилання на сторінку зберігає твої фільтри.'),
    ),
    randomBtn,
  ));

  // пошук + сортування + вигляд
  const input = h('input.input.lib-input', { type: 'search', placeholder: 'Пошук: «армбар», «guard», «тейкдаун»…', 'aria-label': 'Пошук технік', autocomplete: 'off', spellcheck: 'false', value: S.q });
  const clearBtn = h('button.lib-clear', { type: 'button', 'aria-label': 'Очистити пошук', onclick: () => { input.value = ''; S.q = ''; refresh(); input.focus(); } }, icon('x', { size: 16 }));
  const sortSel = h('select.select.lib-sort', { 'aria-label': 'Сортування', onchange: () => { S.sort = sortSel.value; refresh(); } },
    SORTS.map(([v, l]) => h('option', { value: v }, l)));
  sortSel.value = S.sort;
  const viewBtns = {
    grid: h('button.btn.icon.small', { type: 'button', 'aria-label': 'Сітка', title: 'Сітка', onclick: () => setView('grid') }, icon('grid', { size: 18 })),
    list: h('button.btn.icon.small', { type: 'button', 'aria-label': 'Список', title: 'Список', onclick: () => setView('list') }, icon('menu', { size: 18 })),
  };
  const filterBtn = h('button.btn.small.lib-filter-btn', { type: 'button', 'aria-expanded': String(filtersOpen), 'aria-controls': 'lib-filters', onclick: () => toggleFilters() },
    icon('filter', { size: 16 }), h('span', 'Фільтри'), h('span.lib-badge', { hidden: true }));
  const toolbar = h('div.lib-toolbar',
    h('div.lib-search', icon('search', { size: 18 }), input, clearBtn),
    h('div.lib-tools', sortSel, h('div.lib-view', { role: 'group', 'aria-label': 'Вигляд' }, viewBtns.grid, viewBtns.list), filterBtn),
  );

  // категорії (чіпи)
  const chipRefs = [];
  function chip(group, value, label, { color, belt, wide } = {}) {
    const nEl = h('span.n');
    const b = h('button.chip', { type: 'button', 'aria-pressed': 'false', dataset: { group, value }, style: color ? `--c:${color}` : null,
      onclick: () => { const a = S[group], i = a.indexOf(value); if (i >= 0) a.splice(i, 1); else a.push(value); refresh(); } },
    color ? h('i.dot') : null, belt ? h('i.belt-pill', { style: `--b:${belt}` }) : null, label, nEl);
    chipRefs.push({ group, value, el: b, nEl });
    return b;
  }
  const catRow = h('div.lib-cats', { role: 'group', 'aria-label': 'Категорії' }, CATEGORIES.map((c) => chip('cat', c.id, c.uk, { color: c.color })));

  // панель фільтрів
  const fromSel = h('select.select', { 'aria-label': 'З якої позиції', onchange: () => { S.from = fromSel.value; refresh(); } });
  const toSel = h('select.select', { 'aria-label': 'До якої позиції', onchange: () => { S.to = toSel.value; refresh(); } });
  const posOptRefs = [];
  function fillPosSelect(sel, kind, anyLabel) {
    sel.append(h('option', { value: '' }, anyLabel));
    const fams = {};
    for (const p of POSITIONS) {
      if (kind === 'from' && p.family === 'finish') continue;
      (fams[p.family] ||= []).push(p);
    }
    for (const [fam, ps] of Object.entries(fams)) {
      const og = h('optgroup', { label: FAMILIES[fam] || fam });
      for (const p of ps) { const o = h('option', { value: p.id }, p.name.uk); og.append(o); posOptRefs.push({ kind, id: p.id, o, name: p.name.uk }); }
      sel.append(og);
    }
  }
  fillPosSelect(fromSel, 'from', 'Звідки: будь-яка позиція');
  fillPosSelect(toSel, 'to', 'Куди: будь-яка позиція');
  fromSel.value = S.from; toSel.value = S.to;

  const group = (label, ...kids) => h('div.lib-fgroup', h('div.lib-flabel', label), h('div.lib-chips', ...kids));
  const favChip = h('button.chip', { type: 'button', 'aria-pressed': String(S.fav), onclick: () => { S.fav = !S.fav; refresh(); } }, icon('starFill', { size: 14 }), 'Вибране', h('span.n'));
  const doneChip = h('button.chip', { type: 'button', 'aria-pressed': String(S.done), onclick: () => { S.done = !S.done; refresh(); } }, icon('check', { size: 14 }), 'Вивчене', h('span.n'));
  const resetBtn = h('button.btn.small.ghost.lib-reset', { type: 'button', onclick: reset }, icon('x', { size: 14 }), 'Скинути фільтри');
  const panel = h('div.lib-filters.panel#lib-filters', { hidden: !filtersOpen },
    group('Пояс', BELTS.map((b) => chip('belt', b.id, b.uk, { belt: b.color }))),
    group('Роль бійця', Object.entries(ROLES).map(([id, l]) => chip('role', id, l))),
    group('Форма', GI_OPTS.map(([id, l]) => chip('gi', id, l))),
    group('Складність', [1, 2, 3, 4, 5].map((n) => chip('diff', String(n), `${n}`))),
    h('div.lib-fgroup.wide', h('div.lib-flabel', 'Позиція'), h('div.lib-selects', fromSel, h('span.lib-arrow', icon('arrowRight', { size: 16 })), toSel)),
    h('div.lib-fgroup', h('div.lib-flabel', 'Мої'), h('div.lib-chips', favChip, doneChip)),
    resetBtn,
  );

  const countEl = h('div.lib-count', { role: 'status', 'aria-live': 'polite' });
  const jump = h('nav.lib-jump', { 'aria-label': 'Перейти до категорії', hidden: true });
  const results = h('div.lib-results');
  root.append(toolbar, catRow, panel, h('div.lib-meta', countEl, jump), results);
  el.append(root);

  // ---------- дії ----------
  function toggleFilters(force) {
    filtersOpen = force ?? !filtersOpen;
    panel.hidden = !filtersOpen;
    filterBtn.setAttribute('aria-expanded', String(filtersOpen));
  }
  function setView(v) {
    S.view = v; S.viewExplicit = true;
    store.setSetting('libView', v);
    refresh(false);
  }
  function reset() {
    Object.assign(S, { q: '', cat: [], belt: [], role: [], gi: [], diff: [], from: '', to: '', fav: false, done: false });
    input.value = '';
    refresh();
  }
  function randomTech() {
    const pool = current.length ? current : TECHNIQUES;
    if (!pool.length) { toast('У каталозі ще немає технік', { icon: 'info' }); return; }
    navigate('/technique/' + encodeURIComponent(pool[Math.floor(Math.random() * pool.length)].id));
  }
  const goto = (id) => {
    const sec = document.getElementById('lib-cat-' + id);
    if (!sec) return;
    const top = sec.getBoundingClientRect().top + window.scrollY - 130;
    window.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  // ---------- оновлення ----------
  function updateControls(qSet) {
    for (const r of chipRefs) {
      const n = TECHNIQUES.filter((t) => matches(t, S, qSet, r.group) && (r.group === 'cat' ? t.category === r.value
        : r.group === 'belt' ? t.belt === r.value : r.group === 'role' ? t.role === r.value
          : r.group === 'gi' ? (t.gi === 'both' || t.gi === r.value) : String(t.difficulty) === r.value)).length;
      const on = S[r.group].includes(r.value);
      r.el.setAttribute('aria-pressed', String(on));
      r.el.classList.toggle('zero', n === 0 && !on);
      r.nEl.textContent = String(n);
    }
    for (const r of posOptRefs) {
      const n = TECHNIQUES.filter((t) => matches(t, S, qSet, r.kind) && t[r.kind] === r.id).length;
      r.o.textContent = n ? `${r.name} (${n})` : r.name;
      r.o.disabled = n === 0 && S[r.kind] !== r.id;
    }
    fromSel.value = S.from; toSel.value = S.to;
    const nFav = TECHNIQUES.filter((t) => matches(t, S, qSet, 'fav') && store.isFavorite(t.id)).length;
    const nDone = TECHNIQUES.filter((t) => matches(t, S, qSet, 'done') && isDone(t.id)).length;
    favChip.setAttribute('aria-pressed', String(S.fav)); favChip.lastChild.textContent = String(nFav); favChip.classList.toggle('zero', !nFav && !S.fav);
    doneChip.setAttribute('aria-pressed', String(S.done)); doneChip.lastChild.textContent = String(nDone); doneChip.classList.toggle('zero', !nDone && !S.done);
    const active = PANEL_GROUPS.reduce((a, g) => a + S[g].length, 0) + (S.from ? 1 : 0) + (S.to ? 1 : 0) + (S.fav ? 1 : 0) + (S.done ? 1 : 0);
    const badge = filterBtn.querySelector('.lib-badge');
    badge.hidden = !active; badge.textContent = String(active);
    const any = active || S.cat.length || S.q.trim();
    resetBtn.hidden = !any;
    clearBtn.hidden = !input.value;
    sortSel.value = S.sort;
    for (const [k, b] of Object.entries(viewBtns)) { b.setAttribute('aria-pressed', String(S.view === k)); b.classList.toggle('on', S.view === k); }
    return any;
  }

  function emptyBlock(none) {
    if (none) {
      return h('div.empty.lib-empty', icon('logo', { size: 40 }), h('h2', 'Каталог поки порожній'),
        h('p', 'Техніки ще додаються. Зазирни пізніше або подивись карту позицій.'), h('a.btn.primary', { href: '#/positions' }, 'Карта позицій'));
    }
    return h('div.empty.lib-empty', icon('search', { size: 40 }), h('h2', 'Нічого не знайдено'),
      h('p', 'Спробуй змінити запит або послабити фільтри.'), h('button.btn.primary', { type: 'button', onclick: reset }, 'Скинути фільтри'));
  }

  function refresh(updateUrl = true) {
    const words = norm(S.q).split(/\s+/).filter(Boolean);
    const qSet = words.length ? new Set(searchTechniques(S.q)) : null;
    const any = updateControls(qSet);
    let res = TECHNIQUES.filter((t) => matches(t, S, qSet));
    const grouped = S.sort === 'cat' && !words.length;
    if (words.length && S.sort === 'cat') res.sort((a, b) => relevance(b, words) - relevance(a, words) || SORT_FN.cat(a, b));
    else res.sort(SORT_FN[S.sort] || SORT_FN.cat);
    current = res;

    countEl.textContent = !TECHNIQUES.length ? '' : any
      ? `Знайдено ${cnt(res.length, 'техніку', 'техніки', 'технік')} з ${TECHNIQUES.length}${words.length && S.sort === 'cat' ? ' · за відповідністю' : ''}`
      : cnt(TECHNIQUES.length, 'техніка', 'техніки', 'технік');

    results.className = 'lib-results ' + (S.view === 'list' ? 'lib-list' : 'lib-gridview');
    results.replaceChildren();
    jump.replaceChildren();
    jump.hidden = true;

    if (!res.length) { results.append(emptyBlock(!TECHNIQUES.length)); }
    else if (grouped) {
      const groups = CATEGORIES.map((c) => [c, res.filter((t) => t.category === c.id)]).filter(([, a]) => a.length);
      const known = new Set(CATEGORIES.map((c) => c.id));
      const rest = res.filter((t) => !known.has(t.category));
      if (rest.length) groups.push([{ id: 'other', uk: 'Інше', en: 'Other', color: 'var(--muted)' }, rest]);
      for (const [c, arr] of groups) {
        results.append(h('section.lib-group', { id: 'lib-cat-' + c.id, 'aria-labelledby': 'lib-h-' + c.id, style: `--c:${c.color}` },
          h('header.lib-group-head',
            h('span.lib-gicon', icon(CAT_ICON[c.id] || 'logo', { size: 18 })),
            h('h2', { id: 'lib-h-' + c.id }, c.uk, c.en ? h('small', c.en) : null),
            h('span.lib-gcount', String(arr.length)),
          ),
          h('div.lib-grid', arr.map(cardFor)),
        ));
      }
      if (groups.length > 1) {
        jump.hidden = false;
        jump.append(h('span.lib-jump-label', 'Перейти:'), ...groups.map(([c, arr]) => h('button.lib-jump-btn', { type: 'button', style: `--c:${c.color}`, onclick: () => goto(c.id) }, h('i.dot'), c.uk, h('span.n', String(arr.length)))));
      }
    } else {
      results.append(h('div.lib-grid', res.map(cardFor)));
    }

    if (updateUrl && parseHash().path === '/techniques') setQuery(toQuery(S));
  }

  // ---------- події ----------
  const onInput = debounce(() => { S.q = input.value; refresh(); }, 170);
  input.addEventListener('input', () => { clearBtn.hidden = !input.value; onInput(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; S.q = ''; refresh(); } });
  const onKey = (e) => {
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && !document.querySelector('.pal-overlay')) {
      e.preventDefault(); input.focus(); input.select();
    }
  };
  document.addEventListener('keydown', onKey);
  offs.push(bus.on('store:favorites', () => { if (S.fav) refresh(false); else updateControls(null); }));
  offs.push(bus.on('store:progress', () => { if (S.done || S.sort === 'recent') refresh(false); }));

  refresh(false);

  return () => {
    document.removeEventListener('keydown', onKey);
    offs.forEach((f) => f?.());
    scope.destroy();
    cardEls.clear();
  };
}
