// Словник термінів: пошук, фільтр за темою, A–Я-навігація, анкорні посилання (#/glossary?t=<id>).
import { h, icon, loadCSS, debounce, norm, plural, toast } from '../core/dom.js';
import { setQuery, parseHash } from '../core/router.js';
import { techsFrom } from '../data/index.js';
import { GLOSSARY, GLOSSARY_CATS, glossCatById, termById, searchGlossary, termTechniques, termPosition } from '../data/glossary.js';

const ALPHABET = 'АБВГҐДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯ'.split('');
const LAT = { X: 'Х', A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т' };
const REDUCED = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function letterOf(g) {
  const c = (g.term.uk || '?').trim().charAt(0).toUpperCase();
  if (ALPHABET.includes(c)) return c;
  return LAT[c] || '#';
}
const byUk = (a, b) => a.term.uk.localeCompare(b.term.uk, 'uk');

export async function mount(el, { query = {} } = {}) {
  loadCSS('css/pages/glossary.css');
  const S = { q: query.q || '', cat: GLOSSARY_CATS.some((c) => c.id === query.cat) ? query.cat : '' };
  const termEls = new Map();
  const timers = [];
  const root = h('div.page.gl');

  // ---------- шапка, пошук, теми ----------
  const input = h('input.input.gl-input', { type: 'search', placeholder: 'Пошук терміна: «шрімп», guard, кузусі…', 'aria-label': 'Пошук у словнику', autocomplete: 'off', spellcheck: 'false', value: S.q });
  const clearBtn = h('button.gl-clear', { type: 'button', 'aria-label': 'Очистити пошук', onclick: () => { input.value = ''; S.q = ''; render(); input.focus(); } }, icon('x', { size: 16 }));
  const catRefs = [];
  const mkChip = (id, label, color) => {
    const n = h('span.n');
    const b = h('button.chip', { type: 'button', 'aria-pressed': 'false', style: color ? `--c:${color}` : null, onclick: () => { S.cat = S.cat === id ? '' : id; render(); } },
      color ? h('i.dot') : null, label, n);
    catRefs.push({ id, b, n });
    return b;
  };
  const cats = h('div.gl-cats', { role: 'group', 'aria-label': 'Теми' },
    mkChip('', 'Усі'), GLOSSARY_CATS.map((c) => mkChip(c.id, c.uk, c.color)));
  const countEl = h('div.gl-count', { role: 'status', 'aria-live': 'polite' });
  const letterBar = h('nav.gl-letters', { 'aria-label': 'Навігація за літерами' });
  const body = h('div.gl-body');

  root.append(
    h('header.page-head',
      h('span.eyebrow', 'Довідник'),
      h('h1', 'Словник'),
      h('p', `${GLOSSARY.length} термінів греплінгу, БЖЖ і дзюдо українською: позиції, техніки, правила, екіпіровка та етикет. Міжнародні назви лишаємо поруч, щоб їх було легко знайти.`)),
    h('div.gl-toolbar', h('div.gl-search', icon('search', { size: 18 }), input, clearBtn)),
    cats, letterBar, countEl, body,
  );
  el.append(root);

  // ---------- картка терміна ----------
  function termEl(g) {
    const cat = glossCatById(g.cat);
    const links = [];
    const seeList = (g.see || []).map(termById).filter(Boolean);
    if (seeList.length) {
      links.push(h('div.term-links', h('span.term-lbl', 'Див. також'),
        seeList.map((s) => h('button.chip.small', { type: 'button', onclick: () => goTo(s.id) }, s.term.uk))));
    }
    const pos = termPosition(g);
    const techs = termTechniques(g, 3);
    if (pos || techs.length) {
      const n = pos ? techsFrom(pos.id).length : 0;
      links.push(h('div.term-links', h('span.term-lbl', 'У каталозі'),
        pos && n ? h('a.chip.small', { href: `#/techniques?from=${pos.id}` }, icon('map', { size: 13 }), `Техніки з позиції «${pos.name.uk}» (${n})`) : null,
        techs.map((t) => h('a.chip.small', { href: `#/technique/${encodeURIComponent(t.id)}` }, icon('play', { size: 12 }), t.name?.uk || t.id))));
    }
    const copy = h('button.term-copy', { type: 'button', title: 'Копіювати посилання', 'aria-label': `Копіювати посилання на термін «${g.term.uk}»`, onclick: async () => {
      const url = `${location.origin}${location.pathname}#/glossary?t=${g.id}`;
      try { await navigator.clipboard.writeText(url); toast('Посилання скопійовано', { icon: 'copy' }); } catch { toast(url, { icon: 'info', ms: 4000 }); }
    } }, icon('share', { size: 15 }));
    return h('article.term', { id: 'term-' + g.id, dataset: { id: g.id }, style: `--c:${cat?.color || 'var(--accent)'}` },
      h('header.term-head',
        h('h3.term-title', h('span.term-uk', g.term.uk), h('span.term-en', g.term.en)),
        copy),
      h('span.badge.cat.term-cat', cat?.uk || ''),
      h('p.term-def', g.def),
      g.also?.length ? h('p.term-also', h('span.term-lbl', 'Також: '), g.also.filter((a) => a.toLowerCase() !== g.term.en.toLowerCase()).join(', ')) : null,
      ...links,
    );
  }
  const getEl = (g) => { let e = termEls.get(g.id); if (!e) { e = termEl(g); termEls.set(g.id, e); } return e; };

  // ---------- рендер ----------
  let visible = new Set();
  let spy = null;
  function render(updateUrl = true) {
    const base = S.q.trim() ? searchGlossary(S.q) : GLOSSARY;
    const items = base.filter((g) => !S.cat || g.cat === S.cat).sort(byUk);
    visible = new Set(items.map((g) => g.id));

    for (const r of catRefs) {
      r.n.textContent = String(r.id ? base.filter((g) => g.cat === r.id).length : base.length);
      r.b.setAttribute('aria-pressed', String(r.id === S.cat));
    }
    clearBtn.hidden = !input.value;
    countEl.textContent = items.length === GLOSSARY.length ? '' : `Знайдено ${items.length} ${plural(items.length, 'термін', 'терміни', 'термінів')} з ${GLOSSARY.length}`;

    const by = new Map();
    for (const g of items) { const l = letterOf(g); (by.get(l) || by.set(l, []).get(l)).push(g); }
    const allLetters = [...new Set(GLOSSARY.map(letterOf))].sort((a, b) => (a === '#') - (b === '#') || ALPHABET.indexOf(a) - ALPHABET.indexOf(b));

    letterBar.replaceChildren(...allLetters.map((l) => {
      const has = by.has(l);
      return h('button.gl-letter-btn', { type: 'button', disabled: !has, dataset: { letter: l }, 'aria-label': `Літера ${l}`, onclick: () => scrollToEl(document.getElementById('gl-letter-' + l)) }, l);
    }));

    body.replaceChildren();
    if (!items.length) {
      body.append(h('div.empty.gl-empty', icon('search', { size: 40 }), h('h2', 'Такого терміна поки немає'),
        h('p', 'Спробуй інше слово або скинь фільтр теми.'), h('button.btn.primary', { type: 'button', onclick: () => { S.q = ''; S.cat = ''; input.value = ''; render(); } }, 'Показати всі терміни')));
    } else {
      for (const l of allLetters) {
        if (!by.has(l)) continue;
        body.append(h('section.gl-letter', { id: 'gl-letter-' + l, dataset: { letter: l } },
          h('h2.gl-letter-h', l), h('div.gl-terms', by.get(l).map(getEl))));
      }
    }
    setupSpy();
    if (updateUrl && parseHash().path === '/glossary') setQuery({ q: S.q.trim(), cat: S.cat, t: '' });
  }

  function setupSpy() {
    spy?.disconnect();
    if (!('IntersectionObserver' in window)) return;
    spy = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const l = e.target.dataset.letter;
        for (const b of letterBar.children) {
          const on = b.dataset.letter === l;
          if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
          if (on) { const c = letterBar; const x = b.offsetLeft - c.clientWidth / 2 + b.offsetWidth / 2; c.scrollTo({ left: x, behavior: 'auto' }); }
        }
      }
    }, { rootMargin: '-120px 0px -70% 0px' });
    body.querySelectorAll('.gl-letter').forEach((s) => spy.observe(s));
  }

  function scrollToEl(node, block = 'start') {
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const off = block === 'center' ? window.innerHeight / 2 - rect.height / 2 : 118;
    window.scrollTo({ top: rect.top + window.scrollY - off, behavior: REDUCED() ? 'auto' : 'smooth' });
  }

  function goTo(id, { push = true } = {}) {
    if (!termById(id)) return;
    if (!visible.has(id)) { S.q = ''; S.cat = ''; input.value = ''; render(false); }
    const node = document.getElementById('term-' + id);
    if (!node) return;
    scrollToEl(node, 'center');
    node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
    timers.push(setTimeout(() => node.classList.remove('flash'), 2200));
    if (push && parseHash().path === '/glossary') setQuery({ t: id });
  }

  // ---------- події ----------
  const onInput = debounce(() => { S.q = input.value; render(); }, 160);
  input.addEventListener('input', () => { clearBtn.hidden = !input.value; onInput(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; S.q = ''; render(); } });

  render(false);
  if (query.t && termById(query.t)) timers.push(setTimeout(() => goTo(query.t, { push: false }), 120));

  return () => { spy?.disconnect(); timers.forEach(clearTimeout); termEls.clear(); };
}
