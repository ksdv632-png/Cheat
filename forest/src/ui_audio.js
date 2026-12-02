/* ==========================================================================
   «99 ночей у лісі» — ui_audio.js
   NF.audio : повністю процедурний WebAudio (музика, ембієнт, sfx)
   NF.ui    : DOM-інтерфейс у стилі темного готичного фентезі (українською)
   ========================================================================== */
(function () {
'use strict';
const NF = window.NF = window.NF || {};
if (!NF.on) { NF.on = function () {}; NF.emit = function () {}; }
if (!NF.cfg) NF.cfg = { quality: 'medium' };

/* ---------- спільні налаштування (localStorage 'nf_set') ---------- */
const SETKEY = 'nf_set';
function readSet() { try { return JSON.parse(localStorage.getItem(SETKEY) || '{}') || {}; } catch (e) { return {}; } }
function writeSet(patch) {
  try { const s = readSet(); Object.assign(s, patch); localStorage.setItem(SETKEY, JSON.stringify(s)); } catch (e) {}
}
NF._readSet = readSet; NF._writeSet = writeSet;

/* ==========================================================================
   AUDIO
   ========================================================================== */
const A = NF.audio = NF.audio || {};
let ctx = null, ready = false;
let masterIn, comp, masterOut, musicBus, sfxBus, ambBus, revIn, revOut, revConv;
let noiseBuf, brownBuf;
let musicVol = 0.6, sfxVol = 0.8;
{ const s = readSet(); if (typeof s.music === 'number') musicVol = s.music; if (typeof s.sfx === 'number') sfxVol = s.sfx; }

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

/* ---------- побудова графа ---------- */
function makeNoise(sec, brown) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; } else d[i] = w;
  }
  return b;
}
function makeImpulse(sec, decay) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (t < 0.01 ? t / 0.01 : 1);
    }
  }
  return b;
}

function build() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  masterIn = ctx.createGain();
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -20; comp.knee.value = 24; comp.ratio.value = 5;
  comp.attack.value = 0.006; comp.release.value = 0.3;
  masterOut = ctx.createGain(); masterOut.gain.value = 0.7;
  masterIn.connect(comp); comp.connect(masterOut); masterOut.connect(ctx.destination);
  musicBus = ctx.createGain(); sfxBus = ctx.createGain(); ambBus = ctx.createGain();
  musicBus.connect(masterIn); sfxBus.connect(masterIn); ambBus.connect(masterIn);
  revIn = ctx.createGain(); revOut = ctx.createGain(); revOut.gain.value = 0.55;
  revConv = ctx.createConvolver(); revConv.buffer = makeImpulse(2.6, 3.2);
  const revLP = ctx.createBiquadFilter(); revLP.type = 'lowpass'; revLP.frequency.value = 3800;
  revIn.connect(revConv); revConv.connect(revLP); revLP.connect(revOut); revOut.connect(masterIn);
  noiseBuf = makeNoise(3, false); brownBuf = makeNoise(4, true);
  musicBus.gain.value = musicVol * 0.8; sfxBus.gain.value = sfxVol; ambBus.gain.value = sfxVol;
  return true;
}

/* ---------- базові будівельні блоки ---------- */
function envG(t0, att, dur, peak) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(Math.max(peak, 0.0002), t0 + Math.max(att, 0.004));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  return g;
}
// output: {o: dry node, r: reverb send node}
function sendTo(node, out, rv) {
  node.connect(out.o);
  if (rv) { const k = ctx.createGain(); k.gain.value = rv; node.connect(k); k.connect(out.r); }
}
function osc(out, t0, dur, p) {
  p = p || {};
  const o = ctx.createOscillator();
  o.type = p.type || 'sine';
  o.frequency.setValueAtTime(p.f, t0);
  if (p.f2) o.frequency.exponentialRampToValueAtTime(Math.max(p.f2, 1), t0 + (p.fd || dur));
  if (p.detune) o.detune.value = p.detune;
  let node = o;
  if (p.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = p.lp; f.Q.value = p.q || 0.5; node.connect(f); node = f; }
  if (p.bp) { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = p.bp; f.Q.value = p.q || 1.5; node.connect(f); node = f; }
  const g = envG(t0, p.att || 0.006, dur, p.vol || 0.2);
  node.connect(g);
  sendTo(g, out, p.rv);
  if (p.vib) {
    const l = ctx.createOscillator(), lg = ctx.createGain();
    l.frequency.value = p.vib[0]; lg.gain.value = p.vib[1];
    l.connect(lg); lg.connect(o.frequency); l.start(t0); l.stop(t0 + dur + 0.1);
  }
  o.start(t0); o.stop(t0 + dur + 0.08);
  return o;
}
function noise(out, t0, dur, p) {
  p = p || {};
  const s = ctx.createBufferSource(); s.buffer = p.brown ? brownBuf : noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = p.type || 'bandpass';
  f.frequency.setValueAtTime(p.f0 || 1000, t0);
  if (p.f1) f.frequency.exponentialRampToValueAtTime(Math.max(p.f1, 20), t0 + dur);
  f.Q.value = p.q || 0.8;
  s.connect(f);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(Math.max(p.vol || 0.2, 0.0002), t0 + (p.att || 0.006));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  f.connect(g);
  sendTo(g, out, p.rv);
  s.start(t0, Math.random() * 2); s.stop(t0 + dur + 0.05);
}
function bell(out, t0, f, dur, vol, rv) {
  // мідний дзвін: неповні гармоніки
  const parts = [[1, 1], [2.0, 0.55], [2.76, 0.45], [4.07, 0.22], [5.4, 0.14]];
  parts.forEach((p, i) => osc(out, t0, dur / (1 + i * 0.45), { f: f * p[0], vol: vol * p[1], att: 0.006, rv: rv == null ? 0.5 : rv }));
}
function pluck(out, t0, f, dur, vol, rv) {
  osc(out, t0, dur, { f: f, vol: vol, att: 0.012, rv: rv == null ? 0.6 : rv });
  osc(out, t0, dur * 0.6, { f: f * 2.005, vol: vol * 0.28, att: 0.008, rv: rv == null ? 0.6 : rv });
  osc(out, t0, dur * 0.3, { f: f * 3.01, vol: vol * 0.1, type: 'triangle', att: 0.006, rv: rv == null ? 0.6 : rv });
}

/* ---------- ВИХІД sfx із просторовістю ---------- */
function camSpace(pos) {
  try {
    const cam = NF.core && NF.core.camera;
    if (cam && cam.matrixWorldInverse && pos) {
      const e = cam.matrixWorldInverse.elements;
      const x = e[0] * pos.x + e[4] * pos.y + e[8] * pos.z + e[12];
      const z = e[2] * pos.x + e[6] * pos.y + e[10] * pos.z + e[14];
      return { x: x, z: z };
    }
  } catch (e) {}
  return null;
}
function makeOut(ev, base) {
  const dry = ctx.createGain(), r = ctx.createGain();
  let vol = (ev && typeof ev.vol === 'number' ? ev.vol : 1) * (base == null ? 1 : base);
  let pan = 0, space = 0.9;
  const pos = ev && ev.pos;
  if (pos && NF.core && NF.core.player && NF.core.player.pos) {
    const pp = NF.core.player.pos;
    const dx = pos.x - pp.x, dz = pos.z - pp.z, d = Math.sqrt(dx * dx + dz * dz);
    vol *= 1 / (1 + Math.pow(d / 18, 1.6));
    const cs = camSpace(pos);
    if (cs) pan = clamp(cs.x / Math.max(3, Math.abs(cs.z) + Math.abs(cs.x)), -0.85, 0.85);
    space = 0.9 + Math.min(0.8, d / 40);
  }
  dry.gain.value = vol; r.gain.value = vol * space;
  let chain = dry;
  if (ctx.createStereoPanner && pan !== 0) { const p = ctx.createStereoPanner(); p.pan.value = pan; dry.connect(p); chain = p; }
  chain.connect(sfxBus);
  r.connect(revIn);
  return { o: dry, r: r };
}

/* ---------- ВИЗНАЧЕННЯ ЗВУКІВ ---------- */
const SFX = {
  step(o, t) {
    const k = rnd(0.8, 1.25);
    noise(o, t, 0.09, { type: 'lowpass', f0: 520 * k, f1: 160, q: 0.7, vol: 0.2, att: 0.008, brown: false });
    osc(o, t, 0.1, { f: 78 * k, f2: 48, vol: 0.18, att: 0.008, lp: 300 });
    noise(o, t + 0.01, 0.05, { type: 'highpass', f0: 3200, q: 0.5, vol: 0.025, att: 0.004 });
  },
  chop(o, t) {
    osc(o, t, 0.16, { f: 210, f2: 85, vol: 0.34, att: 0.004, lp: 700 });
    osc(o, t, 0.28, { f: 128, f2: 100, type: 'triangle', vol: 0.18, att: 0.004, lp: 500, rv: 0.2 });
    noise(o, t, 0.07, { type: 'bandpass', f0: 1500, q: 1.1, vol: 0.28, att: 0.003 });
    noise(o, t + 0.02, 0.12, { type: 'lowpass', f0: 600, f1: 200, vol: 0.12, att: 0.01 });
  },
  mine(o, t) {
    osc(o, t, 0.35, { f: 1720, vol: 0.14, att: 0.003, rv: 0.4 });
    osc(o, t, 0.22, { f: 2840, vol: 0.07, att: 0.003, rv: 0.4 });
    osc(o, t, 0.12, { f: 120, f2: 70, vol: 0.28, att: 0.004, lp: 400 });
    noise(o, t, 0.05, { type: 'highpass', f0: 3500, vol: 0.12, att: 0.002 });
  },
  pickup(o, t) {
    osc(o, t, 0.2, { f: 740, vol: 0.14, att: 0.01, rv: 0.4 });
    osc(o, t + 0.07, 0.3, { f: 1108, vol: 0.12, att: 0.01, rv: 0.5 });
    osc(o, t + 0.07, 0.15, { f: 2216, vol: 0.03, att: 0.01, rv: 0.4 });
  },
  craft(o, t) {
    for (let i = 0; i < 3; i++) {
      const tt = t + i * 0.16;
      osc(o, tt, 0.12, { f: 150, f2: 90, vol: 0.28, att: 0.004, lp: 600 });
      noise(o, tt, 0.05, { f0: 2200, q: 1.5, vol: 0.14, att: 0.002 });
      osc(o, tt, 0.25, { f: 1900 + i * 140, vol: 0.05, att: 0.003, rv: 0.4 });
    }
    [784, 988, 1175, 1568].forEach((f, i) => osc(o, t + 0.5 + i * 0.07, 0.6, { f: f, vol: 0.09, att: 0.01, rv: 0.6 }));
  },
  swing(o, t) {
    noise(o, t, 0.2, { type: 'bandpass', f0: 380, f1: 1700, q: 0.9, vol: 0.2, att: 0.07 });
    noise(o, t + 0.04, 0.14, { type: 'highpass', f0: 2500, q: 0.5, vol: 0.04, att: 0.06 });
  },
  hit(o, t) {
    osc(o, t, 0.16, { f: 140, f2: 55, vol: 0.4, att: 0.004, lp: 500 });
    noise(o, t, 0.12, { type: 'lowpass', f0: 1800, f1: 300, vol: 0.28, att: 0.004 });
    noise(o, t, 0.04, { type: 'highpass', f0: 2800, vol: 0.08, att: 0.002 });
  },
  hurt(o, t) {
    osc(o, t, 0.34, { f: 230, f2: 105, type: 'sawtooth', vol: 0.22, att: 0.012, lp: 720, q: 0.9, vib: [9, 8] });
    osc(o, t, 0.2, { f: 90, f2: 50, vol: 0.34, att: 0.006, lp: 300 });
    noise(o, t, 0.22, { type: 'lowpass', f0: 1100, f1: 250, vol: 0.18, att: 0.008 });
  },
  kill(o, t) {
    osc(o, t, 0.5, { f: 190, f2: 48, type: 'triangle', vol: 0.3, att: 0.01, lp: 700, rv: 0.3 });
    noise(o, t, 0.4, { type: 'lowpass', f0: 1400, f1: 120, vol: 0.2, att: 0.01, rv: 0.2 });
    [392, 523, 659].forEach((f, i) => osc(o, t + 0.12 + i * 0.07, 0.7, { f: f, vol: 0.05, att: 0.02, rv: 0.7 }));
  },
  fire_add(o, t) {
    noise(o, t, 0.55, { type: 'lowpass', f0: 300, f1: 2200, q: 0.8, vol: 0.28, att: 0.15, rv: 0.2 });
    for (let i = 0; i < 6; i++) noise(o, t + 0.08 + i * rnd(0.04, 0.08), 0.03, { f0: rnd(2500, 5000), q: 2, vol: 0.14, att: 0.002 });
    osc(o, t, 0.4, { f: 90, f2: 140, vol: 0.12, att: 0.1, lp: 300 });
  },
  fire_up(o, t) {
    noise(o, t, 1.1, { type: 'lowpass', f0: 250, f1: 2600, q: 0.8, vol: 0.34, att: 0.35, rv: 0.3 });
    [196, 247, 294, 392].forEach((f, i) => osc(o, t + i * 0.12, 1.4, { f: f, type: 'triangle', vol: 0.08, att: 0.3, lp: 1400, rv: 0.6 }));
    for (let i = 0; i < 10; i++) noise(o, t + 0.2 + i * rnd(0.04, 0.1), 0.03, { f0: rnd(2500, 5500), q: 2, vol: 0.12, att: 0.002 });
  },
  kid_cry(o, t) {
    for (let i = 0; i < 3; i++) {
      const tt = t + i * 0.52, f = 720 - i * 90;
      osc(o, tt, 0.46, { f: f * 1.12, f2: f * 0.8, type: 'triangle', vol: 0.13, att: 0.06, bp: 1300, q: 0.7, vib: [6.5, 14], rv: 0.5 });
      osc(o, tt, 0.46, { f: f * 2.2, f2: f * 1.6, vol: 0.03, att: 0.08, vib: [6.5, 20], rv: 0.5 });
    }
  },
  kid_saved(o, t) {
    [523, 659, 784, 1047, 1319].forEach((f, i) => { bell(o, t + i * 0.1, f, 1.6, 0.09, 0.6); });
    osc(o, t, 1.8, { f: 262, type: 'triangle', vol: 0.1, att: 0.2, lp: 900, rv: 0.6 });
  },
  wolf_growl(o, t) {
    const d = 1.1;
    const car = ctx.createOscillator(); car.type = 'sawtooth';
    car.frequency.setValueAtTime(74, t); car.frequency.linearRampToValueAtTime(58, t + d);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 480; f.Q.value = 3;
    const am = ctx.createGain(); am.gain.value = 0.6;
    const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 26; lg.gain.value = 0.4; l.connect(lg); lg.connect(am.gain);
    const g = envG(t, 0.15, d, 0.3);
    car.connect(f); f.connect(am); am.connect(g); sendTo(g, o, 0.25);
    car.start(t); l.start(t); car.stop(t + d + 0.1); l.stop(t + d + 0.1);
    noise(o, t, d, { type: 'bandpass', f0: 500, f1: 320, q: 1.2, vol: 0.1, att: 0.2 });
  },
  wolf_howl(o, t) {
    const d = 2.8;
    const g = ctx.createGain();
    const f = ctx.createOscillator(); f.type = 'triangle';
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(520, t + 0.9);
    f.frequency.setValueAtTime(520, t + 1.2);
    f.frequency.exponentialRampToValueAtTime(360, t + d);
    const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 900; lp.Q.value = 0.8;
    const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 5.5; lg.gain.value = 9; l.connect(lg); lg.connect(f.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.2, t + 0.5);
    g.gain.setValueAtTime(0.2, t + 1.6); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    f.connect(lp); lp.connect(g); sendTo(g, o, 0.9);
    const h2 = ctx.createOscillator(); h2.type = 'sine'; h2.frequency.setValueAtTime(600, t); h2.frequency.exponentialRampToValueAtTime(1040, t + 0.9);
    h2.frequency.setValueAtTime(1040, t + 1.2); h2.frequency.exponentialRampToValueAtTime(720, t + d);
    const g2 = ctx.createGain(); g2.gain.value = 0.35; h2.connect(g2); g2.connect(g);
    f.start(t); h2.start(t); l.start(t); f.stop(t + d + 0.1); h2.stop(t + d + 0.1); l.stop(t + d + 0.1);
    noise(o, t, d, { type: 'bandpass', f0: 1500, q: 2, vol: 0.02, att: 0.6, rv: 0.6 });
  },
  shade_whisper(o, t) {
    for (let i = 0; i < 5; i++) {
      const tt = t + i * rnd(0.22, 0.34), f = rnd(2600, 5200);
      noise(o, tt, rnd(0.18, 0.32), { type: 'bandpass', f0: f, f1: f * rnd(0.6, 1.5), q: 3, vol: 0.12, att: 0.07, rv: 0.8 });
    }
    osc(o, t, 1.6, { f: 233, f2: 220, type: 'sine', vol: 0.03, att: 0.5, rv: 0.8, vib: [4, 5] });
    osc(o, t, 1.6, { f: 247, f2: 233, type: 'sine', vol: 0.03, att: 0.5, rv: 0.8 });
  },
  roar(o, t) {
    const d = 1.9;
    const car = ctx.createOscillator(); car.type = 'sawtooth';
    car.frequency.setValueAtTime(52, t); car.frequency.exponentialRampToValueAtTime(95, t + 0.5); car.frequency.exponentialRampToValueAtTime(42, t + d);
    const sh = ctx.createWaveShaper(); const c = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; c[i] = Math.tanh(x * 2.2); }
    sh.curve = c;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(260, t); f.frequency.linearRampToValueAtTime(900, t + 0.5); f.frequency.linearRampToValueAtTime(240, t + d); f.Q.value = 2;
    const am = ctx.createGain(); am.gain.value = 0.65;
    const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 34; lg.gain.value = 0.35; l.connect(lg); lg.connect(am.gain);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.3, t + 0.25); g.gain.setValueAtTime(0.3, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    car.connect(sh); sh.connect(f); f.connect(am); am.connect(g); sendTo(g, o, 0.6);
    car.start(t); l.start(t); car.stop(t + d + 0.1); l.stop(t + d + 0.1);
    noise(o, t, d, { type: 'lowpass', f0: 700, f1: 200, q: 1, vol: 0.2, att: 0.3, rv: 0.4 });
  },
  door(o, t) {
    osc(o, t, 0.7, { f: 170, f2: 310, type: 'sawtooth', vol: 0.06, att: 0.1, bp: 520, q: 4, vib: [11, 18], rv: 0.3 });
    osc(o, t + 0.05, 0.6, { f: 240, f2: 340, type: 'sawtooth', vol: 0.03, att: 0.1, bp: 780, q: 5, vib: [8, 15] });
    osc(o, t + 0.72, 0.2, { f: 110, f2: 62, vol: 0.34, att: 0.005, lp: 300 });
    noise(o, t + 0.72, 0.1, { type: 'lowpass', f0: 800, f1: 200, vol: 0.14, att: 0.004 });
  },
  eat(o, t) {
    for (let i = 0; i < 3; i++) {
      const tt = t + i * rnd(0.12, 0.17);
      noise(o, tt, 0.06, { type: 'bandpass', f0: rnd(1600, 2600), q: 1.2, vol: 0.2, att: 0.003 });
      osc(o, tt, 0.07, { f: rnd(150, 210), f2: 90, vol: 0.12, att: 0.004, lp: 400 });
    }
    osc(o, t + 0.55, 0.12, { f: 130, f2: 90, vol: 0.08, att: 0.01, lp: 300 });
  },
  heal(o, t) {
    [523, 659, 784, 988, 1175].forEach((f, i) => {
      osc(o, t + i * 0.09, 0.9, { f: f, vol: 0.09, att: 0.04, rv: 0.7 });
      osc(o, t + i * 0.09, 0.9, { f: f * 1.004, vol: 0.05, att: 0.04, rv: 0.7 });
    });
    noise(o, t, 0.9, { type: 'highpass', f0: 5000, q: 0.5, vol: 0.02, att: 0.4, rv: 0.5 });
  },
  night_bell(o, t) {
    bell(o, t, 130.8, 5.5, 0.22, 0.8);
    bell(o, t + 1.9, 98, 6, 0.2, 0.8);
    osc(o, t, 3, { f: 65.4, vol: 0.12, att: 0.05, rv: 0.6 });
  },
  dawn(o, t) {
    [262, 330, 392, 523].forEach((f, i) => osc(o, t + i * 0.3, 3.2, { f: f, type: 'triangle', vol: 0.07, att: 1.2, lp: 1800, rv: 0.8 }));
    bell(o, t + 0.9, 1047, 3, 0.05, 0.8);
    for (let i = 0; i < 9; i++) {
      const tt = t + 1 + i * rnd(0.14, 0.3), f = rnd(2600, 4200);
      osc(o, tt, 0.1, { f: f, f2: f * rnd(0.75, 1.3), vol: 0.035, att: 0.01, rv: 0.4 });
    }
  },
  win(o, t) {
    const ch = [[262, 330, 392, 523], [294, 370, 440, 587], [330, 415, 494, 659], [392, 494, 587, 784]];
    ch.forEach((c, k) => c.forEach(f => osc(o, t + k * 0.7, 2.4, { f: f, type: 'triangle', vol: 0.06, att: 0.1, lp: 2400, rv: 0.7 })));
    [1047, 1319, 1568, 2093, 1568, 2093].forEach((f, i) => bell(o, t + 0.2 + i * 0.35, f, 2, 0.05, 0.7));
    osc(o, t, 4, { f: 131, type: 'sawtooth', vol: 0.05, att: 0.4, lp: 600, rv: 0.6 });
  },
  lose(o, t) {
    [220, 262, 330].forEach((f, i) => osc(o, t + i * 0.05, 3.6, { f: f, f2: f * 0.5, fd: 3.4, type: 'triangle', vol: 0.09, att: 0.3, lp: 700, rv: 0.8 }));
    osc(o, t, 4, { f: 82, f2: 41, type: 'sawtooth', vol: 0.12, att: 0.3, lp: 220, rv: 0.4 });
    bell(o, t, 110, 4.5, 0.14, 0.8);
  },
  ui_click(o, t) {
    osc(o, t, 0.06, { f: 560, f2: 380, vol: 0.12, att: 0.003 });
    noise(o, t, 0.03, { type: 'highpass', f0: 2600, vol: 0.05, att: 0.002 });
  }
};
const SFX_BASE = { step: 0.9, chop: 1, mine: 0.9, pickup: 1, craft: 0.9, swing: 1.1, hit: 0.9, hurt: 1, kill: 0.9, fire_add: 0.9, fire_up: 0.9,
  kid_cry: 0.9, kid_saved: 0.9, wolf_growl: 1, wolf_howl: 0.9, shade_whisper: 0.9, roar: 1, door: 0.8, eat: 0.9, heal: 0.9, night_bell: 1,
  dawn: 0.9, win: 1, lose: 1, ui_click: 1.3 };
const lastPlay = {};
const MIN_GAP = { step: 90, swing: 80, ui_click: 25, hit: 40, pickup: 60 };

A.sfx = function (name, ev) {
  if (!ready || !SFX[name]) return;
  if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
  const tm = performance.now(), gap = MIN_GAP[name] || 30;
  if (lastPlay[name] && tm - lastPlay[name] < gap) return;
  lastPlay[name] = tm;
  try {
    const out = makeOut(ev || {}, SFX_BASE[name]);
    SFX[name](out, ctx.currentTime + 0.005);
  } catch (e) { console.warn('sfx', name, e); }
};
A.names = Object.keys(SFX);

NF.on('sfx', function (e) { if (e && e.name) A.sfx(e.name, e); });

/* ---------- ПОСТІЙНІ ШАРИ: дрон, вітер, цвіркуни, багаття, бос ---------- */
let bed = null;
function buildBed() {
  const b = {};
  // дрон
  b.dG = ctx.createGain(); b.dG.gain.value = 0; b.dLP = ctx.createBiquadFilter(); b.dLP.type = 'lowpass'; b.dLP.frequency.value = 200; b.dLP.Q.value = 1.2;
  b.d1 = ctx.createOscillator(); b.d1.type = 'sawtooth'; b.d2 = ctx.createOscillator(); b.d2.type = 'sawtooth';
  b.d3 = ctx.createOscillator(); b.d3.type = 'sine';
  b.d1.detune.value = -7; b.d2.detune.value = 8;
  const g12 = ctx.createGain(); g12.gain.value = 0.5; const g3 = ctx.createGain(); g3.gain.value = 0.9;
  b.d1.connect(g12); b.d2.connect(g12); g12.connect(b.dLP); b.d3.connect(g3); g3.connect(b.dG); b.dLP.connect(b.dG);
  b.dG.connect(musicBus);
  const dr = ctx.createGain(); dr.gain.value = 0.3; b.dG.connect(dr); dr.connect(revIn);
  b.dl = ctx.createOscillator(); b.dl.frequency.value = 0.045; const dlg = ctx.createGain(); dlg.gain.value = 70; b.dl.connect(dlg); dlg.connect(b.dLP.frequency);
  b.d1.start(); b.d2.start(); b.d3.start(); b.dl.start();
  // бос-напруга
  b.bG = ctx.createGain(); b.bG.gain.value = 0;
  b.bo = ctx.createOscillator(); b.bo.type = 'sawtooth'; b.bo.frequency.value = 36;
  b.bo2 = ctx.createOscillator(); b.bo2.type = 'sawtooth'; b.bo2.frequency.value = 54.6;
  const blp = ctx.createBiquadFilter(); blp.type = 'lowpass'; blp.frequency.value = 160;
  const bam = ctx.createGain(); bam.gain.value = 0.55; const bl = ctx.createOscillator(), blg = ctx.createGain(); bl.frequency.value = 1.1; blg.gain.value = 0.45; bl.connect(blg); blg.connect(bam.gain);
  b.bo.connect(blp); b.bo2.connect(blp); blp.connect(bam); bam.connect(b.bG); b.bG.connect(musicBus);
  b.bo.start(); b.bo2.start(); bl.start();
  // вітер
  b.wS = ctx.createBufferSource(); b.wS.buffer = noiseBuf; b.wS.loop = true;
  b.wF = ctx.createBiquadFilter(); b.wF.type = 'bandpass'; b.wF.frequency.value = 420; b.wF.Q.value = 0.55;
  b.wG = ctx.createGain(); b.wG.gain.value = 0;
  b.wS.connect(b.wF); b.wF.connect(b.wG); b.wG.connect(ambBus);
  b.wl = ctx.createOscillator(); b.wl.frequency.value = 0.07; const wlg = ctx.createGain(); wlg.gain.value = 220; b.wl.connect(wlg); wlg.connect(b.wF.frequency);
  b.wl2 = ctx.createOscillator(); b.wl2.frequency.value = 0.13; const wlg2 = ctx.createGain(); wlg2.gain.value = 0.05; b.wl2.connect(wlg2); wlg2.connect(b.wG.gain);
  b.wS.start(); b.wl.start(); b.wl2.start();
  // цвіркуни
  b.cG = ctx.createGain(); b.cG.gain.value = 0;
  const c1 = ctx.createOscillator(); c1.frequency.value = 4350; const c2 = ctx.createOscillator(); c2.frequency.value = 4720;
  const cm = ctx.createGain(); cm.gain.value = 0.5; const cm2 = ctx.createGain(); cm2.gain.value = 0.5;
  const cl = ctx.createOscillator(); cl.frequency.value = 16; const clg = ctx.createGain(); clg.gain.value = 0.5; cl.connect(clg); clg.connect(cm.gain);
  const cl2 = ctx.createOscillator(); cl2.frequency.value = 0.37; const clg2 = ctx.createGain(); clg2.gain.value = 0.5; cl2.connect(clg2); clg2.connect(cm2.gain);
  const cl3 = ctx.createOscillator(); cl3.frequency.value = 14; const clg3 = ctx.createGain(); clg3.gain.value = 0.5; cl3.connect(clg3);
  const cmB = ctx.createGain(); cmB.gain.value = 0.5; clg3.connect(cmB.gain);
  c1.connect(cm); cm.connect(cm2); cm2.connect(b.cG);
  c2.connect(cmB); cmB.connect(b.cG);
  b.cG.connect(ambBus);
  c1.start(); c2.start(); cl.start(); cl2.start(); cl3.start();
  // багаття: гуркіт
  b.fS = ctx.createBufferSource(); b.fS.buffer = brownBuf; b.fS.loop = true;
  b.fF = ctx.createBiquadFilter(); b.fF.type = 'lowpass'; b.fF.frequency.value = 340;
  b.fG = ctx.createGain(); b.fG.gain.value = 0;
  b.fS.connect(b.fF); b.fF.connect(b.fG); b.fG.connect(ambBus); b.fS.start();
  // потріскування: окремий вихід
  b.crack = ctx.createGain(); b.crack.gain.value = 0; b.crack.connect(ambBus);
  // серцебиття
  b.hG = ctx.createGain(); b.hG.gain.value = 1; b.hG.connect(sfxBus);
  return b;
}

/* ---------- ГЕНЕРАТИВНА МУЗИКА ---------- */
const MOODS = {
  day:   { root: 38, scale: [0, 2, 3, 5, 7, 9, 10, 12, 14], chords: [[0, 7, 12, 14], [0, 7, 12, 15], [-2, 5, 10, 14], [-5, 2, 7, 12], [0, 5, 9, 14]], dLP: 280, dVol: 0.1, padLP: 1300 },
  night: { root: 33, scale: [0, 1, 3, 5, 7, 8, 10, 12, 13], chords: [[0, 7, 12, 15], [0, 7, 12, 13], [0, 7, 10, 15], [-4, 3, 8, 12], [0, 6, 12, 15]], dLP: 170, dVol: 0.17, padLP: 700 }
};
const MS = { night: 0, tNote: 2, tPad: 0.5, tBird: 4, tOwl: 9, tCrack: 0, tHeart: 0, hbPhase: 0, bossOn: 0, curRoot: 0, last: 0, fireVol: 0 };

function padChord(mood, vol) {
  const m = MOODS[mood], t = ctx.currentTime + 0.05, ch = pick(m.chords), dur = rnd(11, 15);
  const o = { o: musicBus, r: revIn };
  ch.forEach((semi, i) => {
    const f = mtof(m.root + 12 + semi);
    [-6, 5].forEach(dt => {
      const os = ctx.createOscillator(); os.type = i === 0 ? 'sine' : 'triangle'; os.frequency.value = f; os.detune.value = dt + rnd(-3, 3);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = m.padLP; lp.Q.value = 0.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * (i === 0 ? 1.1 : 0.8), t + rnd(3.5, 5));
      g.gain.setValueAtTime(vol * (i === 0 ? 1.1 : 0.8), t + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      os.connect(lp); lp.connect(g); g.connect(musicBus);
      const r = ctx.createGain(); r.gain.value = 0.5; g.connect(r); r.connect(revIn);
      os.start(t); os.stop(t + dur + 0.1);
    });
  });
}
function musicNote(mood) {
  const m = MOODS[mood], t = ctx.currentTime + 0.05;
  const deg = pick(m.scale), oct = pick([24, 24, 36, 36, 12]);
  const f = mtof(m.root + oct + deg);
  const vol = mood === 'night' ? 0.07 : 0.08;
  const o = { o: musicBus, r: revIn };
  pluck(o, t, f, rnd(2.4, 4), vol, 0.7);
  if (Math.random() < 0.3) pluck(o, t + rnd(0.25, 0.5), mtof(m.root + 24 + pick(m.scale)), 3, vol * 0.8, 0.7);
  if (mood === 'night' && Math.random() < 0.18) { // розстроєна «фальшива» нота
    pluck(o, t + 0.1, f * 1.0595, 3.5, vol * 0.5, 0.9);
  }
}
function stinger(kind) {
  if (!ready) return;
  const t = ctx.currentTime + 0.03, o = { o: musicBus, r: revIn };
  try {
    if (kind === 'night') {
      bell(o, t, 98, 6, 0.1, 0.9);
      [110, 164.8, 220].forEach((f, i) => osc(o, t + i * 0.1, 5, { f: f, type: 'triangle', vol: 0.06, att: 1.6, lp: 600, rv: 0.8 }));
    } else if (kind === 'boss') {
      [55, 82.4, 110, 130.8].forEach((f, i) => osc(o, t + i * 0.04, 3.4, { f: f, type: 'sawtooth', vol: 0.08, att: 0.35, lp: 500, rv: 0.5 }));
      for (let i = 0; i < 3; i++) { osc(o, t + 0.2 + i * 0.5, 0.6, { f: 62, f2: 36, vol: 0.4, att: 0.01, lp: 200 }); noise(o, t + 0.2 + i * 0.5, 0.3, { type: 'lowpass', f0: 300, vol: 0.12, att: 0.005, rv: 0.4 }); }
      bell(o, t + 0.1, 73.4, 6, 0.14, 0.9);
    } else if (kind === 'victory') {
      [262, 330, 392, 523, 659, 784].forEach((f, i) => osc(o, t + i * 0.14, 3.2, { f: f, type: 'triangle', vol: 0.07, att: 0.12, lp: 2200, rv: 0.7 }));
      [1047, 1319, 1568].forEach((f, i) => bell(o, t + 0.5 + i * 0.2, f, 2.4, 0.05, 0.8));
    }
  } catch (e) {}
}
A.stinger = stinger;

/* ---------- ТІК-логіка ---------- */
function crackle(vol) {
  const t = ctx.currentTime, o = { o: bed.crack, r: revIn };
  const big = Math.random() < 0.12;
  noise(o, t, big ? 0.05 : 0.025, { type: 'bandpass', f0: rnd(1800, 5200), q: rnd(1, 4), vol: big ? 0.9 : rnd(0.25, 0.6), att: 0.002 });
  if (big) osc(o, t, 0.04, { f: rnd(300, 600), f2: 120, vol: 0.4, att: 0.003, lp: 800 });
}
function heartbeat(strength) {
  const t = ctx.currentTime + 0.01, o = { o: bed.hG, r: revIn };
  const v = 0.12 + strength * 0.38;
  osc(o, t, 0.2, { f: 62, f2: 40, vol: v, att: 0.008, lp: 160 });
  osc(o, t + 0.17, 0.22, { f: 54, f2: 36, vol: v * 0.75, att: 0.008, lp: 140 });
  noise(o, t, 0.08, { type: 'lowpass', f0: 220, vol: v * 0.2, att: 0.006 });
}
function birds() {
  const o = makeOut({ vol: 0.5 }, 0.5), t = ctx.currentTime + 0.02, n = 2 + ((Math.random() * 4) | 0), f0 = rnd(2400, 4000);
  for (let i = 0; i < n; i++) osc(o, t + i * rnd(0.09, 0.14), 0.08, { f: f0 * rnd(0.9, 1.2), f2: f0 * rnd(1.1, 1.6), vol: 0.05, att: 0.01, rv: 0.5 });
}
function owl() {
  const o = makeOut({ vol: 0.5 }, 0.6), t = ctx.currentTime + 0.02;
  [[0, 0.3, 390], [0.45, 0.28, 380], [0.9, 0.7, 340]].forEach(a =>
    osc(o, t + a[0], a[1], { f: a[2], f2: a[2] * 0.92, vol: 0.14, att: 0.05, lp: 800, vib: [5, 4], rv: 0.9 }));
}

let lastUpd = 0, tickT = 0;
function tick(dt) {
  if (!ready || !bed) return;
  dt = Math.min(dt, 0.3);
  const S = NF.state;
  const phase = S && S.phase ? S.phase : 'night';
  const nightT = (phase === 'night' || phase === 'dusk') ? 1 : 0;
  MS.night += (nightT - MS.night) * Math.min(1, dt / 5);
  const mood = MS.night > 0.5 ? 'night' : 'day', m = MOODS[mood], n = MS.night, t = ctx.currentTime;

  // дрон
  const root = mtof(MOODS.day.root) * (1 - n) + mtof(MOODS.night.root) * n;
  const tc = 2.2;
  bed.d1.frequency.setTargetAtTime(root, t, tc); bed.d2.frequency.setTargetAtTime(root * 1.5, t, tc); bed.d3.frequency.setTargetAtTime(root * 0.5, t, tc);
  bed.dLP.frequency.setTargetAtTime(MOODS.day.dLP * (1 - n) + MOODS.night.dLP * n, t, tc);
  bed.dG.gain.setTargetAtTime(MOODS.day.dVol * (1 - n) + MOODS.night.dVol * n, t, tc);
  // бос
  const boss = NF.monsters && NF.monsters.boss;
  const bossOn = boss && boss.alive !== false && (boss.hp == null || boss.hp > 0) ? 1 : 0;
  if (bossOn && !MS.bossOn) stinger('boss');
  if (!bossOn && MS.bossOn) stinger('victory');
  MS.bossOn = bossOn;
  bed.bG.gain.setTargetAtTime(bossOn * 0.2, t, 1.2);
  // вітер/цвіркуни
  const fear = S && S.fear ? S.fear : 0;
  bed.wG.gain.setTargetAtTime(0.16 + 0.1 * n, t, 1.5);
  bed.cG.gain.setTargetAtTime(0.014 * n * n, t, 2);
  // багаття
  let fv = 0;
  if (S && S.fire) {
    const f = S.fire, burning = f.burning !== false && (f.fuel == null || f.fuel > 0);
    let dist = 6;
    const pp = NF.core && NF.core.player && NF.core.player.pos;
    if (f.pos && pp) { const dx = f.pos.x - pp.x, dz = f.pos.z - pp.z; dist = Math.sqrt(dx * dx + dz * dz); }
    const att = 1 / (1 + Math.pow(dist / 9, 2));
    fv = (burning ? 1 : 0.05) * att * (0.55 + 0.1 * (f.level || 1));
  }
  MS.fireVol += (fv - MS.fireVol) * Math.min(1, dt * 3);
  bed.fG.gain.setTargetAtTime(MS.fireVol * 0.2, t, 0.3);
  bed.crack.gain.setTargetAtTime(MS.fireVol * 0.3, t, 0.2);
  MS.tCrack -= dt;
  if (MS.fireVol > 0.04 && MS.tCrack <= 0) { crackle(MS.fireVol); MS.tCrack = rnd(0.05, 0.22) / (0.5 + MS.fireVol); }

  // серцебиття
  const hp = S && S.hp != null ? S.hp : 100, maxHp = (S && S.maxHp) || 100;
  const lowHp = hp < maxHp * 0.3 ? (1 - hp / (maxHp * 0.3)) * 0.8 : 0;
  const st = Math.max(clamp((fear - 55) / 45, 0, 1), lowHp);
  if (st > 0.02 && !(S && S.paused)) {
    MS.tHeart -= dt;
    if (MS.tHeart <= 0) { heartbeat(st); MS.tHeart = 60 / (68 + 62 * st); }
  } else MS.tHeart = 0;

  // музика: акорди, ноти (не у паузі-вікні таймерів — вони йдуть далі, це нормально)
  MS.tPad -= dt;
  if (MS.tPad <= 0) { padChord(mood, mood === 'night' ? 0.026 : 0.022); MS.tPad = rnd(9, 13); }
  MS.tNote -= dt;
  if (MS.tNote <= 0) { musicNote(mood); MS.tNote = mood === 'night' ? rnd(6, 14) : rnd(3.5, 8); }
  // птахи/сова
  MS.tBird -= dt;
  if (MS.tBird <= 0) { if (n < 0.4 && phase !== 'night') birds(); MS.tBird = rnd(3, 9); }
  MS.tOwl -= dt;
  if (MS.tOwl <= 0) { if (n > 0.7) owl(); MS.tOwl = rnd(12, 26); }
}

/* ---------- ПУБЛІЧНИЙ API ---------- */
A.init = function () {
  if (ready) { try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) {} return true; }
  try {
    if (!build()) return false;
    ready = true;
    try { const p = ctx.resume && ctx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    if (!A._noBed) { bed = buildBed(); }
    MS.tPad = 0.3; MS.tNote = 3;
    if (!A._noBed) {
      setInterval(function () {
        const nowT = performance.now();
        if (nowT - lastUpd > 400) tick(0.1);
      }, 100);
    }
  } catch (e) { console.warn('audio init', e); ready = false; return false; }
  return true;
};
A.update = function (dt) {
  lastUpd = performance.now();
  if (!ready) return;
  tick(dt || 0.016);
};
A.setMusic = function (v, nosave) {
  musicVol = clamp(+v || 0, 0, 1);
  if (ready) musicBus.gain.setTargetAtTime(musicVol * 0.8, ctx.currentTime, 0.05);
  if (!nosave) writeSet({ music: musicVol });
};
A.setSfx = function (v, nosave) {
  sfxVol = clamp(+v || 0, 0, 1);
  if (ready) { sfxBus.gain.setTargetAtTime(sfxVol, ctx.currentTime, 0.05); ambBus.gain.setTargetAtTime(sfxVol, ctx.currentTime, 0.05); }
  if (!nosave) writeSet({ sfx: sfxVol });
};
A.getMusic = function () { return musicVol; };
A.getSfx = function () { return sfxVol; };
A._ctx = function () { return ctx; };

// події, що тригерять стінгери
NF.on('night:start', function (n) { if (!ready) return; stinger(n && n % 10 === 0 ? 'boss' : 'night'); });
NF.on('kill', function (e) { if (e && e.type === 'stag') stinger('victory'); });

// ініціалізація по першому жесту
(function () {
  const evs = ['pointerdown', 'keydown', 'touchstart', 'mousedown'];
  const h = function () { A.init(); if (ready) evs.forEach(e => window.removeEventListener(e, h, true)); };
  evs.forEach(e => window.addEventListener(e, h, true));
})();
})();

(function () {
'use strict';
const NF = window.NF, A = NF.audio, readSet = NF._readSet, writeSet = NF._writeSet;

/* ==========================================================================
   UI : стилі
   ========================================================================== */
const CSS = `
#nf-ui{--ink:#eadfc4;--ink2:#b9a883;--ink3:#7d6f55;--gold:#d9aa5c;--ember:#ff9440;--ember2:#ffd283;--blood:#b02a24;--moss:#86a85a;
--w1:#3d2a18;--w2:#271a0e;--w3:#160f08;--line:#7b5733;--line2:#4a3320;--glass:rgba(14,10,6,.78);
--serif:'Cinzel','Trajan Pro','Palatino Linotype','Book Antiqua',Georgia,'DejaVu Serif',serif;
--sans:'Segoe UI',system-ui,-apple-system,'Noto Sans','DejaVu Sans',Arial,sans-serif;
position:fixed;inset:0;z-index:50;pointer-events:none;color:var(--ink);font-family:var(--sans);font-size:15px;
-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;overflow:hidden}
#nf-ui *{box-sizing:border-box}
#nf-ui .nf-hide{display:none!important}
#nf-ui button{font-family:inherit;color:inherit}

/* ---------- кнопки-дошки ---------- */
.nf-btn{position:relative;pointer-events:auto;cursor:pointer;border:1px solid var(--line);border-radius:6px;
background:linear-gradient(180deg,#4a3320 0%,#2c1d10 52%,#21160b 100%);color:var(--ink);padding:13px 26px;
font-family:var(--serif);font-size:17px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;
box-shadow:inset 0 1px 0 rgba(255,220,160,.18),inset 0 -2px 6px rgba(0,0,0,.5),0 4px 14px rgba(0,0,0,.55);
text-shadow:0 2px 3px rgba(0,0,0,.8);transition:transform .15s,box-shadow .25s,border-color .25s,filter .25s;outline:none}
.nf-btn::before,.nf-btn::after{content:'';position:absolute;top:50%;width:6px;height:6px;margin-top:-3px;border-radius:50%;
background:radial-gradient(circle at 35% 30%,#d9b57a,#6b4a28 60%,#2a1a0c);box-shadow:0 1px 1px rgba(0,0,0,.7)}
.nf-btn::before{left:9px}.nf-btn::after{right:9px}
.nf-btn:hover,.nf-btn:focus-visible{border-color:var(--ember);color:#fff3d6;transform:translateY(-1px);
box-shadow:inset 0 1px 0 rgba(255,220,160,.3),inset 0 -2px 6px rgba(0,0,0,.4),0 0 22px rgba(255,148,64,.38),0 4px 14px rgba(0,0,0,.6);
filter:brightness(1.12)}
.nf-btn:active{transform:translateY(1px) scale(.985)}
.nf-btn[disabled],.nf-btn.off{opacity:.45;cursor:not-allowed;filter:grayscale(.6);transform:none;border-color:var(--line2);box-shadow:inset 0 -2px 6px rgba(0,0,0,.5)}
.nf-btn.primary{background:linear-gradient(180deg,#7a3f14 0%,#4f2810 55%,#341a0a 100%);border-color:#c27a37}
.nf-btn.danger{background:linear-gradient(180deg,#6a2320,#3d1311);border-color:#a23a33}
.nf-btn.sm{padding:8px 16px;font-size:13px}
.nf-btn.wide{min-width:270px}

/* ---------- МЕНЮ ---------- */
#nf-menu{position:absolute;inset:0;pointer-events:auto;overflow:hidden;background:#05070b;z-index:5}
#nf-menu .layer{position:absolute;inset:0;pointer-events:none}
#nf-menu .layer.nf-forest,#nf-menu .layer.nf-fog,#nf-menu .layer.nf-glow{top:auto}
.nf-sky{background:linear-gradient(180deg,#03050a 0%,#07101a 38%,#0f1c24 62%,#1d1a16 82%,#2a1a0f 100%)}
.nf-stars,.nf-stars2{position:absolute;left:0;top:0;width:2px;height:2px;border-radius:50%;background:transparent}
.nf-stars{animation:nfTw 5s ease-in-out infinite}.nf-stars2{animation:nfTw 7s ease-in-out -3s infinite}
@keyframes nfTw{0%,100%{opacity:.95}50%{opacity:.35}}
.nf-moon{position:absolute;top:9%;right:14%;width:84px;height:84px;border-radius:50%;
background:radial-gradient(circle at 36% 34%,#fffbe8,#e9e2c3 45%,#b8b394 100%);
box-shadow:0 0 40px 10px rgba(235,230,200,.22),0 0 140px 50px rgba(150,170,210,.14);opacity:.92}
.nf-moon::after{content:'';position:absolute;left:46%;top:52%;width:20px;height:16px;border-radius:50%;background:rgba(120,115,95,.28);box-shadow:-24px -18px 0 -3px rgba(120,115,95,.2),14px 14px 0 -5px rgba(120,115,95,.18)}
.nf-fog{position:absolute;top:auto;left:-50%;width:200%;height:46%;background:
radial-gradient(ellipse 28% 38% at 14% 55%,rgba(150,170,185,.20),transparent 70%),
radial-gradient(ellipse 24% 34% at 40% 50%,rgba(150,170,185,.16),transparent 70%),
radial-gradient(ellipse 30% 40% at 66% 58%,rgba(150,170,185,.20),transparent 70%),
radial-gradient(ellipse 22% 30% at 88% 50%,rgba(150,170,185,.15),transparent 70%)}
.nf-fog.a{bottom:14%;animation:nfFog 70s linear infinite}
.nf-fog.b{bottom:6%;opacity:.8;animation:nfFog 48s linear infinite reverse}
.nf-fog.c{bottom:-6%;opacity:.7;animation:nfFog 36s linear infinite}
@keyframes nfFog{from{transform:translateX(0)}to{transform:translateX(25%)}}
.nf-forest{position:absolute;left:0;top:auto;bottom:0;width:100%;height:62%}
.nf-forest svg{position:absolute;left:0;bottom:0;width:100%;height:100%;display:block}
.nf-forest.far{opacity:.85;height:50%}
.nf-forest.mid{height:62%}
.nf-forest.near{height:78%}
.nf-forest.sway svg{transform-origin:50% 100%;animation:nfSway 9s ease-in-out infinite}
@keyframes nfSway{0%,100%{transform:skewX(-.25deg)}50%{transform:skewX(.3deg)}}
.nf-glow{position:absolute;left:50%;bottom:-12%;width:120vmax;height:70vmax;margin-left:-60vmax;
background:radial-gradient(ellipse at 50% 70%,rgba(255,140,50,.5) 0%,rgba(255,110,30,.22) 22%,rgba(200,70,20,.08) 42%,transparent 62%);
animation:nfFlick 2.6s ease-in-out infinite;mix-blend-mode:screen}
@keyframes nfFlick{0%,100%{opacity:.85;transform:scale(1)}18%{opacity:1;transform:scale(1.03)}33%{opacity:.78}52%{opacity:.98;transform:scale(1.015)}70%{opacity:.82}85%{opacity:1}}
.nf-fire{position:absolute;left:50%;bottom:calc(4% + 4px);width:90px;height:124px;margin-left:-45px}
.nf-fire i{position:absolute;bottom:0;left:50%;border-radius:50% 50% 50% 50%/62% 62% 38% 38%;transform-origin:50% 100%}
.nf-fire i:nth-child(1){width:60px;height:104px;margin-left:-30px;background:radial-gradient(ellipse at 50% 80%,#ffd27a,#ff8a2a 55%,rgba(220,60,10,.0) 100%);animation:nfF1 .9s ease-in-out infinite}
.nf-fire i:nth-child(2){width:38px;height:74px;margin-left:-34px;background:radial-gradient(ellipse at 50% 80%,#fff3c4,#ffb040 60%,transparent 100%);animation:nfF2 .7s ease-in-out infinite}
.nf-fire i:nth-child(3){width:34px;height:62px;margin-left:2px;background:radial-gradient(ellipse at 50% 80%,#ffe9a8,#ff9a30 60%,transparent 100%);animation:nfF2 .6s ease-in-out -.3s infinite}
.nf-fire i:nth-child(4){width:20px;height:40px;margin-left:-10px;background:radial-gradient(ellipse at 50% 85%,#fff,#ffe08a 60%,transparent);animation:nfF1 .5s ease-in-out infinite}
.nf-fire b{position:absolute;bottom:-4px;left:0;width:90px;height:14px;display:block}
#nf-menu .nf-fire b{overflow:visible}
.nf-fire b::before,.nf-fire b::after{content:'';position:absolute;left:50%;bottom:3px;width:74px;height:10px;margin-left:-37px;border-radius:5px;background:linear-gradient(180deg,#6a4220,#2c1a0c);box-shadow:0 0 8px rgba(255,120,30,.5)}
.nf-fire b::before{transform:rotate(12deg)}.nf-fire b::after{transform:rotate(-12deg)}
@keyframes nfF1{0%,100%{transform:scale(1,1) skewX(0)}30%{transform:scale(.92,1.1) skewX(3deg)}60%{transform:scale(1.05,.93) skewX(-3deg)}}
@keyframes nfF2{0%,100%{transform:scale(1,1) skewX(0)}40%{transform:scale(1.1,.9) skewX(-4deg)}75%{transform:scale(.9,1.12) skewX(3deg)}}
.nf-spark{position:absolute;width:3px;height:3px;border-radius:50%;background:#ffc06a;box-shadow:0 0 6px 2px rgba(255,150,50,.8);bottom:calc(4% + 70px);opacity:0;animation:nfSpark 3.6s ease-out infinite}
@keyframes nfSpark{0%{opacity:0;transform:translate(0,0) scale(1)}10%{opacity:1}100%{opacity:0;transform:translate(var(--dx),-210px) scale(.3)}}
.nf-ff{position:absolute;width:4px;height:4px;border-radius:50%;background:#e9f6a0;box-shadow:0 0 10px 3px rgba(210,240,120,.6);opacity:0;animation:nfFF 11s ease-in-out infinite}
@keyframes nfFF{0%,100%{opacity:0;transform:translate(0,0)}15%{opacity:.9}50%{opacity:.6;transform:translate(var(--dx),var(--dy))}85%{opacity:.9}}
.nf-vig{background:radial-gradient(ellipse at 50% 55%,transparent 38%,rgba(0,0,0,.55) 78%,rgba(0,0,0,.9) 100%)}
.nf-grain{opacity:.07;background-image:repeating-linear-gradient(0deg,rgba(255,255,255,.5) 0 1px,transparent 1px 3px);mix-blend-mode:overlay}

.nf-menu-c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(14px,3.6vh,34px);padding:16px;pointer-events:none}
.nf-title{text-align:center;pointer-events:none}
.nf-title .sub{font-family:var(--serif);letter-spacing:.5em;font-size:clamp(11px,1.5vw,15px);color:var(--ink2);text-transform:uppercase;margin-bottom:6px;text-shadow:0 2px 8px #000}
.nf-title h1{margin:0;font-family:var(--serif);font-weight:900;line-height:1.08;padding-top:.06em;letter-spacing:.07em;font-size:clamp(46px,10.5vw,118px);
background:linear-gradient(180deg,#fff0c8 0%,#ffc067 38%,#d9702a 70%,#7d2d10 100%);-webkit-background-clip:text;background-clip:text;color:transparent;
filter:drop-shadow(0 0 14px rgba(255,140,50,.55)) drop-shadow(0 4px 4px rgba(0,0,0,.9));animation:nfTitle 4.5s ease-in-out infinite}
.nf-title h1 small{display:block;font-size:.5em;letter-spacing:.42em;margin-top:.1em}
@keyframes nfTitle{0%,100%{filter:drop-shadow(0 0 12px rgba(255,140,50,.5)) drop-shadow(0 4px 4px rgba(0,0,0,.9))}50%{filter:drop-shadow(0 0 26px rgba(255,150,60,.85)) drop-shadow(0 4px 4px rgba(0,0,0,.9))}}
.nf-orn{display:flex;align-items:center;justify-content:center;gap:12px;margin:10px auto 0;color:var(--gold)}
.nf-orn::before,.nf-orn::after{content:'';height:1px;width:clamp(50px,12vw,140px);background:linear-gradient(90deg,transparent,var(--gold),transparent)}
.nf-orn span{width:9px;height:9px;transform:rotate(45deg);background:var(--gold);box-shadow:0 0 12px var(--ember)}
.nf-menu-btns{display:flex;flex-direction:column;gap:12px;align-items:center;pointer-events:none}
.nf-menu-foot{position:absolute;bottom:10px;left:0;right:0;text-align:center;font-size:12px;color:var(--ink3);letter-spacing:.1em;pointer-events:none;text-shadow:0 1px 3px #000}

/* ---------- ПАНЕЛІ ---------- */
#nf-ov{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:14px;
background:radial-gradient(ellipse at 50% 50%,rgba(10,6,3,.55),rgba(0,0,0,.86));backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);pointer-events:auto;animation:nfFade .22s ease-out}
@keyframes nfFade{from{opacity:0}to{opacity:1}}
@keyframes nfRise{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}
.nf-panel{position:relative;width:min(860px,100%);max-height:100%;display:flex;flex-direction:column;
background:radial-gradient(ellipse at 50% 0%,rgba(255,170,80,.07),transparent 60%),repeating-linear-gradient(92deg,rgba(255,255,255,.012) 0 2px,transparent 2px 7px),linear-gradient(180deg,#2d1f12,#1b130b 55%,#130d07);
border:2px solid var(--line);border-radius:10px;
box-shadow:0 0 0 1px #000,0 0 0 5px #20150b,0 0 0 6px var(--line2),0 24px 70px rgba(0,0,0,.85),inset 0 0 60px rgba(0,0,0,.55);animation:nfRise .28s ease-out;overflow:hidden}
.nf-panel.narrow{width:min(440px,100%)}
.nf-panel>.nf-ph{display:flex;align-items:center;justify-content:space-between;padding:14px 20px 12px;border-bottom:1px solid var(--line2);
background:linear-gradient(180deg,rgba(255,200,120,.06),transparent)}
.nf-ph h2{margin:0;font-family:var(--serif);font-size:clamp(18px,3vw,24px);letter-spacing:.16em;text-transform:uppercase;color:var(--ember2);text-shadow:0 0 14px rgba(255,140,50,.5),0 2px 3px #000}
.nf-ph .x{pointer-events:auto;cursor:pointer;width:34px;height:34px;border-radius:50%;border:1px solid var(--line);background:rgba(0,0,0,.4);font-size:16px;line-height:1;transition:.2s}
.nf-ph .x:hover{border-color:var(--ember);box-shadow:0 0 14px rgba(255,148,64,.5);color:#fff}
.nf-pb{padding:16px 20px 20px;overflow-y:auto;overflow-x:hidden;flex:1;min-height:0;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
.nf-pb::-webkit-scrollbar{width:8px}.nf-pb::-webkit-scrollbar-thumb{background:var(--line);border-radius:4px}
.nf-pf{padding:12px 20px 16px;border-top:1px solid var(--line2);display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.nf-hint{font-size:12.5px;color:var(--ink3);text-align:center;margin-top:10px}

/* інвентар */
.nf-inv{display:grid;grid-template-columns:1.5fr 1fr;gap:16px}
.nf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(82px,1fr));gap:9px;align-content:start}
.nf-it{position:relative;pointer-events:auto;cursor:pointer;aspect-ratio:1;border-radius:8px;border:1px solid var(--line2);
background:radial-gradient(circle at 50% 35%,rgba(255,200,120,.08),rgba(0,0,0,.5));display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;transition:.18s;padding:4px}
.nf-it:hover,.nf-it.sel{border-color:var(--ember);box-shadow:0 0 16px rgba(255,148,64,.35),inset 0 0 14px rgba(255,148,64,.12);transform:translateY(-1px)}
.nf-it .ic{font-size:30px;line-height:1;filter:drop-shadow(0 2px 3px rgba(0,0,0,.7))}
.nf-it .nm{font-size:11px;color:var(--ink2);text-align:center;line-height:1.1;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nf-it .ct{position:absolute;right:5px;bottom:3px;font-size:12px;font-weight:700;color:var(--ember2);text-shadow:0 1px 2px #000}
.nf-detail{border:1px solid var(--line2);border-radius:8px;padding:16px;background:rgba(0,0,0,.35);display:flex;flex-direction:column;gap:10px;min-height:220px}
.nf-detail .big{font-size:54px;text-align:center;filter:drop-shadow(0 4px 8px rgba(0,0,0,.8))}
.nf-detail h3{margin:0;font-family:var(--serif);font-size:19px;letter-spacing:.08em;color:var(--ember2);text-align:center}
.nf-detail p{margin:0;color:var(--ink2);line-height:1.5;font-size:14px;text-align:center}
.nf-empty{color:var(--ink3);text-align:center;padding:30px 10px;font-style:italic;line-height:1.6;grid-column:1/-1}
.nf-slotrow{display:flex;gap:9px;justify-content:center;margin-top:16px;padding-top:14px;border-top:1px dashed var(--line2)}
.nf-slotrow .nf-it{width:62px;aspect-ratio:1;flex:none}
.nf-sh{font-family:var(--serif);letter-spacing:.2em;font-size:12px;text-transform:uppercase;color:var(--ink3);margin:0 0 9px}

/* крафт */
.nf-craft{display:grid;grid-template-columns:1fr 1.05fr;gap:16px}
.nf-rl{display:flex;flex-direction:column;gap:7px}
.nf-rc{pointer-events:auto;cursor:pointer;display:flex;align-items:center;gap:12px;padding:9px 12px;border-radius:8px;border:1px solid var(--line2);background:rgba(0,0,0,.35);transition:.18s;text-align:left}
.nf-rc:hover{border-color:var(--line);background:rgba(255,170,80,.06)}
.nf-rc.sel{border-color:var(--ember);box-shadow:0 0 16px rgba(255,148,64,.3),inset 0 0 14px rgba(255,148,64,.1)}
.nf-rc .ic{font-size:26px;width:36px;text-align:center;filter:drop-shadow(0 2px 3px #000)}
.nf-rc .t{flex:1;min-width:0}
.nf-rc .t b{display:block;font-size:14.5px;color:var(--ink);letter-spacing:.02em}
.nf-rc .t span{font-size:12px;color:var(--ink3)}
.nf-rc .dot{width:10px;height:10px;border-radius:50%;background:#51341f;border:1px solid #000}
.nf-rc.ok .dot{background:var(--moss);box-shadow:0 0 10px var(--moss)}
.nf-rc.ok .t b{color:#f2e7c9}.nf-rc:not(.ok) .t b{color:var(--ink2)}
.nf-costs{display:flex;flex-direction:column;gap:6px;margin:4px 0}
.nf-cost{display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:6px;background:rgba(0,0,0,.4);border:1px solid var(--line2);font-size:14px}
.nf-cost .ic{font-size:20px}.nf-cost .n{flex:1;color:var(--ink2)}
.nf-cost .q{font-weight:700;font-variant-numeric:tabular-nums}
.nf-cost.ok .q{color:#a8d070}.nf-cost.no .q{color:#e2655a}.nf-cost.no{border-color:#5a2420}
.nf-warn{font-size:13px;color:#ffb36a;text-align:center;padding:7px;border-radius:6px;background:rgba(255,120,30,.08);border:1px solid rgba(255,140,50,.25)}
.nf-warn.bad{color:#f08a80;background:rgba(200,50,40,.1);border-color:rgba(200,60,50,.35)}

/* налаштування */
.nf-set{display:flex;flex-direction:column;gap:18px}
.nf-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.nf-row>label{width:180px;font-family:var(--serif);letter-spacing:.08em;color:var(--ink);font-size:14px}
.nf-row .val{width:46px;text-align:right;color:var(--ember2);font-weight:700;font-variant-numeric:tabular-nums}
.nf-seg{display:flex;gap:0;border:1px solid var(--line);border-radius:7px;overflow:hidden;pointer-events:auto}
.nf-seg button{cursor:pointer;border:0;border-right:1px solid var(--line2);background:rgba(0,0,0,.4);padding:9px 16px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;transition:.2s}
.nf-seg button:last-child{border-right:0}
.nf-seg button.on{background:linear-gradient(180deg,#8a4a1a,#5a2c0e);color:#fff3d6;box-shadow:inset 0 0 16px rgba(255,170,80,.3)}
.nf-seg button:hover:not(.on){background:rgba(255,170,80,.12)}
.nf-rng{flex:1;min-width:150px;pointer-events:auto;-webkit-appearance:none;appearance:none;height:8px;border-radius:4px;background:linear-gradient(90deg,#c8651e var(--p,50%),#1a110a var(--p,50%));border:1px solid var(--line2);outline:none}
.nf-rng::-webkit-slider-thumb{-webkit-appearance:none;width:22px;height:22px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe3a6,#d9902f 60%,#7a4a14);border:1px solid #3a2208;box-shadow:0 0 12px rgba(255,148,64,.6);cursor:pointer}
.nf-rng::-moz-range-thumb{width:22px;height:22px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe3a6,#d9902f 60%,#7a4a14);border:1px solid #3a2208;cursor:pointer}

/* як грати */
.nf-how{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.nf-how h3{font-family:var(--serif);letter-spacing:.14em;text-transform:uppercase;color:var(--ember2);font-size:15px;margin:0 0 8px;display:flex;align-items:center;gap:8px}
.nf-how h3::after{content:'';flex:1;height:1px;background:linear-gradient(90deg,var(--line),transparent)}
.nf-how p,.nf-how li{color:var(--ink2);line-height:1.55;font-size:14px;margin:0 0 8px}
.nf-how ul{margin:0;padding-left:18px}
.nf-how .full{grid-column:1/-1}
.nf-parch{background:linear-gradient(180deg,#d8c79d,#bfa979);color:#2c1d0e;border-radius:6px;padding:14px 16px;box-shadow:inset 0 0 30px rgba(110,70,20,.45),0 4px 14px rgba(0,0,0,.6);font-style:italic;line-height:1.6;font-size:14.5px;font-family:'Palatino Linotype',Georgia,'DejaVu Serif',serif}
.nf-keys{display:grid;grid-template-columns:auto 1fr;gap:7px 12px;align-items:center;font-size:14px;color:var(--ink2)}
kbd{display:inline-block;min-width:26px;padding:3px 8px;border-radius:5px;border:1px solid var(--line);border-bottom-width:3px;background:#20160c;color:var(--ember2);font-family:var(--sans);font-size:12px;text-align:center;font-weight:700}

/* ---------- HUD ---------- */
#nf-hud{position:absolute;inset:0;pointer-events:none;transition:opacity .4s}
.nf-vgn{position:absolute;inset:0;pointer-events:none}
#nf-hit{background:radial-gradient(ellipse at 50% 50%,transparent 32%,rgba(170,10,10,.55) 70%,rgba(110,0,0,.95) 100%);opacity:0}
#nf-fear{background:radial-gradient(ellipse at 50% 50%,transparent 22%,rgba(8,0,18,.55) 62%,rgba(0,0,0,.96) 100%);opacity:0}
#nf-low{background:radial-gradient(ellipse at 50% 50%,transparent 45%,rgba(140,0,0,.6) 100%);opacity:0}
#nf-low.on{animation:nfPulse 1.1s ease-in-out infinite}
@keyframes nfPulse{0%,100%{opacity:.15}50%{opacity:.8}}
.nf-tl{position:absolute;left:max(14px,env(safe-area-inset-left));top:max(12px,env(safe-area-inset-top));display:flex;flex-direction:column;gap:7px;width:clamp(180px,22vw,260px)}
.nf-bar{display:flex;align-items:center;gap:8px}
.nf-bar .ico{width:26px;height:26px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 40% 30%,#3e2b19,#150e07);border:1px solid var(--line);box-shadow:0 2px 6px rgba(0,0,0,.7)}
.nf-bar .ico svg{width:15px;height:15px;fill:currentColor;filter:drop-shadow(0 1px 1px #000)}
.nf-bar .trk{position:relative;flex:1;height:15px;border-radius:8px;background:linear-gradient(180deg,#0a0603,#1c130a);border:1px solid #4b3520;overflow:hidden;box-shadow:inset 0 2px 4px rgba(0,0,0,.8),0 2px 6px rgba(0,0,0,.5)}
.nf-bar .fl{position:absolute;left:0;top:0;bottom:0;width:100%;border-radius:7px;transition:width .25s ease-out,background .5s}
.nf-bar .fl::after{content:'';position:absolute;left:0;right:0;top:0;height:45%;background:linear-gradient(180deg,rgba(255,255,255,.3),transparent);border-radius:7px 7px 0 0}
.nf-bar .tx{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#fff;text-shadow:0 1px 2px #000,0 0 3px #000;font-variant-numeric:tabular-nums}
.nf-bar.hp .ico{color:#e5524a}.nf-bar.hp .fl{background:linear-gradient(90deg,#7e1613,#d8352c)}
.nf-bar.hu .ico{color:#e1a43d}.nf-bar.hu .fl{background:linear-gradient(90deg,#7a4e12,#d8962e)}
.nf-bar.wa .ico{color:#ff9440}.nf-bar.wa .fl{background:linear-gradient(90deg,#8c3b0e,#f28a2e)}
.nf-bar.wa.cold .ico{color:#7ec3f0}.nf-bar.wa.cold .fl{background:linear-gradient(90deg,#1e4f7c,#58a8e0)}
.nf-bar.fe .ico{color:#a77bd8}.nf-bar.fe .fl{background:linear-gradient(90deg,#3d1f6b,#9a62d6)}
.nf-bar.st .ico{color:#a5cf63}.nf-bar.st .fl{background:linear-gradient(90deg,#3f6a1d,#9acb4c)}
.nf-bar.low .trk{animation:nfLow .9s ease-in-out infinite}
@keyframes nfLow{0%,100%{box-shadow:inset 0 2px 4px rgba(0,0,0,.8),0 0 0 rgba(255,60,40,0)}50%{box-shadow:inset 0 2px 4px rgba(0,0,0,.8),0 0 12px rgba(255,60,40,.85)}}
.nf-tc{position:absolute;left:50%;top:max(10px,env(safe-area-inset-top));transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;width:clamp(150px,28vw,250px)}
.nf-night{width:100%;padding:7px 14px 8px;border-radius:8px;text-align:center;background:linear-gradient(180deg,rgba(40,28,17,.9),rgba(16,11,6,.88));
border:1px solid var(--line);box-shadow:0 4px 18px rgba(0,0,0,.65),inset 0 0 20px rgba(0,0,0,.5)}
.nf-night .nn{font-family:var(--serif);font-weight:900;font-size:clamp(16px,2.4vw,22px);letter-spacing:.14em;color:var(--ember2);text-shadow:0 0 12px rgba(255,140,50,.6)}
.nf-night .nn em{font-style:normal;color:var(--ink3);font-size:.7em}
.nf-night .ph{font-size:12.5px;color:var(--ink2);margin-top:2px;letter-spacing:.06em}
.nf-night .ph b{color:var(--ink);font-variant-numeric:tabular-nums}
.nf-tod{position:relative;height:6px;margin-top:6px;border-radius:3px;background:linear-gradient(90deg,#ffb04a 0%,#ffd88a 25%,#e8793a 54%,#1a2850 62%,#0a1030 90%,#e98a52 100%);border:1px solid #000;opacity:.9}
.nf-tod i{position:absolute;top:-4px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#fff6d6;box-shadow:0 0 8px 2px rgba(255,230,160,.9);border:1px solid #6b4a22}
.nf-tr{position:absolute;right:max(14px,env(safe-area-inset-right));top:max(12px,env(safe-area-inset-top));width:clamp(190px,22vw,260px);display:flex;flex-direction:column;gap:8px;align-items:stretch}
.nf-fireb{padding:9px 12px;border-radius:8px;background:linear-gradient(180deg,rgba(40,28,17,.9),rgba(16,11,6,.88));border:1px solid var(--line);box-shadow:0 4px 18px rgba(0,0,0,.65)}
.nf-fireb .r1{display:flex;align-items:center;gap:8px;font-family:var(--serif);font-size:12px;letter-spacing:.04em;color:var(--ink);white-space:nowrap}
.nf-fireb .fi{width:20px;height:20px;color:#ff9a3a;filter:drop-shadow(0 0 6px rgba(255,140,50,.9));animation:nfFi 1.2s ease-in-out infinite}
.nf-fireb .fi svg{width:100%;height:100%;fill:currentColor}
@keyframes nfFi{0%,100%{transform:scale(1) rotate(-2deg)}50%{transform:scale(1.14) rotate(3deg)}}
.nf-fireb.out .fi{color:#555;filter:none;animation:none}
.nf-fireb.out .r1{color:#f08a80}
.nf-pips{display:flex;gap:3px;margin-left:auto}
.nf-pips i{width:8px;height:8px;transform:rotate(45deg);border:1px solid #5a3a1c;background:#1b120a}
.nf-pips i.on{background:var(--ember);border-color:#ffd283;box-shadow:0 0 8px var(--ember)}
.nf-fireb .fb{position:relative;height:9px;border-radius:5px;margin-top:7px;background:#0b0704;border:1px solid #4b3520;overflow:hidden}
.nf-fireb .fb i{position:absolute;left:0;top:0;bottom:0;border-radius:4px;background:linear-gradient(90deg,#8c3b0e,#ffb04a);transition:width .3s}
.nf-fireb .fm{display:flex;justify-content:space-between;font-size:11px;color:var(--ink3);margin-top:3px}
.nf-obj{padding:9px 13px 10px;border-radius:6px;background:linear-gradient(180deg,rgba(216,199,157,.92),rgba(190,170,121,.92));color:#2c1d0e;box-shadow:0 4px 14px rgba(0,0,0,.6),inset 0 0 22px rgba(110,70,20,.4);border:1px solid #6b4a22}
.nf-obj b{display:block;font-family:var(--serif);font-size:10.5px;letter-spacing:.25em;color:#7a2c14;margin-bottom:2px}
.nf-obj span{font-size:13px;line-height:1.35;font-weight:600}
.nf-boss{position:absolute;left:50%;top:calc(max(10px,env(safe-area-inset-top)) + 96px);transform:translateX(-50%);width:clamp(220px,46vw,520px);text-align:center;transition:opacity .4s}
.nf-boss .bn{font-family:var(--serif);letter-spacing:.3em;font-size:14px;color:#ffb0a0;text-transform:uppercase;text-shadow:0 0 12px rgba(255,60,30,.8),0 2px 3px #000;margin-bottom:5px}
.nf-boss .bt{height:14px;border-radius:7px;background:#0b0504;border:1px solid #7a2a24;overflow:hidden;box-shadow:0 0 18px rgba(200,40,30,.35),inset 0 2px 4px #000}
.nf-boss .bt i{display:block;height:100%;background:linear-gradient(90deg,#5a0f0c,#d3382c 70%,#ff7a5a);transition:width .2s}
.nf-cross{position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;opacity:.8}
.nf-cross::before{content:'';position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px;border-radius:50%;background:#fff;box-shadow:0 0 5px #000,0 0 9px rgba(255,200,120,.8)}
.nf-cross i{position:absolute;background:rgba(255,236,200,.8);box-shadow:0 0 3px #000}
.nf-cross i:nth-child(1){left:50%;top:0;width:1.5px;height:5px;margin-left:-.75px}.nf-cross i:nth-child(2){left:50%;bottom:0;width:1.5px;height:5px;margin-left:-.75px}
.nf-cross i:nth-child(3){top:50%;left:0;height:1.5px;width:5px;margin-top:-.75px}.nf-cross i:nth-child(4){top:50%;right:0;height:1.5px;width:5px;margin-top:-.75px}
.nf-prompt{position:absolute;left:50%;top:calc(50% + 46px);transform:translate(-50%,6px);opacity:0;transition:opacity .18s,transform .18s;display:flex;align-items:center;gap:10px;
padding:8px 16px 8px 10px;border-radius:24px;background:linear-gradient(180deg,rgba(44,30,17,.92),rgba(18,12,7,.92));border:1px solid var(--gold);box-shadow:0 0 22px rgba(255,148,64,.3),0 4px 14px rgba(0,0,0,.7);
font-size:15px;color:var(--ink);white-space:nowrap;max-width:92vw}
.nf-prompt.on{opacity:1;transform:translate(-50%,0)}
.nf-prompt kbd{background:linear-gradient(180deg,#8a4a1a,#5a2c0e);color:#fff3d6;border-color:#c27a37;font-family:var(--serif)}
.nf-hb{position:absolute;left:50%;bottom:max(12px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:7px;padding:7px 9px;border-radius:10px;
background:linear-gradient(180deg,rgba(40,28,17,.88),rgba(16,11,6,.9));border:1px solid var(--line);box-shadow:0 6px 22px rgba(0,0,0,.7),inset 0 0 18px rgba(0,0,0,.5)}
.nf-hb .nf-it{pointer-events:auto;width:clamp(40px,5.6vw,58px);flex:none;aspect-ratio:1;padding:2px}
.nf-hb .nf-it .ic{font-size:clamp(20px,2.7vw,29px)}
.nf-hb .nf-it .kn{position:absolute;left:5px;top:2px;font-size:10px;color:var(--ink3);font-weight:700}
.nf-hb .nf-it.act{border-color:var(--ember);box-shadow:0 0 16px rgba(255,148,64,.55),inset 0 0 14px rgba(255,148,64,.2)}
.nf-hb .nf-it.act .kn{color:var(--ember2)}
.nf-toasts{position:absolute;left:max(14px,env(safe-area-inset-left));top:clamp(150px,24vh,230px);display:flex;flex-direction:column;gap:7px;max-width:min(360px,60vw)}
.nf-toast{padding:9px 14px;border-radius:6px;border-left:3px solid var(--ember);background:linear-gradient(90deg,rgba(40,28,17,.94),rgba(22,15,8,.8));
box-shadow:0 4px 14px rgba(0,0,0,.6);font-size:14px;color:var(--ink);animation:nfToast .35s ease-out;transition:opacity .5s,transform .5s}
.nf-toast.out{opacity:0;transform:translateX(-24px)}
@keyframes nfToast{from{opacity:0;transform:translateX(-30px)}to{opacity:1;transform:none}}
.nf-banner{position:absolute;left:0;right:0;top:26%;text-align:center;pointer-events:none;opacity:0}
.nf-banner h2{margin:0;font-family:var(--serif);font-weight:900;font-size:clamp(34px,7vw,72px);letter-spacing:.2em;color:var(--ember2);text-shadow:0 0 30px rgba(255,120,30,.8),0 4px 6px #000}
.nf-banner p{margin:6px 0 0;font-family:var(--serif);letter-spacing:.3em;color:var(--ink2);font-size:clamp(12px,1.8vw,16px);text-transform:uppercase;text-shadow:0 2px 4px #000}
.nf-banner.go{animation:nfBan 4.2s ease-out forwards}
@keyframes nfBan{0%{opacity:0;transform:scale(1.12);letter-spacing:.4em}14%{opacity:1;transform:scale(1)}78%{opacity:1}100%{opacity:0}}

/* ---------- кінцеві екрани ---------- */
.nf-end{position:absolute;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;pointer-events:auto;animation:nfFade 1.2s ease-out;
background:radial-gradient(ellipse at 50% 50%,rgba(20,0,0,.5),rgba(0,0,0,.94))}
.nf-end.win{background:radial-gradient(ellipse at 50% 70%,rgba(255,180,70,.32),rgba(8,6,2,.93) 70%)}
.nf-end .in{text-align:center;padding:20px;display:flex;flex-direction:column;gap:16px;align-items:center;animation:nfRise 1s ease-out}
.nf-end h1{margin:0;font-family:var(--serif);font-weight:900;font-size:clamp(32px,7.4vw,84px);letter-spacing:.12em;line-height:1.05;color:#d34a3a;text-shadow:0 0 34px rgba(200,30,20,.7),0 4px 6px #000}
.nf-end.win h1{color:var(--ember2);text-shadow:0 0 40px rgba(255,160,50,.9),0 4px 6px #000}
.nf-end .rs{font-family:var(--serif);color:var(--ink2);letter-spacing:.14em;font-size:clamp(14px,2vw,19px);max-width:620px;line-height:1.6}
.nf-end .st{display:flex;gap:26px;flex-wrap:wrap;justify-content:center;margin:4px 0 6px}
.nf-end .st div{padding:10px 22px;border:1px solid var(--line);border-radius:8px;background:rgba(0,0,0,.45)}
.nf-end .st b{display:block;font-size:30px;font-family:var(--serif);color:var(--ember2)}
.nf-end .st span{font-size:12px;letter-spacing:.2em;color:var(--ink3);text-transform:uppercase}
.nf-end .bts{display:flex;gap:14px;flex-wrap:wrap;justify-content:center;margin-top:8px}

/* ---------- сенсорне керування ---------- */
#nf-touch{position:absolute;inset:0;pointer-events:none}
.nf-tz{position:absolute;pointer-events:auto;touch-action:none}
.nf-tz.l{left:0;top:18%;bottom:0;width:46%}
.nf-tz.r{right:0;top:18%;bottom:0;width:54%}
.nf-js{position:absolute;width:132px;height:132px;margin:-66px 0 0 -66px;border-radius:50%;border:2px solid rgba(217,170,92,.55);
background:radial-gradient(circle,rgba(40,26,14,.35),rgba(10,6,3,.55));box-shadow:0 0 20px rgba(0,0,0,.6),inset 0 0 22px rgba(0,0,0,.5);opacity:.5;pointer-events:none;transition:opacity .2s}
.nf-js.on{opacity:1}
.nf-js .kn{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#7a5430,#3a2412 70%);border:2px solid var(--gold);box-shadow:0 4px 12px rgba(0,0,0,.7),0 0 14px rgba(255,148,64,.35)}
.nf-tb{position:absolute;pointer-events:auto;touch-action:none;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-direction:column;
border:2px solid var(--line);background:radial-gradient(circle at 38% 30%,rgba(90,60,32,.82),rgba(26,17,9,.86));box-shadow:0 4px 14px rgba(0,0,0,.7),inset 0 0 14px rgba(0,0,0,.5);
color:var(--ink);font-size:11px;font-family:var(--serif);letter-spacing:.06em;text-transform:uppercase;width:var(--s,54px);height:var(--s,54px)}
.nf-tb svg{width:46%;height:46%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.nf-tb.dn{border-color:var(--ember);box-shadow:0 0 22px rgba(255,148,64,.7),inset 0 0 14px rgba(255,148,64,.3);transform:scale(.94)}
.nf-tb.act{border-color:var(--ember);color:var(--ember2);box-shadow:0 0 18px rgba(255,148,64,.55)}
.nf-tb.atk{--s:76px;right:max(16px,env(safe-area-inset-right));bottom:calc(max(12px,env(safe-area-inset-bottom)) + 70px);border-color:#b8452f;color:#ffb8a0}
.nf-tb.itx{--s:58px;right:calc(max(16px,env(safe-area-inset-right)) + 88px);bottom:calc(max(12px,env(safe-area-inset-bottom)) + 74px);color:var(--ember2)}
.nf-tb.jmp{--s:52px;right:calc(max(16px,env(safe-area-inset-right)) + 12px);bottom:calc(max(12px,env(safe-area-inset-bottom)) + 156px)}
.nf-tb.spr{--s:50px;right:calc(max(16px,env(safe-area-inset-right)) + 82px);bottom:calc(max(12px,env(safe-area-inset-bottom)) + 140px)}
.nf-tb.sm{--s:42px}
.nf-tcol{position:absolute;right:max(10px,env(safe-area-inset-right));top:calc(max(10px,env(safe-area-inset-top)) + 4px);display:none;flex-direction:column;gap:8px}
body.nf-touch .nf-tcol{display:flex}
.nf-tcol .nf-tb{position:relative}

body.nf-touch .nf-tr{top:calc(max(10px,env(safe-area-inset-top)) + 100px);width:clamp(160px,34vw,230px)}
body.nf-touch .nf-tl{width:clamp(150px,30vw,230px)}
body.nf-touch .nf-hb{bottom:max(8px,env(safe-area-inset-bottom))}
body.nf-touch .nf-hb .nf-it{width:44px}
body.nf-touch .nf-cross{opacity:.6}
body.nf-touch .nf-toasts{left:auto;right:max(60px,env(safe-area-inset-right));top:auto;bottom:240px;align-items:flex-end}

@media (max-width:760px){
.nf-inv,.nf-craft,.nf-how{grid-template-columns:1fr}
.nf-row>label{width:100%}
.nf-bar .trk{height:13px}
.nf-bar .ico{width:22px;height:22px}.nf-bar .ico svg{width:13px;height:13px}
.nf-tl{width:150px;gap:5px}
.nf-nightt{font-size:14px}
.nf-obj{padding:6px 10px}.nf-obj span{font-size:12px}
.nf-fireb{padding:7px 9px}
.nf-tc{width:132px}
.nf-night{padding:5px 8px 6px}
.nf-boss{top:calc(max(10px,env(safe-area-inset-top)) + 88px)}
.nf-btn.wide{min-width:240px}
.nf-detail{min-height:0}
.nf-detail .big{font-size:38px}
}
@media (max-width:760px) and (orientation:portrait){
.nf-tr{top:calc(max(10px,env(safe-area-inset-top)) + 92px)!important;width:min(215px,56vw)!important;left:auto}
.nf-tr .nf-obj{display:block}
.nf-toasts{top:auto;bottom:calc(max(12px,env(safe-area-inset-bottom)) + 260px);left:max(14px,env(safe-area-inset-left))}
body.nf-touch .nf-toasts{right:auto;left:14px;align-items:flex-start;bottom:270px}
}
@media (max-height:520px){
.nf-menu-c{flex-direction:row;gap:30px;flex-wrap:wrap}
.nf-title h1{font-size:clamp(34px,10vh,70px)}
.nf-title .sub{display:none}
.nf-menu-btns{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.nf-btn{padding:9px 22px;font-size:13px;letter-spacing:.06em}.nf-btn.wide{min-width:0}
.nf-menu-foot{display:none}
.nf-panel>.nf-ph{padding:8px 16px}.nf-pb{padding:10px 16px}
.nf-tl{gap:4px;width:170px}.nf-bar .trk{height:12px}
.nf-boss{top:84px}
.nf-prompt{top:calc(50% + 30px)}
.nf-fire{width:50px;height:70px}
.nf-hb .nf-it{width:40px}
.nf-moon{width:56px;height:56px}
.nf-tb.atk{--s:68px;bottom:calc(max(10px,env(safe-area-inset-bottom)) + 24px)}
.nf-tb.itx{--s:52px;bottom:calc(max(10px,env(safe-area-inset-bottom)) + 26px);right:calc(max(16px,env(safe-area-inset-right)) + 82px)}
.nf-tb.jmp{--s:48px;bottom:calc(max(10px,env(safe-area-inset-bottom)) + 100px);right:calc(max(16px,env(safe-area-inset-right)) + 14px)}
.nf-tb.spr{--s:46px;bottom:calc(max(10px,env(safe-area-inset-bottom)) + 96px);right:calc(max(16px,env(safe-area-inset-right)) + 80px)}
body.nf-touch .nf-tr{top:calc(max(10px,env(safe-area-inset-top)) + 4px);right:70px;width:190px}
body.nf-touch .nf-toasts{bottom:auto;top:90px;left:14px;right:auto;align-items:flex-start}
.nf-end .st b{font-size:22px}.nf-end h1{font-size:clamp(28px,9vh,60px)}
}

.nf-how p+h3,.nf-how ul+h3{margin-top:14px}
.nf-banner{top:34%}
body.nf-touch .nf-obj span{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
body.nf-touch .nf-tl{width:136px}
@media (orientation:portrait){
body.nf-touch .nf-tc{left:auto;right:60px;transform:none;width:124px}
body.nf-touch .nf-tr{left:14px!important;right:60px!important;width:auto!important;top:calc(max(10px,env(safe-area-inset-top)) + 150px)!important}
body.nf-touch .nf-boss{left:14px;right:60px;width:auto;transform:none;top:calc(max(10px,env(safe-area-inset-top)) + 300px)}
body.nf-touch .nf-toasts{top:calc(max(10px,env(safe-area-inset-top)) + 330px)!important;bottom:auto!important;left:14px!important;right:auto!important;align-items:flex-start}
}
@media (orientation:landscape){
body.nf-touch .nf-tl{width:150px}
body.nf-touch .nf-tr{top:calc(max(10px,env(safe-area-inset-top)) + 4px)!important;right:62px!important;left:auto!important;width:180px!important}
body.nf-touch .nf-toasts{top:128px!important;bottom:auto!important;left:50%!important;right:auto!important;transform:translateX(-50%);align-items:center}
body.nf-touch .nf-boss{top:84px}
body.nf-touch .nf-obj span{-webkit-line-clamp:2;font-size:11px}
body.nf-touch .nf-obj{padding:5px 9px}
body.nf-touch .nf-fireb{padding:5px 9px}
body.nf-touch .nf-fireb .fb{margin-top:4px}
body.nf-touch .nf-tr{gap:5px}
body.nf-touch .nf-fireb .r1{font-size:11px;letter-spacing:0;gap:6px}
body.nf-touch .nf-pips{gap:2px}
body.nf-touch .nf-tcol .nf-tb.sm{--s:38px}
body.nf-touch .nf-tcol{gap:6px}
body.nf-touch .nf-js{width:112px;height:112px;margin:-56px 0 0 -56px}
body.nf-touch .nf-tb.atk{--s:64px;bottom:18px}
body.nf-touch .nf-tb.itx{--s:50px;bottom:24px;right:calc(max(16px,env(safe-area-inset-right)) + 84px)}
body.nf-touch .nf-tb.jmp{--s:46px;bottom:92px;right:calc(max(16px,env(safe-area-inset-right)) + 10px)}
body.nf-touch .nf-tb.spr{--s:44px;bottom:80px;right:calc(max(16px,env(safe-area-inset-right)) + 76px)}
}
.nf-end{background:radial-gradient(ellipse at 50% 50%,rgba(20,0,0,.8),rgba(0,0,0,.97))}
.nf-end.win{background:radial-gradient(ellipse at 50% 70%,rgba(255,180,70,.32),rgba(8,6,2,.97) 70%)}
@media (prefers-reduced-motion:reduce){#nf-ui *{animation-duration:0s!important}}
`;

/* ==========================================================================
   UI : логіка
   ========================================================================== */
const UI = NF.ui = NF.ui || {};
const $ = (sel, root) => (root || document).querySelector(sel);
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
const SVG = {
  hp: '<svg viewBox="0 0 24 24"><path d="M12 21s-8.5-5.4-8.5-11.4A4.6 4.6 0 0 1 12 7.4a4.6 4.6 0 0 1 8.5 2.2C20.5 15.6 12 21 12 21z"/></svg>',
  hu: '<svg viewBox="0 0 24 24"><path d="M15.5 2.5a6 6 0 0 0-5 9.3L4.9 17.4a2.2 2.2 0 1 0-1.8 3.5 2.2 2.2 0 0 0 3.5-1.8l5.6-5.6A6 6 0 1 0 15.5 2.5z"/></svg>',
  wa: '<svg viewBox="0 0 24 24"><path d="M12.3 1.8c1 4.4 6.2 6.6 6.2 12.2a6.5 6.5 0 0 1-13 0c0-3.1 1.8-4.8 3.1-7.2.4 1.5 1 2.3 2.1 2.6-.1-3 .2-5.4 1.6-7.6z"/></svg>',
  fe: '<svg viewBox="0 0 24 24"><path d="M12 4.5C6.2 4.5 2 12 2 12s4.2 7.5 10 7.5S22 12 22 12 17.8 4.5 12 4.5zm0 12a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm0-2.4a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2z"/></svg>',
  st: '<svg viewBox="0 0 24 24"><path d="M13.5 2 4.5 13.5h6L9 22l10.5-12.5h-6.3z"/></svg>',
  fire: '<svg viewBox="0 0 24 24"><path d="M12.3 1.8c1 4.4 6.2 6.6 6.2 12.2a6.5 6.5 0 0 1-13 0c0-3.1 1.8-4.8 3.1-7.2.4 1.5 1 2.3 2.1 2.6-.1-3 .2-5.4 1.6-7.6z"/></svg>'
};
const TSVG = {
  atk: '<svg viewBox="0 0 24 24"><path d="M5 19 17 7M14 4l6-1-1 6M5 19l-1.5 1.5M8 16l-3 3"/></svg>',
  itx: '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.4L19 9l-4 3.6 1.2 5.4L12 15.2 7.8 18l1.2-5.4L5 9l5.2-.6z"/></svg>',
  jmp: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  spr: '<svg viewBox="0 0 24 24"><path d="M13 3 5 14h6l-1 7 8-11h-6z"/></svg>',
  inv: '<svg viewBox="0 0 24 24"><path d="M6 8h12l1 12H5L6 8zM9 8V6a3 3 0 0 1 6 0v2M9 13h6"/></svg>',
  cr: '<svg viewBox="0 0 24 24"><path d="M14 5l5 5-9 9H5v-5l9-9zM12 7l5 5"/></svg>',
  ps: '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg>'
};

/* ---------- предмети ---------- */
const ITEMS = {
  wood: { name: 'Дрова', icon: '🪵', desc: 'Сухі колоди. Паливо для багаття та основа для майже всього.' },
  stone: { name: 'Камінь', icon: '🪨', desc: 'Важкий сірий камінь. Для знарядь і міцних споруд.' },
  fiber: { name: 'Волокно', icon: '🌿', desc: 'Міцні рослинні волокна: для мотузок і зв\'язування.' },
  berry: { name: 'Ягоди', icon: '🫐', desc: 'Лісові ягоди. Трохи втамовують голод.' },
  mushroom: { name: 'Гриб', icon: '🍄', desc: 'Лісовий гриб. Краще їсти засмаженим.' },
  meat: { name: 'Сире м\'ясо', icon: '🥩', desc: 'Свіжа здобич. Засмаж на багатті, поки не зіпсувалось.' },
  cooked_meat: { name: 'Смажене м\'ясо', icon: '🍖', desc: 'Ситна гаряча їжа. Добре втамовує голод і зігріває.' },
  scrap: { name: 'Металобрухт', icon: '🔩', desc: 'Іржаві уламки: цвяхи, скоби, шматки заліза.' },
  coal: { name: 'Вугілля', icon: '⚫', desc: 'Чорне вугілля. Горить довго та гаряче.' },
  ore: { name: 'Руда', icon: '💎', desc: 'Сира руда з прожилками металу.' },
  bandage: { name: 'Пов\'язка', icon: '🩹', desc: 'Зупиняє кровотечу та повертає трохи здоров\'я.' },
  medkit: { name: 'Аптечка', icon: '🧰', desc: 'Повне лікування для найтемніших ночей.' },
  cloth: { name: 'Тканина', icon: '🧵', desc: 'Клаптики тканини: на пов\'язки та смолоскипи.' },
  axe: { name: 'Сокира', icon: '🪓', desc: 'Рубає дерева та відганяє вовків.' },
  pickaxe: { name: 'Кирка', icon: '⛏️', desc: 'Для каменю та руди.' },
  spear: { name: 'Спис', icon: '🔱', desc: 'Далекий і влучний удар.' },
  club: { name: 'Кийок', icon: '🏏', desc: 'Важкий і грізний.' },
  torch: { name: 'Смолоскип', icon: '🔥', desc: 'Світить у темряві й тримає тварин на відстані.' },
  fists: { name: 'Кулаки', icon: '✊', desc: 'Коли більше нічого немає.' }
};
function itemInfo(id) {
  const g = (NF.game && NF.game.items && NF.game.items[id]) || (NF.items && NF.items[id]) || null;
  const f = ITEMS[id] || {};
  return { id: id, name: (g && g.name) || f.name || id, icon: (g && (g.icon || g.emoji)) || f.icon || '❖', desc: (g && g.desc) || f.desc || '' };
}
function countOf(id) {
  try { if (NF.game && typeof NF.game.count === 'function') return NF.game.count(id) | 0; } catch (e) {}
  const inv = NF.state && NF.state.inv; return inv && inv[id] ? inv[id] | 0 : 0;
}
function slotId(v) { return v == null ? null : (typeof v === 'string' ? v : (v.id || v.type || null)); }

/* ---------- налаштування ---------- */
const SET = { quality: NF.cfg.quality || 'medium', sens: 1, fov: 70 };
{ const s = readSet(); if (s.quality) SET.quality = s.quality; if (typeof s.sens === 'number') SET.sens = s.sens; if (typeof s.fov === 'number') SET.fov = s.fov; }
function applySettings() {
  NF.cfg.quality = SET.quality; NF.cfg.sens = SET.sens; NF.cfg.fov = SET.fov;
  try { NF.emit('settings', { quality: SET.quality, sens: SET.sens, fov: SET.fov }); } catch (e) {}
  try { if (NF.core && NF.core.camera && NF.core.camera.fov != null) { NF.core.camera.fov = SET.fov; NF.core.camera.updateProjectionMatrix(); } } catch (e) {}
}

/* ---------- стан інтерфейсу ---------- */
let root, menuEl, hudEl, ovEl, touchEl, built = false;
let menuOpen = true, panelId = null, panelOpts = null, endShown = false, pausedByUI = false, coreStarted = false;
let isTouch = false;
const C = {};   // кеш значень HUD
const T = { acc: 0, hit: 0, obj: 0, panelRefresh: 0, lastToggle: {} };
const click = () => { try { NF.emit('sfx', { name: 'ui_click' }); } catch (e) {} };

function btn(label, cls, fn) {
  const b = el('button', 'nf-btn ' + (cls || ''), label); b.type = 'button';
  b.addEventListener('click', function (ev) { ev.stopPropagation(); click(); if (fn) fn(ev); });
  b.addEventListener('mouseenter', function () { /* тихий відгук не потрібен */ });
  return b;
}
function setPaused(v) {
  const S = NF.state;
  if (S) S.paused = !!v;
  try { NF.emit('pause', !!v); } catch (e) {}
}
function exitLock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {} }

/* ---------- ліс-силует ---------- */
function rng(seed) { let s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function forestSVG(seed, n, hMin, hMax, fill, gapCenter) {
  const r = rng(seed); let d = '';
  const W = 1600, H = 400;
  for (let i = 0; i < n; i++) {
    let x = (i + 0.5) / n * W + (r() - 0.5) * 60;
    if (gapCenter && Math.abs(x - W / 2) < gapCenter) x += (x < W / 2 ? -1 : 1) * gapCenter * 0.8;
    const h = hMin + r() * (hMax - hMin), w = h * (0.28 + r() * 0.1), base = H, tiers = 5 + ((r() * 3) | 0);
    d += 'M' + (x - w * 0.05).toFixed(1) + ' ' + base + 'L' + (x - w * 0.05).toFixed(1) + ' ' + (base - h * 0.14).toFixed(1);
    let y = base - h * 0.12;
    const left = [], right = [];
    for (let t = 0; t < tiers; t++) {
      const k = t / tiers, tw = w * (1 - k * 0.78) * (0.85 + r() * 0.3), ty = y - h * (0.88 / tiers);
      left.push([x - tw, y]); right.push([x + tw, y]);
      left.push([x - tw * 0.45, ty + 4]); right.push([x + tw * 0.45, ty + 4]);
      y = ty;
    }
    d += 'L' + left.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'L' + x.toFixed(1) + ' ' + (base - h).toFixed(1) + 'L' +
      right.reverse().map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'L' + (x + w * 0.05).toFixed(1) + ' ' + (base - h * 0.14).toFixed(1) + 'L' + (x + w * 0.05).toFixed(1) + ' ' + base + 'Z';
  }
  return '<svg viewBox="0 0 1600 400" preserveAspectRatio="xMidYMax slice"><rect x="0" y="388" width="1600" height="12" fill="' + fill + '"/><path d="' + d + '" fill="' + fill + '"/></svg>';
}
function starShadow(n, seed, maxW, maxH) {
  const r = rng(seed), a = [];
  for (let i = 0; i < n; i++) {
    const x = (r() * 100).toFixed(1), y = (r() * 62).toFixed(1), s = r() < 0.15 ? 2 : 0, o = (0.4 + r() * 0.6).toFixed(2);
    a.push('calc(' + x + 'vw) calc(' + y + 'vh) 0 ' + s + 'px rgba(255,248,225,' + o + ')');
  }
  return a.join(',');
}

/* ---------- побудова меню ---------- */
function buildMenu() {
  menuEl = el('div'); menuEl.id = 'nf-menu';
  const L = (c, html) => { const d = el('div', 'layer ' + (c || ''), html || ''); menuEl.appendChild(d); return d; };
  L('nf-sky');
  const s1 = el('div', 'nf-stars'); s1.style.boxShadow = starShadow(70, 11); const s2 = el('div', 'nf-stars2'); s2.style.boxShadow = starShadow(55, 29);
  const ls = L(); ls.appendChild(s1); ls.appendChild(s2);
  L('', '<div class="nf-moon"></div>');
  L('nf-fog a');
  L('nf-forest far sway', forestSVG(7, 30, 110, 240, '#10202a'));
  L('nf-fog b');
  L('nf-forest mid sway', forestSVG(23, 18, 170, 330, '#091117', 170));
  L('nf-glow');
  L('nf-forest near', forestSVG(61, 9, 250, 400, '#030608', 230));
  L('nf-fog c');
  const fire = L('', '<div class="nf-fire"><b></b><i></i><i></i><i></i><i></i></div>');
  const r = rng(5);
  for (let i = 0; i < 12; i++) {
    const sp = el('div', 'nf-spark'); sp.style.left = (50 + (r() - 0.5) * 3) + '%'; sp.style.setProperty('--dx', ((r() - 0.5) * 120).toFixed(0) + 'px');
    sp.style.animationDelay = (-r() * 3.6).toFixed(2) + 's'; sp.style.animationDuration = (2.6 + r() * 2.4).toFixed(2) + 's'; fire.appendChild(sp);
  }
  const ff = L();
  for (let i = 0; i < 14; i++) {
    const f = el('div', 'nf-ff'); f.style.left = (r() * 100) + '%'; f.style.top = (45 + r() * 45) + '%';
    f.style.setProperty('--dx', ((r() - 0.5) * 160).toFixed(0) + 'px'); f.style.setProperty('--dy', ((r() - 0.5) * 100).toFixed(0) + 'px');
    f.style.animationDelay = (-r() * 11).toFixed(1) + 's'; f.style.animationDuration = (8 + r() * 8).toFixed(1) + 's'; ff.appendChild(f);
  }
  L('nf-vig'); L('nf-grain');
  const c = el('div', 'nf-menu-c'); menuEl.appendChild(c);
  c.appendChild(el('div', 'nf-title', '<div class="sub">Гра на виживання</div><h1>99 НОЧЕЙ<small>У ЛІСІ</small></h1><div class="nf-orn"><span></span></div>'));
  const bs = el('div', 'nf-menu-btns'); c.appendChild(bs);
  UI._menuBtns = bs;
  UI.refreshMenu = function () {
    bs.innerHTML = '';
    let has = false; try { has = !!(NF.game && NF.game.hasSave && NF.game.hasSave()); } catch (e) {}
    const add = b => { b.style.pointerEvents = 'auto'; bs.appendChild(b); };
    if (has) { add(btn('Продовжити', 'primary wide', () => startGame(false))); add(btn('Нова гра', 'wide', () => startGame(true))); }
    else add(btn('Нова гра', 'primary wide', () => startGame(true)));
    add(btn('Налаштування', 'wide', () => openPanel('settings', { fromMenu: true })));
    add(btn('Як грати', 'wide', () => openPanel('how', { fromMenu: true })));
  };
  UI.refreshMenu();
  c.appendChild(el('div', 'nf-menu-foot', 'Збережи вогонь. Врятуй дітей. Дочекайся світанку.'));
  root.appendChild(menuEl);
}

/* ---------- побудова HUD ---------- */
function bar(cls, icon, label) {
  const b = el('div', 'nf-bar ' + cls, '<div class="ico">' + SVG[cls === 'hp' ? 'hp' : cls === 'hu' ? 'hu' : cls === 'wa' ? 'wa' : cls === 'fe' ? 'fe' : 'st'] + '</div><div class="trk" title="' + label + '"><div class="fl"></div><div class="tx"></div></div>');
  return { el: b, fl: $('.fl', b), tx: $('.tx', b) };
}
let H = {};
function buildHud() {
  hudEl = el('div'); hudEl.id = 'nf-hud';
  ['low', 'fear', 'hit'].forEach(k => { const v = el('div', 'nf-vgn'); v.id = 'nf-' + k; hudEl.appendChild(v); });
  hudEl.appendChild(el('div', 'nf-cross', '<i></i><i></i><i></i><i></i>'));
  const tl = el('div', 'nf-tl'); hudEl.appendChild(tl);
  H.hp = bar('hp', 0, 'Здоров\'я'); H.hu = bar('hu', 0, 'Ситість'); H.wa = bar('wa', 0, 'Тепло'); H.fe = bar('fe', 0, 'Страх'); H.st = bar('st', 0, 'Витривалість');
  [H.hp, H.hu, H.wa, H.fe, H.st].forEach(b => tl.appendChild(b.el));
  const tc = el('div', 'nf-tc'); hudEl.appendChild(tc);
  tc.innerHTML = '<div class="nf-night"><div class="nn">НІЧ <span id="nf-n1">1</span><em> / <span id="nf-n2">99</span></em></div><div class="ph"><span id="nf-ph">День</span> · <b id="nf-clk">06:00</b></div><div class="nf-tod"><i id="nf-todm"></i></div></div>';
  H.boss = el('div', 'nf-boss nf-hide', '<div class="bn">Рогатий</div><div class="bt"><i></i></div>'); hudEl.appendChild(H.boss);
  const tr = el('div', 'nf-tr'); hudEl.appendChild(tr);
  H.fire = el('div', 'nf-fireb', '<div class="r1"><div class="fi">' + SVG.fire + '</div><span id="nf-fl">Багаття</span><div class="nf-pips"><i></i><i></i><i></i><i></i><i></i></div></div><div class="fb"><i></i></div><div class="fm"><span>Паливо</span><span id="nf-ft">0</span></div>');
  tr.appendChild(H.fire);
  H.obj = el('div', 'nf-obj', '<b>ЦІЛЬ</b><span>…</span>'); tr.appendChild(H.obj);
  H.toasts = el('div', 'nf-toasts'); hudEl.appendChild(H.toasts);
  H.prompt = el('div', 'nf-prompt'); hudEl.appendChild(H.prompt);
  H.banner = el('div', 'nf-banner', '<h2></h2><p></p>'); hudEl.appendChild(H.banner);
  H.hb = el('div', 'nf-hb'); hudEl.appendChild(H.hb);
  H.slots = [];
  for (let i = 0; i < 5; i++) {
    const s = el('div', 'nf-it', '<span class="kn">' + (i + 1) + '</span><span class="ic"></span><span class="ct"></span>');
    s.addEventListener('pointerdown', function (e) { e.stopPropagation(); if (NF.input && NF.input.pressed) NF.input.pressed['slot' + (i + 1)] = true; click(); });
    H.hb.appendChild(s); H.slots.push({ el: s, ic: $('.ic', s), ct: $('.ct', s) });
  }
  H.pips = hudEl.querySelectorAll('.nf-pips i');
  root.appendChild(hudEl);
}

/* ---------- панелі ---------- */
const TITLES = { inventory: 'Інвентар', craft: 'Крафт', how: 'Щоденник мандрівника', settings: 'Налаштування', pause: 'Пауза' };
function openPanel(id, opts) {
  opts = opts || {};
  if (!built) return;
  const wasOpen = !!panelId;
  panelId = id; panelOpts = opts;
  exitLock();
  ovEl.innerHTML = ''; ovEl.classList.remove('nf-hide');
  const p = el('div', 'nf-panel' + (id === 'pause' ? ' narrow' : ''));
  const hd = el('div', 'nf-ph', '<h2>' + TITLES[id] + '</h2>');
  const x = el('button', 'x', '✕'); x.type = 'button'; x.title = 'Закрити'; x.addEventListener('click', function () { click(); closePanel(); });
  hd.appendChild(x); p.appendChild(hd);
  const body = el('div', 'nf-pb'); p.appendChild(body);
  ovEl.appendChild(p);
  ovEl._body = body; ovEl._panel = p;
  if (!opts.fromMenu && !pausedByUI && !wasOpen) { pausedByUI = true; setPaused(true); }
  ({ inventory: buildInventory, craft: buildCraft, how: buildHow, settings: buildSettings, pause: buildPause })[id](body, p);
  updateTouchVis();
}
function closePanel() {
  if (!panelId) return;
  const opts = panelOpts || {}; const id = panelId;
  panelId = null; panelOpts = null; ovEl.classList.add('nf-hide'); ovEl.innerHTML = ''; C.invSig = C.craftSig = null;
  if (opts.back) { opts.back(); return; }
  if (pausedByUI) { pausedByUI = false; setPaused(false); }
  updateTouchVis();
}
function togglePanel(id) {
  if (menuOpen || endShown) return;
  const nowT = performance.now(); if (T.lastToggle[id] && nowT - T.lastToggle[id] < 220) return; T.lastToggle[id] = nowT;
  if (panelId === id) closePanel(); else if (!panelId || panelId === 'pause' || true) { if (panelId) { const keep = pausedByUI; panelId = null; pausedByUI = keep; } openPanel(id); }
}

function itemCard(id, count, cls) {
  const it = itemInfo(id);
  const d = el('div', 'nf-it ' + (cls || ''), '<span class="ic">' + it.icon + '</span><span class="nm">' + it.name + '</span>' + (count != null ? '<span class="ct">' + count + '</span>' : ''));
  d.title = it.name; return d;
}
function buildInventory(body) {
  const S = NF.state || {}, inv = S.inv || {};
  const ids = Object.keys(inv).filter(k => inv[k] > 0);
  let sel = C.invSel && inv[C.invSel] > 0 ? C.invSel : (ids[0] || null);
  const wrap = el('div', 'nf-inv'); body.appendChild(wrap);
  const left = el('div'); left.appendChild(el('div', 'nf-sh', 'Рюкзак')); const grid = el('div', 'nf-grid'); left.appendChild(grid); wrap.appendChild(left);
  const det = el('div', 'nf-detail'); wrap.appendChild(det);
  function drawDetail() {
    det.innerHTML = '';
    if (!sel) { det.innerHTML = '<div class="big">🎒</div><h3>Порожньо</h3><p>Збирай дрова, камінь і ягоди: рубай дерева, обшукуй покинуті табори.</p>'; return; }
    const it = itemInfo(sel);
    det.innerHTML = '<div class="big">' + it.icon + '</div><h3>' + it.name + ' × ' + (inv[sel] | 0) + '</h3><p>' + (it.desc || '') + '</p>';
    const slots = S.slots || []; let si = -1; for (let i = 0; i < slots.length; i++) if (slotId(slots[i]) === sel) si = i;
    const b = btn(si >= 0 ? 'Використати' : 'Використати', 'primary sm', function () {
      try { if (NF.game && NF.game.use) { NF.game.use(si >= 0 ? si : sel); } } catch (e) { console.warn(e); }
      refreshInv();
    });
    b.style.pointerEvents = 'auto'; b.style.alignSelf = 'center'; det.appendChild(b);
  }
  function draw() {
    grid.innerHTML = '';
    if (!ids.length) grid.appendChild(el('div', 'nf-empty', 'Рюкзак порожній.<br>Збери перші ресурси: дерево, камінь, ягоди.'));
    ids.forEach(id => {
      const c = itemCard(id, inv[id], id === sel ? 'sel' : ''); c.addEventListener('click', function () { click(); sel = id; C.invSel = id; refreshInv(true); });
      grid.appendChild(c);
    });
    drawDetail();
  }
  function refreshInv() { ovEl._rebuild && ovEl._rebuild(); }
  draw();
  // хотбар
  const sr = el('div'); sr.appendChild(el('div', 'nf-sh', 'Швидкі слоти (клавіші 1–5)')); sr.style.marginTop = '16px';
  const row = el('div', 'nf-slotrow'); row.style.marginTop = '0'; row.style.borderTop = '0'; row.style.paddingTop = '0';
  const slots = S.slots || [];
  for (let i = 0; i < 5; i++) {
    const id = slotId(slots[i]);
    const c = id ? itemCard(id, inv[id] | 0, S.held === id ? 'sel' : '') : el('div', 'nf-it', '<span class="ic" style="opacity:.2">·</span>');
    c.insertAdjacentHTML('afterbegin', '<span style="position:absolute;left:6px;top:3px;font-size:10px;color:var(--ink3);font-weight:700">' + (i + 1) + '</span>');
    c.addEventListener('click', function () { click(); if (NF.input && NF.input.pressed) NF.input.pressed['slot' + (i + 1)] = true; });
    row.appendChild(c);
  }
  sr.appendChild(row); body.appendChild(sr);
  body.appendChild(el('div', 'nf-hint', 'Закрити: <kbd>I</kbd> або <kbd>Esc</kbd>'));
  ovEl._rebuild = function () { if (panelId !== 'inventory') return; const y = body.scrollTop; body.innerHTML = ''; buildInventory(body); body.scrollTop = y; };
}

function buildCraft(body) {
  const recipes = (NF.game && NF.game.recipes) || [];
  const wrap = el('div', 'nf-craft'); body.appendChild(wrap);
  const list = el('div', 'nf-rl'); wrap.appendChild(list);
  const det = el('div', 'nf-detail'); wrap.appendChild(det);
  if (!recipes.length) { list.innerHTML = '<div class="nf-empty">Рецептів поки немає.</div>'; }
  let sel = recipes.find(r => r.id === C.craftSel) ? C.craftSel : (recipes[0] && recipes[0].id);
  const can = r => { try { return !!(NF.game.canCraft && NF.game.canCraft(r.id)); } catch (e) { return false; } };
  const fireNear = () => { const f = NF.state && NF.state.fire; const pp = NF.core && NF.core.player && NF.core.player.pos; if (!f || !f.pos || !pp) return true; const dx = f.pos.x - pp.x, dz = f.pos.z - pp.z; return Math.sqrt(dx * dx + dz * dz) < (f.radius || 12) + 2; };
  recipes.forEach(r => {
    const ok = can(r);
    const c = el('div', 'nf-rc' + (ok ? ' ok' : '') + (r.id === sel ? ' sel' : ''),
      '<span class="ic">' + (r.icon || itemInfo(r.id).icon) + '</span><div class="t"><b>' + r.name + '</b><span>' +
      Object.keys(r.cost || {}).map(k => itemInfo(k).icon + '×' + r.cost[k]).join('  ') + '</span></div><span class="dot"></span>');
    c.addEventListener('click', function () { click(); C.craftSel = r.id; ovEl._rebuild(); });
    list.appendChild(c);
  });
  const r = recipes.find(x => x.id === sel);
  if (!r) det.innerHTML = '<div class="big">⚒️</div><h3>Верстак</h3><p>Обери рецепт зі списку ліворуч.</p>';
  else {
    const ok = can(r);
    det.innerHTML = '<div class="big">' + (r.icon || '⚒️') + '</div><h3>' + r.name + '</h3><p>' + (r.desc || '') + '</p>';
    const costs = el('div', 'nf-costs');
    Object.keys(r.cost || {}).forEach(k => {
      const need = r.cost[k], have = countOf(k), it = itemInfo(k), good = have >= need;
      costs.appendChild(el('div', 'nf-cost ' + (good ? 'ok' : 'no'), '<span class="ic">' + it.icon + '</span><span class="n">' + it.name + '</span><span class="q">' + have + ' / ' + need + '</span>'));
    });
    det.appendChild(costs);
    if (r.needsFire) { const near = fireNear(); det.appendChild(el('div', 'nf-warn' + (near ? '' : ' bad'), near ? '🔥 Потрібне багаття поруч: ти біля вогню' : '🔥 Потрібне багаття поруч: підійди ближче до вогню')); }
    const b = btn('Створити', 'primary' + (ok ? '' : ' off'), function () {
      if (!can(r)) return;
      try { NF.game.craft(r.id); } catch (e) { console.warn(e); }
      ovEl._rebuild();
    });
    b.style.pointerEvents = 'auto'; b.style.alignSelf = 'center'; b.style.marginTop = 'auto'; if (!ok) b.setAttribute('aria-disabled', 'true');
    det.appendChild(b);
  }
  body.appendChild(el('div', 'nf-hint', 'Закрити: <kbd>C</kbd> або <kbd>Esc</kbd>'));
  C.craftSig = craftSig();
  ovEl._rebuild = function () { if (panelId !== 'craft') return; const y = body.scrollTop; body.innerHTML = ''; buildCraft(body); body.scrollTop = y; };
}
function craftSig() {
  const S = NF.state || {}, inv = S.inv || {};
  return JSON.stringify(inv) + (S.fire ? Math.round(((S.fire.pos && NF.core && NF.core.player && NF.core.player.pos) ? 1 : 0)) : '');
}

function slider(label, val, min, max, step, fmt, onInput) {
  const row = el('div', 'nf-row'); row.appendChild(el('label', '', label));
  const r = el('input', 'nf-rng'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val;
  const v = el('span', 'val', fmt(val));
  const paint = () => { r.style.setProperty('--p', ((r.value - min) / (max - min) * 100) + '%'); };
  r.addEventListener('input', function () { v.textContent = fmt(+r.value); paint(); onInput(+r.value); });
  r.addEventListener('change', click);
  paint(); row.appendChild(r); row.appendChild(v); return row;
}
function buildSettings(body) {
  const f = el('div', 'nf-set'); body.appendChild(f);
  const q = el('div', 'nf-row'); q.appendChild(el('label', '', 'Якість графіки'));
  const seg = el('div', 'nf-seg'); q.appendChild(seg);
  [['low', 'Низька'], ['medium', 'Середня'], ['high', 'Висока']].forEach(a => {
    const b = el('button', SET.quality === a[0] ? 'on' : '', a[1]); b.type = 'button';
    b.addEventListener('click', function () {
      click(); SET.quality = a[0]; writeSet({ quality: SET.quality }); applySettings();
      Array.prototype.forEach.call(seg.children, c => c.classList.remove('on')); b.classList.add('on');
    });
    seg.appendChild(b);
  });
  f.appendChild(q);
  f.appendChild(slider('Гучність музики', Math.round(A.getMusic() * 100), 0, 100, 1, v => v + '%', v => A.setMusic(v / 100)));
  f.appendChild(slider('Гучність ефектів', Math.round(A.getSfx() * 100), 0, 100, 1, v => v + '%', v => { A.setSfx(v / 100); }));
  f.appendChild(slider('Чутливість миші', SET.sens, 0.3, 3, 0.05, v => v.toFixed(2) + '×', v => { SET.sens = v; writeSet({ sens: v }); applySettings(); }));
  f.appendChild(slider('Поле зору (FOV)', SET.fov, 50, 100, 1, v => v + '°', v => { SET.fov = v; writeSet({ fov: v }); applySettings(); }));
  body.appendChild(el('div', 'nf-hint', 'Якість повністю застосовується після перезапуску сцени. Налаштування зберігаються автоматично.'));
  const pf = el('div', 'nf-pf'); const b = btn('Назад', '', closePanel); b.style.pointerEvents = 'auto'; pf.appendChild(b); body.parentNode.appendChild(pf);
}
function buildHow(body) {
  body.innerHTML =
    '<div class="nf-how">' +
    '<div class="full nf-parch">«Старий Ліс не прощає необережних. Лише вогонь тримає тіні на відстані. Дев\'яносто дев\'ять ночей, і лише тоді він випустить тебе. П\'ятеро дітей загубилися між соснами, знайди їх до світанку».</div>' +
    '<div><h3>Мета</h3><p>Протримайся <b>99 ночей</b>. Вдень збирай ресурси та шукай загублених дітей, вночі бережи багаття. Діти в таборі допомагають і приносять користь.</p>' +
    '<h3>Виживання</h3><ul><li><b>Голод:</b> їж ягоди, гриби та смажене м\'ясо.</li><li><b>Тепло:</b> вночі, далеко від багаття, ти мерзнеш.</li><li><b>Страх:</b> росте в темряві й поруч із чудовиськами, а серце калатає.</li><li><b>Багаття:</b> спалює паливо. Підкидай дрова та покращуй до 5 рівня.</li><li><b>Сон:</b> у наметі (<kbd>E</kbd>) можна пропустити ніч за умови сильного вогню.</li></ul></div>' +
    '<div><h3>Керування</h3><div class="nf-keys"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span>рух</span><span><kbd>Shift</kbd></span><span>біг</span><span><kbd>Пробіл</kbd></span><span>стрибок</span>' +
    '<span><kbd>ЛКМ</kbd> / <kbd>F</kbd></span><span>удар, рубка</span><span><kbd>E</kbd></span><span>взаємодія</span><span><kbd>1</kbd>–<kbd>5</kbd></span><span>слоти</span>' +
    '<span><kbd>I</kbd></span><span>інвентар</span><span><kbd>C</kbd></span><span>крафт</span><span><kbd>Esc</kbd></span><span>пауза</span></div></div>' +
    '<div class="full"><h3>Мешканці лісу</h3><ul><li><b>Вовки:</b> ходять зграями, бояться світла багаття та смолоскипа.</li><li><b>Тінь:</b> висока й тиха. Рухається, лише коли ти не дивишся на неї. Не відводь погляд!</li><li><b>Порожній:</b> повільний велетень із нищівним ударом.</li><li><b>Рогатий:</b> володар лісу, приходить кожні 10 ночей і майже не боїться вогню.</li></ul></div>' +
    '</div>';
  const pf = el('div', 'nf-pf'); const b = btn('Зрозуміло', '', closePanel); b.style.pointerEvents = 'auto'; pf.appendChild(b); body.parentNode.appendChild(pf);
}
function buildPause(body) {
  body.style.display = 'flex'; body.style.flexDirection = 'column'; body.style.alignItems = 'center'; body.style.gap = '12px';
  const add = (t, c, f) => { const b = btn(t, 'wide ' + (c || ''), f); b.style.pointerEvents = 'auto'; body.appendChild(b); };
  add('Продовжити', 'primary', closePanel);
  add('Інвентар', '', () => openPanel('inventory', { back: () => openPanel('pause') }));
  add('Крафт', '', () => openPanel('craft', { back: () => openPanel('pause') }));
  add('Налаштування', '', () => openPanel('settings', { back: () => openPanel('pause') }));
  add('Як грати', '', () => openPanel('how', { back: () => openPanel('pause') }));
  add('Зберегти гру', '', () => { try { NF.game && NF.game.save && NF.game.save(); UI.toast('Гру збережено'); } catch (e) {} });
  add('В головне меню', 'danger', () => { try { NF.game && NF.game.save && NF.game.save(); } catch (e) {} closePanelSilent(); UI.showMenu(); });
}
function closePanelSilent() { panelId = null; panelOpts = null; ovEl.classList.add('nf-hide'); ovEl.innerHTML = ''; }

/* ---------- старт/кінець ---------- */
function startGame(newGame) {
  closePanelSilent(); endShown = false; endEl && endEl.remove(); endEl = null;
  UI.hideMenu();
  pausedByUI = false; setPaused(false);
  try { NF.emit('ui:start', { newGame: !!newGame }); } catch (e) {}
  if (typeof UI.onStart === 'function') { UI.onStart(!!newGame); return; }
  try {
    if (NF.game && NF.game.init) NF.game.init(!!newGame);
    if (NF.core && NF.core.start && !coreStarted) { coreStarted = true; NF.core.start(); }
  } catch (e) { console.error(e); }
}
let endEl = null;
function showEnd(win, info) {
  if (endEl) endEl.remove();
  exitLock(); endShown = true; closePanelSilent(); hudEl.classList.add('nf-hide');
  const S = NF.state || {};
  const night = win ? (NF.cfg.maxNights || 99) : ((info && info.night) || S.night || 1);
  const e = el('div', 'nf-end' + (win ? ' win' : ''));
  const reason = win ? 'Світанок розганяє останні тіні. Ліс відпускає тебе, і діти знову сміються біля теплого вогню.' : ((info && info.reason) || 'Темрява забрала тебе.');
  e.innerHTML = '<div class="in"><h1>' + (win ? 'СВІТАНОК<br>ПРИЙШОВ' : 'ТЕМРЯВА<br>ПОГЛИНУЛА ТЕБЕ') + '</h1><div class="nf-orn"><span></span></div><div class="rs">' + reason + '</div>' +
    '<div class="st"><div><b>' + night + ' / ' + (NF.cfg.maxNights || 99) + '</b><span>' + (win ? 'ночей пережито' : 'ніч') + '</span></div>' +
    (S.kids ? '<div><b>' + S.kids.filter(k => k && k.rescued).length + ' / ' + S.kids.length + '</b><span>дітей врятовано</span></div>' : '') + '</div><div class="bts"></div></div>';
  const bts = $('.bts', e);
  const b1 = btn(win ? 'Грати знову' : 'Спробувати знову', 'primary', function () { try { NF.game && NF.game.reset && NF.game.reset(); } catch (x) {} startGame(true); });
  const b2 = btn('Головне меню', '', function () { e.remove(); endEl = null; endShown = false; UI.showMenu(); });
  b1.style.pointerEvents = b2.style.pointerEvents = 'auto'; bts.appendChild(b1); bts.appendChild(b2);
  root.appendChild(e); endEl = e; setPaused(true); updateTouchVis();
}

/* ---------- сенсорне керування ---------- */
function mkTB(cls, svg, label, onDown, onUp) {
  const b = el('div', 'nf-tb ' + cls, svg + (label ? '<span style="margin-top:2px;font-size:10px">' + label + '</span>' : ''));
  b.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); b.classList.add('dn'); try { b.setPointerCapture(e.pointerId); } catch (x) {} onDown && onDown(b); });
  const up = function (e) { if (!b.classList.contains('dn')) return; b.classList.remove('dn'); onUp && onUp(b); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
  b.addEventListener('contextmenu', e => e.preventDefault());
  return b;
}
function buildTouch() {
  touchEl = el('div'); touchEl.id = 'nf-touch';
  const inp = () => (NF.input = NF.input || { move: { x: 0, y: 0 }, lookDX: 0, lookDY: 0, sprint: false, pressed: {}, held: {} });
  // джойстик
  const zl = el('div', 'nf-tz l'), js = el('div', 'nf-js', '<div class="kn"></div>'), kn = $('.kn', js);
  touchEl.appendChild(zl); touchEl.appendChild(js);
  const place = (x, y) => { js.style.left = x + 'px'; js.style.top = y + 'px'; };
  const home = () => { const ih = window.innerHeight, land = window.innerWidth > ih; place(land ? 100 : 84, ih - 66 - (land ? 14 : 92)); js.classList.remove('on'); kn.style.transform = ''; };
  UI._joyHome = home;
  let jid = null, ox = 0, oy = 0; const R = 56;
  zl.addEventListener('pointerdown', function (e) {
    if (jid !== null) return; e.preventDefault(); jid = e.pointerId; try { zl.setPointerCapture(jid); } catch (x) {}
    ox = e.clientX; oy = e.clientY; place(ox, oy); js.classList.add('on');
  });
  zl.addEventListener('pointermove', function (e) {
    if (e.pointerId !== jid) return; let dx = e.clientX - ox, dy = e.clientY - oy; const d = Math.hypot(dx, dy);
    if (d > R) { dx = dx / d * R; dy = dy / d * R; }
    kn.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    let x = dx / R, y = -dy / R; const m = Math.hypot(x, y); if (m < 0.12) { x = 0; y = 0; }
    const i = inp(); i.move.x = x; i.move.y = y;
  });
  const jend = function (e) { if (e.pointerId !== jid) return; jid = null; const i = inp(); i.move.x = 0; i.move.y = 0; home(); };
  zl.addEventListener('pointerup', jend); zl.addEventListener('pointercancel', jend);
  // огляд
  const zr = el('div', 'nf-tz r'); touchEl.appendChild(zr);
  let lid = null, lx = 0, ly = 0;
  zr.addEventListener('pointerdown', function (e) { if (lid !== null) return; e.preventDefault(); lid = e.pointerId; try { zr.setPointerCapture(lid); } catch (x) {} lx = e.clientX; ly = e.clientY; });
  zr.addEventListener('pointermove', function (e) { if (e.pointerId !== lid) return; const i = inp(); i.lookDX += (e.clientX - lx); i.lookDY += (e.clientY - ly); lx = e.clientX; ly = e.clientY; });
  const lend = function (e) { if (e.pointerId === lid) lid = null; };
  zr.addEventListener('pointerup', lend); zr.addEventListener('pointercancel', lend);
  [zl, zr].forEach(z => z.addEventListener('contextmenu', e => e.preventDefault()));
  // кнопки
  const atk = mkTB('atk', TSVG.atk, 'Удар', () => { const i = inp(); i.pressed.attack = true; i.held.attack = true; }, () => { inp().held.attack = false; });
  const itx = mkTB('itx', TSVG.itx, '', () => { inp().pressed.interact = true; });
  const jmp = mkTB('jmp', TSVG.jmp, '', () => { inp().pressed.jump = true; });
  const spr = mkTB('spr', TSVG.spr, '', () => { const i = inp(); i.sprint = !i.sprint; spr.classList.toggle('act', i.sprint); });
  UI._spr = spr;
  [atk, itx, jmp, spr].forEach(b => touchEl.appendChild(b));
  const col = el('div', 'nf-tcol'); touchEl.appendChild(col);
  col.appendChild(mkTB('sm', TSVG.ps, '', () => { UI._tpause(); }));
  col.appendChild(mkTB('sm', TSVG.inv, '', () => togglePanel('inventory')));
  col.appendChild(mkTB('sm', TSVG.cr, '', () => togglePanel('craft')));
  UI._tpause = () => { if (menuOpen || endShown) return; if (panelId) closePanel(); else openPanel('pause'); };
  root.appendChild(touchEl);
  setTimeout(home, 0); window.addEventListener('resize', home); window.addEventListener('orientationchange', () => setTimeout(home, 200));
}
function updateTouchVis() {
  if (!touchEl) return;
  const show = !menuOpen && !endShown && !panelId;
  touchEl.classList.toggle('nf-hide', !show);
  if (show && UI._joyHome) UI._joyHome();
  if (!show) { const i = NF.input; if (i) i.held && (i.held.attack = false); }
  if (!show) { const i = NF.input; if (i && i.move) { i.move.x = 0; i.move.y = 0; } }
}

/* ---------- публічний API ---------- */
UI.isTouch = false;
UI.init = function () {
  if (built) return;
  isTouch = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || (navigator.maxTouchPoints > 0 && 'ontouchstart' in window);
  UI.isTouch = isTouch;
  const st = document.createElement('style'); st.id = 'nf-ui-css'; st.textContent = CSS; document.head.appendChild(st);
  root = el('div'); root.id = 'nf-ui'; document.body.appendChild(root);
  if (isTouch) document.body.classList.add('nf-touch');
  ovEl = el('div', 'nf-hide'); ovEl.id = 'nf-ov';
  ovEl.addEventListener('pointerdown', e => { if (e.target === ovEl) { /* клік повз панель: нічого */ } });
  built = true;
  buildHud();
  if (isTouch) buildTouch();
  root.appendChild(ovEl);
  buildMenu();
  // налаштування
  applySettings();
  A.setMusic(A.getMusic(), true); A.setSfx(A.getSfx(), true);
  if (NF.input == null) NF.input = { move: { x: 0, y: 0 }, lookDX: 0, lookDY: 0, sprint: false, pressed: {}, held: {} };
  // події
  NF.on('ui:toast', m => UI.toast(m));
  NF.on('gameover', info => UI.showGameOver(info));
  NF.on('win', () => UI.showWin());
  NF.on('night:start', n => banner('НІЧ ' + n, n % 10 === 0 ? 'Прийшов володар лісу' : 'Тримайся біля вогню'));
  NF.on('night:end', n => banner('СВІТАНОК', 'Ніч ' + n + ' позаду'));
  NF.on('hit:player', e => { T.hit = Math.min(1, Math.max(T.hit, 0.35 + ((e && e.dmg) || 10) / 40)); });
  NF.on('inventory:change', () => { if (panelId === 'inventory' || panelId === 'craft') { if (ovEl._rebuild) ovEl._rebuild(); } });
  NF.on('kid:rescued', () => UI.toast('Дитину врятовано!'));
  // клавіатура
  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    const k = e.code;
    if (k === 'Escape') {
      if (menuOpen) { if (panelId) closePanel(); return; }
      if (endShown) return;
      const nowT = performance.now(); if (T.lastToggle.esc && nowT - T.lastToggle.esc < 220) return; T.lastToggle.esc = nowT;
      if (panelId) { if (panelOpts && panelOpts.back) closePanel(); else closePanel(); } else openPanel('pause');
    } else if (k === 'KeyI') togglePanel('inventory');
    else if (k === 'KeyC') togglePanel('craft');
  });
  document.addEventListener('pointerlockchange', function () {
    if (!document.pointerLockElement && !menuOpen && !endShown && !panelId && !isTouch) {
      const nowT = performance.now(); if (T.lastToggle.esc && nowT - T.lastToggle.esc < 400) return; T.lastToggle.esc = nowT;
      if (NF.state && NF.state.started === false) return;
      openPanel('pause');
    }
  });
  document.addEventListener('contextmenu', e => { if (isTouch) e.preventDefault(); });
  UI.showMenu();
};
UI.showMenu = function () {
  if (!built) return;
  menuOpen = true; exitLock();
  if (endEl) { endEl.remove(); endEl = null; endShown = false; }
  UI.refreshMenu && UI.refreshMenu();
  menuEl.classList.remove('nf-hide'); hudEl.classList.add('nf-hide'); updateTouchVis();
  if (NF.state) NF.state.paused = true;
};
UI.hideMenu = function () {
  if (!built) return;
  menuOpen = false; menuEl.classList.add('nf-hide'); hudEl.classList.remove('nf-hide'); updateTouchVis();
};
UI.setPrompt = function (text) {
  if (!built) return;
  const v = text || '';
  if (C.prompt === v) return; C.prompt = v;
  if (!v) { H.prompt.classList.remove('on'); return; }
  H.prompt.innerHTML = (isTouch ? '' : '<kbd>E</kbd>') + '<span>' + v.replace(/</g, '&lt;') + '</span>';
  H.prompt.classList.add('on');
};
UI.toast = function (msg) {
  if (!built || msg == null) return;
  const t = el('div', 'nf-toast'); t.textContent = String(msg);
  H.toasts.appendChild(t);
  while (H.toasts.children.length > 5) H.toasts.removeChild(H.toasts.firstChild);
  setTimeout(() => t.classList.add('out'), 3600); setTimeout(() => t.remove(), 4200);
};
function banner(h, p) {
  if (!built || !H.banner) return;
  const b = H.banner; $('h2', b).textContent = h; $('p', b).textContent = p || '';
  b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}
UI.showGameOver = function (info) { showEnd(false, info); };
UI.showWin = function () { showEnd(true, null); };
UI.openInventory = function () { if (!menuOpen && !endShown) openPanel('inventory'); };
UI.openCrafting = function () { if (!menuOpen && !endShown) openPanel('craft'); };
UI.openSettings = function () { openPanel('settings', { fromMenu: menuOpen }); };

/* ---------- покадрове оновлення HUD ---------- */
function setBar(b, key, v, max, extra) {
  const p = Math.max(0, Math.min(1, max > 0 ? v / max : 0)), val = Math.round(v);
  const ck = key + '|' + Math.round(p * 200) + '|' + val;
  if (C[key] === ck) return; C[key] = ck;
  b.fl.style.width = (p * 100).toFixed(1) + '%'; b.tx.textContent = val + ' / ' + Math.round(max);
  b.el.classList.toggle('low', key === 'fe' ? p > 0.8 : p < 0.22);
}
const PHASES = { day: 'День', dusk: 'Присмерк', night: 'Ніч', dawn: 'Світанок' };
const BOSSN = { stag: 'Рогатий Володар Лісу' };
UI.update = function (dt) {
  if (!built) return;
  const S = NF.state; if (!S || menuOpen) return;
  dt = dt || 0.016;
  // смуги
  const mh = S.maxHp || 100;
  setBar(H.hp, 'hp', S.hp != null ? S.hp : mh, mh);
  setBar(H.hu, 'hu', S.hunger != null ? S.hunger : 100, 100);
  setBar(H.wa, 'wa', S.warmth != null ? S.warmth : 100, 100);
  setBar(H.fe, 'fe', S.fear || 0, 100);
  setBar(H.st, 'st', S.stamina != null ? S.stamina : 100, 100);
  const cold = (S.warmth != null ? S.warmth : 100) < 35;
  if (C.cold !== cold) { C.cold = cold; H.wa.el.classList.toggle('cold', cold); }
  // ніч / фаза / годинник
  const n = S.night || 1; if (C.n !== n) { C.n = n; $('#nf-n1').textContent = n; $('#nf-n2').textContent = NF.cfg.maxNights || 99; }
  const ph = PHASES[S.phase] || 'День'; if (C.ph !== ph) { C.ph = ph; $('#nf-ph').textContent = ph; }
  const tod = S.tod || 0, mins = Math.floor(((tod * 24 + 6) % 24) * 60);
  if (C.clk !== mins) { C.clk = mins; const hh = (mins / 60) | 0, mm = mins % 60; $('#nf-clk').textContent = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm; $('#nf-todm').style.left = (tod * 100).toFixed(1) + '%'; }
  // багаття
  const f = S.fire;
  if (f) {
    const lv = f.level || 1, fuel = f.fuel || 0, mf = f.maxFuel || 100, burning = f.burning !== false && fuel > 0;
    const sig = lv + '|' + Math.round(fuel) + '|' + mf + '|' + burning;
    if (C.fire !== sig) {
      C.fire = sig; H.fire.classList.toggle('out', !burning);
      $('#nf-fl').textContent = burning ? 'Багаття · рівень ' + lv : 'Багаття згасло!';
      $('.fb i', H.fire).style.width = Math.max(0, Math.min(100, fuel / mf * 100)).toFixed(1) + '%';
      $('#nf-ft').textContent = Math.round(fuel) + ' / ' + Math.round(mf);
      H.pips.forEach((p, i) => p.classList.toggle('on', i < lv));
    }
  }
  // ціль
  T.obj -= dt;
  if (T.obj <= 0) {
    T.obj = 0.5; let o = ''; try { o = (NF.game && NF.game.getObjective && NF.game.getObjective()) || ''; } catch (e) {}
    if (C.obj !== o) { C.obj = o; $('span', H.obj).textContent = o; H.obj.classList.toggle('nf-hide', !o); }
  }
  // хотбар
  const slots = S.slots || [], inv = S.inv || {};
  for (let i = 0; i < 5; i++) {
    const id = slotId(slots[i]), cnt = id ? (typeof slots[i] === 'object' && slots[i].n != null ? slots[i].n : (inv[id] | 0)) : 0;
    const sig = id + '|' + cnt + '|' + (id && S.held === id);
    if (C['s' + i] !== sig) {
      C['s' + i] = sig; const s = H.slots[i];
      s.ic.textContent = id ? itemInfo(id).icon : ''; s.ct.textContent = id && cnt > 1 ? cnt : '';
      s.el.classList.toggle('act', !!id && S.held === id); s.el.title = id ? itemInfo(id).name : '';
    }
  }
  // бос
  const boss = NF.monsters && NF.monsters.boss;
  const bv = !!(boss && boss.alive !== false && boss.hp > 0);
  if (C.boss !== bv) { C.boss = bv; H.boss.classList.toggle('nf-hide', !bv); if (bv) $('.bn', H.boss).textContent = BOSSN[boss.type] || 'Володар лісу'; }
  if (bv) { const w = Math.max(0, Math.min(100, boss.hp / (boss.maxHp || boss.hp) * 100)).toFixed(1); if (C.bw !== w) { C.bw = w; $('.bt i', H.boss).style.width = w + '%'; } }
  // віньєтки
  T.hit = Math.max(0, T.hit - dt * 1.6);
  const hv = T.hit.toFixed(2); if (C.hit !== hv) { C.hit = hv; $('#nf-hit').style.opacity = hv; }
  const fv = (Math.max(0, ((S.fear || 0) - 25) / 75) * 0.85).toFixed(2); if (C.fear !== fv) { C.fear = fv; $('#nf-fear').style.opacity = fv; }
  const lowHp = (S.hp != null ? S.hp : 100) < mh * 0.28; if (C.lowhp !== lowHp) { C.lowhp = lowHp; $('#nf-low').classList.toggle('on', lowHp); }
  // живе оновлення відкритої панелі крафту (вогонь/ресурси)
  if (panelId === 'craft' || panelId === 'inventory') {
    T.panelRefresh -= dt;
    if (T.panelRefresh <= 0) {
      T.panelRefresh = 0.4;
      const sig = JSON.stringify(inv) + '|' + JSON.stringify(slots) + '|' + S.held;
      if (C.panelSig !== sig) { C.panelSig = sig; if (ovEl._rebuild && C.panelFirst) ovEl._rebuild(); C.panelFirst = true; }
    }
  } else { C.panelFirst = false; C.panelSig = null; }
  // зчитування «натиснутих» клавіш від core
  const inp = NF.input;
  if (inp && inp.pressed) {
    if (inp.pressed.inventory) { inp.pressed.inventory = false; togglePanel('inventory'); }
    if (inp.pressed.craft) { inp.pressed.craft = false; togglePanel('craft'); }
    if (inp.pressed.pause) { inp.pressed.pause = false; if (!menuOpen && !endShown) { if (panelId) closePanel(); else openPanel('pause'); } }
  }
};
})();
