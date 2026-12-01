// Спільні дані й форматери для сторінок «Тренування / Квіз / Прогрес».
import { TECHNIQUES, catById, posById } from '../data/index.js';

export const techMap = () => new Map(TECHNIQUES.map((t) => [t.id, t]));
export const techName = (t) => t?.name?.uk || t?.id || '—';
export const posName = (id) => posById(id)?.name.uk || id || '—';
export const catName = (id) => catById(id)?.uk || id || '—';

/** Індекс ключового кроку для мініатюри. */
export const keyStep = (t) => t.thumb ?? (t.steps ? t.steps.length - 1 : 0);

const MONTHS = ['січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.', 'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.'];
/** '2026-12-01' | Date | ts → «1 груд.» */
export function fmtDay(v, withYear = false) {
  const d = typeof v === 'string' ? new Date(v + 'T12:00:00') : new Date(v);
  if (isNaN(d)) return String(v || '');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? ' ' + d.getFullYear() : ''}`;
}
export function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${fmtDay(d)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
/** «5 хв тому», «вчора» … */
export function relTime(ts) {
  const diff = Date.now() - ts, m = Math.round(diff / 60000);
  if (m < 1) return 'щойно';
  if (m < 60) return `${m} хв тому`;
  const hh = Math.round(m / 60);
  if (hh < 24) return `${hh} год тому`;
  const d = Math.round(hh / 24);
  if (d === 1) return 'вчора';
  if (d < 7) return `${d} дн. тому`;
  return fmtDay(ts);
}
/** Хвилини → «1 г 20 хв». */
export function fmtMinutes(min) {
  min = Math.round(min || 0);
  if (min < 60) return `${min} хв`;
  const hh = Math.floor(min / 60), m = min % 60;
  return m ? `${hh} г ${m} хв` : `${hh} г`;
}

/** Глосарій (js/data/glossary.js може ще не існувати). Повертає [{term, en, def}] */
export async function loadGlossary() {
  try {
    const m = await import('../data/glossary.js');
    const raw = m.GLOSSARY || m.TERMS || m.default || Object.values(m).find((x) => Array.isArray(x)) || [];
    const str = (v) => (typeof v === 'string' ? v : v?.uk || v?.ua || '');
    return (Array.isArray(raw) ? raw : Object.values(raw)).map((e) => {
      const term = str(e.term) || str(e.name) || str(e.title) || e.uk || '';
      const en = (typeof e.term === 'object' && e.term?.en) || e.en || e.name?.en || (typeof e.term === 'string' && !term ? e.term : '') || '';
      const def = str(e.def) || str(e.definition) || str(e.desc) || str(e.description) || str(e.text) || str(e.meaning) || '';
      return { term: term || en, en: term && en && en !== term ? en : '', def };
    }).filter((e) => e.term && e.def);
  } catch { return []; }
}
