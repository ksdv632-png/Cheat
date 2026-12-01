// Звуки без файлів: синтез через WebAudio. AudioContext створюється лише після жесту користувача.
import { store } from './store.js';

const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
let ctx = null, master = null, gesture = false;

/** Звук увімкнено (за замовчуванням — так). */
export const isSoundOn = () => store.setting('sound') !== false;

export function setSound(on) {
  store.setSetting('sound', !!on);
  if (on) ensure();
}
export function toggleSound() { setSound(!isSoundOn()); return isSoundOn(); }

// Жест користувача: до нього AudioContext не чіпаємо (щоб не було попереджень і блокувань).
if (typeof window !== 'undefined') {
  const mark = () => { gesture = true; if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); };
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, mark, { capture: true, passive: true });
}

function ensure() {
  if (!AC) return null;
  if (!gesture && !navigator.userActivation?.hasBeenActive) return null;
  try {
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.85;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp); comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch { return null; }
}

/** Розбудити звук (викликай у обробнику кліку «Старт»). */
export function unlockAudio() { return !!ensure(); }

function tone({ freq = 440, ms = 150, type = 'sine', vol = 0.25, at = 0, attack = 0.006, slideTo = null }) {
  if (!isSoundOn()) return;
  const c = ensure(); if (!c) return;
  try {
    const t0 = c.currentTime + at, t1 = t0 + ms / 1000;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t1);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t1);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t1 + 0.05);
  } catch { /* звук — не критично */ }
}

/** Короткий сигнал. */
export function beep(freq = 880, ms = 140, opts = {}) { tone({ freq, ms, type: opts.type || 'square', vol: opts.vol ?? 0.12, at: opts.at || 0 }); }

/** Тихий «клік» для зворотного відліку. */
export function tick() { tone({ freq: 1500, ms: 38, type: 'triangle', vol: 0.12 }); }

/** Двійний сигнал-попередження. */
export function warnBeep() { beep(988, 110); beep(988, 110, { at: 0.17 }); }

/** Удар гонга/дзвону. n — кількість ударів поспіль. */
export function bell(n = 1) {
  if (!isSoundOn()) return;
  const c = ensure(); if (!c) return;
  const partials = [
    { r: 1, g: 0.55, d: 2.6 }, { r: 2.01, g: 0.32, d: 2.0 }, { r: 2.76, g: 0.28, d: 1.6 },
    { r: 4.07, g: 0.16, d: 1.1 }, { r: 5.43, g: 0.1, d: 0.8 }, { r: 8.93, g: 0.05, d: 0.45 },
  ];
  const base = 262;
  for (let k = 0; k < n; k++) {
    const at = k * 0.42;
    for (const p of partials) tone({ freq: base * p.r, ms: p.d * 1000, type: 'sine', vol: 0.2 * p.g, at, attack: 0.003 });
    // «удар» — короткий шумовий імпульс
    try {
      const t0 = c.currentTime + at, len = Math.floor(c.sampleRate * 0.05);
      const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 1800;
      g.gain.value = 0.18;
      src.buffer = buf; src.connect(f); f.connect(g); g.connect(master); src.start(t0);
    } catch { /* ignore */ }
  }
  buzz([60]);
}

/** Мажорне арпеджіо — успіх. */
export function success() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ freq: f, ms: 220, type: 'triangle', vol: 0.16, at: i * 0.085 }));
}

/** Низький спадний тон — помилка. */
export function fail() {
  tone({ freq: 240, ms: 260, type: 'sawtooth', vol: 0.1, slideTo: 120 });
}

/** Легка вібрація на телефонах. */
export function buzz(pattern = [40]) {
  try { if (isSoundOn() && navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(pattern); } catch { /* ignore */ }
}
