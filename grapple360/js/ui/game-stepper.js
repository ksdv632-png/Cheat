// Лічильник «− значення +» з доступними кнопками.
import { h, clamp, loadCSS } from '../core/dom.js';

/**
 * stepper({ value, min, max, step | (v,dir)=>n, label, format, onChange, cls })
 * el.value — поточне значення, el.setValue(n) — програмно (без onChange), el.setDisabled(bool).
 */
export function stepper({ value = 0, min = 0, max = 99, step = 1, label = '', format = String, onChange, cls = '' } = {}) {
  loadCSS('css/pages/ui-game.css');
  let v = clamp(value, min, max), locked = false;
  const delta = (dir) => (typeof step === 'function' ? step(v, dir) : step);
  const out = h('output.gm-stp-val', { 'aria-live': 'polite' }, format(v));
  const dec = h('button.gm-stp-btn', { type: 'button', 'aria-label': `${label || 'Значення'}: менше`, onclick: () => set(v - delta(-1)) }, '−');
  const inc = h('button.gm-stp-btn', { type: 'button', 'aria-label': `${label || 'Значення'}: більше`, onclick: () => set(v + delta(1)) }, '+');
  const el = h('div.gm-stepper' + (cls ? '.' + cls.split(/\s+/).join('.') : ''), { role: 'group', 'aria-label': label || null }, dec, out, inc);
  function sync() { dec.disabled = locked || v <= min; inc.disabled = locked || v >= max; out.textContent = format(v); }
  function set(n, silent = false) {
    n = clamp(n, min, max);
    if (n !== v) { v = n; sync(); if (!silent) onChange?.(v); } else sync();
  }
  Object.defineProperty(el, 'value', { get: () => v });
  el.setValue = (n) => set(n, true);
  el.setDisabled = (b) => { locked = !!b; sync(); };
  sync();
  return el;
}
