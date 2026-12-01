// Публічний API даних для сторінок.
import { TECHNIQUES, LOAD_ERRORS } from './techniques/index.js';
import { POSITIONS, posById } from './positions.js';
import { CATEGORIES, BELTS, catById, beltById } from './meta.js';
import { norm } from '../core/dom.js';

export { TECHNIQUES, LOAD_ERRORS, POSITIONS, posById, CATEGORIES, BELTS, catById, beltById };

const byId = new Map(TECHNIQUES.map((t) => [t.id, t]));
export const techById = (id) => byId.get(id);
export const techsByCategory = (cat) => TECHNIQUES.filter((t) => t.category === cat);
export const techsFrom = (pos, role = null) => TECHNIQUES.filter((t) => t.from === pos && (!role || t.role === role));
export const techsTo = (pos) => TECHNIQUES.filter((t) => t.to === pos);

/** Куди ведуть/звідки приходять: повертає {counters, leadsTo, similar} як масиви технік. */
export function relatedTo(t) {
  const pick = (ids) => (ids || []).map(techById).filter(Boolean);
  const similar = TECHNIQUES.filter((x) => x.id !== t.id && (x.from === t.from || x.to === t.to) && x.category === t.category).slice(0, 6);
  return { counters: pick(t.counters), leadsTo: pick(t.leadsTo), similar };
}

const haystack = (t) => norm([t.name?.uk, t.name?.en, t.summary, (t.tags || []).join(' '), catById(t.category)?.uk, posById(t.from)?.name.uk, posById(t.to)?.name.uk].join(' '));
const index = TECHNIQUES.map((t) => ({ t, h: haystack(t) }));

/** Пошук: усі слова запиту мають зустрітися (укр/англ, без урахування регістру). */
export function searchTechniques(q, list = TECHNIQUES) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const ok = new Set(index.filter((x) => words.every((w) => x.h.includes(w))).map((x) => x.t));
  return list.filter((t) => ok.has(t));
}

/** "Техніка дня" — стабільна впродовж доби. */
export function techniqueOfDay(date = new Date()) {
  if (!TECHNIQUES.length) return null;
  const d = Math.floor(date.getTime() / 864e5);
  return TECHNIQUES[(d * 2654435761 >>> 0) % TECHNIQUES.length];
}
