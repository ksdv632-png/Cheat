// Сторінка «Прогрес»: пояс і XP, серія, календар активності, засвоєння, досягнення, вибране, журнал XP, експорт/імпорт.
import { h, icon, loadCSS, toast, plural, todayKey } from '../core/dom.js';
import { store, BELT_XP } from '../core/store.js';
import { bus } from '../core/events.js';
import { TECHNIQUES, CATEGORIES, BELTS, beltById } from '../data/index.js';
import { ACHIEVEMENTS, RARITY, achievementProgress, buildCtx, activityMap, currentStreak, bestStreak, evaluateAchievements } from '../core/achievements.js';
import { ring } from '../ui/game-svg.js';
import { openDialog, confirmDialog } from '../ui/game-modal.js';
import { thumbBox } from '../ui/game-thumb.js';
import { techName, keyStep, fmtDay, fmtDateTime, relTime } from '../ui/game-data.js';

const DAY_MS = 864e5;
const WEEKS = 12;
const KNOWN_KEYS = ['v', 'xp', 'progress', 'favorites', 'journal', 'achievements', 'streak', 'settings', 'quiz', 'roll', 'timer', 'xpLog', 'theme', 'stats', 'drill'];

function validateImport(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'Це не файл прогресу Grapple360.';
  if (!KNOWN_KEYS.some((k) => k in o)) return 'У файлі немає жодних даних Grapple360.';
  const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if ('xp' in o && typeof o.xp !== 'number') return 'Пошкоджене поле XP.';
  for (const k of ['progress', 'achievements', 'streak', 'settings', 'quiz', 'roll', 'timer']) if (k in o && !obj(o[k])) return `Пошкоджене поле «${k}».`;
  for (const k of ['favorites', 'journal', 'xpLog']) if (k in o && !Array.isArray(o[k])) return `Пошкоджене поле «${k}».`;
  return null;
}

export async function mount(el) {
  loadCSS('css/pages/ui-game.css');
  loadCSS('css/pages/progress.css');
  const root = h('div.page.pg');
  el.append(root);
  const offs = [];
  const sections = {};

  // ---------- Пояс, рівень, серія ----------
  function hero() {
    const bp = store.beltProgress(), belt = beltById(bp.cur), nextBelt = bp.next ? beltById(bp.next) : null;
    const xp = store.xp, lvl = store.level();
    const lvlFrom = 40 * (lvl - 1) ** 2, lvlTo = 40 * lvl ** 2;
    const R = ring({ size: 224, stroke: 16, pct: 0, color: bp.cur === 'black' ? '#d9deea' : belt.color, label: `Прогрес до наступного поясу: ${Math.round(bp.pct * 100)}%` });
    requestAnimationFrame(() => requestAnimationFrame(() => R.set(bp.pct)));
    const streak = currentStreak(), best = bestStreak();
    return h('section.pg-hero.panel', { 'aria-label': 'Пояс і рівень' },
      h('div.pg-ring', R.el, h('div.pg-ring-in', h('span.pg-lvl-l', 'Рівень'), h('b.pg-lvl', String(lvl)), h('span.pg-xp', `${xp} XP`))),
      h('div.pg-hero-body',
        h('div.pg-belt', h('span.belt-pill', { style: { '--b': belt.color } }), h('b', `${belt.uk} пояс`)),
        nextBelt
          ? h('p.pg-next', `До ${nextBelt.uk.toLowerCase()} поясу лишилось `, h('b', `${bp.xpToNext} XP`), ` (${Math.round(bp.pct * 100)}%).`)
          : h('p.pg-next', 'Чорний пояс — вершина шляху. Тепер ділися досвідом!'),
        h('div.pg-lvlbar', h('div.row.pg-lvlbar-t', h('small.muted', `До рівня ${lvl + 1}`), h('small.muted', `${xp - lvlFrom} / ${lvlTo - lvlFrom} XP`)),
          h('div.meter', { role: 'progressbar', 'aria-valuenow': xp - lvlFrom, 'aria-valuemin': 0, 'aria-valuemax': lvlTo - lvlFrom, 'aria-label': 'Прогрес рівня', style: { '--v': (xp - lvlFrom) / (lvlTo - lvlFrom) } }, h('i'))),
        h('ul.pg-belts', { 'aria-label': 'Шлях поясів' }, BELTS.map((b, i) => {
          const need = BELT_XP[i]?.min ?? 0;
          return h('li', { class: xp >= need ? 'got' : '', title: `${b.uk}: від ${need} XP` }, h('span.belt-pill', { style: { '--b': b.color } }), h('small', need + ' XP'));
        }))),
      h('div.pg-streak', { class: streak ? 'on' : '' },
        h('div.pg-flame', icon('flame', { size: 34 })),
        h('b.pg-streak-n', String(streak)), h('span', plural(streak, 'день поспіль', 'дні поспіль', 'днів поспіль')),
        h('small.muted', `рекорд: ${best}`)));
  }

  // ---------- Плитки ----------
  function tiles() {
    const ctx = buildCtx(), total = TECHNIQUES.length;
    const q = store.get('quiz') || {};
    const acc = q.total ? Math.round((q.correct / q.total) * 100) : null;
    const unlocked = Object.keys(store.get('achievements') || {}).filter((id) => ACHIEVEMENTS.some((a) => a.id === id)).length;
    const t = (ic, v, l, c = '') => h('div.pg-tile' + (c ? '.' + c : ''), h('span.pg-tile-ic', icon(ic, { size: 20 })), h('b.pg-tile-v', String(v)), h('span.pg-tile-l', l));
    return h('section.pg-tiles', { 'aria-label': 'Підсумок' },
      t('eye', `${ctx.views}${total ? ` / ${total}` : ''}`, 'технік переглянуто'),
      t('checkCircle', ctx.learned, 'вивчено', 'good'),
      t('target', ctx.mastered, 'відточено', 'accent'),
      t('star', ctx.favorites, 'у вибраному'),
      t('brain', acc == null ? '—' : acc + '%', 'точність квізу'),
      t('trophy', `${unlocked} / ${ACHIEVEMENTS.length}`, 'досягнень'));
  }

  // ---------- Календар активності ----------
  function heatmap() {
    const map = activityMap();
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const monday = new Date(today); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) - 7 * (WEEKS - 1));
    const lvl = (v) => (v <= 0 ? 0 : v === 1 ? 1 : v <= 3 ? 2 : v <= 6 ? 3 : 4);
    const cells = [], months = [];
    let activeDays = 0, lastMonth = -1, events = 0, bestDay = null;
    for (let w = 0; w < WEEKS; w++) {
      const first = new Date(monday.getTime() + w * 7 * DAY_MS);
      const mo = first.getMonth();
      months.push(mo !== lastMonth ? ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'][mo] : '');
      lastMonth = mo;
      for (let d = 0; d < 7; d++) {
        const day = new Date(monday.getTime() + (w * 7 + d) * DAY_MS), key = todayKey(day);
        if (day > today) { cells.push(h('i.pg-cell.future', { 'aria-hidden': 'true' })); continue; }
        const v = map.get(key) || 0;
        if (v) { activeDays++; events += v; if (!bestDay || v > bestDay.v) bestDay = { v, day }; }
        cells.push(h('i.pg-cell.l' + lvl(v), { title: `${fmtDay(day)}: ${v ? v + ' ' + plural(v, 'подія', 'події', 'подій') : 'без активності'}`, 'data-date': key }));
      }
    }
    return h('section.pg-heat.panel', { 'aria-label': 'Календар активності' },
      h('div.pg-sec-head', h('h3', 'Активність за 12 тижнів'), h('span.muted', `${activeDays} ${plural(activeDays, 'активний день', 'активні дні', 'активних днів')}`)),
      h('div.pg-heat-row', h('div.pg-heat-wrap',
        h('div.pg-heat-days', { 'aria-hidden': 'true' }, ['Пн', '', 'Ср', '', 'Пт', '', 'Нд'].map((d) => h('span', d))),
        h('div.pg-heat-main',
          h('div.pg-heat-months', { 'aria-hidden': 'true' }, months.map((m) => h('span', m))),
          h('div.pg-heat-grid', { role: 'img', 'aria-label': `Активність за ${WEEKS} тижнів: ${activeDays} активних днів` }, cells))),
        h('dl.pg-heat-stats',
          h('div', h('dt', 'Подій за 12 тижнів'), h('dd', String(events))),
          h('div', h('dt', 'Найактивніший день'), h('dd', bestDay ? fmtDay(bestDay.day) : '—')),
          h('div', h('dt', 'Найкраща серія'), h('dd', `${bestStreak()} ${plural(bestStreak(), 'день', 'дні', 'днів')}`)))),
      h('div.pg-legend', h('small.muted', 'Менше'), [0, 1, 2, 3, 4].map((n) => h('i.pg-cell.l' + n)), h('small.muted', 'Більше')));
  }

  // ---------- Категорії ----------
  function categories() {
    const rows = CATEGORIES.map((c) => {
      const list = TECHNIQUES.filter((t) => t.category === c.id);
      let learning = 0, learned = 0, mastered = 0;
      for (const t of list) {
        const st = store.getProgress(t.id).status;
        if (st === 'learning') learning++; else if (st === 'learned') learned++; else if (st === 'mastered') mastered++;
      }
      return { c, n: list.length, learning, learned, mastered };
    });
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0), total = TECHNIQUES.length;
    const counters = h('div.pg-status', [
      ['Нові', Math.max(0, total - sum('learning') - sum('learned') - sum('mastered')), ''],
      ['Вивчаю', sum('learning'), 'learning'], ['Вивчено', sum('learned'), 'learned'], ['Відточено', sum('mastered'), 'mastered'],
    ].map(([l, n, c]) => h('div.pg-st' + (c ? '.' + c : ''), h('b', String(n)), h('span', l))));
    return h('section.pg-cats.panel', { 'aria-label': 'Засвоєння за категоріями' },
      h('div.pg-sec-head', h('h3', 'Засвоєння за категоріями'), h('span.muted', `${total} ${plural(total, 'техніка', 'техніки', 'технік')}`)),
      counters,
      h('ul.pg-bars', rows.map(({ c, n, learning, learned, mastered }) => {
        const pct = (x) => (n ? (x / n) * 100 : 0) + '%';
        return h('li', { style: { '--c': c.color } },
          h('div.pg-bar-top', h('span.pg-bar-name', h('i.dot'), c.uk), h('small.muted', n ? `відточено ${mastered} · вивчено ${learned} · усього ${n}` : 'скоро')),
          h('div.pg-bar', { role: 'img', 'aria-label': `${c.uk}: відточено ${mastered}, вивчено ${learned}, вивчаю ${learning}, усього ${n}` },
            h('i.m', { style: { width: pct(mastered) } }), h('i.l', { style: { width: pct(learned) } }), h('i.w', { style: { width: pct(learning) } })));
      })),
      h('div.pg-legend.pg-legend-b', h('span', h('i.sw.m'), 'відточено'), h('span', h('i.sw.l'), 'вивчено'), h('span', h('i.sw.w'), 'вивчаю')));
  }

  // ---------- Досягнення ----------
  let filter = 'all';
  function achievements() {
    const ctx = buildCtx(), got = store.get('achievements') || {};
    const list = ACHIEVEMENTS.map((a) => ({ a, p: achievementProgress(a, ctx), ts: got[a.id] }));
    const open = list.filter((x) => x.p.done).length;
    const shown = list.filter((x) => filter === 'all' || (filter === 'open' ? x.p.done : !x.p.done))
      .sort((x, y) => (y.p.done - x.p.done) || (y.ts || 0) - (x.ts || 0) || (y.p.pct - x.p.pct));
    const chip = (id, label) => h('button.chip', { type: 'button', 'aria-pressed': String(filter === id), onclick: () => { filter = id; replace('ach', achievements()); } }, label);
    return h('section.pg-ach', { 'aria-label': 'Досягнення' },
      h('div.pg-sec-head', h('h3', `Досягнення · ${open} / ${ACHIEVEMENTS.length}`), h('div.dr-chips', chip('all', 'Усі'), chip('open', 'Відкриті'), chip('locked', 'Закриті'))),
      h('div.meter.pg-ach-meter', { style: { '--v': open / ACHIEVEMENTS.length } }, h('i')),
      h('div.pg-ach-grid', shown.map(({ a, p, ts }) => h('button.pg-a' + (p.done ? '.done' : '.locked'), {
        type: 'button', dataset: { id: a.id, rarity: a.rarity }, style: { '--rc': RARITY[a.rarity].color },
        'aria-label': `${a.name}. ${RARITY[a.rarity].uk}. ${p.done ? 'Відкрито' : 'Закрито'}`, onclick: () => showAch(a, p, ts),
      },
      h('span.pg-a-ic', icon(a.icon, { size: 26 })),
      h('b.pg-a-n', a.name),
      h('span.pg-a-d', a.desc),
      p.done ? h('small.pg-a-date', fmtDay(ts, true))
        : (a.goal > 1 ? h('div.pg-a-prog', h('div.meter', { style: { '--v': p.pct } }, h('i')), h('small', `${p.cur} / ${p.goal}`)) : h('small.pg-a-date.muted', 'Закрито')),
      h('span.pg-a-r', RARITY[a.rarity].uk)))));
  }
  function showAch(a, p, ts) {
    const r = RARITY[a.rarity];
    openDialog({
      title: a.name, cls: 'small',
      content: h('div.pg-adlg', { class: p.done ? 'done' : 'locked', style: { '--rc': r.color } },
        h('div.pg-adlg-ic', icon(a.icon, { size: 44 })),
        h('span.badge', { style: { background: `color-mix(in srgb, ${r.color} 22%, transparent)`, color: r.color } }, r.uk),
        h('p', a.desc),
        p.done ? h('p.pg-adlg-s', icon('checkCircle', { size: 18 }), ` Відкрито ${fmtDay(ts, true)}`)
          : h('div', a.goal > 1 ? h('div.meter', { style: { '--v': p.pct } }, h('i')) : null, h('p.muted', a.goal > 1 ? `Прогрес: ${p.cur} / ${p.goal}` : 'Ще не відкрито.')),
        h('p.muted', `Нагорода: +${r.xp} XP`)),
    });
  }

  // ---------- Вибране ----------
  function favorites() {
    const ids = store.get('favorites') || [], m = new Map(TECHNIQUES.map((t) => [t.id, t]));
    const list = ids.map((id) => m.get(id)).filter(Boolean);
    return h('section.pg-fav.panel', { 'aria-label': 'Вибране' },
      h('div.pg-sec-head', h('h3', `Вибране · ${list.length}`), h('a.btn.small.ghost', { href: '#/techniques' }, 'До каталогу', icon('arrowRight', { size: 16 }))),
      list.length
        ? h('div.pg-fav-grid', list.slice(0, 12).map((t) => h('a.pg-fav-i', { href: `#/technique/${t.id}` }, thumbBox(t, { w: 240, h: 150, step: keyStep(t) }), h('span', techName(t)))),
          list.length > 12 ? h('p.muted', `…і ще ${list.length - 12}`) : null)
        : h('p.muted', 'Познач техніки зіркою (★) у каталозі — і вони зберуться тут.'));
  }

  // ---------- Журнал XP ----------
  let xpAll = false;
  function xpLog() {
    const log = store.get('xpLog') || [];
    const rows = (xpAll ? log : log.slice(0, 10)).map((x) => h('li', h('b.pg-xp-n', '+' + x.n), h('span.pg-xp-w', x.why || 'Нарахування'), h('small.muted', { title: fmtDateTime(x.t) }, relTime(x.t))));
    return h('section.pg-xplog.panel', { 'aria-label': 'Журнал XP' },
      h('div.pg-sec-head', h('h3', 'Журнал XP'), h('span.muted', `${store.xp} XP всього`)),
      log.length ? h('ul.pg-xp-list', rows) : h('p.muted', 'Поки порожньо — переглянь техніку, пройди квіз чи запусти таймер.'),
      log.length > 10 ? h('button.btn.small', { type: 'button', onclick: () => { xpAll = !xpAll; replace('xp', xpLog()); } }, xpAll ? 'Згорнути' : `Показати всі (${log.length})`) : null);
  }

  // ---------- Дані ----------
  function data() {
    const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, 'aria-label': 'Файл прогресу для імпорту' });
    file.addEventListener('change', async () => {
      const f = file.files?.[0]; file.value = '';
      if (!f) return;
      let obj;
      try { obj = JSON.parse(await f.text()); } catch { toast('Не вдалося прочитати JSON', { icon: 'info', tone: 'bad' }); return; }
      const err = validateImport(obj);
      if (err) { toast(err, { icon: 'info', tone: 'bad', ms: 4000 }); return; }
      const ok = await confirmDialog({ title: 'Імпортувати прогрес?', text: `Поточний прогрес (${store.xp} XP) буде замінено даними з файлу «${f.name}».`, confirm: 'Імпортувати' });
      if (!ok) return;
      store.import(obj);
      toast('Прогрес імпортовано', { icon: 'check', tone: 'good' });
      renderAll();
    });
    return h('section.pg-data.panel', { 'aria-label': 'Дані' },
      h('div.pg-sec-head', h('h3', 'Мої дані'), h('span.muted', 'зберігаються лише в цьому браузері')),
      h('div.row',
        h('button.btn', { type: 'button', onclick: exportJSON }, icon('download', { size: 18 }), 'Експорт JSON'),
        h('button.btn', { type: 'button', onclick: () => file.click() }, icon('copy', { size: 18 }), 'Імпорт JSON'),
        h('button.btn.danger', { type: 'button', onclick: resetAll }, icon('x', { size: 18 }), 'Скинути прогрес'), file),
      h('p.muted.pg-note', 'Експорт зберігає XP, статуси технік, вибране, журнал, досягнення та налаштування. Робіть копію перед очищенням браузера.'));
  }
  function exportJSON() {
    try {
      const blob = new Blob([JSON.stringify(store.dump(), null, 2)], { type: 'application/json' });
      const a = h('a', { href: URL.createObjectURL(blob), download: `grapple360-progress-${todayKey()}.json` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Файл прогресу збережено', { icon: 'download', tone: 'good' });
    } catch { toast('Не вдалося створити файл', { icon: 'info', tone: 'bad' }); }
  }
  async function resetAll() {
    const ok = await confirmDialog({ title: 'Скинути весь прогрес?', text: 'XP, статуси технік, вибране, журнал, досягнення й рекорди буде видалено безповоротно. Радимо спершу зробити експорт.', confirm: 'Так, скинути', danger: true });
    if (!ok) return;
    store.reset();
    toast('Прогрес скинуто', { icon: 'check' });
    renderAll();
  }

  // ---------- Збірка ----------
  function replace(key, node) { sections[key]?.replaceWith(node); sections[key] = node; }
  function renderAll() {
    const parts = {
      hero: hero(), tiles: tiles(), heat: heatmap(), cats: categories(), ach: achievements(), fav: favorites(), xp: xpLog(), data: data(),
    };
    Object.assign(sections, parts);
    root.replaceChildren(
      h('div.page-head', h('span.eyebrow', 'Гейміфікація'), h('h1', 'Твій прогрес'), h('p', 'Пояс, серія днів, календар активності та досягнення — усе, що ти накопичив на татамі й у застосунку.')),
      h('div.pg-top', parts.hero, parts.tiles),
      parts.heat,
      h('div.pg-two', parts.cats, parts.fav),
      parts.ach,
      h('div.pg-two', parts.xp, parts.data));
  }
  renderAll();

  offs.push(bus.on('achievement', () => replace('ach', achievements())));
  offs.push(bus.on('xp', () => { replace('hero', hero()); replace('xp', xpLog()); replace('tiles', tiles()); }));
  setTimeout(() => evaluateAchievements(), 300);

  return () => { offs.forEach((f) => f?.()); };
}
