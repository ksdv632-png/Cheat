// Єдине сховище стану застосунку (localStorage). Усе, що користувач "накопичує", живе тут.
import { bus } from './events.js';

const KEY = 'grapple360:v1';

const DEFAULTS = () => ({
  v: 1,
  theme: 'dark',
  settings: { voice: false, speed: 1, mirror: false, ghost: 'next', labels: true, autoRotate: false },
  favorites: [],            // id технік
  progress: {},             // id -> { status: 'new'|'learning'|'learned'|'mastered', views: n, last: ts }
  xp: 0,
  xpLog: [],                // останні нарахування [{t, n, why}]
  streak: { last: null, count: 0, best: 0 },
  journal: [],              // [{id, date, title, minutes, rpe, notes, techniques:[ids]}]
  achievements: {},         // id -> ts
  quiz: { best: 0, played: 0, correct: 0, total: 0, srs: {} },
  roll: { wins: 0, rolls: 0, bestChain: 0 },
  timer: { rounds: 5, round: 300, rest: 60, warn: 30 },
});

let state;
try { state = { ...DEFAULTS(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { state = DEFAULTS(); }
for (const [k, v] of Object.entries(DEFAULTS())) if (state[k] === undefined) state[k] = v;

let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ } }, 120);
}
function changed(key, value) { save(); bus.emit('store', { key, value }); bus.emit('store:' + key, value); }

export const BELT_XP = [
  { id: 'white', min: 0 }, { id: 'blue', min: 600 }, { id: 'purple', min: 1800 },
  { id: 'brown', min: 4000 }, { id: 'black', min: 8000 },
];

export const store = {
  /** Прочитати значення верхнього рівня стану */
  get: (key) => state[key],
  set(key, value) { state[key] = value; changed(key, value); },
  update(key, fn) { state[key] = fn(state[key]) ?? state[key]; changed(key, state[key]); },
  /** Для відладки / експорту */
  dump: () => JSON.parse(JSON.stringify(state)),
  reset() { state = DEFAULTS(); save(); bus.emit('store', { key: '*' }); },
  import(obj) { state = { ...DEFAULTS(), ...obj }; save(); bus.emit('store', { key: '*' }); },

  // ---- вибране ----
  isFavorite: (id) => state.favorites.includes(id),
  toggleFavorite(id) {
    const on = !state.favorites.includes(id);
    state.favorites = on ? [...state.favorites, id] : state.favorites.filter((x) => x !== id);
    changed('favorites', state.favorites);
    return on;
  },

  // ---- прогрес по техніках ----
  getProgress: (id) => state.progress[id] || { status: 'new', views: 0, last: 0 },
  setStatus(id, status) {
    const p = { ...store.getProgress(id), status, last: Date.now() };
    state.progress = { ...state.progress, [id]: p };
    changed('progress', state.progress);
    if (status === 'learned') store.addXP(30, 'Техніку вивчено');
    if (status === 'mastered') store.addXP(50, 'Техніку відточено');
  },
  recordView(id) {
    const prev = store.getProgress(id);
    const first = prev.views === 0;
    state.progress = { ...state.progress, [id]: { ...prev, status: prev.status === 'new' ? 'learning' : prev.status, views: prev.views + 1, last: Date.now() } };
    changed('progress', state.progress);
    if (first) store.addXP(5, 'Нова техніка переглянута');
    store.touchStreak();
  },
  countByStatus(status) { return Object.values(state.progress).filter((p) => p.status === status).length; },

  // ---- XP, пояси, серія днів ----
  get xp() { return state.xp; },
  addXP(n, why = '') {
    state.xp += n;
    state.xpLog = [{ t: Date.now(), n, why }, ...state.xpLog].slice(0, 50);
    changed('xp', state.xp);
    bus.emit('xp', { n, why, total: state.xp });
  },
  level() { return Math.floor(Math.sqrt(state.xp / 40)) + 1; },
  belt() { let b = BELT_XP[0]; for (const x of BELT_XP) if (state.xp >= x.min) b = x; return b.id; },
  beltProgress() {
    const i = BELT_XP.findIndex((b) => b.id === store.belt());
    const cur = BELT_XP[i], nxt = BELT_XP[i + 1];
    if (!nxt) return { cur: cur.id, next: null, pct: 1, xpToNext: 0 };
    return { cur: cur.id, next: nxt.id, pct: (state.xp - cur.min) / (nxt.min - cur.min), xpToNext: nxt.min - state.xp };
  },
  touchStreak() {
    const d = new Date(), key = d.toISOString().slice(0, 10);
    const s = state.streak;
    if (s.last === key) return;
    const y = new Date(d.getTime() - 864e5).toISOString().slice(0, 10);
    s.count = s.last === y ? s.count + 1 : 1;
    s.best = Math.max(s.best, s.count);
    s.last = key;
    changed('streak', s);
    if (s.count > 1) store.addXP(10, `Серія ${s.count} дн.`);
  },

  // ---- досягнення ----
  unlock(id) {
    if (state.achievements[id]) return false;
    state.achievements = { ...state.achievements, [id]: Date.now() };
    changed('achievements', state.achievements);
    bus.emit('achievement', { id });
    return true;
  },

  // ---- налаштування ----
  setting: (k) => state.settings[k],
  setSetting(k, v) { state.settings = { ...state.settings, [k]: v }; changed('settings', state.settings); },
};

// Тема
export function applyTheme(t = state.theme) {
  document.documentElement.dataset.theme = t;
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.content = t === 'dark' ? '#0b111b' : '#f4f6fb';
}
