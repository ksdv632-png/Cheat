// Раундовий таймер: розминка → N раундів → відпочинок; гонг, біпи, Wake Lock, Space — пауза.
import { h, icon, fmtTime, clamp, plural } from '../../core/dom.js';
import { store } from '../../core/store.js';
import { bell, beep, tick, warnBeep, success, unlockAudio } from '../../core/sound.js';
import { bumpStat } from '../../core/achievements.js';
import { ring } from '../game-svg.js';
import { stepper } from '../game-stepper.js';
import { fmtMinutes } from '../game-data.js';
import { createWake } from './wake.js';

export const PRESETS = [
  { id: 'bjj', name: 'БЖЖ 5×5', hint: '5 раундів по 5 хв', rounds: 5, round: 300, rest: 60, warmup: 10, warn: 30 },
  { id: 'judo', name: 'Дзюдо 4 хв', hint: 'Схватки по 4 хв', rounds: 5, round: 240, rest: 30, warmup: 10, warn: 30 },
  { id: 'mma', name: 'MMA 3×5', hint: '3 раунди по 5 хв', rounds: 3, round: 300, rest: 60, warmup: 10, warn: 30 },
  { id: 'tabata', name: 'Табата', hint: '8 × 20 с / 10 с', rounds: 8, round: 20, rest: 10, warmup: 10, warn: 0 },
  { id: 'drill', name: 'Дрилінг 8×2', hint: '8 раундів по 2 хв', rounds: 8, round: 120, rest: 15, warmup: 10, warn: 10 },
];
const DEFAULTS = { rounds: 5, round: 300, rest: 60, warn: 30, warmup: 10 };
const WARNS = [0, 10, 15, 30, 60];
const durStep = (v, dir) => { const x = dir > 0 ? v : v - 1; return x < 60 ? 5 : x < 180 ? 15 : 30; };

export function buildPhases(c) {
  const ph = [];
  if (c.warmup > 0) ph.push({ type: 'warmup', dur: c.warmup });
  for (let i = 1; i <= c.rounds; i++) {
    ph.push({ type: 'round', i, dur: c.round });
    if (i < c.rounds && c.rest > 0) ph.push({ type: 'rest', i, dur: c.rest });
  }
  return ph;
}
const totalSec = (c) => buildPhases(c).reduce((a, p) => a + p.dur, 0);
const detectPreset = (c) => PRESETS.find((p) => p.rounds === c.rounds && p.round === c.round && p.rest === c.rest && p.warmup === c.warmup && p.warn === c.warn)?.id || 'custom';

export function createTimerTab(api) {
  const cfg = { ...DEFAULTS, ...(store.get('timer') || {}) };
  let S = null, iv = null, savedTitle = null;

  // ---------- Розмітка ----------
  const R = ring({ size: 320, stroke: 16, pct: 1 });
  const phaseEl = h('div.tm-phase');
  const timeEl = h('div.tm-time', { 'aria-hidden': 'true' });
  const subEl = h('div.tm-sub');
  const live = h('div.sr-only', { role: 'status', 'aria-live': 'polite' });
  const center = h('div.tm-center', phaseEl, timeEl, subEl);
  const dial = h('div.tm-dial.ph-idle', { role: 'timer', 'aria-label': 'Таймер раундів' }, R.el, center, live);
  const dots = h('div.tm-dots', { 'aria-hidden': 'true' });
  const totalEl = h('div.tm-total.muted');
  const resultSlot = h('div.tm-result-slot');

  const bStart = h('button.btn.primary.tm-start', { type: 'button', onclick: () => toggle() });
  const bReset = h('button.btn.icon', { type: 'button', 'aria-label': 'Скинути таймер', title: 'Скинути', onclick: () => reset() }, icon('repeat'));
  const bFinish = h('button.btn.small', { type: 'button', onclick: () => finish(false) }, icon('check', { size: 16 }), 'Завершити');
  const bSkip = h('button.btn.icon', { type: 'button', 'aria-label': 'Наступна фаза', title: 'Пропустити фазу', onclick: () => skip() }, icon('skipForward'));
  const bFull = h('button.btn.icon.ghost', { type: 'button', 'aria-label': 'На весь екран', title: 'На весь екран', onclick: () => fullscreen() }, icon('scan'));
  const controls = h('div.tm-controls', bReset, bStart, bSkip, bFull);
  const main = h('div.tm-main', dial, dots, totalEl, controls, h('div.tm-finish-row', bFinish), resultSlot,
    h('p.tm-hint.muted', h('span.kbd', 'Space'), ' — пауза / продовжити'));

  // ---------- Налаштування ----------
  const presetBtns = PRESETS.map((p) => h('button.chip', { type: 'button', 'aria-pressed': 'false', dataset: { id: p.id }, title: p.hint, onclick: () => applyPreset(p) }, p.name));
  const customBtn = h('span.chip.tm-custom', { hidden: true }, 'Свій набір');
  const sRounds = stepper({ value: cfg.rounds, min: 1, max: 50, label: 'Раундів', onChange: (v) => set('rounds', v) });
  const sRound = stepper({ value: cfg.round, min: 10, max: 1200, step: durStep, format: fmtTime, label: 'Тривалість раунду', onChange: (v) => set('round', v) });
  const sRest = stepper({ value: cfg.rest, min: 0, max: 600, step: durStep, format: fmtTime, label: 'Відпочинок', onChange: (v) => set('rest', v) });
  const sWarm = stepper({ value: cfg.warmup, min: 0, max: 120, step: 5, format: (v) => (v ? v + ' с' : 'Вимк'), label: 'Підготовка', onChange: (v) => set('warmup', v) });
  const warnBtns = WARNS.map((w) => h('button.chip', { type: 'button', 'aria-pressed': 'false', dataset: { w }, onclick: () => set('warn', w) }, w ? w + ' с' : 'Вимк'));
  const sumEl = h('div.tm-sum');
  const field = (label, ctl, hint) => h('div.tm-field', h('span.tm-label', label), ctl, hint ? h('small.muted', hint) : null);
  const settings = h('aside.tm-settings.panel', { 'aria-label': 'Налаштування таймера' },
    h('h3', 'Налаштування'),
    h('div.tm-presets', presetBtns, customBtn),
    h('div.tm-fields',
      field('Раундів', sRounds), field('Раунд', sRound), field('Відпочинок', sRest), field('Підготовка', sWarm)),
    h('div.tm-field.wide', h('span.tm-label', 'Попередження перед кінцем раунду'), h('div.tm-warns', warnBtns), h('small.muted', 'Додатково: сигнал за 10 с і відлік останніх 3 с.')),
    sumEl);

  const el = h('section.tm', { 'aria-label': 'Раундовий таймер' }, main, settings);

  // ---------- Налаштування: логіка ----------
  function save() { store.set('timer', { ...store.get('timer'), ...cfg }); }
  function set(k, v) { cfg[k] = v; save(); syncSettings(); if (!S) paint(); }
  function applyPreset(p) {
    for (const k of ['rounds', 'round', 'rest', 'warmup', 'warn']) cfg[k] = p[k];
    save(); syncSettings(); paint();
  }
  function syncSettings() {
    sRounds.setValue(cfg.rounds); sRound.setValue(cfg.round); sRest.setValue(cfg.rest); sWarm.setValue(cfg.warmup);
    const id = detectPreset(cfg);
    presetBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
    customBtn.hidden = id !== 'custom';
    warnBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.w) === cfg.warn)));
    const lock = !!S;
    [sRounds, sRound, sRest, sWarm].forEach((s) => s.setDisabled(lock));
    presetBtns.concat(warnBtns).forEach((b) => { b.disabled = lock; });
    const tot = totalSec(cfg);
    sumEl.replaceChildren(h('b', `Загалом ≈ ${fmtMinutes(Math.round(tot / 60))}`), h('span.muted', `${cfg.rounds} ${plural(cfg.rounds, 'раунд', 'раунди', 'раундів')} · робота ${fmtMinutes(Math.round(cfg.rounds * cfg.round / 60))}`));
  }

  // ---------- Wake Lock ----------
  const wakeLock = createWake(() => !!S?.running);
  const lockWake = () => wakeLock.acquire(), unlockWake = () => wakeLock.release();

  // ---------- Керування сесією ----------
  function toggle() {
    unlockAudio();
    if (!S) return begin();
    if (S.finished) { reset(); return begin(); }
    if (S.running) { S.running = false; unlockWake(); announce('Пауза'); }
    else { S.last = performance.now(); S.running = true; lockWake(); announce('Продовжуємо'); }
    paint();
  }
  function begin() {
    const phases = buildPhases(cfg);
    S = { phases, idx: 0, elapsed: 0, running: true, last: performance.now(), done: 0, workSec: 0, lastRemain: null, warned: new Set(), finished: false, startedAt: Date.now() };
    resultSlot.replaceChildren();
    startPhase(phases[0]);
    clearInterval(iv); iv = setInterval(onTick, 100);
    lockWake();
    syncSettings(); paint();
  }
  function reset() {
    clearInterval(iv); iv = null; S = null; unlockWake();
    resultSlot.replaceChildren();
    restoreTitle(); syncSettings(); paint();
  }
  function skip() {
    if (!S || S.finished) return;
    S.elapsed = S.phases[S.idx].dur * 1000; // onTick завершить фазу
    S.skipped = true; S.last = performance.now(); onTick();
  }
  function announce(msg) { live.textContent = msg; }

  function startPhase(ph, quiet = false) {
    S.lastRemain = null; S.warned = new Set();
    if (!quiet) {
      if (ph.type === 'round') bell(1);
      else if (ph.type === 'rest') bell(2);
      else beep(660, 220);
    }
    announce(ph.type === 'round' ? `Раунд ${ph.i} з ${cfg.rounds}` : ph.type === 'rest' ? 'Відпочинок' : 'Приготуйся');
    paintDots();
  }
  function endPhase(ph) {
    if (ph.type === 'round' && !S.skipped) {
      S.done++; S.workSec += ph.dur; bumpStat('rounds', 1);
    }
    S.skipped = false;
  }

  function onTick() {
    if (!S || !S.running || S.finished) return;
    const now = performance.now();
    S.elapsed += now - S.last; S.last = now;
    let ph = S.phases[S.idx];
    let guard = 0;
    while (S.elapsed >= ph.dur * 1000 && guard++ < 200) {
      S.elapsed -= ph.dur * 1000;
      endPhase(ph);
      S.idx++;
      if (S.idx >= S.phases.length) { finish(true); return; }
      ph = S.phases[S.idx];
      startPhase(ph, S.elapsed >= ph.dur * 1000); // якщо кілька фаз проскочило (сон вкладки) — без звуку
    }
    const remain = Math.ceil((ph.dur * 1000 - S.elapsed) / 1000);
    if (remain !== S.lastRemain) { S.lastRemain = remain; secondAlerts(ph, remain); }
    paint();
  }

  function secondAlerts(ph, remain) {
    if (remain > 0 && remain <= 3) { tick(); return; }
    if (ph.type === 'round') {
      if (cfg.warn && remain === cfg.warn && ph.dur > cfg.warn + 5) { warnBeep(); announce(`Залишилось ${cfg.warn} секунд`); S.flash = performance.now() + 1800; }
      else if (remain === 10 && cfg.warn !== 10 && ph.dur > 20) { beep(784, 160); announce('Залишилось 10 секунд'); S.flash = performance.now() + 1800; }
    } else if (ph.type === 'rest' && remain === 10 && ph.dur > 15) { beep(660, 140); announce('Готуйся: 10 секунд'); }
  }

  function finish(natural) {
    clearInterval(iv); iv = null;
    if (!S) return;
    S.running = false; S.finished = true; unlockWake();
    const rounds = S.done, mins = Math.round(S.workSec / 60);
    const xp = rounds ? clamp(Math.round(S.workSec / 60 * 1.5), 5, 80) : 0;
    if (natural) { bell(3); setTimeout(success, 900); }
    if (xp) { store.addXP(xp, `Таймер: ${rounds} ${plural(rounds, 'раунд', 'раунди', 'раундів')}`); store.touchStreak(); bumpStat('timerSessions', 1); }
    S.result = { rounds, mins, xp };
    restoreTitle();
    resultSlot.replaceChildren(rounds
      ? h('div.tm-result.panel', { role: 'status' },
        h('div.tm-result-ic', icon('trophy', { size: 28 })),
        h('div.tm-result-t', h('b', 'Тренування завершено!'), h('span.muted', `${rounds} ${plural(rounds, 'раунд', 'раунди', 'раундів')} · ${fmtMinutes(Math.max(1, mins))} роботи`),
          h('span.badge.accent', `+${xp} XP`)),
        h('div.row',
          h('button.btn.primary', { type: 'button', onclick: () => api.openJournal({ title: 'Спаринг / раунди', minutes: Math.max(1, Math.round((Date.now() - S.startedAt) / 60000)), notes: `Таймер: ${rounds} × ${fmtTime(cfg.round)}` }) }, icon('calendar', { size: 18 }), 'Додати в журнал'),
          h('button.btn', { type: 'button', onclick: () => { reset(); } }, 'Готово')))
      : h('div.tm-result.panel', h('span.muted', 'Жодного раунду не завершено — XP не нараховано.')));
    paint();
  }

  function fullscreen() {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else main.requestFullscreen?.();
    } catch { /* ignore */ }
  }

  // ---------- Малювання ----------
  function restoreTitle() { if (savedTitle != null) { document.title = savedTitle; savedTitle = null; } }
  let lastKey = '';
  function paint() {
    let cls, label, remainSec, dur, sub, pct;
    if (!S) {
      cls = 'ph-idle'; label = 'Готовий до старту'; remainSec = cfg.round; dur = cfg.round; pct = 1;
      sub = `${cfg.rounds} × ${fmtTime(cfg.round)} · відпочинок ${fmtTime(cfg.rest)}`;
    } else if (S.finished) {
      cls = 'ph-done'; label = 'Готово'; remainSec = 0; dur = 1; pct = 0;
      sub = `Раундів завершено: ${S.done} із ${cfg.rounds}`;
    } else {
      const ph = S.phases[S.idx];
      dur = ph.dur;
      const remMs = Math.max(0, ph.dur * 1000 - S.elapsed);
      remainSec = Math.ceil(remMs / 1000); pct = remMs / (ph.dur * 1000);
      const warnNow = ph.type === 'round' && cfg.warn > 0 && remainSec <= cfg.warn && ph.dur > cfg.warn + 5;
      cls = S.running ? (warnNow ? 'ph-warn' : 'ph-' + ph.type) : 'ph-' + ph.type + ' ph-paused';
      label = ph.type === 'round' ? `Раунд ${ph.i} / ${cfg.rounds}` : ph.type === 'rest' ? 'Відпочинок' : 'Приготуйся';
      if (!S.running) label = 'Пауза · ' + label;
      const next = S.phases[S.idx + 1];
      sub = !next ? 'Останній — фініш!' : next.type === 'round' ? `Далі: раунд ${next.i}` : next.type === 'rest' ? `Далі: відпочинок ${fmtTime(next.dur)}` : '';
      if (ph.type === 'round' && ph.i === cfg.rounds && next === undefined) sub = 'Останній раунд — викладайся!';
    }
    const key = cls + '|' + label + '|' + remainSec + '|' + sub + '|' + (S?.running ? 1 : 0) + '|' + (S?.finished ? 1 : 0) + '|' + (S?.done ?? 0);
    R.set(pct);
    if (key === lastKey) return;
    lastKey = key;
    dial.className = 'tm-dial ' + cls;
    phaseEl.textContent = label;
    timeEl.textContent = fmtTime(remainSec);
    subEl.textContent = sub;
    // нижня частина
    const running = !!S?.running;
    bStart.replaceChildren(icon(running ? 'pause' : 'play', { size: 22 }), !S ? 'Старт' : S.finished ? 'Ще раз' : running ? 'Пауза' : 'Продовжити');
    bStart.classList.toggle('on', running);
    bReset.hidden = !S; bSkip.hidden = !S || S.finished;
    bFinish.parentElement.hidden = !(S && !S.finished && S.done > 0);
    if (S && !S.finished) {
      let left = 0;
      S.phases.forEach((p, i) => { if (i > S.idx) left += p.dur; });
      left += Math.max(0, S.phases[S.idx].dur - S.elapsed / 1000);
      totalEl.textContent = `Усього залишилось: ${fmtTime(Math.ceil(left))}`;
      if (S.running) {
        if (savedTitle == null) savedTitle = document.title;
        document.title = `${fmtTime(remainSec)} · ${label} · Grapple360`;
      }
    } else { totalEl.textContent = S?.finished ? '' : `Загалом ≈ ${fmtMinutes(Math.round(totalSec(cfg) / 60))}`; if (S?.finished) restoreTitle(); }
    paintDots();
  }
  function paintDots() {
    const n = cfg.rounds;
    if (n > 20) { dots.replaceChildren(); return; }
    const cur = S && !S.finished ? S.phases[S.idx] : null;
    dots.replaceChildren(...Array.from({ length: n }, (_, i) => {
      const k = i + 1;
      const state = !S ? '' : (S.finished ? (k <= S.done ? 'done' : '') : cur.type === 'round' && cur.i === k ? 'now' : (S.done >= k || (cur.i > k) ? 'done' : ''));
      return h('i', { class: state });
    }));
  }

  syncSettings(); paint();

  return {
    el,
    handleKey(e) {
      if (e.code !== 'Space' && e.key !== ' ') return false;
      const t = e.target;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return false;
      if (t?.isContentEditable) return false;
      e.preventDefault();
      if (e.type === 'keydown' && !e.repeat) toggle();
      return true;
    },
    get active() { return !!S && !S.finished; },
    destroy() {
      clearInterval(iv); wakeLock.destroy(); restoreTitle();
      try { if (document.fullscreenElement) document.exitFullscreen(); } catch { /* ignore */ }
      S = null;
    },
  };
}
