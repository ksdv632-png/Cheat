import { h, icon } from '../core/dom.js';
import { isSoundOn, toggleSound, beep } from '../core/sound.js';

/** Кнопка «звук вкл/викл» (зберігає store.settings.sound). */
export function soundToggle() {
  const b = h('button.btn.icon.ghost.gm-sound', { type: 'button' });
  const paint = () => {
    const on = isSoundOn();
    b.replaceChildren(icon(on ? 'volume' : 'volumeOff'));
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Звук увімкнено' : 'Звук вимкнено');
    b.title = on ? 'Звук увімкнено' : 'Звук вимкнено';
  };
  b.addEventListener('click', () => { toggleSound(); paint(); if (isSoundOn()) beep(660, 90); });
  paint();
  return b;
}
