// Легке конфеті на DOM (без canvas). Повага до prefers-reduced-motion.
import { h, loadCSS } from '../core/dom.js';

export function confetti({ count = 56 } = {}) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  loadCSS('css/pages/ui-game.css');
  const colors = ['#ff7a3d', '#ffd23f', '#3ee6a8', '#4f8cff', '#b86bff', '#ff5d73'];
  const host = h('div.gm-confetti', { 'aria-hidden': 'true' });
  for (let i = 0; i < count; i++) {
    host.append(h('i', { style: {
      left: Math.random() * 100 + '%', background: colors[i % colors.length],
      '--dx': (Math.random() * 2 - 1) * 160 + 'px', '--rot': (Math.random() * 900 - 450) + 'deg',
      '--dur': 1.6 + Math.random() * 1.4 + 's', '--delay': Math.random() * 0.35 + 's',
      width: 6 + Math.random() * 6 + 'px', height: 8 + Math.random() * 8 + 'px',
    } }));
  }
  document.body.append(host);
  setTimeout(() => host.remove(), 3600);
}
