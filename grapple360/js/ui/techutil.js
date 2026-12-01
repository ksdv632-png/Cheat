// Спільні чисті утиліти для карти позицій і симулятора ролла (без DOM).
import { TECHNIQUES, posById, catById } from '../data/index.js';

export const ROLE_NAMES = { top: 'зверху', bottom: 'знизу', standing: 'у стійці' };
export const ROLE_TITLES = { top: 'Зверху', bottom: 'Знизу', standing: 'У стійці' };
export const COMPLEMENT = { top: 'bottom', bottom: 'top', standing: 'standing' };
export const ROLE_ORDER = ['standing', 'top', 'bottom'];

/** Узгодити роль із позицією: у стійці — завжди 'standing', на землі — 'top'|'bottom'. */
export function normRole(posId, role) {
  const fam = posById(posId)?.family;
  if (fam === 'stand') return 'standing';
  if (role === 'standing' || !role) return 'top';
  return role;
}

/** Роль бійця A ПІСЛЯ техніки (з урахуванням значень за замовчуванням зі SPEC §4). */
export function toRoleOf(t) {
  if (t.to === 'tap') return 'top';
  const r = t.toRole || (t.category === 'takedown' || t.category === 'sweep' ? 'top' : t.role);
  return normRole(t.to, r);
}

export const techsFromIn = (techs, pos, role = null) => techs.filter((t) => t.from === pos && (!role || t.role === role));
export const techsToIn = (techs, pos) => techs.filter((t) => t.to === pos);

export const posName = (id) => posById(id)?.name?.uk || id;
export const techName = (t) => t?.name?.uk || t?.id || '';

export const LEARNED = new Set(['learned', 'mastered']);

/** Скільки технік (зі списку) вивчено; getStatus(id) -> 'new'|'learning'|'learned'|'mastered'. */
export function coverage(list, getStatus) {
  const total = list.length;
  const done = list.filter((t) => LEARNED.has(getStatus(t.id))).length;
  return { done, total, pct: total ? done / total : 0 };
}

export const STATUS_UK = { new: 'нова', learning: 'у процесі', learned: 'вивчено', mastered: 'відточено' };
export const catColor = (id) => catById(id)?.color || '#7f8fab';

export { TECHNIQUES };
