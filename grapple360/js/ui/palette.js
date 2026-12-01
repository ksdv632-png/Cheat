// Командна палітра (Ctrl+K / window-подія g360:palette).
import { h, icon, loadCSS, norm } from '../core/dom.js';
import { bus } from '../core/events.js';
import { ROUTES } from '../routes.js';
import { TECHNIQUES, POSITIONS, catById } from '../data/index.js';
import { GLOSSARY, glossCatById } from '../data/glossary.js';

const RKEY = 'grapple360:palette-recent';
let inited = false, overlay = null, prevFocus = null;

const loadRecent = () => { try { return JSON.parse(localStorage.getItem(RKEY) || '[]'); } catch { return []; } };
const saveRecent = (k) => { try { localStorage.setItem(RKEY, JSON.stringify([k, ...loadRecent().filter((x) => x !== k)].slice(0, 6))); } catch { /* ignore */ } };

function buildItems() {
  const items = [];
  for (const r of ROUTES) if (!r.path.includes(':')) items.push({ key: 'page:' + r.page, type: 'page', title: r.title, sub: 'Сторінка', ic: r.icon || 'logo', href: '#' + r.path });
  items.push({ key: 'act:random', type: 'page', title: 'Випадкова техніка', sub: 'Дія', ic: 'dice', action: 'random', extra: 'random випадкова' });
  for (const t of TECHNIQUES) items.push({ key: 'tech:' + t.id, type: 'tech', title: t.name?.uk || t.id, sub: t.name?.en || '', hint: catById(t.category)?.uk, color: catById(t.category)?.color, ic: 'play', href: '#/technique/' + encodeURIComponent(t.id), extra: (t.tags || []).join(' ') + ' ' + (t.summary || '') });
  for (const p of POSITIONS) items.push({ key: 'pos:' + p.id, type: 'pos', title: p.name.uk, sub: p.name.en, hint: 'Позиція', ic: 'map', href: '#/techniques?from=' + p.id, extra: p.desc });
  for (const g of GLOSSARY) items.push({ key: 'term:' + g.id, type: 'term', title: g.term.uk, sub: g.term.en, hint: 'Словник', color: glossCatById(g.cat)?.color, ic: 'book', href: '#/glossary?t=' + g.id, extra: (g.also || []).join(' ') });
  for (const it of items) { it.n1 = norm(it.title); it.n2 = norm(it.sub); it.n3 = norm(it.extra); }
  return items;
}
const GROUPS = [['page', 'Сторінки', 5], ['tech', 'Техніки', 8], ['pos', 'Позиції', 4], ['term', 'Словник', 5]];

function score(it, ws) {
  let s = 0;
  for (const w of ws) {
    const a = it.n1, b = it.n2;
    if (a.startsWith(w) || b.startsWith(w)) s += 100;
    else if (a.includes(' ' + w) || b.includes(' ' + w)) s += 60;
    else if (a.includes(w) || b.includes(w)) s += 40;
    else if (it.n3.includes(w)) s += 12;
    else return 0;
  }
  return s;
}

function hl(text, ws) {
  const n = norm(text);
  if (n.length !== text.length || !ws.length) return text;
  const mark = new Array(text.length).fill(false);
  for (const w of ws) { const i = n.indexOf(w); if (i >= 0) for (let k = i; k < i + w.length; k++) mark[k] = true; }
  const out = []; let i = 0;
  while (i < text.length) {
    let j = i; while (j < text.length && mark[j] === mark[i]) j++;
    out.push(mark[i] ? h('mark', text.slice(i, j)) : text.slice(i, j)); i = j;
  }
  return out;
}

function close() {
  if (!overlay) return;
  overlay.remove(); overlay = null;
  document.body.classList.remove('pal-open');
  try { prevFocus?.focus?.(); } catch { /* ignore */ }
}

function open() {
  if (overlay) { overlay.querySelector('input')?.select(); return; }
  prevFocus = document.activeElement;
  const items = buildItems();
  const byKey = new Map(items.map((i) => [i.key, i]));
  let shown = [], active = 0;

  const input = h('input.pal-input', { type: 'text', placeholder: 'Шукай техніку, позицію, термін або сторінку…', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal-list', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Пошук' });
  const list = h('div.pal-list#pal-list', { role: 'listbox', 'aria-label': 'Результати' });
  const closeBtn = h('button.pal-close', { type: 'button', 'aria-label': 'Закрити', onclick: close }, icon('x', { size: 18 }));
  const dlg = h('div.pal', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Командна палітра' },
    h('div.pal-head', icon('search', { size: 20 }), input, closeBtn), list,
    h('div.pal-foot', h('span', h('span.kbd', '↑'), ' ', h('span.kbd', '↓'), ' вибір'), h('span', h('span.kbd', 'Enter'), ' відкрити'), h('span', h('span.kbd', 'Esc'), ' закрити')));
  overlay = h('div.pal-overlay', dlg);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });

  const activate = (it) => {
    if (!it) return;
    saveRecent(it.key);
    close();
    if (it.action === 'random') { if (TECHNIQUES.length) location.hash = '#/technique/' + encodeURIComponent(TECHNIQUES[Math.floor(Math.random() * TECHNIQUES.length)].id); }
    else location.hash = it.href.slice(1);
  };
  const setActive = (i) => {
    if (!shown.length) return;
    active = (i + shown.length) % shown.length;
    list.querySelectorAll('.pal-opt').forEach((o, k) => o.setAttribute('aria-selected', String(k === active)));
    const o = list.querySelectorAll('.pal-opt')[active];
    input.setAttribute('aria-activedescendant', o.id);
    o.scrollIntoView({ block: 'nearest' });
  };
  const opt = (it, ws, k) => h('div.pal-opt', { role: 'option', id: 'pal-opt-' + k, 'aria-selected': 'false', style: it.color ? `--c:${it.color}` : null,
    onmousemove: () => { if (active !== k) setActive(k); }, onclick: () => activate(it) },
  h('span.pal-ic', icon(it.ic, { size: 17 })),
  h('div.pal-txt', h('div.pal-t', hl(it.title, ws)), it.sub ? h('div.pal-s', hl(it.sub, ws)) : null),
  it.hint ? h('span.pal-hint', it.hint) : null);

  function render() {
    const ws = norm(input.value).split(/\s+/).filter(Boolean);
    list.replaceChildren(); shown = [];
    const groups = [];
    if (!ws.length) {
      const rec = loadRecent().map((k) => byKey.get(k)).filter(Boolean);
      if (rec.length) groups.push(['Нещодавні', rec]);
      groups.push(['Сторінки', items.filter((i) => i.type === 'page')]);
    } else {
      for (const [type, label, max] of GROUPS) {
        const arr = items.filter((i) => i.type === type).map((i) => [i, score(i, ws)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, max).map(([i]) => i);
        if (arr.length) groups.push([label, arr]);
      }
    }
    if (!groups.length) { list.append(h('div.pal-empty', 'Нічого не знайдено')); input.removeAttribute('aria-activedescendant'); return; }
    for (const [label, arr] of groups) {
      list.append(h('div.pal-group', { role: 'group', 'aria-label': label }, h('div.pal-group-h', { 'aria-hidden': 'true' }, label),
        arr.map((it) => { const k = shown.length; shown.push(it); return opt(it, ws, k); })));
    }
    setActive(0);
  }

  input.addEventListener('input', render);
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Home' && !input.value) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && !input.value) { e.preventDefault(); setActive(shown.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); activate(shown[active]); }
    else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === input ? closeBtn : input).focus(); }
  });
  document.body.append(overlay);
  document.body.classList.add('pal-open');
  render();
  input.focus();
}

export function initPalette() {
  if (inited) return;
  inited = true;
  loadCSS('css/palette.css');
  window.addEventListener('g360:palette', () => open());
  bus.on('route', close);
}
