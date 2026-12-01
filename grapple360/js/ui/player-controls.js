// Панель керування програвачем (транспорт, швидкість, камери, перемикачі, інструменти) + оверлей поверх в'юпорта.
import { h, icon } from '../core/dom.js';
import { SPEEDS, VIEW_PRESETS, POV_VIEWS, TRAIL_MODES } from './player-controller.js';
import { buildScrubber } from './player-scrubber.js';
import { voiceSupported } from '../core/voice.js';

// Додаткові іконки (у стилі core/dom.js icon())
const X = {
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7 14h10"/>',
  trail: '<path d="M3 19c4-10 8 3 11-6s5-6 7-8"/><circle cx="21" cy="5" r="1.7" fill="currentColor"/>',
  arrow: '<line x1="5" y1="19" x2="19" y2="5"/><polyline points="9 5 19 5 19 15"/>',
  light: '<circle cx="12" cy="12" r="3" fill="currentColor"/><circle cx="12" cy="12" r="8"/>',
  tag: '<path d="M4 4h10l6 8-6 8H4V4z"/>',
  follow: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>',
  cube: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
};
function xi(name, size = 18) {
  if (!X[name]) return icon(name, { size });
  const s = document.createElement('span');
  s.className = 'g-icon'; s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${X[name]}</svg>`;
  return s;
}

export function buildControls(ctrl, { help }) {
  const s0 = ctrl.state;
  const syncers = [];
  const offs = [];
  const mouseBlur = (e) => { if (e.detail > 0 && e.currentTarget?.blur) e.currentTarget.blur(); };

  /** Кнопка-перемикач: on(s) → стан, label(s) → динамічний підпис. */
  function tbtn({ ic, label, title, onclick, on, dyn, kbd, cls = '' }) {
    const lab = h('span.tp-tl', label);
    const b = h('button.tp-tbtn' + (cls ? '.' + cls.split(' ').join('.') : ''), { type: 'button', title: title || label, 'aria-label': title || label,
      onclick: (e) => { mouseBlur(e); onclick(e); } }, xi(ic), lab, kbd ? h('span.tp-kbd', kbd) : null);
    if (on) { b.setAttribute('aria-pressed', 'false'); }
    syncers.push((s) => {
      if (on) b.setAttribute('aria-pressed', String(!!on(s)));
      if (dyn) { const d = dyn(s); lab.textContent = d.label ?? label; if (d.title) { b.title = d.title; b.setAttribute('aria-label', d.title); } }
    });
    return b;
  }

  // ---------- транспорт ----------
  const playIcon = h('span.tp-play-ic', icon('play', { size: 22 }));
  const playBtn = h('button.tp-play', { type: 'button', 'aria-label': 'Відтворити (Пробіл)', title: 'Відтворити / пауза (Пробіл)', onclick: (e) => { mouseBlur(e); ctrl.togglePlay(); } }, playIcon);
  const prevBtn = h('button.tp-round', { type: 'button', 'aria-label': 'Попередній крок (←)', title: 'Попередній крок (←)', onclick: (e) => { mouseBlur(e); ctrl.prev(); } }, icon('skipBack', { size: 20 }));
  const nextBtn = h('button.tp-round', { type: 'button', 'aria-label': 'Наступний крок (→)', title: 'Наступний крок (→)', onclick: (e) => { mouseBlur(e); ctrl.next(); } }, icon('skipForward', { size: 20 }));
  const scrub = buildScrubber(ctrl);
  const transport = h('div.tp-transport', h('div.tp-tbtns', prevBtn, playBtn, nextBtn), h('div.tp-scrubwrap', scrub.el, scrub.timeLbl));
  syncers.push((s) => {
    const p = ctrl.playing;
    playIcon.replaceChildren(icon(p ? 'pause' : 'play', { size: 22 }));
    playBtn.setAttribute('aria-label', p ? 'Пауза (Пробіл)' : 'Відтворити (Пробіл)');
    playBtn.classList.toggle('is-playing', p);
    prevBtn.disabled = s.active <= 0 && s.time < 0.05;
    nextBtn.disabled = s.active >= ctrl.n - 1;
  });

  // ---------- швидкість / режим / повтор ----------
  const speedBtns = SPEEDS.map((v) => h('button', { type: 'button', 'aria-pressed': 'false', onclick: (e) => { mouseBlur(e); ctrl.setSpeed(v); } }, `${v}×`));
  syncers.push((s) => speedBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(SPEEDS[i] === s.speed))));
  const speedSeg = h('div.tp-seg', { role: 'group', 'aria-label': 'Швидкість відтворення' }, speedBtns);
  const modeBtns = [['auto', 'Безперервно'], ['step', 'Крок за кроком']].map(([v, l]) => h('button', { type: 'button', 'aria-pressed': 'false', title: v === 'step' ? 'Зупинка після кожного кроку' : 'Відтворення без зупинок', onclick: (e) => { mouseBlur(e); ctrl.setMode(v); } }, l));
  syncers.push((s) => modeBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(['auto', 'step'][i] === s.mode))));
  const modeSeg = h('div.tp-seg.wide', { role: 'group', 'aria-label': 'Режим відтворення' }, modeBtns);
  const loopBtn = tbtn({ ic: 'repeat', label: 'Повтор', title: 'Повтор (L)', onclick: () => ctrl.toggleLoop(), on: (s) => s.loop, cls: 'compact' });
  const quick = h('div.tp-quick', speedSeg, modeSeg, loopBtn);

  // ---------- акордеони ----------
  const desk = window.matchMedia ? matchMedia('(min-width: 900px)').matches : true;
  function acc(title, ic, ...kids) {
    const body = h('div.tp-acc-b', ...kids);
    const head = h('button.tp-acc-h', { type: 'button', 'aria-expanded': String(desk), onclick: () => {
      const open = head.getAttribute('aria-expanded') !== 'true';
      head.setAttribute('aria-expanded', String(open)); wrap.classList.toggle('open', open);
    } }, xi(ic, 18), h('span', title), h('span.tp-acc-chev', icon('chevronDown', { size: 16 })));
    const wrap = h('section.tp-acc' + (desk ? '.open' : ''), head, body);
    return wrap;
  }

  const viewBtns = VIEW_PRESETS.map((v) => {
    const b = h('button.tp-tbtn', { type: 'button', title: `${v.title} (${v.key})`, 'aria-pressed': 'false', 'aria-label': `Ракурс: ${v.title}`, onclick: (e) => { mouseBlur(e); ctrl.setView(v.id); } },
      h('span.tp-tl', v.label), h('span.tp-kbd', v.key));
    syncers.push((s) => b.setAttribute('aria-pressed', String(s.view === v.id)));
    return b;
  });
  const povBtns = POV_VIEWS.map((v) => {
    const b = h('button.tp-tbtn.pov', { type: 'button', title: v.title + ' (P)', 'aria-pressed': 'false', 'aria-label': v.title, onclick: (e) => { mouseBlur(e); ctrl.togglePov(v.id); } },
      xi('eye'), h('span.tp-tl', v.label));
    syncers.push((s) => b.setAttribute('aria-pressed', String(s.view === v.id)));
    return b;
  });
  const camAcc = acc('Камера', 'orbit',
    h('div.tp-grp', h('div.tp-grp-l', 'Ракурс'), h('div.tp-grid.views', viewBtns)),
    h('div.tp-grp', h('div.tp-grp-l', 'Від першої особи'), h('div.tp-grid.pov', povBtns)),
    h('div.tp-grp', h('div.tp-grp-l', 'Рух камери'), h('div.tp-grid.two',
      tbtn({ ic: 'rotate', label: 'Авто-обертання', title: 'Авто-обертання камери (R)', onclick: () => ctrl.toggleAutoRotate(), on: (s) => s.autoRotate }),
      tbtn({ ic: 'follow', label: 'Слідувати за дією', title: 'Камера слідує за бійцями', onclick: () => ctrl.toggleFollow(), on: (s) => s.follow }),
    )),
  );

  const trailBtns = Object.entries(TRAIL_MODES).map(([k, v]) => h('button', { type: 'button', 'aria-pressed': 'false', onclick: (e) => { mouseBlur(e); ctrl.setTrails(k); } }, v.label));
  syncers.push((s) => trailBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(TRAIL_MODES)[i] === s.trails))));
  const viewAcc = acc('Показ', 'eye',
    h('div.tp-grp', h('div.tp-grp-l', 'Сцена'), h('div.tp-grid',
      tbtn({ ic: 'mirror', label: 'Дзеркало', title: 'Дзеркало для лівшів (M)', onclick: () => ctrl.toggleMirror(), on: (s) => s.mirror }),
      tbtn({ ic: 'ghost', label: 'Привид', title: 'Привид сусіднього кроку (G)', onclick: () => ctrl.cycleGhost(), on: (s) => !!s.ghost,
        dyn: (s) => ({ label: s.ghost === 'next' ? 'Привид: далі' : s.ghost === 'prev' ? 'Привид: назад' : 'Привид' }) }),
      tbtn({ ic: 'scan', label: 'Рентген', title: 'Рентген-скелет (X)', onclick: () => ctrl.toggleXray(), on: (s) => s.xray }),
      tbtn({ ic: 'tag', label: 'Підписи', title: 'Підписи «Ти» / «Суперник»', onclick: () => ctrl.toggleLabels(), on: (s) => s.labels }),
      tbtn({ ic: 'arrow', label: 'Стрілки', title: 'Стрілки зусиль', onclick: () => ctrl.toggleArrows(), on: (s) => s.arrows }),
      tbtn({ ic: 'light', label: 'Підсвітки', title: 'Підсвітка захоплень і цілей', onclick: () => ctrl.toggleHighlights(), on: (s) => s.highlights }),
    )),
    h('div.tp-grp', h('div.tp-grp-l', 'Траєкторії (ти)'), h('div.tp-seg.wide', { role: 'group', 'aria-label': 'Траєкторії' }, trailBtns)),
  );

  const vOK = voiceSupported();
  const toolsAcc = acc('Інструменти', 'cog',
    h('div.tp-grp', h('div.tp-grid',
      tbtn({ ic: vOK ? 'volume' : 'volumeOff', label: 'Озвучувати', title: vOK ? 'Озвучувати кроки (V)' : 'Браузер не підтримує озвучення', onclick: () => ctrl.toggleVoice(), on: (s) => s.voice }),
      tbtn({ ic: 'brain', label: 'Пам’ять', title: 'Тренування пам’яті: текст прихований', onclick: () => ctrl.toggleMemory(), on: () => ctrl.mem.on }),
      tbtn({ ic: 'camera', label: 'Знімок', title: 'Зберегти кадр як PNG (S)', onclick: () => ctrl.snapshot() }),
      tbtn({ ic: 'share', label: 'Поділитися', title: 'Скопіювати посилання на цей крок і ракурс', onclick: () => ctrl.share() }),
      tbtn({ ic: 'fullscreen', label: 'На весь екран', title: 'Повний екран (F)', onclick: () => ctrl.toggleFullscreen(), on: (s) => s.fullscreen }),
      tbtn({ ic: 'keyboard', label: 'Клавіші', title: 'Гарячі клавіші (?)', onclick: () => help.toggle() }),
    )),
  );

  const dock = h('div.tp-dock', transport, quick);
  const accs = h('div.tp-accs', camAcc, viewAcc, toolsAcc);
  /** Розгорнути/згорнути всі акордеони (на повному екрані вони згорнуті). */
  const setAccsOpen = (open) => accs.querySelectorAll('.tp-acc').forEach((a) => {
    a.classList.toggle('open', open); a.querySelector('.tp-acc-h')?.setAttribute('aria-expanded', String(open));
  });

  const sync = (s) => syncers.forEach((f) => f(s));
  offs.push(ctrl.on(sync));
  sync(s0);
  return { dock, accs, setAccsOpen, desk, sync, destroy: () => { offs.forEach((f) => f()); scrub.destroy(); } };
}

/** Оверлей поверх в'юпорта: назва кроку, лічильник, підказка, режим POV, кнопка «на весь екран». */
export function buildOverlay(ctrl) {
  const { tech } = ctrl;
  const n = ctrl.n;
  const ttl = h('div.tp-ov-title');
  const cnt = h('div.tp-ov-count');
  const cap = h('div.tp-ov-cap');
  const hint = h('div.tp-ov-hint', icon('rotate', { size: 18 }), h('span', 'Тягни, щоб крутити на 360°'), h('small', 'колесо — зум'));
  const povLbl = h('span');
  const pov = h('div.tp-ov-pov', icon('eye', { size: 16 }), povLbl, h('button', { type: 'button', 'aria-label': 'Вийти з виду від першої особи', title: 'Вийти з виду від першої особи', onclick: () => ctrl.setView(ctrl.lastView || 'iso') }, icon('x', { size: 14 })));
  const fs = h('button.tp-ov-btn', { type: 'button', 'aria-label': 'На весь екран (F)', title: 'На весь екран (F)', onclick: (e) => { e.currentTarget.blur(); ctrl.toggleFullscreen(); } }, xi('fullscreen', 20));
  const el = h('div.tp-ov',
    h('div.tp-ov-top', ttl, cnt),
    pov,
    h('div.tp-ov-bot', hint, h('div.tp-ov-right', fs)),
    cap,
  );
  let lastTitle = '';
  const paint = (s) => {
    const st = tech.steps[s.active];
    const masked = ctrl.mem.on && !ctrl.mem.revealed.has(s.active);
    const t = masked ? `Крок ${s.active + 1}` : st?.title || '';
    if (t !== lastTitle) { lastTitle = t; ttl.textContent = t; cap.replaceChildren(h('b', t), masked ? null : h('span', st?.text || '')); ttl.classList.remove('pop'); void ttl.offsetWidth; ttl.classList.add('pop'); }
    cnt.replaceChildren(h('b', String(s.active + 1)), ` / ${n}`);
    hint.classList.toggle('gone', !s.hintVisible || s.view.startsWith('pov'));
    const isPov = s.view === 'povA' || s.view === 'povB';
    pov.classList.toggle('show', isPov);
    povLbl.textContent = s.view === 'povA' ? 'Очима тебе (синій)' : 'Очима суперника (червоний)';
    fs.classList.toggle('on', s.fullscreen);
  };
  const off = ctrl.on(paint);
  paint(ctrl.state);
  return { el, destroy: off };
}
