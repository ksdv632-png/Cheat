// Покрокова грепл-розминка: вправа за вправою з таймером, емодзі й автопросуванням.
import { h, icon, fmtTime, clamp, plural } from '../../core/dom.js';
import { store } from '../../core/store.js';
import { beep, tick, success, unlockAudio } from '../../core/sound.js';
import { bumpStat } from '../../core/achievements.js';
import { ring } from '../game-svg.js';
import { fmtMinutes } from '../game-data.js';
import { confetti } from '../game-confetti.js';
import { createWake } from './wake.js';

export const WARMUP = [
  { id: 'joints', emoji: '🔄', name: 'Розігрів суглобів', en: 'Joint mobility', dur: 40, cue: 'Повільні кола: шия, плечі, лікті, зап’ястя, таз, коліна, щиколотки. Без ривків — просто «змастити» суглоби.' },
  { id: 'cardio', emoji: '🏃', name: 'Легке кардіо', en: 'Light cardio', dur: 45, cue: 'Біг на місці, «зірочка», скакалка без скакалки. Мета — підняти пульс і зігрітись, а не втомитись.' },
  { id: 'shrimp', emoji: '🦐', name: 'Креветка', en: 'Shrimping / hip escape', dur: 40, cue: 'Лежачи на спині, відштовхнись стопою й відведи таз убік, розверни коліна. Рухайся по татамі, чергуй боки.' },
  { id: 'bridge', emoji: '🌉', name: 'Міст', en: 'Bridge', dur: 30, cue: 'Стопи біля сідниць, високо підніми таз і повернись на плече. Дихай рівно, шия розслаблена.' },
  { id: 'standup', emoji: '🧎', name: 'Технічне вставання', en: 'Technical stand-up', dur: 40, cue: 'Сидячи на одну руку, винеси ногу назад і встань без втрати бази. Чергуй сторони.' },
  { id: 'rolls', emoji: '🤸', name: 'Перекати вперед і назад', en: 'Forward / backward rolls', dur: 40, cue: 'Через плече по діагоналі, підборіддя до грудей. Не падай на шию. Перекати в обидва боки.' },
  { id: 'sprawl', emoji: '🐸', name: 'Спрол', en: 'Sprawl', dur: 30, cue: 'З положення стоячи різко відкинь ноги назад, таз униз до татамі, швидко повернись у стійку.' },
  { id: 'bear', emoji: '🐻', name: 'Хід ведмедя', en: 'Bear crawl', dur: 30, cue: 'На руках і ногах, коліна над підлогою. Рухайся вперед і назад, спина рівна, живіт напружений.' },
  { id: 'crab', emoji: '🦀', name: 'Хід краба', en: 'Crab walk', dur: 30, cue: 'Упор ззаду, таз піднятий. Іди вперед і назад, розкриваючи плечі й навантажуючи руки.' },
  { id: 'breakfall', emoji: '🥋', name: 'Падіння (укемі)', en: 'Breakfalls', dur: 40, cue: 'Падіння на бік і на спину: підборіддя до грудей, рука б’є татамі під кутом 45°. Починай з присіду.' },
  { id: 'squat', emoji: '🧘', name: 'Глибокий присід', en: 'Deep squat mobility', dur: 30, cue: 'Стопи ширше плечей, лікті розсувають коліна, спина пряма. Затримуйся внизу й дихай.' },
  { id: 'catcow', emoji: '🐈', name: 'Кішка-корова', en: 'Cat-cow', dur: 30, cue: 'На четвереньках: вигинай і округляй спину в такт диханню. Розтяжка хребта перед роллом.' },
  { id: 'uchikomi', emoji: '🤼', name: 'Імітація входу в кидок', en: 'Solo entries', dur: 40, cue: 'Без партнера: крок, поворот, присід — повільно, потім у темпі. Стеж за балансом і положенням стегон.' },
];
const OVERRIDES = [{ v: 0, label: 'Стандарт' }, { v: 30, label: '30 с' }, { v: 45, label: '45 с' }, { v: 60, label: '60 с' }];

export function createWarmupTab(api) {
  let override = 0;
  const chosen = new Set(WARMUP.map((e) => e.id));
  let run = null, iv = null;

  const el = h('section.wu', { 'aria-label': 'Розминка' });
  const wake = createWake(() => !!run?.running);
  const durOf = (e) => override || e.dur;

  // ---------- Екран вибору ----------
  function renderSetup() {
    const list = WARMUP.filter((e) => chosen.has(e.id));
    const total = list.reduce((a, e) => a + durOf(e), 0);
    const tot = h('div.wu-total', h('b', `${list.length} ${plural(list.length, 'вправа', 'вправи', 'вправ')}`), h('span.muted', ` · ≈ ${fmtMinutes(Math.max(1, Math.round(total / 60)))}`));
    el.replaceChildren(
      h('div.wu-intro.panel',
        h('div', h('h3', 'Грепл-розминка'), h('p.muted', 'Покрокова розминка перед спарингом: кожна вправа має свій таймер, а наступна запускається автоматично. Зніми галочки з тих, що не потрібні.')),
        h('div.wu-opts',
          h('span.tm-label', 'Час на вправу'),
          h('div.dr-chips', OVERRIDES.map((o) => h('button.chip', { type: 'button', 'aria-pressed': String(override === o.v), onclick: () => { override = o.v; renderSetup(); } }, o.label))),
          tot,
          h('button.btn.primary.wu-go', { type: 'button', disabled: !list.length, onclick: () => start(list) }, icon('play', { size: 20 }), 'Почати розминку'))),
      h('ol.wu-list', WARMUP.map((e, i) => {
        const on = chosen.has(e.id);
        return h('li.wu-item', { class: on ? '' : 'off' },
          h('label.wu-row',
            h('input', { type: 'checkbox', checked: on, 'aria-label': e.name, onchange: (ev) => { ev.target.checked ? chosen.add(e.id) : chosen.delete(e.id); renderSetup(); } }),
            h('span.wu-emo', { 'aria-hidden': 'true' }, e.emoji),
            h('span.wu-txt', h('b', e.name), h('small.muted', e.en), h('span.wu-cue', e.cue)),
            h('span.wu-dur', fmtTime(durOf(e)))));
      })));
  }

  // ---------- Виконання ----------
  function start(list) {
    unlockAudio();
    run = { list, idx: 0, elapsed: 0, running: true, last: performance.now(), lastRemain: null, startedAt: Date.now() };
    clearInterval(iv); iv = setInterval(onTick, 100);
    wake.acquire();
    renderRun(); beep(880, 200);
  }

  let R, elTime, elEmo, elName, elEn, elCue, elNext, elStep, elBar, bPause;
  function renderRun() {
    R = ring({ size: 260, stroke: 12, pct: 1 });
    elTime = h('div.wu-time'); elEmo = h('div.wu-emoji', { 'aria-hidden': 'true' });
    elName = h('h2.wu-name'); elEn = h('div.muted.wu-en'); elCue = h('p.wu-cuebig'); elNext = h('div.wu-next.muted'); elStep = h('div.wu-step');
    elBar = h('div.meter', h('i'));
    bPause = h('button.btn.primary.wu-pause', { type: 'button', onclick: toggle });
    const live = h('div.sr-only', { role: 'status', 'aria-live': 'polite' });
    run.live = live;
    el.replaceChildren(h('div.wu-run',
      h('div.wu-top', elStep, h('button.btn.small.ghost', { type: 'button', onclick: () => stop(false) }, icon('x', { size: 16 }), 'Зупинити')),
      elBar,
      h('div.wu-stage', h('div.wu-dial', R.el, h('div.wu-center', elEmo, elTime)), h('div.wu-info', elName, elEn, elCue, elNext)),
      h('div.wu-controls',
        h('button.btn.icon', { type: 'button', 'aria-label': 'Попередня вправа', onclick: () => go(-1) }, icon('skipBack')),
        bPause,
        h('button.btn.icon', { type: 'button', 'aria-label': 'Наступна вправа', onclick: () => go(1) }, icon('skipForward'))),
      live));
    paintRun(true);
  }
  function toggle() {
    if (!run) return;
    unlockAudio();
    run.running = !run.running; run.last = performance.now();
    run.running ? wake.acquire() : wake.release();
    paintRun(false);
  }
  function go(d) {
    if (!run) return;
    const n = run.idx + d;
    if (n < 0) { run.elapsed = 0; run.lastRemain = null; paintRun(true); return; }
    if (n >= run.list.length) { stop(true); return; }
    run.idx = n; run.elapsed = 0; run.lastRemain = null; run.last = performance.now();
    beep(880, 160); paintRun(true);
  }
  function onTick() {
    if (!run || !run.running) return;
    const now = performance.now();
    run.elapsed += now - run.last; run.last = now;
    const e = run.list[run.idx];
    const dur = durOf(e) * 1000;
    if (run.elapsed >= dur) {
      if (run.idx + 1 >= run.list.length) { stop(true); return; }
      run.idx++; run.elapsed = 0; run.lastRemain = null;
      beep(880, 200); paintRun(true); return;
    }
    const remain = Math.ceil((dur - run.elapsed) / 1000);
    if (remain !== run.lastRemain) { run.lastRemain = remain; if (remain <= 3) tick(); }
    paintRun(false);
  }
  function paintRun(full) {
    const e = run.list[run.idx], dur = durOf(e);
    const remain = Math.max(0, Math.ceil(dur - run.elapsed / 1000));
    R.set(1 - Math.min(1, run.elapsed / (dur * 1000)));
    elTime.textContent = fmtTime(remain);
    elBar.style.setProperty('--v', (run.idx + Math.min(1, run.elapsed / (dur * 1000))) / run.list.length);
    bPause.replaceChildren(icon(run.running ? 'pause' : 'play', { size: 22 }), run.running ? 'Пауза' : 'Продовжити');
    if (full) {
      elEmo.textContent = e.emoji; elName.textContent = e.name; elEn.textContent = e.en; elCue.textContent = e.cue;
      elStep.textContent = `Вправа ${run.idx + 1} з ${run.list.length}`;
      const nx = run.list[run.idx + 1];
      elNext.textContent = nx ? `Далі: ${nx.emoji} ${nx.name}` : 'Остання вправа!';
      run.live.textContent = `${e.name}. ${fmtTime(dur)}`;
      elEmo.classList.remove('pop'); void elEmo.offsetWidth; elEmo.classList.add('pop');
    }
  }
  function stop(natural) {
    clearInterval(iv); iv = null; wake.release();
    const r = run; run = null;
    if (!natural) { renderSetup(); return; }
    const mins = Math.max(1, Math.round((Date.now() - r.startedAt) / 60000));
    const xp = clamp(8 + r.list.length, 8, 25);
    store.addXP(xp, 'Розминка завершена'); store.touchStreak(); bumpStat('warmups', 1);
    success(); confetti({ count: 40 });
    el.replaceChildren(h('div.wu-done.panel', { role: 'status' },
      h('div.wu-done-emo', { 'aria-hidden': 'true' }, '🔥'),
      h('div.tm-result-t', h('b', 'Розминка завершена!'), h('span.muted', `${r.list.length} ${plural(r.list.length, 'вправа', 'вправи', 'вправ')} · ≈ ${fmtMinutes(mins)}`), h('span.badge.accent', `+${xp} XP`)),
      h('div.row',
        h('button.btn.primary', { type: 'button', onclick: () => api.openJournal({ title: 'Розминка', minutes: mins, notes: 'Грепл-розминка' }) }, icon('calendar', { size: 18 }), 'Додати в журнал'),
        h('button.btn', { type: 'button', onclick: renderSetup }, 'До списку'))));
  }

  renderSetup();
  return {
    el,
    handleKey(e) {
      if (!run) return false;
      if (e.code !== 'Space' && e.key !== ' ') return false;
      const t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return false;
      e.preventDefault();
      if (e.type === 'keydown' && !e.repeat) toggle();
      return true;
    },
    destroy() { clearInterval(iv); wake.destroy(); run = null; },
  };
}
