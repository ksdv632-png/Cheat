// Скраббер часу з мітками кроків: клік по мітці — перехід до кроку, клік/перетягування по доріжці — перемотка.
import { h, fmtTime } from '../core/dom.js';

export function buildScrubber(ctrl) {
  const { player, tech } = ctrl;
  const fill = h('div.tp-scrub-fill');
  const thumb = h('div.tp-scrub-thumb');
  const rail = h('div.tp-scrub-rail', { role: 'slider', tabindex: '0', 'aria-label': 'Перемотка техніки', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, fill, thumb);
  const marks = [];
  const timeLbl = h('span.tp-time', '00:00 / 00:00');

  const dur = () => Math.max(player.duration, 0.01);
  const placeMarks = () => {
    marks.forEach((m) => m.remove()); marks.length = 0;
    player.timeline.forEach((seg, i) => {
      const m = h('button.tp-mark', {
        type: 'button', 'aria-label': `Крок ${i + 1}: ${tech.steps[i].title}`, title: `${i + 1}. ${tech.steps[i].title}`,
        dataset: { i },
        style: { left: `${(seg.arrive / dur()) * 100}%` },
        onclick: (e) => { e.stopPropagation(); if (e.detail === 0) ctrl.goToStep(i); },
      }, String(i + 1));
      rail.append(m); marks.push(m);
    });
  };
  placeMarks();
  ctrl.player.on('load', placeMarks);

  const timeAt = (clientX) => {
    const r = rail.getBoundingClientRect();
    return Math.min(Math.max((clientX - r.left) / Math.max(r.width, 1), 0), 1) * dur();
  };

  let drag = null;
  rail.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button > 0) return;
    const mark = e.target.closest?.('.tp-mark');
    drag = { x: e.clientX, moved: false, mark: mark ? Number(mark.dataset.i) : null };
    rail.setPointerCapture?.(e.pointerId);
    rail.classList.add('dragging');
    e.preventDefault();
  });
  rail.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) < 4) return;
    if (!drag.moved) { drag.moved = true; ctrl.scrubStart(); }
    ctrl.scrubTo(timeAt(e.clientX));
  });
  const finish = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    rail.classList.remove('dragging');
    try { rail.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    if (d.moved) { ctrl.scrubEnd(); return; }
    if (d.mark != null) { ctrl.goToStep(d.mark); return; }
    ctrl.scrubStart(); ctrl.scrubTo(timeAt(e.clientX)); ctrl.scrubEnd();
  };
  rail.addEventListener('pointerup', finish);
  rail.addEventListener('pointercancel', (e) => { if (drag?.moved) ctrl.scrubEnd(); drag = null; rail.classList.remove('dragging'); });
  rail.addEventListener('keydown', (e) => {
    if (e.key === 'Home') { e.preventDefault(); ctrl.goToStep(0); }
    if (e.key === 'End') { e.preventDefault(); ctrl.goToStep(ctrl.n - 1); }
  });

  const paint = (s) => {
    const k = Math.min(Math.max(s.time / dur(), 0), 1);
    fill.style.width = `${k * 100}%`;
    thumb.style.left = `${k * 100}%`;
    rail.setAttribute('aria-valuenow', String(Math.round(k * 100)));
    rail.setAttribute('aria-valuetext', `Крок ${s.active + 1} з ${ctrl.n}`);
    timeLbl.textContent = `${fmtTime(s.time)} / ${fmtTime(dur())}`;
    marks.forEach((m, i) => { m.classList.toggle('past', player.timeline[i].arrive <= s.time + 1e-3); m.classList.toggle('active', i === s.active); });
  };
  const off = ctrl.onTime(paint);
  paint(ctrl.state);

  const el = h('div.tp-scrub', rail);
  return { el, timeLbl, sync: paint, destroy: off };
}
