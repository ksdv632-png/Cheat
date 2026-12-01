// Клавіатурні скорочення програвача + панель-підказка. Літери читаються за e.code, тож працюють і в українській розкладці.
import { h, icon } from '../core/dom.js';

export const SHORTCUTS = [
  ['Space', 'Відтворення / пауза'],
  ['← →', 'Попередній / наступний крок'],
  ['1 – 7', 'Ракурси: 3D, збоку, спереду, ззаду, зліва, справа, зверху'],
  ['P', 'Вид першої особи: ти → суперник → вихід'],
  ['M', 'Дзеркало (для лівшів)'],
  ['G', 'Привид: наступний → попередній → вимк.'],
  ['X', 'Рентген-скелет'],
  ['T', 'Траєкторії рук'],
  ['R', 'Авто-обертання'],
  ['L', 'Повтор (loop)'],
  ['[  ]', 'Повільніше / швидше'],
  ['V', 'Озвучення кроків'],
  ['S', 'Знімок кадру (PNG)'],
  ['F', 'Повний екран'],
  ['?', 'Ця підказка'],
];

const VIEW_BY_DIGIT = ['iso', 'low', 'front', 'back', 'left', 'right', 'top'];

export function buildHelp(ctrl) {
  const close = h('button.btn.small.icon.ghost', { type: 'button', 'aria-label': 'Закрити підказку', onclick: () => api.hide() }, icon('x', { size: 18 }));
  const el = h('div.tp-help', { role: 'dialog', 'aria-label': 'Гарячі клавіші', hidden: true },
    h('div.tp-help-card',
      h('div.tp-help-head', h('h3', 'Гарячі клавіші'), close),
      h('dl.tp-help-list', SHORTCUTS.map(([k, d]) => h('div', h('dt', k.split(' ').filter(Boolean).map((x) => (/^[–]$/.test(x) ? x : h('span.kbd', x)))), h('dd', d)))),
      h('p.muted.tp-help-note', 'Літерні клавіші працюють в будь-якій розкладці.'),
    ),
  );
  el.addEventListener('click', (e) => { if (e.target === el) api.hide(); });
  const api = {
    el,
    get open() { return !el.hidden; },
    show() { el.hidden = false; close.focus(); },
    hide() { el.hidden = true; },
    toggle() { el.hidden ? api.show() : api.hide(); },
  };
  return api;
}

export function attachShortcuts(ctrl, help) {
  const onKey = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, tag = t?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return;
    if ((e.key === ' ' || e.key === 'Enter') && (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY')) return;
    const code = e.code || '';
    let used = true;
    if (e.key === ' ' || code === 'Space') ctrl.togglePlay();
    else if (e.key === 'ArrowRight') ctrl.next();
    else if (e.key === 'ArrowLeft') ctrl.prev();
    else if (e.key === 'Escape') { if (help.open) help.hide(); else if (!ctrl.exitFullscreen()) used = false; }
    else if (e.key === '?' || (code === 'Slash' && e.shiftKey)) help.toggle();
    else if (/^(Digit|Numpad)[1-7]$/.test(code)) ctrl.setView(VIEW_BY_DIGIT[Number(code.slice(-1)) - 1]);
    else if (code === 'BracketLeft') ctrl.cycleSpeed(-1);
    else if (code === 'BracketRight') ctrl.cycleSpeed(1);
    else if (code === 'KeyM') ctrl.toggleMirror();
    else if (code === 'KeyG') ctrl.cycleGhost();
    else if (code === 'KeyX') ctrl.toggleXray();
    else if (code === 'KeyF') ctrl.toggleFullscreen();
    else if (code === 'KeyL') ctrl.toggleLoop();
    else if (code === 'KeyV') ctrl.toggleVoice();
    else if (code === 'KeyS') ctrl.snapshot();
    else if (code === 'KeyT') ctrl.toggleTrails();
    else if (code === 'KeyR') ctrl.toggleAutoRotate();
    else if (code === 'KeyP') ctrl.cyclePov();
    else used = false;
    if (used) e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
