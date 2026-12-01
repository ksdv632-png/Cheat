// Модальні вікна на нативному <dialog>: фокус-пастка, Esc і клік по фону закривають.
import { h, icon, loadCSS } from '../core/dom.js';

export function openDialog({ title = '', content = null, actions = [], cls = '', onClose } = {}) {
  loadCSS('css/pages/ui-game.css');
  const dlg = document.createElement('dialog');
  dlg.className = ('gm-dialog ' + cls).trim();
  const close = h('button.btn.icon.ghost.small', { type: 'button', 'aria-label': 'Закрити', onclick: () => dlg.close() }, icon('x', { size: 18 }));
  dlg.append(h('div.gm-dialog-in',
    h('div.gm-dialog-head', h('h3', title), close),
    h('div.gm-dialog-body', content),
    actions.length ? h('div.gm-dialog-foot', actions) : null));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); });
  document.body.append(dlg);
  try { dlg.showModal(); } catch { dlg.setAttribute('open', ''); }
  return dlg;
}

/** Підтвердження. Повертає Promise<boolean>. */
export function confirmDialog({ title = 'Підтвердити?', text = '', confirm = 'Так', cancel = 'Скасувати', danger = false } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    const no = h('button.btn', { type: 'button', onclick: () => dlg.close() }, cancel);
    const yes = h('button.btn' + (danger ? '.danger' : '.primary'), { type: 'button', onclick: () => { ok = true; dlg.close(); } }, confirm);
    const dlg = openDialog({ title, content: h('p', text), actions: [no, yes], cls: 'small', onClose: () => resolve(ok) });
    no.focus();
  });
}
