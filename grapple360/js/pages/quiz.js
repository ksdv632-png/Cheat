// Сторінка «Квіз»: впізнай прийом, наступна позиція, категорія, флеш-картки (Лейтнер), блискавка, терміни.
import { h, icon, loadCSS, toast, shuffle, plural, clamp, fmtTime } from '../core/dom.js';
import { store } from '../core/store.js';
import { TECHNIQUES, POSITIONS, CATEGORIES, catById } from '../data/index.js';
import { bumpStat, maxStat } from '../core/achievements.js';
import { success, fail, tick, unlockAudio } from '../core/sound.js';
import { soundToggle } from '../ui/game-sound.js';
import { thumbBox, prefetchThumb } from '../ui/game-thumb.js';
import { confetti } from '../ui/game-confetti.js';
import { techName, posName, keyStep, loadGlossary } from '../ui/game-data.js';

const MIN = 4, N = 10, DAY = 864e5;
const BOX_DAYS = [0, 0, 1, 3, 7, 21];
const MODES = [
  { id: 'name', title: 'Впізнай прийом', icon: 'eye', desc: 'Картинка ключового кроку — обери назву техніки.' },
  { id: 'to', title: 'Яка наступна позиція?', icon: 'map', desc: 'Назва техніки та стартова позиція — куди вона веде?' },
  { id: 'cat', title: 'Категорія прийому', icon: 'grid', desc: 'До якої категорії належить техніка на картинці?' },
  { id: 'flash', title: 'Флеш-картки', icon: 'repeat', desc: 'Інтервальні повторення (коробки Лейтнера): знав / не знав.' },
  { id: 'blitz', title: 'Блискавка', icon: 'zap', desc: '60 секунд — стільки впізнаних технік, скільки встигнеш.' },
  { id: 'term', title: 'Терміни', icon: 'book', desc: 'За визначенням із «Словника» обери термін.' },
];

const pick = (arr, n) => shuffle(arr).slice(0, n);
const uniq = (arr, f) => { const s = new Set(); return arr.filter((x) => { const k = f(x); if (s.has(k)) return false; s.add(k); return true; }); };

function qName(t, pool) {
  const same = pool.filter((x) => x.id !== t.id && x.category === t.category), rest = pool.filter((x) => x.id !== t.id && x.category !== t.category);
  let d = uniq([...pick(same, 2), ...pick(rest, 3)], techName).filter((x) => techName(x) !== techName(t)).slice(0, 3);
  if (d.length < 3) d = uniq([...d, ...pick(pool.filter((x) => x.id !== t.id), 6)], techName).filter((x) => techName(x) !== techName(t)).slice(0, 3);
  return { kind: 'name', tech: t, step: keyStep(t), prompt: 'Що це за прийом?', options: shuffle([t, ...d]).map((x) => ({ key: x.id, label: techName(x) })), answer: t.id };
}
function qTo(t) {
  const ds = pick(POSITIONS.filter((p) => p.id !== t.to && p.id !== t.from), 3);
  const right = POSITIONS.find((p) => p.id === t.to);
  return { kind: 'to', tech: t, step: 0, prompt: `«${techName(t)}» стартує з позиції «${posName(t.from)}». Куди вона приводить?`, options: shuffle([right, ...ds].filter(Boolean)).map((p) => ({ key: p.id, label: p.name.uk })), answer: t.to };
}
function qCat(t) {
  const ds = pick(CATEGORIES.filter((c) => c.id !== t.category), 3);
  return { kind: 'cat', tech: t, step: keyStep(t), prompt: `До якої категорії належить «${techName(t)}»?`, options: shuffle([catById(t.category), ...ds]).map((c) => ({ key: c.id, label: c.uk })), answer: t.category };
}
function build(mode, techs, terms) {
  if (mode === 'term') {
    return pick(terms, N).map((e) => {
      const d = pick(terms.filter((x) => x.term !== e.term), 3);
      return { kind: 'term', prompt: e.def, sub: 'Який термін відповідає цьому опису?', options: shuffle([e, ...d]).map((x) => ({ key: x.term, label: x.en ? `${x.term} (${x.en})` : x.term })), answer: e.term, explain: `${e.term}: ${e.def}` };
    });
  }
  const f = mode === 'to' ? qTo : mode === 'cat' ? qCat : (t) => qName(t, techs);
  const cand = mode === 'to' ? techs.filter((t) => t.to && t.to !== t.from) : techs;
  const src = cand.length >= 1 ? cand : techs;
  if (mode === 'blitz') { let a = []; while (a.length < 120) a = a.concat(shuffle(src)); return a.slice(0, 120).map((t) => qName(t, techs)); }
  return pick(src, N).map(f);
}

export async function mount(el) {
  loadCSS('css/pages/ui-game.css'); loadCSS('css/pages/quiz.css');
  const techs = TECHNIQUES.filter((t) => t.steps?.length);
  const root = h('div.page.qz'); el.append(root);
  let timers = [], keyFn = null, glossary = null;
  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  const clearAll = () => { timers.forEach(clearTimeout); timers = []; keyFn = null; };
  const onKey = (e) => { if (keyFn && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) keyFn(e); };
  document.addEventListener('keydown', onKey);
  const head = (sub) => h('div.page-head.tr-head', h('div', h('span.eyebrow', 'Тест знань'), h('h1', 'Квіз'), sub ? h('p', sub) : null), soundToggle());
  const quizState = () => store.get('quiz') || {};
  const saveQuiz = (fn) => store.update('quiz', (q) => fn({ srs: {}, bests: {}, ...q }));

  // ---------- Меню ----------
  function menu() {
    clearAll();
    const q = quizState(), ok = techs.length >= MIN, now = Date.now();
    const srs = q.srs || {}, due = techs.filter((t) => srs[t.id] && srs[t.id].d <= now).length, fresh = techs.filter((t) => !srs[t.id]).length;
    root.replaceChildren(head('Перевір себе, закріплюй техніки й заробляй XP.'),
      !ok ? h('div.empty', icon('brain', { size: 28 }), h('h3', 'Поки замало технік для квізу'), h('p', `У каталозі ${techs.length} ${plural(techs.length, 'техніка', 'техніки', 'технік')}, а потрібно щонайменше ${MIN}. Зайди пізніше — каталог поповнюється.`), h('a.btn.primary', { href: '#/techniques' }, 'До каталогу')) : null,
      h('div.qz-stats', [['Пройдено', q.played || 0], ['Правильних', q.correct || 0], ['Точність', q.total ? Math.round(q.correct / q.total * 100) + '%' : '—'], ['Рекорд', q.best || 0]].map(([l, v]) => h('div', h('b', String(v)), h('span', l)))),
      h('div.qz-modes', MODES.map((m) => {
        const dis = m.id !== 'term' && !ok;
        const best = (q.bests || {})[m.id];
        return h('button.qz-mode', { type: 'button', disabled: dis, onclick: () => start(m.id) },
          h('span.qz-mode-ic', icon(m.icon, { size: 26 })), h('b', m.title), h('span', m.desc),
          m.id === 'flash' && ok ? h('small.badge.accent', `До повторення: ${due} · нових: ${fresh}`) : best ? h('small.badge', `Рекорд: ${best}`) : null);
      })));
  }

  async function start(mode) {
    unlockAudio();
    if (mode === 'term') {
      glossary ||= await loadGlossary();
      if (glossary.length < MIN) { toast('Словник ще порожній — режим з’явиться, коли додадуть терміни', { icon: 'info' }); return; }
    }
    if (mode === 'flash') return flash();
    const qs = build(mode, techs, glossary || []);
    run({ mode, qs, i: 0, score: 0, correct: 0, streak: 0, best: 0, bad: [], left: 60, total: mode === 'blitz' ? Infinity : qs.length });
  }

  // ---------- Проходження ----------
  function run(S) {
    clearAll();
    let locked = false, tmr;
    const m = MODES.find((x) => x.id === S.mode);
    const hud = h('div.qz-hud'), card = h('div.qz-card');
    const bar = h('div.meter', h('i'));
    root.replaceChildren(h('div.qz-top', h('button.btn.small.ghost', { type: 'button', onclick: () => menu() }, icon('chevronLeft', { size: 16 }), 'Меню'), h('b', m.title), soundToggle()), hud, bar, card);
    const paintHud = () => {
      hud.replaceChildren(h('span', S.mode === 'blitz' ? h('b', `⏱ ${fmtTime(S.left)}`) : `Питання ${S.i + 1} / ${S.qs.length}`), h('span', `★ ${S.score}`), h('span', { class: S.streak >= 3 ? 'hot' : '' }, `🔥 ${S.streak}`));
      bar.style.setProperty('--v', S.mode === 'blitz' ? S.left / 60 : S.i / S.qs.length);
    };
    function finishNow() { clearInterval(tmr); end(S); }
    if (S.mode === 'blitz') {
      tmr = setInterval(() => { S.left--; if (S.left <= 5 && S.left > 0) tick(); paintHud(); if (S.left <= 0) finishNow(); }, 1000); timers.push(tmr);
    }
    function show() {
      locked = false; const q = S.qs[S.i]; paintHud();
      if (S.qs[S.i + 1]?.tech) prefetchThumb(S.qs[S.i + 1].tech, { step: S.qs[S.i + 1].step, w: 480, h: 300 });
      const fb = h('div.qz-fb', { role: 'status', 'aria-live': 'polite' });
      const opts = q.options.map((o, idx) => h('button.qz-opt', { type: 'button', dataset: { key: o.key }, onclick: () => answer(o.key) }, h('kbd.kbd', String(idx + 1)), h('span', o.label)));
      card.replaceChildren(q.tech ? thumbBox(q.tech, { w: 480, h: 300, step: q.step, lazy: false, alt: q.kind === 'name' ? 'Ключовий крок техніки' : techName(q.tech), cls: 'qz-img' }) : null,
        h(q.kind === 'term' ? 'p.qz-def' : 'h2.qz-q', q.prompt), q.sub ? h('p.muted', q.sub) : null, h('div.qz-opts', opts), fb);
      function answer(key) {
        if (locked) return; locked = true;
        const right = key === q.answer;
        opts.forEach((b) => { b.disabled = true; if (b.dataset.key === q.answer) b.classList.add('correct'); else if (b.dataset.key === key) b.classList.add('wrong'); });
        if (right) { S.streak++; S.best = Math.max(S.best, S.streak); S.correct++; S.score += 10 + (S.streak >= 3 ? Math.min(S.streak, 10) : 0); success(); fb.textContent = 'Правильно!'; fb.className = 'qz-fb good'; }
        else { S.streak = 0; fail(); S.bad.push({ q, key }); fb.className = 'qz-fb bad'; fb.replaceChildren(h('b', 'Не зовсім. '), `Правильно: ${q.options.find((o) => o.key === q.answer)?.label}. `, q.explain ? '' : (q.tech?.summary || ''), q.tech ? h('a', { href: `#/technique/${q.tech.id}` }, ' Відкрити техніку') : null); }
        paintHud();
        const next = () => { S.i++; if (S.i >= S.qs.length) return finishNow(); show(); };
        if (right || S.mode === 'blitz') later(next, S.mode === 'blitz' ? 450 : 900);
        else { const b = h('button.btn.primary', { type: 'button', onclick: next }, 'Далі', icon('arrowRight', { size: 16 })); fb.append(h('div', b)); b.focus(); keyFn = (e) => { if (e.key === 'Enter') next(); }; }
      }
      keyFn = (e) => { const n = parseInt(e.key, 10); if (n >= 1 && n <= q.options.length) answer(q.options[n - 1].key); };
    }
    show();
  }

  function end(S) {
    clearAll();
    const n = S.mode === 'blitz' ? S.i + (S.left <= 0 ? 0 : 1) : S.qs.length, answered = S.correct + S.bad.length;
    const total = Math.max(answered, 1), acc = Math.round(S.correct / total * 100), perfect = S.bad.length === 0 && S.correct >= 5;
    const xp = clamp(S.correct * 2 + (perfect ? 15 : 0), 0, 60);
    let record = false;
    saveQuiz((q) => { record = S.score > (q.bests[S.mode] || 0); return { ...q, played: (q.played || 0) + 1, correct: (q.correct || 0) + S.correct, total: (q.total || 0) + answered, best: Math.max(q.best || 0, S.score), bests: { ...q.bests, [S.mode]: Math.max(q.bests[S.mode] || 0, S.score) } }; });
    if (xp) store.addXP(xp, 'Квіз'); store.touchStreak();
    if (perfect) bumpStat('perfectQuiz'); maxStat('quizStreak', S.best); if (S.mode === 'blitz') maxStat('blitzBest', S.correct);
    if (acc >= 80 && S.correct >= 3) { confetti(); success(); }
    root.replaceChildren(h('div.qz-result.panel', h('h2', S.mode === 'blitz' ? 'Час вийшов!' : acc >= 80 ? 'Чудовий результат!' : 'Квіз завершено'),
      h('div.qz-stats', [['Рахунок', S.score], ['Правильно', `${S.correct} / ${answered}`], ['Серія', S.best], ['XP', '+' + xp]].map(([l, v]) => h('div', h('b', String(v)), h('span', l)))),
      record && S.score ? h('p', h('span.badge.accent', 'Новий рекорд!')) : null,
      S.bad.length ? h('div.qz-mist', h('h3', 'Розбір помилок'), h('ul', S.bad.map(({ q, key }) => h('li', h('b', q.kind === 'term' ? q.options.find((o) => o.key === q.answer).label : techName(q.tech)), h('div.muted', `Твоя відповідь: ${q.options.find((o) => o.key === key)?.label || '—'}; правильна: ${q.options.find((o) => o.key === q.answer)?.label}`), q.tech ? h('a', { href: `#/technique/${q.tech.id}` }, 'Відкрити техніку') : null)))) : null,
      h('div.row', h('button.btn.primary', { type: 'button', onclick: () => start(S.mode) }, icon('repeat', { size: 18 }), 'Ще раз'), h('button.btn', { type: 'button', onclick: menu }, 'У меню'))));
  }

  // ---------- Флеш-картки (Лейтнер) ----------
  function flash() {
    clearAll();
    const now = Date.now(), srs = quizState().srs || {};
    const due = techs.filter((t) => srs[t.id] && srs[t.id].d <= now).sort((a, b) => srs[a.id].b - srs[b.id].b).slice(0, 20);
    const fresh = shuffle(techs.filter((t) => !srs[t.id])).slice(0, 8);
    const queue = [...due, ...fresh];
    if (!queue.length) {
      root.replaceChildren(h('div.qz-top', h('button.btn.small.ghost', { type: 'button', onclick: menu }, icon('chevronLeft', { size: 16 }), 'Меню')),
        h('div.empty', icon('checkCircle', { size: 28 }), h('h3', 'Усе повторено!'), h('p', 'Наступні картки з’являться за розкладом інтервалів.'), h('button.btn.primary', { type: 'button', onclick: menu }, 'У меню'))); return;
    }
    let known = 0, unknown = 0; const total = queue.length;
    const card = h('div.qz-card'), hud = h('div.qz-hud');
    root.replaceChildren(h('div.qz-top', h('button.btn.small.ghost', { type: 'button', onclick: menu }, icon('chevronLeft', { size: 16 }), 'Меню'), h('b', 'Флеш-картки'), soundToggle()), hud, card);
    const rate = (t, ok) => {
      const cur = (quizState().srs || {})[t.id] || { b: 1, n: 0 };
      const b = ok ? Math.min(5, cur.b + 1) : 1;
      saveQuiz((q) => ({ ...q, srs: { ...q.srs, [t.id]: { b, n: cur.n + 1, d: Date.now() + (ok ? BOX_DAYS[b] * DAY : 10 * 60000), l: Date.now() } } }));
      if (ok) known++; else { unknown++; queue.splice(Math.min(queue.length, 3), 0, t); }
      next();
    };
    function next() {
      queue.shift();
      if (!queue.length) {
        const xp = clamp(known, 0, 20); if (xp) store.addXP(xp, 'Флеш-картки'); store.touchStreak();
        saveQuiz((q) => ({ ...q, played: (q.played || 0) + 1 })); bumpStat('flashSessions'); success();
        root.replaceChildren(h('div.qz-result.panel', h('h2', 'Серію завершено'), h('div.qz-stats', [['Знав', known], ['Не знав', unknown], ['XP', '+' + xp]].map(([l, v]) => h('div', h('b', String(v)), h('span', l)))),
          h('div.row', h('button.btn.primary', { type: 'button', onclick: flash }, 'Ще серія'), h('button.btn', { type: 'button', onclick: menu }, 'У меню')))); clearAll(); return;
      }
      front();
    }
    function front() {
      const t = queue[0], box = (srs[t.id] || (quizState().srs || {})[t.id])?.b;
      hud.replaceChildren(h('span', `Залишилось: ${queue.length}`), h('span', box ? `Коробка ${box}/5` : 'Нова картка'), h('span', `✓ ${known}`));
      const show = () => back(t);
      card.replaceChildren(h('span.badge.cat', { style: { '--c': catById(t.category)?.color } }, catById(t.category)?.uk), h('h2.qz-q', techName(t)), h('p.muted', t.name?.en || ''),
        h('p', `Старт: ${posName(t.from)}. Пригадай кроки та фінальну позицію.`), h('button.btn.primary', { type: 'button', onclick: show }, 'Показати відповідь'));
      keyFn = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } };
    }
    function back(t) {
      card.replaceChildren(thumbBox(t, { w: 480, h: 300, step: keyStep(t), lazy: false, cls: 'qz-img' }), h('h2.qz-q', techName(t)),
        h('p', h('b', `${posName(t.from)} → ${posName(t.to)}`)), h('p.muted', t.summary || ''),
        h('ol.qz-steps', t.steps.map((s) => h('li', s.title))),
        h('div.row', h('button.btn.danger', { type: 'button', onclick: () => rate(t, false) }, h('kbd.kbd', '1'), 'Не знав'), h('button.btn.primary', { type: 'button', onclick: () => rate(t, true) }, h('kbd.kbd', '2'), 'Знав')));
      keyFn = (e) => { if (e.key === '1') rate(t, false); else if (e.key === '2') rate(t, true); };
    }
    front();
  }

  menu();
  return () => { clearAll(); document.removeEventListener('keydown', onKey); };
}
