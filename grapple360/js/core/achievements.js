// Досягнення (гейміфікація): список, обчислення умов, нагороди й золоті тости.
// main.js підхоплює `initAchievements()` автоматично. Сторінки використовують bumpStat/getStats для лічильників.
import { store } from './store.js';
import { bus } from './events.js';
import { toast, todayKey } from './dom.js';
import { TECHNIQUES, CATEGORIES } from '../data/index.js';
import { success } from './sound.js';

// ---------- Рідкість ----------
export const RARITY = {
  common: { id: 'common', uk: 'Звичайне', xp: 10, color: '#9fb0cc' },
  rare: { id: 'rare', uk: 'Рідкісне', xp: 25, color: '#4f8cff' },
  epic: { id: 'epic', uk: 'Епічне', xp: 50, color: '#b86bff' },
  legendary: { id: 'legendary', uk: 'Легендарне', xp: 120, color: '#ffd23f' },
};

// ---------- Додаткова статистика (store.get('stats')) ----------
const STATS = 'stats';
export const getStats = () => store.get(STATS) || {};

/** Збільшити лічильник статистики й перевірити досягнення. */
export function bumpStat(key, n = 1) {
  store.update(STATS, (s) => ({ ...(s || {}), [key]: ((s || {})[key] || 0) + n }));
  scheduleEvaluate();
}
/** Записати максимум (рекорд). */
export function maxStat(key, v) {
  const cur = getStats()[key] || 0;
  if (v > cur) { store.update(STATS, (s) => ({ ...(s || {}), [key]: v })); scheduleEvaluate(); }
}
function markDay() {
  store.update(STATS, (s) => {
    const days = { ...((s || {}).days || {}) };
    const k = todayKey();
    days[k] = (days[k] || 0) + 1;
    const keys = Object.keys(days).sort();
    for (const old of keys.slice(0, Math.max(0, keys.length - 400))) delete days[old];
    return { ...(s || {}), days };
  });
}

// ---------- Активність за днями ----------
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/** Map «yyyy-mm-dd» → вага активності (журнал, прогрес, XP, серія). */
export function activityMap() {
  const m = new Map();
  const add = (k, n = 1) => { if (k) m.set(k, (m.get(k) || 0) + n); };
  const st = getStats();
  for (const [k, v] of Object.entries(st.days || {})) add(k, v);
  for (const j of store.get('journal') || []) add(j.date, 2 + Math.round((j.minutes || 0) / 30));
  for (const p of Object.values(store.get('progress') || {})) if (p.last) add(todayKey(new Date(p.last)), 1);
  for (const x of store.get('xpLog') || []) { const k = todayKey(new Date(x.t)); if (!(st.days || {})[k]) add(k, 1); }
  const s = store.get('streak');
  if (s && s.last && s.count > 0) {
    const base = new Date(s.last + 'T12:00:00');
    for (let i = 0; i < s.count && i < 400; i++) { const k = todayKey(addDays(base, -i)); if (!m.has(k)) add(k, 1); }
  }
  return m;
}

/** Поточна серія днів поспіль (сьогодні або вчора — ще не обірвана). */
export function currentStreak(map = activityMap()) {
  let d = new Date(), n = 0;
  if (!map.has(todayKey(d))) d = addDays(d, -1);
  while (map.has(todayKey(d)) && n < 1000) { n++; d = addDays(d, -1); }
  return n;
}
export function bestStreak() { return Math.max(store.get('streak')?.best || 0, currentStreak()); }

// ---------- Контекст для умов ----------
export function buildCtx() {
  const byId = new Map(TECHNIQUES.map((t) => [t.id, t]));
  const progress = store.get('progress') || {};
  let views = 0, learned = 0, mastered = 0;
  const viewedCats = new Set(), learnedCats = new Set();
  for (const [id, p] of Object.entries(progress)) {
    const t = byId.get(id);
    if (p.views > 0) { views++; if (t) viewedCats.add(t.category); }
    if (p.status === 'learned' || p.status === 'mastered') { learned++; if (t) learnedCats.add(t.category); }
    if (p.status === 'mastered') mastered++;
  }
  const quiz = store.get('quiz') || {};
  const st = getStats();
  const journal = store.get('journal') || [];
  const now = new Date();
  return {
    now, hour: now.getHours(),
    xp: store.xp, level: store.level(),
    views, learned, mastered, viewedCats: viewedCats.size, learnedCats: learnedCats.size,
    favorites: (store.get('favorites') || []).length,
    streak: bestStreak(),
    quizPlayed: quiz.played || 0, quizCorrect: quiz.correct || 0,
    perfect: st.perfectQuiz || 0, quizStreak: st.quizStreak || 0, blitz: st.blitzBest || 0,
    srsMature: Object.values(quiz.srs || {}).filter((x) => x.b >= 4).length,
    rounds: st.rounds || 0, warmups: st.warmups || 0, drills: st.drills || 0, reps: st.reps || 0,
    journal: journal.length, minutes: journal.reduce((a, j) => a + (j.minutes || 0), 0),
    wins: store.get('roll')?.wins || 0,
  };
}

// ---------- Список досягнень ----------
const A = (id, name, desc, icon, rarity, goal, value) => ({ id, name, desc, icon, rarity, goal, value });
const N = CATEGORIES.length;

export const ACHIEVEMENTS = [
  A('first-view', 'Перший погляд', 'Відкрий свою першу техніку.', 'eye', 'common', 1, (c) => c.views),
  A('views-10', 'Допитливий', 'Переглянь 10 технік.', 'search', 'common', 10, (c) => c.views),
  A('views-25', 'Дослідник татамі', 'Переглянь 25 технік.', 'map', 'rare', 25, (c) => c.views),
  A('views-50', 'Жива енциклопедія', 'Переглянь 50 технік.', 'book', 'epic', 50, (c) => c.views),

  A('learned-1', 'Перший прийом', 'Познач першу техніку як вивчену.', 'check', 'common', 1, (c) => c.learned),
  A('learned-5', 'Арсенал', 'Вивчи 5 технік.', 'checkCircle', 'rare', 5, (c) => c.learned),
  A('learned-20', 'Майстер арсеналу', 'Вивчи 20 технік.', 'shield', 'epic', 20, (c) => c.learned),
  A('mastered-1', 'Відточено', 'Доведи першу техніку до рівня «відточено».', 'target', 'rare', 1, (c) => c.mastered),
  A('mastered-5', 'Філігрань', 'Відточи 5 технік.', 'sparkles', 'epic', 5, (c) => c.mastered),

  A('streak-3', 'Розгін', 'Займайся 3 дні поспіль.', 'flame', 'common', 3, (c) => c.streak),
  A('streak-7', 'Тиждень на татамі', 'Займайся 7 днів поспіль.', 'flame', 'rare', 7, (c) => c.streak),
  A('streak-30', 'Залізна дисципліна', 'Займайся 30 днів поспіль.', 'flame', 'legendary', 30, (c) => c.streak),

  A('fav-5', 'Колекціонер', 'Додай 5 технік у вибране.', 'star', 'common', 5, (c) => c.favorites),
  A('fav-20', 'Кураторська добірка', 'Збери 20 технік у вибраному.', 'starFill', 'rare', 20, (c) => c.favorites),

  A('quiz-first', 'Перший іспит', 'Пройди будь-який квіз до кінця.', 'brain', 'common', 1, (c) => c.quizPlayed),
  A('quiz-perfect', 'Без жодної помилки', 'Пройди квіз із 5+ питань без жодної помилки.', 'trophy', 'rare', 1, (c) => c.perfect),
  A('quiz-100', 'Ерудит', 'Дай 100 правильних відповідей у квізах.', 'brain', 'rare', 100, (c) => c.quizCorrect),
  A('quiz-streak-10', 'Серія з десяти', 'Дай 10 правильних відповідей поспіль.', 'zap', 'rare', 10, (c) => c.quizStreak),
  A('blitz-15', 'Блискавка', 'Дай 15 правильних відповідей за 60 секунд у режимі «Блискавка».', 'zap', 'epic', 15, (c) => c.blitz),
  A('srs-10', 'Тренована пам’ять', 'Підніми 10 флеш-карток до 4-ї коробки Лейтнера.', 'repeat', 'rare', 10, (c) => c.srsMature),

  A('timer-first', 'Перший гонг', 'Заверши свій перший раунд на таймері.', 'timer', 'common', 1, (c) => c.rounds),
  A('timer-10', 'Десять раундів', 'Відпрацюй 10 раундів на таймері.', 'timer', 'rare', 10, (c) => c.rounds),
  A('timer-50', 'П’ятдесят раундів', 'Відпрацюй 50 раундів на таймері.', 'timer', 'epic', 50, (c) => c.rounds),
  A('warmup-1', 'Розім’ятий', 'Заверши покрокову розминку.', 'sun', 'common', 1, (c) => c.warmups),
  A('drill-1', 'Перша серія', 'Заверши тренування-дрилі.', 'repeat', 'common', 1, (c) => c.drills),
  A('reps-500', 'П’ятсот повторень', 'Виконай 500 повторень у дрилях.', 'hand', 'rare', 500, (c) => c.reps),

  A('journal-1', 'Щоденник', 'Зроби перший запис у журналі тренувань.', 'calendar', 'common', 1, (c) => c.journal),
  A('journal-10', 'Літописець', 'Зроби 10 записів у журналі.', 'bookmark', 'rare', 10, (c) => c.journal),
  A('hours-10', '10 годин на татамі', 'Накопич 10 годин тренувань у журналі.', 'gauge', 'epic', 600, (c) => c.minutes),

  A('roll-1', 'Перша перемога', 'Переможи в симуляторі ролла.', 'swords', 'common', 1, (c) => c.wins),
  A('roll-10', 'Ветеран ролів', 'Здобудь 10 перемог у симуляторі ролла.', 'swords', 'rare', 10, (c) => c.wins),

  A('night-owl', 'Нічна сова', 'Зазирни на татамі між 00:00 і 05:00.', 'moon', 'rare', 1, (c) => (c.hour < 5 ? 1 : 0)),
  A('early-bird', 'Рання пташка', 'Займайся між 05:00 і 07:00.', 'sun', 'rare', 1, (c) => (c.hour >= 5 && c.hour < 7 ? 1 : 0)),
  A('all-cats', 'Мандрівник', `Переглянь техніку в кожній із ${N} категорій.`, 'grid', 'epic', N, (c) => c.viewedCats),
  A('polymath', 'Універсал', `Вивчи принаймні по одній техніці з кожної з ${N} категорій.`, 'trophy', 'legendary', N, (c) => c.learnedCats),

  A('level-10', 'Рівень 10', 'Досягни 10-го рівня.', 'trendUp', 'rare', 10, (c) => c.level),
  A('belt-blue', 'Синій пояс', 'Набери 600 XP.', 'shield', 'epic', 600, (c) => c.xp),
  A('belt-purple', 'Фіолетовий пояс', 'Набери 1800 XP.', 'shield', 'epic', 1800, (c) => c.xp),
  A('belt-black', 'Чорний пояс', 'Набери 8000 XP.', 'trophy', 'legendary', 8000, (c) => c.xp),
];
export const ACH_BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

/** Прогрес досягнення: {cur, goal, pct, done}. Для «разових» (goal 1) пасивні умови не показуємо як прогрес. */
export function achievementProgress(a, ctx = buildCtx()) {
  const done = !!(store.get('achievements') || {})[a.id];
  let cur = 0;
  try { cur = Math.max(0, Number(a.value(ctx)) || 0); } catch { cur = 0; }
  if (done) cur = a.goal;
  return { cur: Math.min(cur, a.goal), goal: a.goal, pct: Math.min(1, cur / a.goal), done };
}

// ---------- Перевірка й сповіщення ----------
let evaluating = false, timer = null, announceQ = 0;

export function evaluateAchievements() {
  if (evaluating) return [];
  evaluating = true;
  const got = [];
  try {
    for (let pass = 0; pass < 4; pass++) {
      const ctx = buildCtx();
      let any = false;
      for (const a of ACHIEVEMENTS) {
        if ((store.get('achievements') || {})[a.id]) continue;
        let v = 0;
        try { v = Number(a.value(ctx)) || 0; } catch { v = 0; }
        if (v >= a.goal && store.unlock(a.id)) {
          any = true; got.push(a);
          store.addXP(RARITY[a.rarity].xp, `Досягнення: ${a.name}`);
        }
      }
      if (!any) break;
    }
  } catch (e) { console.error('[achievements]', e); } finally { evaluating = false; }
  if (got.length) announce(got);
  return got;
}

function announce(list) {
  try { success(); } catch { /* звук необов'язковий */ }
  list.forEach((a) => {
    const delay = announceQ++ * 1300;
    setTimeout(() => {
      announceQ = Math.max(0, announceQ - 1);
      toast(`Досягнення: «${a.name}» · +${RARITY[a.rarity].xp} XP`, { tone: 'gold', icon: 'trophy', ms: 4200 });
    }, delay);
  });
}

export function scheduleEvaluate(ms = 60) {
  clearTimeout(timer);
  timer = setTimeout(evaluateAchievements, ms);
}

let inited = false;
export function initAchievements() {
  if (inited) return;
  inited = true;
  // 'store' спрацьовує на будь-яку зміну (progress, xp, favorites, streak, journal, quiz, roll, stats…), 'route' — на перехід
  for (const ev of ['store', 'route']) bus.on(ev, () => scheduleEvaluate());
  // кожне нарахування XP — це «активний день» для календаря
  bus.on('xp', () => { try { markDay(); } catch { /* ignore */ } });
  scheduleEvaluate(2200);
}
