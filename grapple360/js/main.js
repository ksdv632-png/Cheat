// Точка входу: оболонка, роутер, глобальні модулі.
import { ROUTES } from './routes.js';
import { createRouter } from './core/router.js';
import { store, applyTheme } from './core/store.js';
import { h, icon, $, $$ } from './core/dom.js';
import { bus } from './core/events.js';
import { beltById } from './data/meta.js';

applyTheme();

// ---------- Верхня панель ----------
const top = $('#topbar');
const nav = h('nav.nav#nav', { 'aria-label': 'Основна навігація' },
  ROUTES.filter((r) => r.nav).map((r) => h('a', { href: '#' + r.path, dataset: { page: r.page } }, icon(r.icon, { size: 18 }), r.title)));
const xpChip = h('a.xp-chip', { href: '#/progress', title: 'Твій прогрес' });
function paintXP() {
  const b = beltById(store.belt());
  xpChip.replaceChildren(
    h('span.belt-dot', { style: { background: b.color } }),
    h('span', `Рів. ${store.level()}`), h('small', `${store.xp} XP`),
  );
}
paintXP();
bus.on('store:xp', paintXP);
const themeBtn = h('button.btn.icon.ghost', { 'aria-label': 'Змінити тему', title: 'Тема', onclick: () => {
  const t = store.get('theme') === 'dark' ? 'light' : 'dark';
  store.set('theme', t); applyTheme(t); paintTheme();
} });
const paintTheme = () => themeBtn.replaceChildren(icon(store.get('theme') === 'dark' ? 'sun' : 'moon'));
paintTheme();
const searchBtn = h('button.btn.small', { 'aria-label': 'Пошук (Ctrl+K)', title: 'Пошук (Ctrl+K)', onclick: () => window.dispatchEvent(new CustomEvent('g360:palette')) },
  icon('search', { size: 17 }), h('span', { class: 'search-label' }, 'Пошук'), h('span.kbd', 'Ctrl K'));
const menuBtn = h('button.btn.icon.ghost.menu-btn', { 'aria-label': 'Меню', 'aria-expanded': 'false', onclick: () => {
  const open = nav.classList.toggle('open'); menuBtn.setAttribute('aria-expanded', String(open));
} }, icon('menu'));
top.append(
  h('a.brand', { href: '#/' }, h('span.logo', icon('logo', { size: 20 })), h('span', 'Grapple', h('b', '360'))),
  nav, h('div.spacer'), h('div.top-actions', searchBtn, xpChip, themeBtn, menuBtn),
);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); window.dispatchEvent(new CustomEvent('g360:palette')); }
});

// ---------- Роутинг ----------
const view = $('#view');
let cleanup = null, token = 0;

async function onRoute({ route, params, query, path }) {
  const my = ++token;
  try { cleanup?.(); } catch (e) { console.error('[cleanup]', e); }
  cleanup = null;
  nav.classList.remove('open');
  const current = route?.page;
  $$('.nav a').forEach((a) => (a.dataset.page === current || (current === 'technique' && a.dataset.page === 'library')) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  view.replaceChildren(h('div.page', h('div.muted', 'Завантаження…')));
  if (!route) {
    view.replaceChildren(h('div.page', h('div.empty', h('h2', 'Сторінку не знайдено'), h('p', path), h('a.btn.primary', { href: '#/' }, 'На головну'))));
    return;
  }
  document.title = (route.page === 'home' ? '' : route.title + ' · ') + 'Grapple360';
  try {
    const mod = await import(`./pages/${route.page}.js`);
    if (my !== token) return;
    view.replaceChildren();
    const ret = await mod.mount(view, { params, query, route, path });
    if (my !== token) { try { typeof ret === 'function' ? ret() : ret?.destroy?.(); } catch {} return; }
    cleanup = typeof ret === 'function' ? ret : ret?.destroy?.bind(ret) || null;
    window.scrollTo({ top: 0 });
    bus.emit('route', { page: route.page, params });
  } catch (e) {
    console.error('[page]', route.page, e);
    view.replaceChildren(h('div.page', h('div.empty', h('h2', 'Щось пішло не так'), h('p', String(e.message || e)))));
  }
}

createRouter(ROUTES, onRoute).start();

// ---------- Необов'язкові глобальні модулі (додаються іншими частинами) ----------
for (const [path, fn] of [['./ui/palette.js', 'initPalette'], ['./core/achievements.js', 'initAchievements'], ['./core/voice.js', 'initVoice']]) {
  import(path).then((m) => m[fn]?.()).catch((e) => { if (!/Failed to fetch|Cannot find|404|Importing a module script failed/i.test(String(e))) console.warn('[init]', path, e); });
}

// PWA (лише на реальному хості, щоб не заважати розробці)
if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
