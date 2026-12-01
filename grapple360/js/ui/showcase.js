// Жива 3D-вітрина для головної: один Stage (autoRotate) + Player у loop, техніки змінюються по черзі.
import { h, icon } from '../core/dom.js';
import { catById, posById } from '../data/index.js';

const REDUCED = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {HTMLElement} host   контейнер `.viewport`
 * @param {object[]} techs     техніки для показу
 * @param {HTMLElement} caption елемент підпису (оновлюється)
 * @returns {Promise<{destroy:Function, next:Function, prev:Function}>}  кидає помилку, якщо немає WebGL
 */
export async function createShowcase(host, techs, { caption, onChange } = {}) {
  const { Stage, Player } = await import('../engine/index.js');
  const list = techs.filter((t) => t?.steps?.length);
  if (!list.length) throw new Error('no techniques');
  const stage = new Stage(host, { autoRotate: !REDUCED(), autoRotateSpeed: 1.5 });
  let player;
  try {
    player = new Player(stage, { ghost: false, labels: false, follow: true });
  } catch (e) { stage.dispose(); throw e; }
  player.setLoop(true);

  let idx = Math.floor(Math.random() * list.length);
  let timer = 0, destroyed = false, paused = false, switching = 0;
  const canvas = stage.canvas;
  canvas.style.transition = 'opacity 0.28s ease';

  const dwell = () => Math.min(15000, Math.max(8000, (player.duration || 6) * 1000 + 2500));
  const schedule = (ms) => {
    clearTimeout(timer);
    if (list.length < 2 || paused || destroyed) return;
    timer = setTimeout(() => go(idx + 1), ms ?? dwell());
  };

  function paintCaption(t) {
    if (!caption) return;
    const cat = catById(t.category);
    caption.replaceChildren(
      h('span.hm-cap-cat', { style: `--c:${cat?.color || 'var(--accent)'}` }, h('i.dot'), cat?.uk || ''),
      h('strong.hm-cap-title', t.name?.uk || t.id),
      h('span.hm-cap-en', t.name?.en || ''),
      h('span.hm-cap-route', `${posById(t.from)?.name.uk || t.from} → ${t.to === 'tap' ? 'Здача' : posById(t.to)?.name.uk || t.to}`),
      h('a.btn.small.primary.hm-cap-link', { href: `#/technique/${encodeURIComponent(t.id)}` }, 'Відкрити', icon('arrowRight', { size: 14 })),
    );
  }

  function load(t) {
    player.load(t, { step: 0 });
    player.setLoop(true);
    player.play();
    paintCaption(t);
    onChange?.(t, idx, list.length);
  }

  function go(i) {
    if (destroyed) return;
    idx = ((i % list.length) + list.length) % list.length;
    clearTimeout(timer);
    clearTimeout(switching);
    canvas.style.opacity = '0';
    switching = setTimeout(() => {
      if (destroyed) return;
      try { load(list[idx]); } catch (e) { console.warn('[showcase]', list[idx]?.id, e); }
      canvas.style.opacity = '1';
      schedule();
    }, 280);
  }

  // користувач крутить сцену — не перемикаємо техніку ще кілька секунд
  stage.onUserInteract(() => { if (!paused) schedule(12000); });

  load(list[idx]);
  schedule();

  return {
    count: list.length,
    next: () => go(idx + 1),
    prev: () => go(idx - 1),
    get paused() { return paused; },
    togglePause() {
      paused = !paused;
      if (paused) { clearTimeout(timer); player.pause(); stage.controls.autoRotate = false; }
      else { player.play(); stage.controls.autoRotate = !REDUCED(); schedule(); }
      return paused;
    },
    get stage() { return stage; },
    destroy() {
      destroyed = true;
      clearTimeout(timer); clearTimeout(switching);
      try { player.dispose(); } catch { /* ignore */ }
      try { stage.dispose(); } catch { /* ignore */ }
    },
  };
}
