// Картки технік зі спільним ледачим завантаженням мініатюр та «гортанням» кроків при наведенні.
// Використання:  const scope = createCardScope();  el.append(scope.card(tech));  ...  cleanup: scope.destroy();
import { h, icon, loadCSS } from '../core/dom.js';
import { store } from '../core/store.js';
import { bus } from '../core/events.js';
import { renderThumb } from '../engine/index.js';
import { catById, beltById, posById } from '../data/index.js';

export const THUMB_W = 480, THUMB_H = 300;
const REDUCED = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const STATUS_LABEL = { new: 'Нова', learning: 'Вчу', learned: 'Вивчено', mastered: 'Відточено' };
export const GI_LABEL = { both: 'Gi · No-Gi', gi: 'Gi', nogi: 'No-Gi' };
export const ROLE_LABEL = { top: 'Зверху', bottom: 'Знизу', standing: 'У стійці' };
export const CAT_ICON = { takedown: 'swords', 'guard-pass': 'shield', sweep: 'rotate', transition: 'arrowRight', choke: 'zap', 'joint-lock': 'target', escape: 'hand' };

export const posName = (id) => (id === 'tap' ? 'Здача' : posById(id)?.name.uk || id || '—');

// ---------- Глобальна черга рендера мініатюр (по одній, з паузою на малювання) ----------
const queue = [];
let pumping = false;
let webglBroken = false;
let warned = false;
const tick = () => new Promise((r) => setTimeout(r, 0));

function pump() {
  if (pumping) return;
  pumping = true;
  (async () => {
    while (queue.length) {
      const job = queue.shift();
      if (job.cancelled) continue;
      if (webglBroken) { job.fail?.(new Error('webgl')); continue; }
      try {
        const url = await renderThumb(job.tech, { step: job.step, view: job.view || 'iso', w: THUMB_W, h: THUMB_H });
        if (!job.cancelled) job.done(url);
      } catch (e) {
        if (/WebGL|context/i.test(String(e?.message))) webglBroken = true;
        if (!warned) { warned = true; console.warn('[thumbs] не вдалося відрендерити мініатюру:', e?.message || e); }
        if (!job.cancelled) job.fail?.(e);
      }
      await tick();
    }
    pumping = false;
  })();
}
function enqueue(job, high = false) {
  if (high) queue.unshift(job); else queue.push(job);
  pump();
  return job;
}

/** Індекси кроків для flip-book (до 6, рівномірно, з першим і останнім). */
export function flipFrames(n) {
  if (n <= 1) return [0];
  if (n <= 6) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: 6 }, (_, i) => Math.round((i * (n - 1)) / 5));
}

export function createCardScope() {
  loadCSS('css/tech-card.css');
  const jobs = new Set();
  const cards = new Set();
  const flips = new Set();
  const thumbs = new Map(); // елемент → { tech, opts, job, loaded }
  let destroyed = false;

  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        const st = thumbs.get(e.target);
        if (!st) continue;
        if (e.isIntersecting) {
          if (!st.loaded && !st.job) {
            st.job = enqueue({
              tech: st.tech, step: st.opts.step, view: st.opts.view,
              done: (url) => { st.job = null; paintThumb(e.target, st, url); },
              fail: () => { st.job = null; e.target.dataset.state = 'error'; },
            });
            jobs.add(st.job);
          }
        } else if (st.job) {
          st.job.cancelled = true; jobs.delete(st.job); st.job = null; // прокрутили повз — не витрачаємо час рендера
        }
      }
    }, { rootMargin: '320px 0px' })
    : null;

  function paintThumb(box, st, url) {
    st.loaded = true;
    let img = box.querySelector('img.tcard-img');
    if (!img) { img = h('img.tcard-img', { alt: '', decoding: 'async', draggable: 'false' }); box.prepend(img); }
    img.onload = () => { box.dataset.state = 'ready'; img.classList.add('on'); };
    img.src = url;
  }

  /** Підключити ледачу мініатюру до контейнера `box`. */
  function thumb(box, tech, opts = {}) {
    box.dataset.state = 'loading';
    const st = { tech, opts, job: null, loaded: false };
    thumbs.set(box, st);
    if (io) io.observe(box);
    else { // старий браузер: рендеримо одразу в чергу
      st.job = enqueue({ tech, step: opts.step, view: opts.view, done: (u) => paintThumb(box, st, u), fail: () => { box.dataset.state = 'error'; } });
      jobs.add(st.job);
    }
    return box;
  }

  // ---------- flip-book ----------
  function flipbook(box, tech) {
    const frames = flipFrames(tech.steps.length);
    let imgs = [], ready = [], timer = 0, cur = -1, active = false, fjobs = [], hint = 0;
    const label = h('span.tcard-flip-label');
    const segs = h('div.tcard-segs', frames.map(() => h('i')));
    const bar = h('div.tcard-flip', { 'aria-hidden': 'true' }, label, segs);

    const show = (k) => {
      cur = k;
      imgs.forEach((im, i) => im?.classList.toggle('on', i === k));
      [...segs.children].forEach((s, i) => s.classList.toggle('cur', i === k));
      const idx = frames[k];
      label.textContent = `${idx + 1}/${tech.steps.length} · ${tech.steps[idx]?.title || ''}`;
    };
    const advance = () => {
      if (!active) return;
      const n = frames.length;
      for (let d = 1; d <= n; d++) {
        const k = (cur + d + n) % n;
        if (ready[k]) { if (k !== cur) show(k); return; }
      }
    };
    function start() {
      if (active || REDUCED() || webglBroken || tech.steps.length < 2) return;
      active = true;
      clearTimeout(hint);
      box.classList.add('flipping');
      box.append(bar);
      imgs = frames.map((idx, k) => {
        const im = h('img.tcard-frame', { alt: '', decoding: 'async', draggable: 'false' });
        box.insertBefore(im, bar);
        return im;
      });
      ready = frames.map(() => false);
      cur = -1;
      fjobs = frames.map((idx, k) => ({
        tech, step: idx, view: 'iso',
        done: (url) => {
          if (!active) return;
          imgs[k].onload = () => { ready[k] = true; segs.children[k]?.classList.add('ready'); if (cur < 0) show(k); };
          imgs[k].src = url;
        },
      }));
      fjobs.forEach((j) => jobs.add(j));
      queue.unshift(...fjobs); // кадри мають іти по порядку й раніше за решту черги
      pump();
      timer = setInterval(advance, 760);
    }
    function stop() {
      clearTimeout(hint);
      if (!active) return;
      active = false;
      clearInterval(timer);
      fjobs.forEach((j) => { j.cancelled = true; jobs.delete(j); });
      fjobs = [];
      imgs.forEach((im) => im.remove());
      imgs = []; ready = []; cur = -1;
      [...segs.children].forEach((s) => s.classList.remove('ready', 'cur'));
      bar.remove();
      box.classList.remove('flipping');
    }
    const api = { start, stop, hover: () => { clearTimeout(hint); hint = setTimeout(start, 140); } };
    flips.add(api);
    return api;
  }

  // ---------- Малювання стану (вибране, прогрес) ----------
  function paint(el) {
    const id = el.dataset.id;
    const fav = store.isFavorite(id);
    const fb = el.querySelector('.tcard-fav');
    if (fb) {
      fb.setAttribute('aria-pressed', String(fav));
      fb.setAttribute('aria-label', fav ? 'Прибрати з вибраного' : 'Додати до вибраного');
      fb.title = fav ? 'Прибрати з вибраного' : 'Додати до вибраного';
      fb.replaceChildren(icon(fav ? 'starFill' : 'star', { size: 18 }));
    }
    const st = store.getProgress(id).status;
    el.dataset.status = st;
    const sb = el.querySelector('.tcard-status');
    if (sb) {
      sb.hidden = st === 'new';
      sb.className = 'tcard-status badge ' + (st === 'learning' ? 'accent' : st === 'new' ? '' : 'good');
      sb.replaceChildren(...(st === 'learned' || st === 'mastered' ? [icon('check', { size: 12 })] : []), STATUS_LABEL[st]);
    }
  }
  const offFav = bus.on('store:favorites', () => cards.forEach(paint));
  const offProg = bus.on('store:progress', () => cards.forEach(paint));

  /** Повна картка. opts: { layout:'grid'|'feature', index } */
  function card(tech, opts = {}) {
    const cat = catById(tech.category);
    const belt = beltById(tech.belt);
    const gi = GI_LABEL[tech.gi] || GI_LABEL.both;
    const diff = Math.max(1, Math.min(5, tech.difficulty || 1));
    const box = h('div.tcard-thumb', { 'aria-hidden': 'true' },
      h('span.tcard-ph', icon(CAT_ICON[tech.category] || 'logo', { size: 34 })),
      h('span.tcard-cat', h('i.dot'), cat?.uk || tech.category),
      h('span.tcard-gi', gi),
    );
    thumb(box, tech, { step: tech.thumb });
    const fav = h('button.tcard-fav', { type: 'button', onclick: (e) => { e.preventDefault(); e.stopPropagation(); store.toggleFavorite(tech.id); } });
    const link = h('a.tcard-link', { href: `#/technique/${encodeURIComponent(tech.id)}` }, tech.name?.uk || tech.id);
    const el = h('article.tcard' + (opts.layout === 'feature' ? '.is-feature' : ''), { dataset: { id: tech.id, cat: tech.category }, style: `--c:${cat?.color || 'var(--accent)'}` },
      box,
      fav,
      h('div.tcard-body',
        h('h3.tcard-title', link),
        h('div.tcard-en', tech.name?.en || ''),
        h('p.tcard-sum', tech.summary || ''),
        h('div.tcard-route', h('span', posName(tech.from)), icon('arrowRight', { size: 13 }), h('span', posName(tech.to))),
        h('div.tcard-meta',
          h('span.tcard-belt', { title: `Пояс: ${belt?.uk || tech.belt}` }, h('i.belt-pill', { style: `--b:${belt?.color || '#fff'}` }), h('span', belt?.uk || '')),
          h('span.dots-diff', { role: 'img', 'aria-label': `Складність ${diff} з 5`, title: `Складність ${diff} з 5` }, [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= diff ? 'on' : '' }))),
          h('span.tcard-role', ROLE_LABEL[tech.role] || ''),
          h('span.tcard-status.badge', { hidden: true }),
        ),
      ),
    );
    if (opts.index != null) el.append(h('span.tcard-n', { 'aria-hidden': 'true' }, String(opts.index)));
    const fb = flipbook(box, tech);
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') fb.hover(); });
    el.addEventListener('pointerleave', () => fb.stop());
    el.addEventListener('focusin', (e) => { if (e.target.matches?.(':focus-visible')) fb.hover(); });
    el.addEventListener('focusout', () => fb.stop());
    cards.add(el);
    paint(el);
    return el;
  }

  /** Компактний рядок: мініатюра + назва + статус. extra — додатковий вузол праворуч. */
  function mini(tech, { extra, note } = {}) {
    const cat = catById(tech.category);
    const box = h('div.tmini-thumb', { 'aria-hidden': 'true' }, h('span.tcard-ph', icon(CAT_ICON[tech.category] || 'logo', { size: 22 })));
    thumb(box, tech, { step: tech.thumb });
    const el = h('a.tmini', { href: `#/technique/${encodeURIComponent(tech.id)}`, dataset: { id: tech.id }, style: `--c:${cat?.color || 'var(--accent)'}` },
      box,
      h('div.tmini-body',
        h('div.tmini-title', tech.name?.uk || tech.id),
        h('div.tmini-sub', h('i.dot'), cat?.uk || '', note ? h('span.tmini-note', ' · ' + note) : null),
      ),
      h('span.tcard-status.badge', { hidden: true }),
      extra,
    );
    cards.add(el);
    paint(el);
    return el;
  }

  function destroy() {
    destroyed = true;
    io?.disconnect();
    thumbs.clear();
    jobs.forEach((j) => { j.cancelled = true; });
    jobs.clear();
    flips.forEach((f) => f.stop());
    flips.clear();
    cards.clear();
    offFav?.(); offProg?.();
  }

  return { card, mini, thumb, destroy, get destroyed() { return destroyed; } };
}
