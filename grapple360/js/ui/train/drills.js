// Дрилі: генератор тренування (категорія / кількість / пояс) зі списком технік і лічильниками повторень.
import { h, icon, clamp, shuffle, toast, plural } from '../../core/dom.js';
import { store } from '../../core/store.js';
import { TECHNIQUES, CATEGORIES, BELTS, catById } from '../../data/index.js';
import { bumpStat } from '../../core/achievements.js';
import { success } from '../../core/sound.js';
import { stepper } from '../game-stepper.js';
import { thumbBox } from '../game-thumb.js';
import { techName, posName, keyStep } from '../game-data.js';
import { confetti } from '../game-confetti.js';

const FOCUS = [
  { id: 'any', label: 'Усі' },
  { id: 'new', label: 'Ще не вивчені' },
  { id: 'learned', label: 'Повторення вивчених' },
];
const beltIdx = (id) => BELTS.findIndex((b) => b.id === id);

export function createDrillsTab(api) {
  const saved = store.get('drill') || {};
  const opts = { cat: 'all', count: 5, belt: 'all', goal: 10, focus: 'any', ...(saved.opts || {}) };
  const byId = new Map(TECHNIQUES.map((t) => [t.id, t]));
  let session = saved.session && Array.isArray(saved.session.items)
    ? { ...saved.session, items: saved.session.items.filter((i) => byId.has(i.id)) } : null;
  if (session && !session.items.length) session = null;
  let result = null;

  const persist = () => store.set('drill', { opts, session });

  const gen = h('div.dr-gen.panel');
  const sessionBox = h('div.dr-session');
  const el = h('section.dr', { 'aria-label': 'Дрилі' }, gen, sessionBox);

  // ---------- Пул технік ----------
  function pool() {
    const bi = opts.belt === 'all' ? 99 : beltIdx(opts.belt);
    return TECHNIQUES.filter((t) => {
      if (opts.cat !== 'all' && t.category !== opts.cat) return false;
      if (bi !== 99 && beltIdx(t.belt) > bi) return false;
      const st = store.getProgress(t.id).status;
      if (opts.focus === 'new') return st === 'new' || st === 'learning';
      if (opts.focus === 'learned') return st === 'learned' || st === 'mastered';
      return true;
    });
  }

  function generate() {
    const p = pool();
    if (!p.length) { toast('За цими фільтрами технік немає — змін категорію чи пояс', { icon: 'info' }); return; }
    const items = shuffle(p).slice(0, opts.count).map((t) => ({ id: t.id, reps: 0, goal: opts.goal }));
    session = { items, startedAt: Date.now() };
    result = null;
    persist(); renderGen(); renderSession();
    sessionBox.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  // ---------- Генератор ----------
  function renderGen() {
    const p = pool();
    const chipRow = (label, items, cur, onPick) => h('div.dr-field', h('span.tm-label', label),
      h('div.dr-chips', items.map((it) => h('button.chip', { type: 'button', 'aria-pressed': String(cur === it.id), onclick: () => onPick(it.id), style: it.color ? { '--c': it.color } : null },
        it.color ? h('span.dot') : null, it.label))));
    const form = h('div.dr-form',
      chipRow('Категорія', [{ id: 'all', label: 'Усі' }, ...CATEGORIES.map((c) => ({ id: c.id, label: c.uk, color: c.color }))], opts.cat, (v) => { opts.cat = v; persist(); renderGen(); }),
      chipRow('До поясу', [{ id: 'all', label: 'Будь-який' }, ...BELTS.map((b) => ({ id: b.id, label: b.uk }))], opts.belt, (v) => { opts.belt = v; persist(); renderGen(); }),
      chipRow('Фокус', FOCUS, opts.focus, (v) => { opts.focus = v; persist(); renderGen(); }),
      h('div.dr-nums',
        h('div.dr-field', h('span.tm-label', 'Технік'), stepper({ value: opts.count, min: 1, max: 12, label: 'Кількість технік', onChange: (v) => { opts.count = v; persist(); } })),
        h('div.dr-field', h('span.tm-label', 'Повторень на техніку'), stepper({ value: opts.goal, min: 1, max: 100, step: (v, d) => ((d > 0 ? v : v - 1) < 10 ? 1 : 5), label: 'Повторень на техніку', onChange: (v) => { opts.goal = v; persist(); } })),
      ),
    );
    const info = p.length
      ? h('span.muted', `Підходить технік: ${p.length}${p.length < opts.count ? ` (буде ${p.length})` : ''}`)
      : h('span.dr-warn', TECHNIQUES.length ? 'За цими фільтрами технік немає.' : 'Каталог технік ще порожній.');
    const body = h('div.dr-gen-in',
      h('div.dr-gen-head', h('h3', 'Згенерувати тренування'), info), form,
      h('div.row', h('button.btn.primary', { type: 'button', disabled: !p.length, onclick: generate }, icon('dice', { size: 18 }), session ? 'Нове тренування' : 'Згенерувати'),
        session ? h('span.muted', 'Поточний список буде замінено.') : null));
    if (session) {
      gen.replaceChildren(h('details', { open: false }, h('summary', icon('cog', { size: 16 }), ' Налаштувати нове тренування'), body));
    } else gen.replaceChildren(body);
  }

  // ---------- Сесія ----------
  function totals() {
    const items = session.items;
    const goal = items.reduce((a, i) => a + i.goal, 0);
    const done = items.reduce((a, i) => a + Math.min(i.reps, i.goal), 0);
    const completed = items.filter((i) => i.reps >= i.goal).length;
    return { goal, done, completed, reps: items.reduce((a, i) => a + i.reps, 0) };
  }

  function renderSession() {
    if (result) { sessionBox.replaceChildren(result); return; }
    if (!session) {
      sessionBox.replaceChildren(h('div.empty', icon('target', { size: 28 }), h('p', 'Обери категорію та кількість технік — і ми складемо тренування з лічильниками повторень.')));
      return;
    }
    const prog = h('div.dr-progress.panel');
    const paintProg = () => {
      const t = totals();
      prog.replaceChildren(
        h('div.dr-prog-top', h('div', h('b.dr-prog-num', `${t.done} / ${t.goal}`), h('span.muted', ' повторень')),
          h('span.badge' + (t.completed === session.items.length ? '.good' : ''), `${t.completed} з ${session.items.length} технік`)),
        h('div.meter', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': t.goal, 'aria-valuenow': t.done, 'aria-label': 'Прогрес тренування', style: { '--v': t.goal ? t.done / t.goal : 0 } }, h('i')),
        h('div.row.dr-prog-act',
          h('button.btn.primary', { type: 'button', onclick: finish }, icon('checkCircle', { size: 18 }), 'Заверши тренування'),
          h('button.btn.ghost', { type: 'button', onclick: discard }, 'Скасувати')));
    };
    const list = h('div.dr-list');
    session.items.forEach((it, idx) => list.append(card(it, idx, paintProg)));
    paintProg();
    sessionBox.replaceChildren(prog, list);
  }

  function card(it, idx, paintProg) {
    const t = byId.get(it.id);
    const cat = catById(t.category);
    const root = h('article.dr-card', { class: it.reps >= it.goal ? 'done' : '' });
    const meter = h('div.meter', h('i'));
    const sync = () => {
      meter.style.setProperty('--v', Math.min(1, it.reps / it.goal));
      root.classList.toggle('done', it.reps >= it.goal);
      paintProg();
    };
    const reps = stepper({ value: it.reps, min: 0, max: 999, label: `Повторення: ${techName(t)}`, cls: 'big', onChange: (v) => {
      it.reps = v; persist(); sync();
      if (v === it.goal) { success(); }
    } });
    const goal = stepper({ value: it.goal, min: 1, max: 100, step: (v, d) => ((d > 0 ? v : v - 1) < 10 ? 1 : 5), label: `Ціль: ${techName(t)}`, cls: 'sm', onChange: (v) => { it.goal = v; persist(); sync(); } });
    const complete = h('button.btn.small', { type: 'button', title: 'Позначити ціль виконаною', onclick: () => { it.reps = Math.max(it.reps, it.goal); reps.setValue(it.reps); persist(); sync(); success(); } }, icon('check', { size: 16 }), 'Виконано');
    const reroll = h('button.btn.small.ghost.icon', { type: 'button', 'aria-label': 'Замінити техніку', title: 'Замінити іншою', onclick: () => {
      const used = new Set(session.items.map((x) => x.id));
      const cand = pool().filter((x) => !used.has(x.id));
      if (!cand.length) { toast('Немає інших технік за цими фільтрами'); return; }
      const nt = cand[Math.floor(Math.random() * cand.length)];
      session.items[idx] = { id: nt.id, reps: 0, goal: it.goal }; persist(); renderSession();
    } }, icon('dice', { size: 16 }));
    const remove = h('button.btn.small.ghost.icon', { type: 'button', 'aria-label': 'Прибрати зі списку', title: 'Прибрати', onclick: () => {
      session.items.splice(idx, 1);
      if (!session.items.length) session = null;
      persist(); renderGen(); renderSession();
    } }, icon('x', { size: 16 }));
    root.append(
      h('a.dr-thumb', { href: `#/technique/${t.id}`, 'aria-label': `Відкрити: ${techName(t)}`, tabindex: '-1' }, thumbBox(t, { w: 240, h: 150, step: keyStep(t) })),
      h('div.dr-body',
        h('div.dr-title', h('a.dr-name', { href: `#/technique/${t.id}` }, techName(t)), h('span.dr-n.muted', `№${idx + 1}`)),
        h('div.dr-meta', h('span.badge.cat', { style: { '--c': cat?.color } }, cat?.uk || t.category),
          h('span.dr-route.muted', `${posName(t.from)} → ${posName(t.to)}`),
          h('span.dots-diff', { title: `Складність ${t.difficulty}/5`, 'aria-label': `Складність ${t.difficulty} з 5` }, ...[1, 2, 3, 4, 5].map((n) => h('i', { class: n <= t.difficulty ? 'on' : '' })))),
        h('div.dr-count', reps, h('span.dr-of.muted', 'ціль'), goal),
        meter,
        h('div.dr-acts', complete, reroll, remove)));
    meter.style.setProperty('--v', Math.min(1, it.reps / it.goal));
    return root;
  }

  function discard() { session = null; result = null; persist(); renderGen(); renderSession(); }

  function finish() {
    const t = totals();
    if (t.reps <= 0) { toast('Спочатку виконай хоча б кілька повторень', { icon: 'info' }); return; }
    const n = session.items.length;
    const all = t.completed === n;
    const xp = clamp(8 + t.completed * 6 + Math.floor(t.reps / 10) + (all ? 15 : 0), 5, 90);
    store.addXP(xp, `Дрилі: ${n} ${plural(n, 'техніка', 'техніки', 'технік')}`);
    store.touchStreak();
    bumpStat('drills', 1); bumpStat('reps', t.reps);
    const ids = session.items.filter((i) => i.reps > 0).map((i) => i.id);
    const minutes = clamp(Math.round((Date.now() - (session.startedAt || Date.now())) / 60000), 5, 180);
    success(); if (all) confetti();
    result = h('div.dr-result.panel', { role: 'status' },
      h('div.tm-result-ic', icon('trophy', { size: 30 })),
      h('div.tm-result-t', h('b', all ? 'Усе виконано!' : 'Тренування завершено'), h('span.muted', `${t.reps} ${plural(t.reps, 'повторення', 'повторення', 'повторень')} · ${t.completed} з ${n} цілей досягнуто`), h('span.badge.accent', `+${xp} XP`)),
      h('div.row',
        h('button.btn.primary', { type: 'button', onclick: () => api.openJournal({ title: 'Дрилі', minutes, techniques: ids, notes: `Дрилі: ${t.reps} повторень` }) }, icon('calendar', { size: 18 }), 'Додати в журнал'),
        h('button.btn', { type: 'button', onclick: () => { result = null; renderSession(); } }, 'Нове тренування')));
    session = null; persist(); renderGen(); renderSession();
  }

  renderGen(); renderSession();
  return { el, destroy() {} };
}
