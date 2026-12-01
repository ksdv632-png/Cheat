// Журнал тренувань: форма запису, список із видаленням, тижневий графік обсягу, серія днів.
import { h, icon, clamp, toast, todayKey, norm, plural } from '../../core/dom.js';
import { store } from '../../core/store.js';
import { TECHNIQUES } from '../../data/index.js';
import { currentStreak, bestStreak } from '../../core/achievements.js';
import { s } from '../game-svg.js';
import { confirmDialog } from '../game-modal.js';
import { fmtDay, fmtMinutes, techName } from '../game-data.js';

const TYPES = ['БЖЖ (gi)', 'БЖЖ (no-gi)', 'Дзюдо', 'Боротьба', 'MMA', 'Спарринг', 'Дрилі', 'ОФП / кондиція'];
const RPE_LABEL = ['', 'Дуже легко', 'Дуже легко', 'Легко', 'Легко', 'Помірно', 'Помірно', 'Важко', 'Важко', 'Дуже важко', 'Максимум'];
const rpeClass = (r) => (r <= 3 ? 'lo' : r <= 6 ? 'mid' : r <= 8 ? 'hi' : 'max');

const mondayOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };

export function weeklyVolume(journal, n = 8) {
  const base = mondayOf(new Date());
  const weeks = Array.from({ length: n }, (_, i) => {
    const st = new Date(base); st.setDate(st.getDate() - 7 * (n - 1 - i));
    return { start: st, key: todayKey(st), minutes: 0, count: 0, rpe: 0 };
  });
  for (const j of journal) {
    if (!j.date) continue;
    const k = todayKey(mondayOf(new Date(j.date + 'T12:00:00')));
    const w = weeks.find((x) => x.key === k);
    if (w) { w.minutes += j.minutes || 0; w.count++; w.rpe += j.rpe || 0; }
  }
  return weeks;
}

export function createJournalTab(api) {
  const byId = () => new Map(TECHNIQUES.map((t) => [t.id, t]));
  const F = { date: todayKey(), minutes: 60, rpe: 6, title: '', notes: '', techs: [] };
  let showAll = false;

  const statsEl = h('div.jr-stats');
  const chartEl = h('div.jr-chart.panel');
  const listEl = h('div.jr-list');
  const formEl = h('form.jr-form.panel', { novalidate: true, 'aria-label': 'Новий запис у журналі' });
  const el = h('section.jr', { 'aria-label': 'Журнал тренувань' }, statsEl, h('div.jr-cols', formEl, chartEl), listEl);

  const journal = () => store.get('journal') || [];

  // ---------- Статистика ----------
  function paintStats() {
    const j = journal(), weeks = weeklyVolume(j, 8), cur = weeks[weeks.length - 1];
    const total = j.reduce((a, x) => a + (x.minutes || 0), 0);
    const since = new Date(); since.setDate(since.getDate() - 30);
    const recent = j.filter((x) => x.date && new Date(x.date + 'T12:00:00') >= since && x.rpe);
    const avg = recent.length ? (recent.reduce((a, x) => a + x.rpe, 0) / recent.length).toFixed(1) : '—';
    const streak = currentStreak();
    const tile = (ic, label, val, sub, cls = '') => h('div.jr-tile' + (cls ? '.' + cls : ''), h('div.jr-tile-ic', icon(ic, { size: 20 })), h('div', h('div.jr-tile-v', val), h('div.jr-tile-l', label), sub ? h('small.muted', sub) : null));
    statsEl.replaceChildren(
      tile('calendar', 'Цього тижня', fmtMinutes(cur.minutes), `${cur.count} ${plural(cur.count, 'тренування', 'тренування', 'тренувань')}`),
      tile('flame', 'Серія днів', `${streak} ${plural(streak, 'день', 'дні', 'днів')}`, `рекорд ${bestStreak()}`, 'flame'),
      tile('gauge', 'Середній RPE (30 дн.)', avg, recent.length ? `${recent.length} ${plural(recent.length, 'запис', 'записи', 'записів')}` : 'ще немає даних'),
      tile('timer', 'Усього на татамі', fmtMinutes(total), `${j.length} ${plural(j.length, 'запис', 'записи', 'записів')}`),
    );
  }

  // ---------- Графік ----------
  function paintChart() {
    const weeks = weeklyVolume(journal(), 8);
    const W = 560, H = 230, L = 40, B = 34, T = 22, R = 8;
    const maxM = Math.max(60, ...weeks.map((w) => w.minutes));
    const top = Math.ceil(maxM / 60) * 60;
    const ih = H - T - B, iw = W - L - R, bw = iw / weeks.length;
    const y = (m) => T + ih - (m / top) * ih;
    const svg = s('svg', { class: 'jr-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Тижневий обсяг тренувань: ' + weeks.map((w) => `${fmtDay(w.start)} — ${fmtMinutes(w.minutes)}`).join('; ') });
    for (const f of [0, 0.5, 1]) {
      const m = top * f, yy = y(m);
      svg.append(s('line', { x1: L, x2: W - R, y1: yy, y2: yy, class: 'jr-grid' }), s('text', { x: L - 6, y: yy + 4, class: 'jr-axis', 'text-anchor': 'end' }, m ? `${+(m / 60).toFixed(1)} г` : '0'));
    }
    weeks.forEach((w, i) => {
      const x = L + i * bw + bw * 0.16, ww = bw * 0.68, cur = i === weeks.length - 1;
      const hh = Math.max(w.minutes ? 3 : 0, (w.minutes / top) * ih);
      svg.append(
        s('rect', { x, y: T + ih - hh, width: ww, height: hh, rx: 5, class: 'jr-bar' + (cur ? ' cur' : '') }, s('title', {}, `${fmtDay(w.start)}: ${fmtMinutes(w.minutes)}, ${w.count} трен.`)),
        w.minutes ? s('text', { x: x + ww / 2, y: T + ih - hh - 6, class: 'jr-val', 'text-anchor': 'middle' }, w.minutes >= 60 ? `${+(w.minutes / 60).toFixed(1)} г` : `${w.minutes} хв`) : null,
        s('text', { x: x + ww / 2, y: H - 12, class: 'jr-axis' + (cur ? ' cur' : ''), 'text-anchor': 'middle' }, cur ? 'цей тиж.' : `${String(w.start.getDate()).padStart(2, '0')}.${String(w.start.getMonth() + 1).padStart(2, '0')}`),
      );
    });
    chartEl.replaceChildren(h('div.jr-chart-head', h('h3', 'Обсяг за тижнями'), h('span.muted', 'останні 8 тижнів, години')), svg);
  }

  // ---------- Форма ----------
  let notesEl, dateEl, minEl, titleEl, techBox, suggestEl, techInput;
  function paintForm() {
    const today = todayKey();
    dateEl = h('input.input', { type: 'date', id: 'jr-date', value: F.date, max: today, required: true, onchange: (e) => { F.date = e.target.value; } });
    minEl = h('input.input', { type: 'number', id: 'jr-min', inputmode: 'numeric', min: 1, max: 600, value: F.minutes, onchange: (e) => { F.minutes = clamp(parseInt(e.target.value, 10) || 0, 0, 600); minEl.value = F.minutes || ''; paintQuick(); } });
    titleEl = h('input.input', { type: 'text', id: 'jr-title', maxlength: 60, list: 'jr-types', placeholder: 'Напр. БЖЖ (gi) — спарринг', value: F.title, oninput: (e) => { F.title = e.target.value; } });
    const quick = h('div.dr-chips.jr-quick');
    const paintQuick = () => quick.replaceChildren(...[30, 45, 60, 90, 120].map((m) => h('button.chip', { type: 'button', 'aria-pressed': String(F.minutes === m), onclick: () => { F.minutes = m; minEl.value = m; paintQuick(); } }, m + ' хв')));
    paintQuick();
    const rpeRow = h('div.jr-rpe', { role: 'radiogroup', 'aria-label': 'Напруга RPE від 1 до 10' });
    const rpeLabel = h('div.jr-rpe-l');
    const paintRpe = () => {
      rpeRow.replaceChildren(...Array.from({ length: 10 }, (_, i) => {
        const n = i + 1;
        return h('button.jr-rpe-b', { type: 'button', role: 'radio', 'aria-checked': String(F.rpe === n), class: `rpe-${rpeClass(n)}${F.rpe === n ? ' on' : ''}`, 'aria-label': `RPE ${n}: ${RPE_LABEL[n]}`, onclick: () => { F.rpe = n; paintRpe(); } }, n);
      }));
      rpeLabel.replaceChildren(h('b', `RPE ${F.rpe}`), ' — ', RPE_LABEL[F.rpe]);
    };
    paintRpe();
    notesEl = h('textarea.input', { id: 'jr-notes', rows: 3, maxlength: 600, placeholder: 'Що відпрацьовували, над чим працювати далі…', oninput: (e) => { F.notes = e.target.value; } }, F.notes);
    techBox = h('div.jr-tags');
    suggestEl = h('ul.jr-suggest', { role: 'listbox', hidden: true });
    techInput = h('input.input', { type: 'search', id: 'jr-tech', placeholder: 'Знайти техніку…', autocomplete: 'off', 'aria-label': 'Додати техніку до запису', oninput: () => suggest(), onfocus: () => suggest(), onkeydown: (e) => { if (e.key === 'Escape') suggestEl.hidden = true; if (e.key === 'Enter') { e.preventDefault(); const first = suggestEl.querySelector('button'); first?.click(); } } });
    paintTags();
    const field = (label, forId, ...c) => h('div.jr-field', h('label.tm-label', { for: forId }, label), ...c);
    formEl.replaceChildren(
      h('h3', 'Новий запис'),
      h('div.jr-row2', field('Дата', 'jr-date', dateEl), field('Тривалість, хв', 'jr-min', minEl)),
      quick,
      field('Тип / назва', 'jr-title', titleEl, h('datalist#jr-types', TYPES.map((t) => h('option', { value: t })))),
      h('div.dr-chips', TYPES.slice(0, 6).map((t) => h('button.chip', { type: 'button', onclick: () => { F.title = t; titleEl.value = t; } }, t))),
      h('div.jr-field', h('span.tm-label', 'Напруга (RPE)'), rpeRow, rpeLabel),
      field('Техніки', 'jr-tech', techInput, suggestEl, techBox),
      field('Нотатки', 'jr-notes', notesEl),
      h('div.row', h('button.btn.primary', { type: 'submit' }, icon('check', { size: 18 }), 'Зберегти запис'), h('span.muted.jr-xp', '+XP за запис')),
    );
  }
  function suggest() {
    const q = norm(techInput.value.trim());
    const have = new Set(F.techs);
    const found = TECHNIQUES.filter((t) => !have.has(t.id) && (!q || norm([t.name?.uk, t.name?.en, ...(t.tags || [])].join(' ')).includes(q))).slice(0, 6);
    suggestEl.replaceChildren(...found.map((t) => h('li', { role: 'option' }, h('button', { type: 'button', onclick: () => { F.techs.push(t.id); techInput.value = ''; suggestEl.hidden = true; paintTags(); } }, techName(t), h('small.muted', ' ' + (t.name?.en || ''))))));
    suggestEl.hidden = !found.length || (!q && document.activeElement !== techInput);
  }
  function paintTags() {
    const m = byId();
    techBox.replaceChildren(...F.techs.map((id) => h('span.chip.on.jr-tag', techName(m.get(id)) || id,
      h('button', { type: 'button', 'aria-label': 'Прибрати', onclick: () => { F.techs = F.techs.filter((x) => x !== id); paintTags(); } }, icon('x', { size: 12 })))));
  }

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const minutes = clamp(parseInt(minEl.value, 10) || 0, 0, 600);
    if (!dateEl.value) { toast('Вкажи дату тренування', { icon: 'info' }); dateEl.focus(); return; }
    if (dateEl.value > todayKey()) { toast('Дата не може бути в майбутньому', { icon: 'info' }); dateEl.focus(); return; }
    if (minutes < 1) { toast('Вкажи тривалість у хвилинах', { icon: 'info' }); minEl.focus(); return; }
    const entry = { id: 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: dateEl.value, title: (titleEl.value || '').trim() || 'Тренування', minutes, rpe: F.rpe, notes: (notesEl.value || '').trim(), techniques: [...F.techs] };
    store.update('journal', (a) => [entry, ...(a || [])]);
    const xp = clamp(10 + Math.round(minutes / 6), 10, 40);
    store.addXP(xp, 'Запис у журналі');
    if (entry.date === todayKey()) store.touchStreak();
    toast(`Запис збережено · +${xp} XP`, { icon: 'check', tone: 'good' });
    Object.assign(F, { notes: '', techs: [], title: '' });
    paintAll();
  });
  document.addEventListener('click', docClick);
  function docClick(e) { if (suggestEl && !suggestEl.hidden && !e.target.closest?.('.jr-field')) suggestEl.hidden = true; }

  // ---------- Список ----------
  function paintList() {
    const j = [...journal()].sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.id).localeCompare(String(a.id)));
    if (!j.length) { listEl.replaceChildren(h('div.empty', icon('calendar', { size: 28 }), h('p', 'Записів ще немає. Збережи перше тренування — і тут з’явиться історія та графік обсягу.'))); return; }
    const m = byId();
    const shown = showAll ? j : j.slice(0, 12);
    listEl.replaceChildren(...[
      h('h3.jr-list-h', `Історія тренувань · ${j.length}`),
      ...shown.map((x) => {
        const d = new Date((x.date || todayKey()) + 'T12:00:00');
        return h('article.jr-entry',
          h('div.jr-date', h('b', d.getDate()), h('span', fmtDay(x.date).split(' ')[1] || '')),
          h('div.jr-body',
            h('div.jr-title', h('b', x.title || 'Тренування'), h('span.badge', icon('timer', { size: 12 }), ' ', fmtMinutes(x.minutes)), x.rpe ? h('span.badge.jr-rpe-pill.rpe-' + rpeClass(x.rpe), `RPE ${x.rpe}`) : null),
            x.notes ? h('p.jr-notes', x.notes) : null,
            (x.techniques || []).length ? h('div.jr-techs', x.techniques.map((id) => m.get(id) ? h('a.chip', { href: `#/technique/${id}` }, techName(m.get(id))) : null)) : null),
          h('button.btn.small.ghost.icon', { type: 'button', 'aria-label': `Видалити запис від ${fmtDay(x.date)}`, title: 'Видалити', onclick: async () => {
            const ok = await confirmDialog({ title: 'Видалити запис?', text: `«${x.title || 'Тренування'}» від ${fmtDay(x.date, true)} буде видалено. XP не повертається.`, confirm: 'Видалити', danger: true });
            if (!ok) return;
            store.update('journal', (a) => (a || []).filter((e) => e.id !== x.id));
            paintAll();
          } }, icon('x', { size: 16 })));
      }),
      j.length > 12 ? h('button.btn.small', { type: 'button', onclick: () => { showAll = !showAll; paintList(); } }, showAll ? 'Згорнути' : `Показати всі (${j.length})`) : null,
    ].filter(Boolean));
  }

  function paintAll() { paintStats(); paintChart(); paintForm(); paintList(); }
  paintAll();

  return {
    el,
    prefill(data = {}) {
      F.date = todayKey();
      if (data.title != null) F.title = data.title;
      if (data.minutes) F.minutes = clamp(Math.round(data.minutes), 1, 600);
      if (data.notes != null) F.notes = data.notes;
      if (data.techniques) F.techs = [...new Set(data.techniques)];
      paintForm();
      requestAnimationFrame(() => formEl.scrollIntoView?.({ behavior: 'smooth', block: 'center' }));
    },
    destroy() { document.removeEventListener('click', docClick); },
  };
}
