// Мініатюри технік через спільний offscreen-рендерер рушія (завантажується ліниво).
import { h, loadCSS } from '../core/dom.js';
import { catById } from '../data/index.js';

let enginePromise = null;
const engine = () => (enginePromise ||= import('../engine/thumbs.js'));

export async function loadThumbURL(tech, opts = {}) {
  const { renderThumb } = await engine();
  return renderThumb(tech, opts);
}
/** Прогріти кеш (помилки ігноруються). */
export function prefetchThumb(tech, opts = {}) { return loadThumbURL(tech, opts).catch(() => null); }

const initials = (t) => (t.name?.uk || t.id || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/**
 * Контейнер-мініатюра з плейсхолдером; зображення підвантажується, коли блок потрапляє у видиму зону.
 * opts: { w, h, step, view, mirror, lazy, alt, cls }
 */
export function thumbBox(tech, { w = 480, h: hh = 300, step, view = 'iso', mirror = false, lazy = true, alt = '', cls = '', labels = false } = {}) {
  loadCSS('css/pages/ui-game.css');
  const box = h('div.gm-thumb' + (cls ? '.' + cls.split(/\s+/).join('.') : ''), { style: { '--c': catById(tech.category)?.color || 'var(--accent)', aspectRatio: `${w} / ${hh}` } },
    h('span.gm-thumb-ph', initials(tech)));
  let started = false;
  const load = () => {
    if (started) return; started = true;
    loadThumbURL(tech, { w, h: hh, step, view, mirror, labels })
      .then((url) => {
        const img = new Image();
        img.alt = alt; img.decoding = 'async'; img.draggable = false;
        img.onload = () => { box.append(img); box.classList.add('ready'); };
        img.src = url;
      })
      .catch(() => box.classList.add('failed'));
  };
  if (!lazy || !('IntersectionObserver' in window)) load();
  else {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: '240px' });
    io.observe(box);
  }
  box.load = load;
  return box;
}
