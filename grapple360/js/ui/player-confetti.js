// Конфеті для святкових моментів (завершення перегляду, тренування пам'яті). Поважає prefers-reduced-motion.
const COLORS = ['#ff7a3d', '#ffd23f', '#3ee6a8', '#4f8cff', '#ff5d73', '#c4a4ff'];

/** Запускає конфеті у контейнері; повертає функцію скасування. */
export function launchConfetti(host, { count = 110, ms = 2600 } = {}) {
  if (!host || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return () => {};
  const canvas = document.createElement('canvas');
  canvas.className = 'tp-confetti';
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = host.clientWidth || 600, H = host.clientHeight || 400;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  const parts = Array.from({ length: count }, () => ({
    x: W * (0.2 + Math.random() * 0.6), y: H * 0.35,
    vx: (Math.random() - 0.5) * 9, vy: -4 - Math.random() * 7,
    s: 5 + Math.random() * 6, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4,
    c: COLORS[(Math.random() * COLORS.length) | 0], round: Math.random() < 0.3,
  }));
  let raf = 0, dead = false;
  const t0 = performance.now();
  const stop = () => { if (dead) return; dead = true; cancelAnimationFrame(raf); canvas.remove(); };
  const frame = (now) => {
    if (dead) return;
    const k = (now - t0) / ms;
    if (k >= 1) return stop();
    g.clearRect(0, 0, W, H);
    g.globalAlpha = Math.min(1, (1 - k) * 2.2);
    for (const p of parts) {
      p.vy += 0.24; p.vx *= 0.992; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c;
      if (p.round) { g.beginPath(); g.arc(0, 0, p.s / 2, 0, 6.28); g.fill(); } else g.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.66);
      g.restore();
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return stop;
}
