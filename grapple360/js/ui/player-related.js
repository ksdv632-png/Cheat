// Картки пов'язаних технік із ледачими мініатюрами (renderThumb) + навігація «попередня / наступна».
import { h, icon } from '../core/dom.js';
import { catById, TECHNIQUES } from '../data/index.js';

/** Картка техніки; мініатюра рендериться, коли картка наближається до екрана. */
export function techCard(t, { observer, renderThumb, alive }) {
  const cat = catById(t.category);
  const img = h('img.tp-rel-img', { alt: '', loading: 'lazy', decoding: 'async', width: 480, height: 300 });
  const ph = h('div.tp-rel-ph', icon('swords', { size: 28 }));
  const media = h('div.tp-rel-media', ph, img);
  const card = h('a.tp-rel.card.hover', { href: `#/technique/${encodeURIComponent(t.id)}`, 'aria-label': t.name.uk },
    media,
    h('div.tp-rel-body',
      h('div.tp-rel-name', t.name.uk),
      h('div.tp-rel-en', t.name.en || ''),
      h('div.tp-rel-meta',
        h('span.badge.cat', { style: { '--c': cat?.color } }, cat?.uk || t.category),
        h('span.dots-diff', { title: `Складність ${t.difficulty}/5` }, [1, 2, 3, 4, 5].map((k) => h('i', { class: k <= t.difficulty ? 'on' : '' }))),
      ),
    ),
  );
  const load = async () => {
    try {
      const url = await renderThumb(t, { step: t.thumb ?? t.steps.length - 1, view: 'iso', w: 480, h: 300 });
      if (!alive()) return;
      img.onload = () => media.classList.add('ready');
      img.src = url;
    } catch (e) { console.warn('[thumb]', t.id, e); }
  };
  if (observer) { card._load = load; observer.observe(card); } else load();
  return card;
}

/**
 * @param {object} data { counters, leadsTo, similar }
 * @returns {{el: HTMLElement|null, destroy: Function}}
 */
export function buildRelated(data, getRenderThumb) {
  let dead = false;
  const alive = () => !dead;
  let observer = null;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { observer.unobserve(e.target); e.target._load?.(); }
    }, { rootMargin: '240px' });
  }
  const renderThumb = (...a) => getRenderThumb().then((fn) => fn(...a));
  const seen = new Set();
  const take = (arr) => (arr || []).filter((t) => t && !seen.has(t.id) && (seen.add(t.id), true));
  const groups = [
    { key: 'counters', title: 'Контри', sub: 'Чим відповісти на цю техніку', icon: 'shield', items: take(data.counters) },
    { key: 'leadsTo', title: 'Куди веде', sub: 'Що робити далі', icon: 'arrowRight', items: take(data.leadsTo) },
    { key: 'similar', title: 'Схожі техніки', sub: 'З тієї ж позиції або в ту саму', icon: 'sparkles', items: take(data.similar) },
  ].filter((g) => g.items.length);
  if (!groups.length) return { el: null, destroy() {} };
  const el = h('section.tp-related', { 'aria-label': 'Пов’язані техніки' },
    groups.map((g) => h('div.tp-rel-group',
      h('div.tp-rel-head', icon(g.icon, { size: 20 }), h('h2', g.title), h('span.muted', g.sub)),
      h('div.tp-rel-grid', g.items.map((t) => techCard(t, { observer, renderThumb, alive }))),
    )),
  );
  return { el, destroy() { dead = true; observer?.disconnect(); } };
}

/** «Попередня / Наступна» у межах категорії. */
export function buildPrevNext(tech) {
  const list = TECHNIQUES.filter((t) => t.category === tech.category);
  if (list.length < 2) return null;
  const i = list.findIndex((t) => t.id === tech.id);
  if (i < 0) return null;
  const prev = list[(i - 1 + list.length) % list.length], next = list[(i + 1) % list.length];
  const cat = catById(tech.category);
  const link = (t, dir) => h('a.tp-pn.card.hover' + (dir === 'next' ? '.next' : ''), { href: `#/technique/${encodeURIComponent(t.id)}` },
    dir === 'prev' ? icon('chevronLeft', { size: 22 }) : null,
    h('div', h('small', dir === 'prev' ? 'Попередня' : 'Наступна'), h('b', t.name.uk)),
    dir === 'next' ? icon('chevronRight', { size: 22 }) : null,
  );
  return h('nav.tp-prevnext', { 'aria-label': `Техніки категорії «${cat?.uk || tech.category}»` }, link(prev, 'prev'), h('a.tp-pn-all', { href: '#/techniques' }, icon('grid', { size: 18 }), `Усі техніки · ${i + 1} з ${list.length}`), link(next, 'next'));
}
