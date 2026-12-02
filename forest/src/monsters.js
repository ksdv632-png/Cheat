/* «99 ночей у лісі» — monsters.js
   Монстри: wolf (Вовк), shade (Тінь), hollow (Порожній), stag (Рогатий — бос).
   Усі моделі процедурні (low-poly, вершинні кольори, світні очі), геометрії та матеріали кешуються
   і клонуються (clone() ділить geometry/material). Без DOM. */
(function () {
'use strict';
const NF = window.NF = window.NF || {};
const TH = window.THREE;
const V3 = TH.Vector3;
const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const rnd = (a, b) => a + Math.random() * (b - a);
function angDiff(a, b) { let d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; }
function hash3(x, y, z, s) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.19) * 43758.5453; return h - Math.floor(h); }
function mulberry(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ------------------------------------------------------------------ геометрія */
const _m4 = new TH.Matrix4(), _q = new TH.Quaternion(), _e = new TH.Euler(), _p = new V3(), _s = new V3();
const _Y = new V3(0, 1, 0);
const _col = new TH.Color();

const G = {};      // кешовані «одиничні» геометрії
function unit(name, make) { return G[name] || (G[name] = make()); }
const ICO1 = () => unit('ico1', () => new TH.IcosahedronGeometry(1, 1));
const ICO0 = () => unit('ico0', () => new TH.IcosahedronGeometry(1, 0));
const CONE6 = () => unit('cone6', () => { const g = new TH.ConeGeometry(1, 1, 6, 1); g.translate(0, 0.5, 0); return g; });
const CONE4 = () => unit('cone4', () => { const g = new TH.ConeGeometry(1, 1, 4, 1); g.translate(0, 0.5, 0); return g; });
const SPH = () => unit('sph', () => new TH.SphereGeometry(1, 8, 6));

/* Накопичувач: складає примітиви в одну BufferGeometry з вершинними кольорами,
   «струшує» вершини (low-poly органіка) і дає плоскі нормалі. */
class GB {
  constructor(seed) { this.pos = []; this.col = []; this.seed = seed || 1; this.n = 0; }
  add(geo, o) {
    o = o || {};
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (o.q) _q.copy(o.q); else { _e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'); _q.setFromEuler(_e); }
    _p.set(o.x || 0, o.y || 0, o.z || 0);
    _s.set(o.sx || 1, o.sy || 1, o.sz || 1);
    _m4.compose(_p, _q, _s);
    g.applyMatrix4(_m4);
    const P = g.attributes.position, N = g.attributes.normal;
    const c1 = new TH.Color(o.c !== undefined ? o.c : 0x808080);
    const c2 = o.c2 !== undefined ? new TH.Color(o.c2) : null;
    const c3 = o.c3 !== undefined ? new TH.Color(o.c3) : null;
    const j = o.j || 0, v = o.v === undefined ? 0.1 : o.v, sd = this.seed;
    let fb = 1;
    for (let i = 0; i < P.count; i++) {
      let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      if (j) {
        const rx = Math.round(x * 500) / 500, ry = Math.round(y * 500) / 500, rz = Math.round(z * 500) / 500;
        x += (hash3(rx, ry, rz, sd) - 0.5) * 2 * j; y += (hash3(rx, ry, rz, sd + 3) - 0.5) * 2 * j; z += (hash3(rx, ry, rz, sd + 7) - 0.5) * 2 * j;
      }
      this.pos.push(x, y, z);
      if (i % 3 === 0) { this.n++; fb = 1 + (hash3(this.n, sd, 5, 2) - 0.5) * 2 * v; }
      const ny = N.getY(i);
      _col.copy(c1);
      if (c2) _col.lerp(c2, clamp((ny - 0.1) * 1.6, 0, 1));
      if (c3) _col.lerp(c3, clamp((-ny - 0.1) * 1.6, 0, 1));
      _col.multiplyScalar(fb);
      this.col.push(_col.r, _col.g, _col.b);
    }
    return this;
  }
  ell(x, y, z, sx, sy, sz, o) { return this.add(ICO1(), Object.assign({}, o, { x, y, z, sx, sy, sz })); }
  blob(x, y, z, sx, sy, sz, o) { return this.add(ICO0(), Object.assign({}, o, { x, y, z, sx, sy, sz })); }
  // конус: основа в (x,y,z), вістря догори (rx=PI — донизу)
  cone(x, y, z, r, h, o) { return this.add(CONE6(), Object.assign({}, o, { x, y, z, sx: r, sy: h, sz: r })); }
  // «кінцівка»: від y=0 униз на len, радіус r0 зверху → r1 знизу
  limb(len, r0, r1, o) {
    const g = new TH.CylinderGeometry(r0, r1, len, 6, 1); g.translate(0, -len / 2, 0);
    return this.add(g, o);
  }
  // циліндр між двома точками
  seg(p0, p1, r0, r1, o) {
    const d = new V3().subVectors(p1, p0), len = d.length(); if (len < 1e-4) return this;
    const g = new TH.CylinderGeometry(r1, r0, len, 5, 1);
    const q = new TH.Quaternion().setFromUnitVectors(_Y, d.multiplyScalar(1 / len));
    const mid = new V3().addVectors(p0, p1).multiplyScalar(0.5);
    return this.add(g, Object.assign({}, o, { q, x: mid.x, y: mid.y, z: mid.z }));
  }
  chain(pts, r0, r1, o, cTip) {
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      const oo = Object.assign({}, o);
      if (cTip !== undefined) { oo.c = new TH.Color(o.c).lerp(new TH.Color(cTip), (i + 1) / n); }
      this.seg(pts[i], pts[i + 1], lerp(r0, r1, i / n), lerp(r0, r1, (i + 1) / n), oo);
    }
    return this;
  }
  build() {
    const g = new TH.BufferGeometry();
    g.setAttribute('position', new TH.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new TH.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/* ------------------------------------------------------------------ матеріали */
const MAT = {};
function mat(name, make) { return MAT[name] || (MAT[name] = make()); }
const M = {
  fur: () => mat('fur', () => new TH.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0, emissive: 0x15120f })),
  shade: () => mat('shade', () => new TH.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0, emissive: 0x150c26, emissiveIntensity: 0.8 })),
  shadeFace: () => mat('shadeFace', () => new TH.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, emissive: 0x9aa2c4, emissiveIntensity: 0.55 })),
  cloth: () => mat('cloth', () => new TH.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, emissive: 0x0f0a1c, emissiveIntensity: 0.8, transparent: true, opacity: 0.8, side: TH.DoubleSide, depthWrite: false })),
  aura: () => mat('aura', () => new TH.MeshBasicMaterial({ color: 0x5b3ca8, transparent: true, opacity: 0.13, side: TH.BackSide, depthWrite: false, blending: TH.AdditiveBlending, fog: true })),
  bark: () => mat('bark', () => new TH.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0, emissive: 0x17120c })),
  bone: () => mat('bone', () => new TH.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0, emissive: 0x20323c, emissiveIntensity: 0.55 })),
  void: () => mat('void', () => new TH.MeshBasicMaterial({ color: 0x000000 })),
  flash: () => mat('flash', () => new TH.MeshBasicMaterial({ color: 0xff7a60 })),
  eye: (hex) => mat('eye' + hex, () => new TH.MeshBasicMaterial({ color: hex })),
  tooth: () => mat('tooth', () => new TH.MeshStandardMaterial({ color: 0xe9e4d2, roughness: 0.5, flatShading: true, emissive: 0x2a2820 }))
};

let _glowTex = null;
function glowTex() {
  if (_glowTex) return _glowTex;
  const N = 64, d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = Math.hypot(x - 31.5, y - 31.5) / 32, a = clamp(1 - r, 0, 1), s = a * a * (3 - 2 * a), i = (y * N + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(s * s * 255);
  }
  _glowTex = new TH.DataTexture(d, N, N, TH.RGBAFormat); _glowTex.magFilter = _glowTex.minFilter = TH.LinearFilter; _glowTex.needsUpdate = true;
  return _glowTex;
}
function glow(hex, size, op) {
  const m = mat('spr' + hex + '_' + op, () => new TH.SpriteMaterial({ map: glowTex(), color: hex, transparent: true, opacity: op, blending: TH.AdditiveBlending, depthWrite: false, fog: false }));
  const s = new TH.Sprite(m); s.scale.set(size, size, 1); s.userData.size = size; return s;
}

function node(name, parent, x, y, z) { const g = new TH.Group(); g.name = name; g.position.set(x || 0, y || 0, z || 0); if (parent) parent.add(g); return g; }
function attach(bone, b, material, opt) {
  const g = b.build(), m = new TH.Mesh(g, material);
  m.castShadow = true; m.userData.body = !(opt && opt.nobody);
  bone.add(m);
  if (opt && opt.aura) { const a = new TH.Mesh(g, M.aura()); a.scale.set(opt.aura[0], opt.aura[1], opt.aura[2]); bone.add(a); }
  return m;
}
function eyeBall(bone, x, y, z, r, hex, halo, hop) {
  const m = new TH.Mesh(ICO0(), M.eye(hex)); m.position.set(x, y, z); m.scale.setScalar(r); m.userData.eye = true; bone.add(m);
  if (halo) { const s = glow(hex, halo, hop || 0.7); s.position.set(x, y, z); s.userData.eyeGlow = true; bone.add(s); }
  return m;
}

/* ------------------------------------------------------------------ МОДЕЛЬ: ВОВК */
const WOLF_V = [
  { c: 0x6c7075, c2: 0x33373d, c3: 0xaeb0aa, eye: 0xffb020 },
  { c: 0x7a5b3b, c2: 0x3a2a1b, c3: 0xc0a780, eye: 0xd8ff3a },
  { c: 0xa8a59c, c2: 0x6a665e, c3: 0xe4dfd1, eye: 0xffcc40 },
  { c: 0x2f2f38, c2: 0x131317, c3: 0x50505c, eye: 0xff3322 }
];
function buildWolf(variant) {
  const V = WOLF_V[variant % 4];
  const root = new TH.Group(); root.name = 'root';
  const rig = node('rig', root), body = node('body', rig, 0, 0.92, 0);
  const F = (o) => Object.assign({ c: V.c, c2: V.c2, c3: V.c3, j: 0.02, v: 0.12 }, o);
  let b = new GB(11 + variant);
  b.ell(0, 0.06, 0.40, 0.27, 0.43, 0.55, F());
  b.ell(0, -0.03, -0.02, 0.23, 0.31, 0.45, F());
  b.ell(0, 0.0, -0.42, 0.26, 0.35, 0.44, F());
  b.ell(0, 0.27, 0.52, 0.24, 0.24, 0.36, F({ c: V.c2 }));
  for (let i = 0; i < 8; i++) {                       // хребтовий гребінь
    const z = 0.82 - i * 0.2, y = 0.44 - i * 0.025 - (i > 4 ? 0.02 * (i - 4) : 0);
    b.cone(0, y, z, 0.065, 0.22 - i * 0.012, { rx: -0.55, c: V.c2, j: 0.01 });
  }
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) b.cone(s * 0.12, -0.3, 0.75 - i * 0.07, 0.05, 0.14, { rx: PI - 0.5, c: V.c3, j: 0.01, v: 0.1 });   // нагрудна «борідка»
  attach(body, b, M.fur());
  // шия й голова
  const neck = node('neck', body, 0, 0.22, 0.78);
  b = new GB(21 + variant);
  b.ell(0, 0, 0.18, 0.17, 0.2, 0.32, F());
  b.ell(0, -0.12, 0.2, 0.13, 0.1, 0.25, F({ c: V.c3 }));
  attach(neck, b, M.fur());
  const head = node('head', neck, 0, 0, 0.44); head.scale.setScalar(1.22);
  b = new GB(31 + variant);
  b.ell(0, 0, 0.1, 0.155, 0.145, 0.21, F());
  b.add(new TH.CylinderGeometry(0.04, 0.085, 0.32, 6, 1), { rx: PI / 2, y: -0.03, z: 0.3, c: V.c, c2: V.c2, c3: V.c3, j: 0.008, v: 0.08 });
  b.ell(0, -0.005, 0.47, 0.048, 0.036, 0.045, { c: 0x0b0b0d });
  b.ell(0.08, 0.09, 0.19, 0.05, 0.016, 0.07, { c: V.c2, rz: -0.4 });
  b.ell(-0.08, 0.09, 0.19, 0.05, 0.016, 0.07, { c: V.c2, rz: 0.4 });
  b.ell(0.14, -0.05, 0.0, 0.08, 0.1, 0.13, F({ c: V.c3 }));
  b.ell(-0.14, -0.05, 0.0, 0.08, 0.1, 0.13, F({ c: V.c3 }));
  attach(head, b, M.fur());
  b = new GB(1);                                       // верхні ікла
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) b.cone(s * (0.05 + i * 0.002), -0.045, 0.2 + i * 0.07 + (i === 3 ? 0.02 : 0), i === 2 ? 0.014 : 0.01, i === 2 ? 0.075 : 0.04, { rx: PI, c: 0xe9e4d2, v: 0 });
  attach(head, b, M.tooth(), { nobody: true });
  const jaw = node('jaw', head, 0, -0.06, 0.07);
  b = new GB(41 + variant);
  b.seg(new V3(0, 0, 0), new V3(0, -0.01, 0.3), 0.055, 0.032, F({ c: V.c3 }));
  b.ell(0, -0.02, 0.1, 0.06, 0.04, 0.12, F({ c: V.c3 }));
  attach(jaw, b, M.fur());
  b = new GB(2);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) b.cone(s * 0.035, 0.012, 0.11 + i * 0.065, 0.011, i === 1 ? 0.07 : 0.04, { c: 0xe9e4d2, v: 0 });
  attach(jaw, b, M.tooth(), { nobody: true });
  b = new GB(3);
  b.ell(0, 0.012, 0.16, 0.035, 0.008, 0.1, { c: 0x7c1d22, v: 0 });
  attach(jaw, b, M.fur(), { nobody: true });
  // вуха
  for (const s of [-1, 1]) {
    const ear = node(s < 0 ? 'earL' : 'earR', head, s * 0.085, 0.12, -0.04);
    b = new GB(51 + variant);
    b.cone(0, 0, 0, 0.058, 0.18, { rz: -s * 0.2, rx: -0.15, c: V.c2, c2: V.c2, c3: V.c, j: 0.006 });
    attach(ear, b, M.fur());
    eyeBall(head, s * 0.085, 0.05, 0.215, 0.034, V.eye, 0.36, 0.8);
  }
  // хвіст
  const tail = node('tail', body, 0, 0.18, -0.64);
  b = new GB(61 + variant);
  b.ell(0, 0, -0.24, 0.1, 0.1, 0.32, F());
  b.ell(0, 0, -0.52, 0.075, 0.075, 0.16, F({ c: V.c3 }));
  attach(tail, b, M.fur());
  // ноги
  const mk = (nm, x, z, hind) => {
    const u = node(nm + 'u', body, x, -0.1, z);
    b = new GB(70 + variant + (hind ? 5 : 0));
    b.limb(0.45, hind ? 0.11 : 0.09, 0.06, F());
    if (hind) b.ell(0, -0.1, -0.02, 0.125, 0.22, 0.15, F());
    else b.ell(0, -0.06, 0.0, 0.11, 0.14, 0.12, F());
    attach(u, b, M.fur());
    const l = node(nm + 'l', u, 0, -0.45, 0);
    b = new GB(80 + variant);
    b.limb(0.43, 0.055, 0.035, F({ c: V.c3 }));
    b.ell(0, -0.43, 0.05, 0.055, 0.04, 0.1, F({ c: V.c2 }));
    for (let k = -1; k <= 1; k++) b.cone(k * 0.022, -0.45, 0.12, 0.009, 0.035, { rx: PI / 2 + 0.2, c: 0x15130f, v: 0 });
    attach(l, b, M.fur());
    return { u, l };
  };
  mk('FL', -0.16, 0.5, false); mk('FR', 0.16, 0.5, false); mk('HL', -0.15, -0.42, true); mk('HR', 0.15, -0.42, true);
  return root;
}

/* ------------------------------------------------------------------ МОДЕЛЬ: ТІНЬ */
function buildShade() {
  const root = new TH.Group(); root.name = 'root';
  const rig = node('rig', root), hips = node('hips', rig, 0, 1.32, 0);
  const S = (o) => Object.assign({ c: 0x0c0914, c2: 0x181026, c3: 0x050309, j: 0.012, v: 0.14 }, o);
  let b = new GB(101);
  b.ell(0, 0, 0, 0.15, 0.12, 0.1, S());
  attach(hips, b, M.shade(), { aura: [1.35, 1, 1.35] });
  const torso = node('torso', hips, 0, 0.08, 0);
  b = new GB(102);
  b.seg(new V3(0, 0, 0), new V3(0, 0.95, 0.02), 0.1, 0.15, S());
  for (let i = 0; i < 5; i++) b.ell(0, 0.28 + i * 0.13, 0.035, 0.155 - i * 0.004, 0.02, 0.1, S({ c: 0x30264a, c2: 0x3b3058 }));
  b.ell(0, 0.95, 0, 0.32, 0.055, 0.1, S());
  for (let i = 0; i < 6; i++) b.cone(0, 0.18 + i * 0.14, -0.09, 0.03, 0.14, { rx: -0.9, c: 0x2a2040, j: 0.004 });
  attach(torso, b, M.shade(), { aura: [1.4, 1, 1.4] });
  const neck = node('neck', torso, 0, 0.97, 0.01);
  b = new GB(103);
  b.seg(new V3(0, 0, 0), new V3(0, 0.3, 0.02), 0.04, 0.035, S());
  attach(neck, b, M.shade(), { aura: [1.8, 1, 1.8] });
  const head = node('head', neck, 0, 0.3, 0.02);
  const PF = (o) => Object.assign({ c: 0xb3b6c6, c2: 0xcfd1de, c3: 0x8a8da2, j: 0.008, v: 0.06 }, o);
  b = new GB(104);
  b.ell(0, 0.18, 0.0, 0.112, 0.21, 0.125, PF());
  b.ell(0, 0.06, 0.015, 0.07, 0.1, 0.085, PF({ c: 0x9a9db2 }));
  attach(head, b, M.shadeFace(), { aura: [1.25, 1.02, 1.25] });
  b = new GB(105);
  b.ell(-0.047, 0.245, 0.105, 0.034, 0.075, 0.025, { c: 0x000000, rz: 0.18, v: 0 });
  b.ell(0.047, 0.245, 0.105, 0.034, 0.075, 0.025, { c: 0x000000, rz: -0.18, v: 0 });
  b.ell(0, 0.07, 0.1, 0.036, 0.085, 0.025, { c: 0x000000, v: 0 });
  attach(head, b, M.void(), { nobody: true });
  b = new GB(106);                                      // терновий «вінець»
  for (let i = 0; i < 6; i++) { const a = (i - 2.5) * 0.4; b.cone(Math.sin(a) * 0.09, 0.34, -0.03 - Math.cos(a) * 0.02, 0.014, 0.2 + (i % 2) * 0.08, { rz: -Math.sin(a) * 0.6, rx: -0.5, c: 0x1a1226, j: 0.004 }); }
  attach(head, b, M.shade(), { nobody: true });
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'L' : 'R';
    const au = node('armU' + sd, torso, s * 0.31, 0.92, 0);
    b = new GB(110 + s);
    b.limb(0.78, 0.055, 0.04, S()); b.ell(0, -0.78, 0, 0.05, 0.05, 0.05, S({ c: 0x2a2040 }));
    attach(au, b, M.shade(), { aura: [1.9, 1, 1.9] });
    const al = node('armL' + sd, au, 0, -0.78, 0);
    b = new GB(112 + s);
    b.limb(0.86, 0.04, 0.026, S());
    attach(al, b, M.shade(), { aura: [2, 1, 2] });
    const hand = node('hand' + sd, al, 0, -0.86, 0);
    b = new GB(114);
    b.ell(0, -0.04, 0, 0.05, 0.075, 0.028, S({ c: 0x241a38 }));
    for (let k = 0; k < 4; k++) b.cone((k - 1.5) * 0.026, -0.1, 0, 0.009, 0.3 - Math.abs(k - 1.5) * 0.04, { rx: PI, rz: (k - 1.5) * 0.09, c: 0x3a2d58, j: 0.002, v: 0.05 });
    b.cone(s * 0.05, -0.04, 0.02, 0.009, 0.16, { rx: PI, rz: s * 1.0, c: 0x3a2d58, j: 0.002 });
    attach(hand, b, M.shade());
    const lu = node('legU' + sd, hips, s * 0.1, 0, 0);
    b = new GB(116 + s);
    b.limb(0.66, 0.075, 0.05, S());
    attach(lu, b, M.shade(), { aura: [1.5, 1, 1.5] });
    const ll = node('legL' + sd, lu, 0, -0.66, 0);
    b = new GB(118);
    b.limb(0.66, 0.05, 0.03, S()); b.ell(0, -0.64, 0.1, 0.036, 0.03, 0.15, S({ c: 0x2a2040 }));
    attach(ll, b, M.shade(), { aura: [1.7, 1, 1.4] });
  }
  // лахміття плаща
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, nd = node('tat' + i, torso, Math.sin(a) * 0.17, 0.82 - (i % 2) * 0.12, Math.cos(a) * 0.12 - 0.02);
    nd.rotation.y = a;
    const len = 0.9 + hash3(i, 3, 1, 1) * 0.7;
    b = new GB(130 + i);
    b.add(CONE4(), { sx: 0.16 + (i % 3) * 0.03, sy: len, sz: 0.02, rx: PI, c: 0x1b1330, c2: 0x241a3c, c3: 0x0b0814, j: 0.015, v: 0.15, y: 0 });
    attach(nd, b, M.cloth(), { nobody: false });
  }
  // слабкі іскри у порожнечах очей
  for (const s of [-1, 1]) {
    const sp = glow(0xc8d4ff, 0.1, 0.9); sp.position.set(s * 0.047, 0.245, 0.12); sp.userData.eyeGlow = true; head.add(sp);
  }
  const halo = glow(0x7a5cff, 0.9, 0.22); halo.position.set(0, 0.2, 0.1); halo.userData.eyeGlow = true; head.add(halo);
  return root;
}

/* ------------------------------------------------------------------ МОДЕЛЬ: ПОРОЖНІЙ */
function buildHollow() {
  const root = new TH.Group(); root.name = 'root';
  const rig = node('rig', root);
  const BK = (o) => Object.assign({ c: 0x4b3c2e, c2: 0x55702f, c3: 0x251b14, j: 0.05, v: 0.16 }, o);
  const MOSS = (o) => Object.assign({ c: 0x587a30, c2: 0x7fa040, c3: 0x33481f, j: 0.03, v: 0.18 }, o);
  // ноги
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'L' : 'R', lg = node('leg' + sd, rig, s * 0.5, 1.15, 0);
    const b = new GB(201 + s);
    b.limb(1.0, 0.32, 0.26, BK());
    b.ell(0, -0.1, 0.0, 0.38, 0.3, 0.36, BK());
    b.ell(0, -0.98, 0.22, 0.4, 0.17, 0.55, BK({ c: 0x3a2d22 }));
    for (let k = 0; k < 3; k++) b.cone((k - 1) * 0.2, -0.98, 0.7, 0.07, 0.3, { rx: PI / 2 + 0.3, c: 0x2c231b });
    b.ell(0.05 * s, -0.55, 0.2, 0.22, 0.12, 0.2, MOSS());
    attach(lg, b, M.bark());
  }
  const torso = node('torso', rig, 0, 1.55, 0);
  let b = new GB(210);
  b.ell(0, 0.45, 0.05, 0.88, 0.8, 0.66, BK());
  b.ell(0, -0.12, 0.08, 0.72, 0.6, 0.58, BK({ c: 0x3d3027 }));
  b.ell(0, 1.0, -0.38, 0.62, 0.5, 0.5, BK());
  b.ell(0.62, 1.0, 0.0, 0.5, 0.35, 0.45, BK());
  b.ell(-0.62, 1.0, 0.0, 0.5, 0.35, 0.45, BK());
  b.ell(0.1, 1.28, -0.4, 0.5, 0.2, 0.4, MOSS());
  b.ell(-0.45, 1.15, 0.1, 0.4, 0.15, 0.35, MOSS({ c: 0x4b6a2a }));
  b.ell(0.45, 0.3, -0.6, 0.45, 0.4, 0.15, MOSS({ c: 0x4b6a2a }));
  b.ell(-0.3, 0.9, -0.55, 0.35, 0.25, 0.2, MOSS());
  for (let i = 0; i < 7; i++) b.cone((i - 3) * 0.2, 1.2 - Math.abs(i - 3) * 0.1, -0.5, 0.09, 0.45 - Math.abs(i - 3) * 0.05, { rx: -0.9 - (i % 2) * 0.2, c: 0x2c241a, j: 0.02 });
  // порожнина грудей
  b.ell(0, 0.45, 0.66, 0.42, 0.5, 0.12, { c: 0x0a0604, j: 0.02, v: 0.05 });
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
    const y = 0.08 + i * 0.15;
    b.cone(s * 0.44, y, 0.66, 0.055, 0.5 - Math.abs(i - 2.5) * 0.04, { rz: s * -1.35, rx: 0.15, c: 0x3a2b1d, c2: 0x6a5a3e, j: 0.015 });
  }
  // коріння обвиває тулуб
  for (let r = 0; r < 3; r++) {
    const pts = [], N = 22, ph = r * 2.1;
    for (let k = 0; k <= N; k++) {
      const t = k / N, y = lerp(-0.25, 1.15, t), ey = (y - 0.45) / 0.82, f = Math.sqrt(Math.max(0.05, 1 - ey * ey)), a = t * TAU * 1.3 + ph + 1.1;
      pts.push(new V3(Math.cos(a + PI / 2) * (0.92 * f + 0.05), y, Math.sin(a + PI / 2) * (0.7 * f + 0.05) + 0.05));
    }
    b.chain(pts, 0.08, 0.045, { c: 0x2d2218, c2: 0x3a2d20, j: 0.012, v: 0.2 });
  }
  attach(torso, b, M.bark());
  // світиться груди
  b = new GB(211);
  const core = new TH.Mesh(ICO1(), M.eye(0xffa23a)); core.name = 'core'; core.position.set(0, 0.45, 0.74); core.scale.set(0.27, 0.34, 0.14); core.userData.eye = true; torso.add(core);
  const cg = glow(0xff8a20, 2.4, 0.75); cg.name = 'coreGlow'; cg.position.set(0, 0.45, 1.0); cg.userData.eyeGlow = true; torso.add(cg);
  const cg2 = glow(0xffd070, 0.9, 0.9); cg2.position.set(0, 0.45, 0.85); cg2.userData.eyeGlow = true; cg2.name = 'coreGlow2'; torso.add(cg2);
  // голова
  const head = node('head', torso, 0, 1.12, 0.5); head.scale.setScalar(1.15);
  b = new GB(212);
  b.ell(0, 0.05, 0.1, 0.3, 0.32, 0.32, BK({ c: 0x8c846c, c2: 0x62793a, c3: 0x5c553f }));
  b.ell(0, -0.2, 0.2, 0.2, 0.14, 0.22, BK({ c: 0x7c745e, c2: 0x7c745e }));
  b.ell(0, 0.28, 0.0, 0.22, 0.12, 0.2, MOSS());
  b.ell(-0.08, -0.12, 0.34, 0.07, 0.15, 0.04, { c: 0x050302 });
  for (let i = 0; i < 6; i++) b.cone((i - 2.5) * 0.065, -0.3, 0.34, 0.025, 0.1 + (i % 2) * 0.05, { rx: PI, c: 0xb8ae8c, j: 0.005, v: 0.05 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI - PI / 2, base = new V3(Math.sin(a) * 0.22, 0.3, -0.02 - Math.abs(Math.sin(a)) * 0.06);
    const pts = [base, base.clone().add(new V3(Math.sin(a) * 0.15, 0.3, -0.08)), base.clone().add(new V3(Math.sin(a) * 0.35, 0.65 + (i % 3) * 0.12, -0.1))];
    b.chain(pts, 0.032, 0.008, { c: 0x2c2218, j: 0.005 });
  }
  attach(head, b, M.bark());
  eyeBall(head, -0.11, 0.05, 0.38, 0.045, 0xc8ff50, 0.55, 0.85);
  eyeBall(head, 0.11, 0.05, 0.38, 0.045, 0xc8ff50, 0.55, 0.85);
  b = new GB(213);
  b.ell(0, 0.05, 0.36, 0.17, 0.1, 0.05, { c: 0x050302, rz: 0, j: 0 });
  // руки
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'L' : 'R';
    const au = node('armU' + sd, torso, s * 1.0, 1.0, 0.02);
    b = new GB(220 + s);
    b.ell(0, 0.02, 0, 0.42, 0.34, 0.4, BK());
    b.limb(1.0, 0.28, 0.23, BK());
    b.ell(s * 0.1, -0.3, 0.1, 0.3, 0.12, 0.25, MOSS());
    const pts = []; for (let k = 0; k <= 12; k++) { const t = k / 12, a = t * TAU * 1.5 + (s > 0 ? 0 : 1); pts.push(new V3(Math.cos(a) * 0.3, -0.05 - t * 0.9, Math.sin(a) * 0.3)); }
    b.chain(pts, 0.065, 0.04, { c: 0x2d2218, j: 0.01 });
    attach(au, b, M.bark());
    const al = node('armL' + sd, au, 0, -1.0, 0);
    b = new GB(222 + s);
    b.ell(0, 0, 0, 0.3, 0.22, 0.3, BK());
    b.limb(1.0, 0.23, 0.2, BK());
    b.ell(0, -1.12, 0.06, 0.38, 0.32, 0.38, BK({ c: 0x4f4034 }));
    for (let k = 0; k < 4; k++) b.cone((k - 1.5) * 0.15, -1.22, 0.22, 0.06, 0.34, { rx: PI - 0.5, c: 0x2c231b, j: 0.01 });
    b.ell(0, -0.6, -0.15, 0.2, 0.3, 0.12, MOSS());
    const pts2 = []; for (let k = 0; k <= 12; k++) { const t = k / 12, a = t * TAU * 1.8 + 2; pts2.push(new V3(Math.cos(a) * 0.25, -0.1 - t * 0.95, Math.sin(a) * 0.25)); }
    b.chain(pts2, 0.06, 0.035, { c: 0x2d2218, j: 0.01 });
    for (let k = 0; k < 5; k++) b.cone(Math.cos(k * 1.3) * 0.2, -0.3 - k * 0.15, Math.sin(k * 1.3) * 0.2, 0.012, 0.35 + (k % 2) * 0.2, { rx: PI, c: 0x6c8a44, v: 0.2 });
    attach(al, b, M.bark());
  }
  // коріння, що волочиться позаду
  b = new GB(230);
  for (let r = 0; r < 4; r++) {
    const a0 = (r - 1.5) * 0.45, pts = [];
    for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push(new V3(Math.sin(a0) * (0.3 + t * 0.6), 0.7 - t * 0.6 + 0.04 * Math.sin(k * 2), -0.5 - t * 1.6 + 0.1 * Math.sin(k + r))); }
    b.chain(pts, 0.09, 0.025, { c: 0x2d2218, j: 0.02 });
  }
  attach(torso, b, M.bark(), { nobody: true });
  return root;
}

/* ------------------------------------------------------------------ МОДЕЛЬ: РОГАТИЙ */
function addAntlers(b, sc) {
  const bone = 0xcfc6a6, tip = 0xf7f3df;
  for (const s of [-1, 1]) {
    const P = (t) => new V3(s * (0.12 + 1.45 * t), 0.2 + 2.0 * t - 0.65 * t * t, 0.05 - 0.9 * t + 1.1 * t * t).multiplyScalar(sc);
    const pts = []; for (let i = 0; i <= 12; i++) pts.push(P(i / 12));
    b.chain(pts, 0.1 * sc, 0.026 * sc, { c: bone, j: 0.008, v: 0.1 }, tip);
    b.ell(s * 0.12 * sc, 0.2 * sc, 0.05 * sc, 0.13 * sc, 0.1 * sc, 0.13 * sc, { c: 0x8f866c, j: 0.02 });
    const tk = [0.16, 0.27, 0.38, 0.5, 0.62, 0.74, 0.86, 0.95];
    tk.forEach((t, i) => {
      const p0 = P(t), p1 = P(t + 0.02), tan = new V3().subVectors(p1, p0).normalize();
      const dir = tan.clone().multiplyScalar(0.3).add(new V3(s * 0.35, 0.85, (i % 2 ? 0.5 : -0.3))).normalize();
      const L = (1.05 - t * 0.6) * sc * (0.85 + hash3(i, s, 3, 1) * 0.3);
      const q = []; for (let k = 0; k <= 4; k++) { const u = k / 4; q.push(p0.clone().addScaledVector(dir, L * u).addScaledVector(tan, 0.35 * L * u * u).add(new V3(0, 0.08 * L * u * u, 0))); }
      b.chain(q, 0.06 * sc * (1 - t * 0.4), 0.012 * sc, { c: bone, j: 0.006 }, tip);
      if (i % 2 === 0 && i < 6) {                       // другорядні відгалуження
        const pp = q[2], d2 = new V3(s * 0.7, 0.5, (i % 4 ? 0.6 : -0.6)).add(dir).normalize();
        const q2 = [pp, pp.clone().addScaledVector(d2, L * 0.28), pp.clone().addScaledVector(d2, L * 0.5).add(new V3(0, 0.08 * sc, 0))];
        b.chain(q2, 0.04 * sc, 0.01 * sc, { c: bone, j: 0.004 }, tip);
      }
    });
    const bp = P(0.03), br = [bp, bp.clone().add(new V3(s * 0.15, 0.05, 0.45 * sc)), bp.clone().add(new V3(s * 0.2, 0.28 * sc, 0.8 * sc)), bp.clone().add(new V3(s * 0.2, 0.7 * sc, 0.95 * sc))];
    b.chain(br, 0.06 * sc, 0.014 * sc, { c: bone, j: 0.005 }, tip);
  }
}
function buildStag() {
  const root = new TH.Group(); root.name = 'root';
  const rig = node('rig', root), body = node('body', rig, 0, 2.05, 0);
  const FUR = (o) => Object.assign({ c: 0x626d78, c2: 0x2b3540, c3: 0xb9b5a5, j: 0.04, v: 0.22 }, o);
  const BONE = (o) => Object.assign({ c: 0xd6d1bc, j: 0.01, v: 0.1 }, o);
  let b = new GB(301);
  b.ell(0, 0.08, 0.72, 0.72, 0.8, 0.95, FUR());
  b.ell(0, 0.0, -0.05, 0.64, 0.66, 0.72, FUR({ c: 0x707c88 }));
  b.ell(0, 0.04, -0.78, 0.66, 0.72, 0.85, FUR());
  b.ell(0, 0.48, 0.95, 0.5, 0.35, 0.55, FUR({ c: 0x5a6672 }));      // холка
  for (let i = 0; i < 9; i++) b.cone(0, 0.52 - Math.abs(i - 4) * 0.012 - (i > 4 ? (i - 4) * 0.03 : 0), 1.05 - i * 0.28, 0.07, 0.28, { rx: -0.2, c: 0xc9c4ad, j: 0.02 });
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {             // оголені ребра
    const z = 1.15 - i * 0.2, pts = [], R = 0.66 - Math.abs(i - 2) * 0.04;
    for (let k = 0; k <= 6; k++) { const a = lerp(0.35, 2.7, k / 6); pts.push(new V3(s * Math.sin(a) * R, Math.cos(a) * R * 0.95 + 0.05, z - Math.sin(a) * 0.06)); }
    b.chain(pts, 0.03, 0.014, BONE({ c: 0xe2dcc4, v: 0.05 }));
  }
  for (const s of [-1, 1]) b.cone(s * 0.4, 0.45, -1.2, 0.09, 0.26, { rx: -0.2, c: 0xd6d1bc, j: 0.01 });  // кістки таза
  for (let i = 0; i < 9; i++) b.cone((hash3(i, 1, 2, 3) - 0.5) * 1.1, -0.4 - hash3(i, 2, 2, 3) * 0.2, 0.9 - i * 0.28, 0.025, 0.55 + hash3(i, 5, 2, 3) * 0.6, { rx: PI, c: 0x7f8e86, c2: 0x7f8e86, v: 0.25 }); // звисаючий мох / лахміття
  attach(body, b, M.bone());
  const tail = node('tail', body, 0, 0.35, -1.5);
  b = new GB(302);
  b.ell(0, 0, -0.12, 0.1, 0.12, 0.26, FUR({ c: 0xe0ddd0 }));
  attach(tail, b, M.bone());
  const neck = node('neck', body, 0, 0.42, 1.3);
  b = new GB(303);
  b.seg(new V3(0, 0, 0), new V3(0, 0, 1.25), 0.46, 0.27, FUR());
  b.ell(0, -0.12, 0.6, 0.22, 0.26, 0.7, FUR({ c: 0xcfcab8 }));
  for (let i = 0; i < 6; i++) b.cone(0, 0.3 - i * 0.02, 0.05 + i * 0.2, 0.09, 0.36 - i * 0.03, { rx: -0.9, c: 0xb5b3a4, j: 0.02, v: 0.2 });
  for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; b.cone(Math.sin(a) * 0.4, Math.cos(a) * 0.4 - 0.05, 0.1 + (i % 3) * 0.1, 0.07, 0.26 + (i % 2) * 0.1, { rx: PI / 2 + 0.5, ry: 0, rz: -a + PI, c: 0x8f9aa2, j: 0.03, v: 0.2 }); }
  attach(neck, b, M.bone());
  const head = node('head', neck, 0, 0, 1.22); head.scale.setScalar(1.4);
  b = new GB(304);
  b.ell(0, 0, 0.3, 0.2, 0.2, 0.46, BONE({ c: 0xd8d3bd, c2: 0xe8e4d2, c3: 0xaaa58f }));
  b.add(new TH.CylinderGeometry(0.075, 0.15, 0.48, 6, 1), { rx: PI / 2, y: -0.06, z: 0.72, c: 0xd2cdb7, j: 0.01 });
  b.ell(0, -0.04, 0.98, 0.075, 0.06, 0.075, { c: 0x1a1a1a });
  for (const s of [-1, 1]) {
    b.ell(s * 0.13, 0.04, 0.5, 0.075, 0.1, 0.09, { c: 0x000000, v: 0, rz: s * -0.1 });  // очні западини
    b.ell(s * 0.26, 0.12, -0.03, 0.09, 0.07, 0.3, { c: 0xa8a48e, rz: s * -0.5, ry: s * 0.25, j: 0.01 });  // вуха-листки
  }
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) b.cone(s * 0.075, -0.1, 0.7 + i * 0.07, 0.012, 0.07, { rx: PI, c: 0xf0ecdc, v: 0 });
  attach(head, b, M.bone());
  const jaw = node('jaw', head, 0, -0.1, 0.35);
  b = new GB(305);
  b.seg(new V3(0, 0, 0), new V3(0, -0.04, 0.55), 0.09, 0.05, BONE({ c: 0xc8c3ad }));
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) b.cone(s * 0.05, 0.01, 0.12 + i * 0.09, 0.01, 0.06, { c: 0xf0ecdc, v: 0 });
  attach(jaw, b, M.bone());
  eyeBall(head, -0.13, 0.04, 0.52, 0.05, 0x66ffe8, 0.9, 0.9);
  eyeBall(head, 0.13, 0.04, 0.52, 0.05, 0x66ffe8, 0.9, 0.9);
  const ant = node('antlers', head, 0, 0.12, 0.12);
  b = new GB(306);
  addAntlers(b, 1.25);
  attach(ant, b, M.bone());
  // ноги
  const mk = (nm, x, z, hind) => {
    const u = node(nm + 'u', body, x, -0.25, z);
    b = new GB(310 + (hind ? 3 : 0));
    b.limb(0.9, hind ? 0.25 : 0.21, 0.11, FUR());
    b.ell(0, -0.14, hind ? -0.06 : 0.0, hind ? 0.26 : 0.22, 0.4, 0.28, FUR());
    attach(u, b, M.bone());
    const l = node(nm + 'l', u, 0, -0.9, 0);
    b = new GB(320);
    b.limb(0.88, 0.095, 0.06, BONE({ c: 0xcac5ae }));
    b.ell(0, -0.02, 0, 0.1, 0.1, 0.1, BONE({ c: 0xbab59e }));
    b.ell(0, -0.9, 0.04, 0.08, 0.05, 0.12, { c: 0x23282c });
    b.cone(0, -0.95, 0.07, 0.07, 0.1, { rx: PI / 2, c: 0x23282c, j: 0.005 });
    attach(l, b, M.bone());
    return l;
  };
  mk('FL', -0.34, 1.0, false); mk('FR', 0.34, 1.0, false); mk('HL', -0.34, -0.95, true); mk('HR', 0.34, -0.95, true);
  // міст-імла
  const mist = node('mist', rig, 0, 0, 0);
  for (let i = 0; i < 5; i++) { const s = glow(0x8ec4e0, 3.2, 0.2); s.name = 'mist' + i; s.userData.eyeGlow = true; mist.add(s); }
  const cg = glow(0x70ffe0, 3.4, 0.16); cg.position.set(0, 2.3, 0.5); cg.name = 'aura'; cg.userData.eyeGlow = true; rig.add(cg);
  return root;
}

/* ------------------------------------------------------------------ шаблони й клонування */
const TEMPLATES = {};
function template(type, variant) {
  const key = type + (variant || 0);
  if (TEMPLATES[key]) return TEMPLATES[key];
  const t = type === 'wolf' ? buildWolf(variant || 0) : type === 'shade' ? buildShade() : type === 'hollow' ? buildHollow() : buildStag();
  return (TEMPLATES[key] = t);
}
function instantiate(type, variant) {
  const g = template(type, variant).clone(true);
  g.name = 'monster_' + type;
  const bones = {}, bodyMeshes = [], glows = [], eyes = [];
  g.traverse(o => {
    if (o.name && o !== g) bones[o.name] = o;
    if (o.isMesh && o.userData.body) bodyMeshes.push({ mesh: o, mat: o.material });
    if (o.isSprite && o.userData.eyeGlow) glows.push(o);
    if (o.isMesh && o.userData.eye) eyes.push(o);
  });
  return { g, bones, bodyMeshes, glows, eyes };
}

/* ------------------------------------------------------------------ дані типів */
const DEFS = {
  wolf: { name: 'Вовк', hp: 32, dmg: 8, speed: 6.2, radius: 0.55, height: 1.3, knock: 6, mass: 1, turn: 8 },
  shade: { name: 'Тінь', hp: 46, dmg: 13, speed: 6.0, radius: 0.45, height: 2.7, knock: 2.5, mass: 0.7, turn: 9 },
  hollow: { name: 'Порожній', hp: 260, dmg: 30, speed: 2.3, radius: 1.25, height: 3.1, knock: 1.2, mass: 8, turn: 1.7 },
  stag: { name: 'Рогатий', hp: 1100, dmg: 34, speed: 4.4, radius: 2.0, height: 4.2, knock: 0.4, mass: 40, turn: 2.4 }
};
const DEATH = { wolf: 1.5, shade: 1.1, hollow: 2.6, stag: 3.8 };
const LIMIT = { low: 8, medium: 14, high: 20 };

/* ------------------------------------------------------------------ стан модуля */
const list = [], dying = [];
let time = 0, lastHit = -9, howlT = 10;
const C = { P: null, lookX: 0, lookZ: 1, torch: false, fire: null, fireOn: false, fx: 0, fz: 0, fr: 0, night: 1, lungers: 0, maxLungers: 1, nWolves: 0 };
const _v = new V3();

const H = (x, z) => (NF.world && NF.world.heightAt) ? NF.world.heightAt(x, z) : 0;
function sfx(name, pos, vol) { NF.emit('sfx', { name, pos: pos ? pos.clone() : undefined, vol }); }

function hurt(m, mult) {
  if (NF.state && NF.state.over) return false;
  if (time - lastHit < 0.25) return false;
  lastHit = time;
  NF.emit('hit:player', { dmg: m.dmg * (mult || 1), from: m.type });
  return true;
}

/* допоміжне: рух */
function steer(m, dx, dz, spd, dt, turn) {
  const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  const want = Math.atan2(dx, dz), df = angDiff(m.yaw, want), tr = (turn || m.def.turn) * dt;
  m.yaw += clamp(df, -tr, tr);
  const al = Math.max(0, Math.cos(angDiff(m.yaw, want))), v = spd * (0.3 + 0.7 * al);
  m.pos.x += Math.sin(m.yaw) * v * dt; m.pos.z += Math.cos(m.yaw) * v * dt; m.curSp = v;
}
function face(m, dx, dz, dt, turn) {
  const want = Math.atan2(dx, dz), tr = (turn || m.def.turn) * dt; m.yaw += clamp(angDiff(m.yaw, want), -tr, tr);
}
function fireRepel(m, out) {
  out.x = 0; out.z = 0;
  if (!C.fireOn || m.boss) return out;
  const dx = m.pos.x - C.fx, dz = m.pos.z - C.fz, d = Math.hypot(dx, dz) || 0.001, band = 4.5, k = clamp((C.fr + band - d) / band, 0, 1);
  if (k > 0) { out.x = dx / d * k; out.z = dz / d * k; }
  return out;
}
const _fr = { x: 0, z: 0 };
function aggroOf(m, d) {
  if (C.torch && d < 11) return m.type === 'wolf' ? 0.45 : m.type === 'shade' ? 0.5 : m.type === 'hollow' ? 0.6 : 0.9;
  return 1;
}
function isWatched(m, d) {
  if (!C.P || d > 70) return false;
  const vx = (m.pos.x - C.P.x) / (d || 1), vz = (m.pos.z - C.P.z) / (d || 1);
  const dot = C.lookX * vx + C.lookZ * vz;
  return dot > (m.ai.watched ? 0.5 : 0.6);
}

/* ------------------------------------------------------------------ ШІ: ВОВК */
function setSt(m, st, t) { m.ai.st = st; m.ai.t = t; m.stT = 0; }
function aiWolf(m, dt) {
  const A = m.ai, P = C.P;
  A.cd -= dt; A.snd -= dt; A.t -= dt; m.stT += dt;
  if (!P) { m.curSp = 0; return; }
  const dx = P.x - m.pos.x, dz = P.z - m.pos.z, d = Math.hypot(dx, dz) || 0.001, ag = aggroOf(m, d);
  m.look = angDiff(m.yaw, Math.atan2(dx, dz));
  if (m.hp < m.maxHp * 0.25 && !A.fled) { A.fled = true; setSt(m, 'flee', rnd(3, 5)); }
  switch (A.st) {
    case 'circle': {
      const want = A.cr / (ag < 1 ? 0.65 : 1) + (A.cd > 0 ? 0 : 0);
      const tx = -dz / d * A.dir, tz = dx / d * A.dir, rad = clamp((d - want) * 0.35, -1, 1.2);
      let vx = dx / d * rad + tx * 0.95, vz = dz / d * rad + tz * 0.95;
      fireRepel(m, _fr); vx += _fr.x * 2.2; vz += _fr.z * 2.2;
      const far = d > want + 7;
      steer(m, vx, vz, m.speed * (d > 30 ? 1.35 : far ? 1.15 : 0.72) * (ag < 1 ? 0.8 : 1), dt);
      if (A.snd <= 0 && d < 24) { sfx('wolf_growl', m.pos, 0.7); A.snd = rnd(5, 11); }
      if (A.t <= 0) {
        if (d < want + 5 && A.cd <= 0 && C.lungers < C.maxLungers && Math.random() < ag) {
          setSt(m, 'windup', 0.5 / (0.8 + ag * 0.2)); C.lungers++; sfx('wolf_growl', m.pos, 1);
        } else { A.t = rnd(1.5, 3.5); if (Math.random() < 0.25) A.dir *= -1; }
      }
      break;
    }
    case 'windup':
      face(m, dx, dz, dt, 12); m.curSp = 0; C.lungers++;
      if (A.t <= 0) { setSt(m, 'lunge', 0.9); A.hit = false; A.la = Math.atan2(dx, dz); A.lT = 0.9; }
      break;
    case 'lunge': {
      C.lungers++;
      const want = Math.atan2(dx, dz); if (A.t > 0.45) A.la += clamp(angDiff(A.la, want), -2.6 * dt, 2.6 * dt);
      const v = m.speed * 2.15; m.pos.x += Math.sin(A.la) * v * dt; m.pos.z += Math.cos(A.la) * v * dt; m.yaw = A.la; m.curSp = v;
      A.lp = 1 - A.t / A.lT;
      if (!A.hit && d < 1.5 + m.radius * 0.4) { A.hit = true; hurt(m); setSt(m, 'recover', rnd(1.2, 1.9)); A.cd = rnd(4, 7.5) / ag; A.back = true; }
      else if (A.t <= 0) { setSt(m, 'recover', 0.9); A.cd = rnd(3, 5) / ag; A.back = false; }
      break;
    }
    case 'recover': {
      const sp = m.speed * (A.back ? 0.7 : 0.4) * clamp(A.t / 0.8, 0.2, 1);
      fireRepel(m, _fr);
      steer(m, -dx / d + _fr.x, -dz / d + _fr.z, sp, dt, 9);
      if (A.t <= 0) setSt(m, 'circle', rnd(1, 2.5));
      break;
    }
    case 'flee': {
      fireRepel(m, _fr);
      steer(m, -dx / d + _fr.x, -dz / d + _fr.z, m.speed * 1.1, dt, 9);
      if (A.t <= 0) setSt(m, 'circle', rnd(1.5, 3));
      break;
    }
  }
}

/* ------------------------------------------------------------------ ШІ: ТІНЬ */
function aiShade(m, dt) {
  const A = m.ai, P = C.P;
  A.cd -= dt; A.wh -= dt; A.gl -= dt; m.stT += dt;
  if (!P) { m.curSp = 0; return; }
  const dx = P.x - m.pos.x, dz = P.z - m.pos.z, d = Math.hypot(dx, dz) || 0.001, ag = aggroOf(m, d);
  const watched = isWatched(m, d);
  if (watched && !A.watched) A.wT = 0;
  A.watched = watched; A.wT = watched ? A.wT + dt : 0;
  face(m, dx, dz, dt, watched ? 4 : 9);
  A.tiltT -= dt; if (A.tiltT <= 0) { A.tiltT = rnd(0.35, 0.9); A.tilt = (Math.random() < 0.5 ? -1 : 1) * rnd(0.25, 0.55); }
  if (A.wh <= 0 && d < 38) { sfx('shade_whisper', m.pos, watched && d < 12 ? 1 : 0.7); A.wh = watched ? rnd(2.5, 4.5) : rnd(4, 8); }
  if (watched) {
    if (A.st === 'windup') { A.st = 'stalk'; A.cd = 0.9; }
    m.curSp = 0; return;
  }
  const torchNear = C.torch && d < 6;
  switch (A.st) {
    case 'stalk': {
      fireRepel(m, _fr);
      if (torchNear) steer(m, -dx / d + _fr.x, -dz / d + _fr.z, m.speed * 0.45, dt);
      else steer(m, dx / d + _fr.x * 2, dz / d + _fr.z * 2, m.speed * (C.torch && d < 11 ? 0.4 : 1) * (d > 25 ? 1.25 : 1), dt);
      if (A.gl <= 0 && d > 9) {
        const k = rnd(2.5, 4);
        const nx = m.pos.x + dx / d * k, nz = m.pos.z + dz / d * k;
        if (!(C.fireOn && Math.hypot(nx - C.fx, nz - C.fz) < C.fr + 1)) { m.pos.x = nx; m.pos.z = nz; m.glitchT = 0.25; }
        A.gl = rnd(3.5, 7);
      }
      if (d < 2.2 + m.radius && A.cd <= 0 && !torchNear && Math.random() < ag + 0.02) setSt(m, 'windup', 0.5);
      break;
    }
    case 'windup':
      m.curSp = 0;
      if (A.t <= 0 || (A.t -= dt, A.t <= 0)) {
        if (d < 3.2) hurt(m);
        sfx('shade_whisper', m.pos, 1);
        A.cd = 1.7 / ag; setSt(m, 'recover', 0.55);
      }
      break;
    case 'recover':
      m.curSp = 0; if ((A.t -= dt) <= 0) setSt(m, 'stalk', 0);
      break;
  }
}

/* ------------------------------------------------------------------ ШІ: ПОРОЖНІЙ */
function aiHollow(m, dt) {
  const A = m.ai, P = C.P;
  A.cd -= dt; m.stT += dt;
  if (!P) { m.curSp = 0; return; }
  const dx = P.x - m.pos.x, dz = P.z - m.pos.z, d = Math.hypot(dx, dz) || 0.001, ag = aggroOf(m, d);
  m.look = angDiff(m.yaw, Math.atan2(dx, dz));
  if (!A.noticed && d < 32) { A.noticed = true; sfx('roar', m.pos, 0.55); }
  switch (A.st) {
    case 'chase': {
      fireRepel(m, _fr);
      steer(m, dx / d + _fr.x * 2.2, dz / d + _fr.z * 2.2, m.speed * (0.6 + 0.4 * ag), dt);
      if (d < 3.6 + m.radius * 0.5 && A.cd <= 0 && Math.abs(m.look) < 0.6 && !(C.torch && Math.random() < 0.4 * dt * 10)) { setSt(m, 'windup', 0.95); A.t0 = 0.95; }
      break;
    }
    case 'windup':
      face(m, dx, dz, dt, 1.2); m.curSp = 0;
      if ((A.t -= dt) <= 0) {
        setSt(m, 'strike', 0.28);
        const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw), dot = (dx * fx + dz * fz) / d;
        if (d < 4.6 && dot > 0.2) hurt(m);
        sfx('hit', m.pos, 0.9);
      }
      break;
    case 'strike': m.curSp = 0; if ((A.t -= dt) <= 0) { setSt(m, 'recover', 1.1); A.cd = 2.2 / ag; } break;
    case 'recover': m.curSp = 0; if ((A.t -= dt) <= 0) setSt(m, 'chase', 0); break;
  }
}

/* ------------------------------------------------------------------ ШІ: РОГАТИЙ */
function phaseOf(m) { const f = m.hp / m.maxHp; return f > 0.66 ? 1 : f > 0.33 ? 2 : 3; }
function summonWolves(m) {
  const n = Math.min(2 + Math.floor(C.night / 15), 5);
  for (let i = 0; i < n; i++) {
    const a = rnd(0, TAU), r = rnd(6, 10), p = new V3(m.pos.x + Math.cos(a) * r, 0, m.pos.z + Math.sin(a) * r);
    const w = api.spawn('wolf', p); if (w) { w.ai.st = 'circle'; w.ai.cd = rnd(0.5, 1.5); }
  }
}
function aiStag(m, dt) {
  const A = m.ai, P = C.P;
  A.cd -= dt; A.chcd -= dt; A.sumcd -= dt; m.stT += dt;
  const ph = phaseOf(m); m.phase = ph;
  if (ph > A.phase) { A.phase = ph; if (A.st !== 'enter') { setSt(m, 'summon', 2.0); A.sumDone = false; sfx('roar', m.pos, 1); } }
  if (!P) { m.curSp = 0; return; }
  const dx = P.x - m.pos.x, dz = P.z - m.pos.z, d = Math.hypot(dx, dz) || 0.001, ag = aggroOf(m, d);
  m.look = angDiff(m.yaw, Math.atan2(dx, dz));
  const fireSlow = (C.fireOn && Math.hypot(m.pos.x - C.fx, m.pos.z - C.fz) < C.fr) ? 0.5 : 1;
  const spd = m.speed * (ph === 3 ? 1.3 : ph === 2 ? 1.12 : 1) * fireSlow;
  switch (A.st) {
    case 'enter':
      m.curSp = 0; face(m, dx, dz, dt, 2);
      if (m.stT > 0.4 && !A.roared) { A.roared = true; sfx('roar', m.pos, 1); }
      if (m.stT > 2.2) { setSt(m, 'chase', 0); A.chcd = 3; }
      break;
    case 'chase': {
      steer(m, dx / d, dz / d, spd * (0.7 + 0.3 * ag), dt);
      if (d < 4.8 + m.radius * 0.4 && A.cd <= 0 && Math.abs(m.look) < 0.7) { setSt(m, 'gore', 0); A.gh = false; }
      else if (A.chcd <= 0 && d > 7 && d < 30 && Math.random() < 0.6) { setSt(m, 'cwind', 1.05); A.t0 = 1.05; }
      else if (A.sumcd <= 0 && C.nWolves < 3) { setSt(m, 'summon', 2.0); A.sumDone = false; sfx('roar', m.pos, 1); }
      break;
    }
    case 'gore': {
      m.curSp = 0; face(m, dx, dz, dt, 3);
      if (m.stT > 0.55 && !A.gh) {
        A.gh = true; const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw), dot = (dx * fx + dz * fz) / d;
        if (d < 6.2 && dot > 0.1) hurt(m);
      }
      if (m.stT > 1.2) { setSt(m, 'chase', 0); A.cd = (ph === 3 ? 1.8 : 2.8) / ag; }
      break;
    }
    case 'cwind':
      m.curSp = 0; if (A.t > 0.35) face(m, dx, dz, dt, 5);
      if ((A.t -= dt) <= 0) { A.la = Math.atan2(dx, dz); A.chHit = false; setSt(m, 'charge', 1.15); sfx('roar', m.pos, 0.9); }
      break;
    case 'charge': {
      const want = Math.atan2(dx, dz); A.la += clamp(angDiff(A.la, want), -0.9 * dt, 0.9 * dt);
      const v = 21 * (ph === 3 ? 1.15 : 1) * (1 + (C.night - 1) * 0.003); m.yaw = A.la;
      m.pos.x += Math.sin(A.la) * v * dt; m.pos.z += Math.cos(A.la) * v * dt; m.curSp = v;
      if (!A.chHit && d < m.radius + 1.3) { A.chHit = true; hurt(m, 1.4); }
      if ((A.t -= dt) <= 0) { setSt(m, 'stun', ph === 3 ? 1.0 : 1.5); A.chcd = (ph === 1 ? 7 : ph === 2 ? 5.5 : 3.8) / ag; }
      break;
    }
    case 'stun': m.curSp = 0; if ((A.t -= dt) <= 0) setSt(m, 'chase', 0); break;
    case 'summon':
      m.curSp = 0; face(m, dx, dz, dt, 2);
      if (m.stT > 1.0 && !A.sumDone) { A.sumDone = true; summonWolves(m); A.sumcd = rnd(32, 45); }
      if (m.stT > 2.0) setSt(m, 'chase', 0);
      break;
  }
}

/* ------------------------------------------------------------------ АНІМАЦІЇ */
function animWolf(m, dt) {
  const b = m.b, a = m.a, A = m.ai, st = A.st, sp = m.sp, amt = clamp(sp / (m.speed * 1.1), 0, 1.3), t = time;
  a.ph += dt * (3 + sp * 1.05);
  a.crouch = damp(a.crouch, st === 'windup' ? 1 : 0, 14, dt);
  a.lunge = damp(a.lunge, st === 'lunge' ? 1 : 0, 16, dt);
  a.open = damp(a.open, st === 'lunge' ? 0.9 : st === 'windup' ? 0.4 + Math.sin(t * 40) * 0.07 : st === 'recover' ? 0.2 : (A.snd < 0.8 && A.snd > 0 ? 0.25 : 0.04 + Math.sin(t * 2.2) * 0.02), 14, dt);
  const run = clamp((sp - 5) / 6, 0, 1), p = a.ph, c = a.crouch, L = a.lunge;
  const off = { FL: 0, FR: lerp(PI, 0.45, run), HL: lerp(PI, PI * 0.9, run), HR: lerp(0, PI * 0.9 + 0.45, run) };
  for (const k of ['FL', 'FR', 'HL', 'HR']) {
    const ph = p + off[k], s = Math.sin(ph), cs = Math.cos(ph), u = b[k + 'u'], l = b[k + 'l'], hind = k[0] === 'H', K = amt * (1 - L);
    if (hind) { u.rotation.x = -0.3 + s * 0.7 * K + L * 0.95 - c * 0.35; l.rotation.x = 0.6 + Math.max(0, -cs) * 0.95 * K - L * 0.75 + c * 0.5; }
    else { u.rotation.x = s * 0.75 * K - L * 1.25 + c * 0.55; l.rotation.x = 0.1 + Math.max(0, -cs) * 1.0 * K + c * 0.3 + L * 0.1; }
  }
  const bob = Math.abs(Math.sin(p)) * 0.06 * amt * (1 + run);
  b.body.position.y = 0.92 + bob - c * 0.3 + Math.sin(t * 2.4 + m.seed) * 0.008;
  b.body.rotation.x = Math.sin(p) * 0.07 * run - L * 0.28 + c * 0.12;
  b.body.rotation.z = Math.sin(p) * 0.03 * amt;
  const look = clamp(m.look || 0, -0.9, 0.9);
  b.neck.rotation.x = 0.3 + c * 0.3 - L * 0.7 + Math.sin(t * 1.7 + m.seed) * 0.02;
  b.neck.rotation.y = look * 0.5; b.head.rotation.y = look * 0.5;
  b.head.rotation.x = -b.neck.rotation.x * 0.55 + 0.1 + L * 0.2;
  b.jaw.rotation.x = a.open;
  b.tail.rotation.x = -0.75 + L * 0.6 + c * 0.2 + Math.sin(p * 0.5) * 0.1 * amt; b.tail.rotation.y = Math.sin(p * 0.5 + 1) * 0.25 * amt + Math.sin(t * 1.3 + m.seed) * 0.08;
  b.earL.rotation.x = -L * 0.8 - c * 0.5; b.earR.rotation.x = -L * 0.8 - c * 0.5;
  b.earL.rotation.z = -0.12 - c * 0.3; b.earR.rotation.z = 0.12 + c * 0.3;
  b.rig.position.y = L > 0.05 ? Math.sin(clamp(A.lp || 0, 0, 1) * PI) * 0.75 * L : 0;
}

function animShade(m, dt) {
  const b = m.b, a = m.a, A = m.ai, t = time, sp = m.sp, mov = clamp(sp / m.speed, 0, 1.3);
  a.ph += dt * (sp * 1.1);
  const q = Math.floor(a.ph * 1.5) / 1.5, ss = Math.sin(q * 2.3), cc = Math.cos(q * 2.3);
  a.freeze = damp(a.freeze, A.watched ? 1 : 0, 20, dt);
  a.wind = damp(a.wind, A.st === 'windup' ? 1 : 0, 9, dt);
  a.strike = damp(a.strike, A.st === 'recover' ? 1 : 0, 25, dt);
  const fz = a.freeze, w = a.wind, st = a.strike, tr = 0.025 + fz * 0.05;
  const nz = (k) => (Math.sin(t * (29 + k * 7.3) + k * 13) + Math.sin(t * (17 + k * 3.1) + k)) * 0.5;
  for (const [sd, sg] of [['L', -1], ['R', 1]]) {
    const sw = sg * ss, uL = b['legU' + sd], lL = b['legL' + sd];
    uL.rotation.x = sw * 0.7 * mov + nz(sg) * tr * 0.5; lL.rotation.x = Math.max(0, -sg * cc) * 1.0 * mov + 0.05;
    const aU = b['armU' + sd], aL = b['armL' + sd], hd = b['hand' + sd];
    aU.rotation.x = (-sw * 0.3 * mov + 0.08 + nz(sg + 4) * tr) * (1 - w) + w * -2.5 + st * 1.9 * 0 - fz * 0.25 + st * -0.9;
    aU.rotation.z = sg * (0.14 + fz * 0.28 + w * 0.2) + nz(sg + 8) * tr;
    aL.rotation.x = (-0.1 + nz(sg + 2) * tr * 1.5) * (1 - w) + w * -0.5 - fz * 0.35;
    hd.rotation.z = nz(sg + 12) * (0.2 + fz * 0.3); hd.rotation.x = nz(sg + 14) * 0.2;
  }
  b.hips.position.y = 1.32 + Math.abs(Math.sin(q * 2.3)) * 0.03 * mov;
  b.torso.rotation.x = 0.1 + 0.2 * mov + w * 0.3 - fz * 0.08 + st * 0.3 + nz(1) * tr * 0.5;
  b.torso.rotation.y = nz(9) * tr; b.torso.rotation.z = nz(3) * tr;
  b.neck.rotation.x = 0.35 + mov * 0.15 + fz * -0.25;
  b.head.rotation.z = fz * (A.tilt || 0) + nz(5) * 0.05;
  b.head.rotation.x = 0.1 - fz * 0.2 + nz(6) * tr; b.head.rotation.y = nz(7) * tr * 2 + (m.look || 0) * 0;
  for (let i = 0; i < 8; i++) {
    const tt = b['tat' + i]; if (!tt) continue;
    tt.rotation.x = (Math.sin(t * 1.9 + i * 1.3) * 0.1 + mov * 0.4) * Math.cos(i / 8 * TAU) * 0.8 - mov * 0.1;
    tt.rotation.z = Math.sin(t * 1.6 + i * 0.9) * 0.1 + mov * 0.3 * Math.sin(i / 8 * TAU) * 0.5;
  }
  // мерехтіння / глюк
  const gl = m.glitchT > 0 ? (m.glitchT -= dt, 0.5) : 0;
  const pHide = (A.watched ? 0.06 : 0.012) + gl;
  b.rig.visible = !(Math.random() < pHide && m.dist < 60);
  const sh = (A.watched ? 0.07 : 0.015) + gl * 0.2;
  b.rig.position.x = (Math.random() - 0.5) * sh * (Math.random() < 0.3 ? 2 : 0); b.rig.position.z = (Math.random() - 0.5) * sh * 0.5;
  b.rig.scale.set(1 + (gl ? (Math.random() - 0.5) * 0.3 : 0), 1 + Math.sin(t * 7 + m.seed) * 0.012 + (gl ? 0.15 : 0), 1);
}

function animHollow(m, dt) {
  const b = m.b, a = m.a, A = m.ai, t = time, sp = m.sp, mov = clamp(sp / m.speed, 0, 1.3);
  a.ph += dt * sp * 1.15;
  const s = Math.sin(a.ph), c = Math.cos(a.ph);
  const target = A.st === 'windup' ? -2.95 : A.st === 'strike' ? -0.35 : A.st === 'recover' ? -0.2 + Math.min(1, m.stT / 1.1) * 0.35 : 0.1;
  a.arm = damp(a.arm, target, A.st === 'strike' ? 38 : A.st === 'windup' ? 4.5 : 3, dt);
  const wnd = A.st === 'windup' ? clamp(1 - A.t / (A.t0 || 1), 0, 1) : 0;
  a.lean = damp(a.lean, A.st === 'windup' ? -0.32 : A.st === 'strike' ? 0.5 : A.st === 'recover' ? 0.3 : 0.14, A.st === 'strike' ? 30 : 4, dt);
  for (const [sd, sg] of [['L', -1], ['R', 1]]) {
    b['leg' + sd].rotation.x = sg * s * 0.55 * mov;
    const swing = -sg * s * 0.3 * mov, aU = b['armU' + sd], aL = b['armL' + sd];
    aU.rotation.x = A.st === 'windup' || A.st === 'strike' || (A.st === 'recover' && m.stT < 1.1) ? a.arm : a.arm + swing;
    aU.rotation.z = sg * (0.12 + (A.st === 'windup' ? 0.15 : 0) + Math.sin(t * 1.3) * 0.02);
    aL.rotation.x = A.st === 'windup' ? -0.6 * wnd - 0.2 : A.st === 'strike' ? -0.1 : -0.35 - Math.abs(swing) * 0.5 + Math.sin(t * 1.1 + sg) * 0.03;
  }
  b.torso.position.y = 1.55 + Math.abs(c) * 0.07 * mov + Math.sin(t * 1.4) * 0.015;
  b.torso.rotation.x = a.lean * 0.6 + 0.1; b.torso.rotation.z = s * 0.06 * mov; b.torso.rotation.y = s * 0.08 * mov + (m.look || 0) * 0.15;
  b.head.rotation.x = 0.1 + (A.st === 'windup' ? -0.35 : A.st === 'strike' ? 0.5 : 0) + Math.sin(t * 0.8) * 0.03;
  b.head.rotation.y = clamp(m.look || 0, -0.8, 0.8) * 0.5 + Math.sin(t * 0.6) * 0.06;
  const pulse = 1 + Math.sin(t * 2.6) * 0.1 + (A.st === 'windup' ? 0.35 * wnd : 0) + (A.st === 'strike' ? 0.5 : 0);
  b.core.scale.set(0.27 * pulse, 0.34 * pulse, 0.14); const g1 = b.coreGlow, g2 = b.coreGlow2;
  if (g1) { const k = 2.4 * pulse; g1.scale.set(k, k, 1); } if (g2) { const k = 0.9 * pulse; g2.scale.set(k, k, 1); }
}

function animStag(m, dt) {
  const b = m.b, a = m.a, A = m.ai, st = A.st, t = time, sp = m.sp, amt = clamp(sp / (m.speed * 1.2), 0, 1.4), ph = m.phase || 1;
  a.ph += dt * (2.2 + sp * 0.55);
  const rear = st === 'summon' ? Math.sin(clamp(m.stT / 2, 0, 1) * PI) : st === 'enter' ? Math.sin(clamp((m.stT - 0.2) / 1.8, 0, 1) * PI) : 0;
  a.rear = damp(a.rear, rear, 8, dt);
  const paw = st === 'cwind' ? 1 : 0; a.paw = damp(a.paw, paw, 12, dt);
  const stun = st === 'stun' ? 1 : 0; a.stun = damp(a.stun, stun, 8, dt);
  const charge = st === 'charge' ? 1 : 0; a.charge = damp(a.charge, charge, 12, dt);
  const gore = st === 'gore' ? (m.stT < 0.55 ? -clamp(m.stT / 0.55, 0, 1) : clamp(1 - (m.stT - 0.55) / 0.3, -1, 1) * 1.2) : 0; a.gore = damp(a.gore, gore, gore > 0 ? 30 : 8, dt);
  const run = clamp((sp - 4) / 10, 0, 1), p = a.ph, R = a.rear, W = a.paw, Ch = a.charge, K = amt * (1 - R);
  const offs = { FL: 0, FR: lerp(PI, 0.5, run), HL: lerp(PI, PI * 0.9, run), HR: lerp(0, PI * 0.9 + 0.5, run) };
  for (const k of ['FL', 'FR', 'HL', 'HR']) {
    const o = p + offs[k], s = Math.sin(o), cs = Math.cos(o), u = b[k + 'u'], l = b[k + 'l'], hind = k[0] === 'H';
    if (hind) { u.rotation.x = -0.2 + s * 0.5 * K + R * 0.3; l.rotation.x = 0.5 + Math.max(0, -cs) * 0.8 * K - R * 0.3; }
    else {
      u.rotation.x = s * 0.55 * K - R * 1.1; l.rotation.x = 0.1 + Math.max(0, -cs) * 1.0 * K + R * 1.4;
      if (k === 'FR') { u.rotation.x += W * (-0.4 + Math.sin(t * 14) * 0.6) - 0 ; l.rotation.x += W * 0.9; }   // риє землю
    }
  }
  b.body.position.y = 2.05 + Math.abs(Math.sin(p)) * 0.1 * amt - a.stun * 0.2 + R * 0.2 + Math.sin(t * 1.5) * 0.01;
  b.body.rotation.x = -R * 0.55 + a.stun * 0.1 + Math.sin(p) * 0.04 * run + Ch * 0.05;
  b.body.rotation.z = Math.sin(p) * 0.025 * amt;
  const look = clamp(m.look || 0, -0.7, 0.7);
  b.neck.rotation.x = -0.9 + R * 0.5 + W * 0.55 + a.stun * 1.15 + Ch * 0.75 + (a.gore < 0 ? a.gore * -0.55 * -1 : 0) + (a.gore > 0 ? a.gore * 1.5 : 0) + Math.sin(t * 1.4) * 0.025 + (a.gore < 0 ? a.gore * 0.5 : 0);
  b.neck.rotation.y = look * 0.5 + (a.gore > 0 ? 0 : 0);
  b.head.rotation.x = 0.9 - R * 0.3 - W * 0.2 - a.stun * 0.45 - Ch * 0.5 + (a.gore > 0 ? a.gore * 0.2 : 0);
  b.head.rotation.y = look * 0.4;
  b.jaw.rotation.x = (st === 'summon' || st === 'enter') ? 0.55 * Math.sin(clamp(m.stT / 2, 0, 1) * PI) + Math.sin(t * 22) * 0.04 * R : 0.03 + a.stun * 0.18 + Ch * 0.12 + (st === 'cwind' ? 0.15 : 0);
  b.tail.rotation.x = -0.3 + Math.sin(t * 2.1) * 0.12 + R * 0.4; b.tail.rotation.y = Math.sin(t * 1.4) * 0.2;
  b.antlers.rotation.z = Math.sin(t * 0.9) * 0.01;
  // імла й аура
  for (let i = 0; i < 5; i++) {
    const s = b['mist' + i]; if (!s) continue;
    const ang = t * (0.25 + i * 0.03) + i * 1.26, rr = 1.2 + (i % 3) * 0.5;
    s.position.set(Math.cos(ang) * rr * 0.9, 0.35 + Math.sin(t * 0.8 + i) * 0.18, Math.sin(ang) * rr * 1.6);
    const sc = 3.0 + Math.sin(t * 0.7 + i * 2) * 0.5 + (ph === 3 ? 0.8 : 0); s.scale.set(sc, sc * 0.55, 1);
  }
  if (b.aura) { const k = 3.4 + Math.sin(t * 1.6) * 0.3 + (ph === 3 ? 1.2 : ph === 2 ? 0.4 : 0); b.aura.scale.set(k, k, 1); }
  m.eyes.forEach(e => { const k = 0.05 * (1 + (ph - 1) * 0.25) * (1 + Math.sin(t * 3) * 0.08); e.scale.setScalar(k); });
}
const ANIM = { wolf: animWolf, shade: animShade, hollow: animHollow, stag: animStag };

/* ------------------------------------------------------------------ смерть */
function animDying(m, dt) {
  m.dT += dt;
  const T = DEATH[m.type], t = m.dT, u = clamp(t / T, 0, 1), b = m.b, e = u * u * (3 - 2 * u);
  const fade = clamp((t - (T - 0.6)) / 0.6, 0, 1);
  m.glows.forEach(g => { g.visible = t < T * 0.35; });
  m.eyes.forEach(g => { g.visible = t < T * 0.3; });
  if (m.type === 'wolf') {
    const side = m.dSide;
    b.rig.rotation.z = side * 1.5 * clamp(t / 0.5, 0, 1); b.rig.position.y = -0.35 * clamp(t / 0.5, 0, 1) + 0.25 * Math.sin(clamp(t / 0.3, 0, 1) * PI);
    b.body.position.y = 0.92 - 0.15 * e; b.jaw.rotation.x = 0.5;
    for (const k of ['FL', 'FR', 'HL', 'HR']) { b[k + 'u'].rotation.x = damp(b[k + 'u'].rotation.x, k[0] === 'F' ? -0.6 : 0.6, 8, dt); b[k + 'l'].rotation.x = damp(b[k + 'l'].rotation.x, 0.4, 8, dt); }
    if (t < 0.5) b.rig.rotation.x = -0.3 * Math.sin(t / 0.5 * PI);
  } else if (m.type === 'shade') {
    b.rig.visible = Math.random() > 0.25 * (1 - fade) - 0.0 && t < T;
    const j = (1 - u) * 0.15; b.rig.position.x = (Math.random() - 0.5) * j; b.rig.position.z = (Math.random() - 0.5) * j;
    b.rig.scale.set(1 - 0.85 * e, 1 + 0.5 * e, 1 - 0.85 * e);
    b.head.rotation.z = Math.sin(t * 40) * 0.4 * (1 - u); b.torso.rotation.x = -0.6 * Math.min(1, t * 3);
    for (const sd of ['L', 'R']) { b['armU' + sd].rotation.x = -2.8 * Math.min(1, t * 4); }
  } else if (m.type === 'hollow') {
    b.rig.position.y = -1.3 * e; b.rig.rotation.x = 0.55 * clamp(t / 1.2, 0, 1);
    b.torso.rotation.x = 0.4 * clamp(t / 1.2, 0, 1);
    for (const sd of ['L', 'R']) { b['armU' + sd].rotation.x = damp(b['armU' + sd].rotation.x, 0.5, 3, dt); b['leg' + sd].rotation.x = damp(b['leg' + sd].rotation.x, sd === 'L' ? -1.1 : 0.3, 3, dt); }
    b.head.rotation.x = damp(b.head.rotation.x, 0.9, 3, dt);
    const g = Math.max(0, 1 - t / (T * 0.45)); b.core.scale.setScalar(0.3 * g + 0.001);
    if (fade > 0) m.mesh.scale.setScalar(m.baseScale * (1 - fade * 0.85));
  } else {
    b.rig.position.y = -1.0 * e; b.rig.rotation.z = m.dSide * 0.5 * clamp(t / 2, 0, 1); b.body.rotation.x = -0.3 * Math.sin(clamp(t / 1.2, 0, 1) * PI) + 0.1;
    b.neck.rotation.x = damp(b.neck.rotation.x, 0.25, 2.5, dt); b.head.rotation.x = damp(b.head.rotation.x, 0.2, 2.5, dt);
    for (const k of ['FL', 'FR']) { b[k + 'u'].rotation.x = damp(b[k + 'u'].rotation.x, -1.3, 3, dt); b[k + 'l'].rotation.x = damp(b[k + 'l'].rotation.x, 2.0, 3, dt); }
    for (const k of ['HL', 'HR']) { b[k + 'u'].rotation.x = damp(b[k + 'u'].rotation.x, -0.9, 3, dt); b[k + 'l'].rotation.x = damp(b[k + 'l'].rotation.x, 1.7, 3, dt); }
    b.jaw.rotation.x = 0.6;
    const mist = b.mist; if (mist) mist.visible = true;
    for (let i = 0; i < 5; i++) { const s = b['mist' + i]; if (s) { s.visible = true; const k = (3 + t * 1.3) * (1 - fade); s.scale.set(k, k * 0.6, 1); } }
    if (fade > 0) { m.mesh.scale.setScalar(m.baseScale * (1 - fade * 0.9)); }
  }
  if (m.type === 'wolf' && fade > 0) m.mesh.scale.setScalar(m.baseScale * (1 - fade));
  return t >= T;
}

/* ------------------------------------------------------------------ API */
const api = NF.monsters = {
  list, boss: null,
  spawn(type, pos) {
    const def = DEFS[type], scene = NF.core && NF.core.scene;
    if (!def || !scene) return null;
    const night = (NF.state && NF.state.night) || 1;
    const q = (NF.cfg && NF.cfg.quality) || 'medium', limit = LIMIT[q] || 14;
    if (type !== 'stag' && list.length >= limit) {            // ліміт: витісняємо найдальшого (не боса)
      let far = null, fd = -1; const P = NF.core.player && NF.core.player.pos;
      for (const o of list) { if (o.boss) continue; const d = P ? Math.hypot(o.pos.x - P.x, o.pos.z - P.z) : 0; if (d > fd) { fd = d; far = o; } }
      if (!far) return null; removeNow(far);
    }
    const variant = type === 'wolf' ? Math.min(3, Math.floor(Math.random() * (night > 15 ? 4 : 3))) : 0;
    const inst = instantiate(type, variant), g = inst.g;
    const n1 = night - 1;
    const hpM = 1 + n1 * 0.05, dmM = 1 + n1 * 0.016, spM = 1 + Math.min(n1, 60) * 0.005;
    const m = {
      type, name: def.name, mesh: g, pos: g.position, hp: Math.round(def.hp * hpM), maxHp: 0, alive: true,
      speed: def.speed * spM, dmg: Math.round(def.dmg * dmM * 10) / 10, radius: def.radius, height: def.height,
      def, night, boss: type === 'stag', yaw: rnd(0, TAU), look: 0, sp: 0, curSp: 0, kb: new V3(), hitT: 0, stT: 0, seed: rnd(0, 100), dist: 0,
      b: inst.bones, bodyMeshes: inst.bodyMeshes, glows: inst.glows, eyes: inst.eyes, flash: false, dT: 0, dSide: Math.random() < 0.5 ? -1 : 1, phase: 1, glitchT: 0, tilt: 0
    };
    m.maxHp = m.hp;
    const sc = type === 'wolf' ? rnd(0.92, 1.1) * (1 + Math.min(n1, 60) * 0.002) : type === 'stag' ? 1.2 : 1; m.baseScale = sc; g.scale.setScalar(sc);
    g.position.set(pos.x, 0, pos.z); g.position.y = H(pos.x, pos.z);
    g.rotation.y = m.yaw;
    const ai = m.ai = { st: 'chase', t: 0, cd: rnd(0.5, 2), snd: rnd(1, 5), dir: Math.random() < 0.5 ? -1 : 1, cr: rnd(7, 11), watched: false, wT: 0, wh: rnd(1, 4), gl: rnd(2, 5), tiltT: 0, tilt: 0, chcd: 4, sumcd: 30, phase: 1 };
    if (type === 'wolf') { ai.st = 'circle'; ai.t = rnd(1, 3); ai.cd = rnd(1.5, 4); m.a = { ph: rnd(0, 6), crouch: 0, lunge: 0, open: 0 }; }
    else if (type === 'shade') { ai.st = 'stalk'; m.a = { ph: 0, freeze: 0, wind: 0, strike: 0 }; }
    else if (type === 'hollow') { ai.st = 'chase'; m.a = { ph: 0, arm: 0.1, lean: 0.14 }; }
    else { ai.st = 'enter'; m.a = { ph: 0, rear: 0, paw: 0, stun: 0, charge: 0, gore: 0 }; sfx('roar', g.position, 1); }
    scene.add(g);
    list.push(m);
    if (type === 'wolf' && C.nWolves === 0 && Math.random() < 0.6) howlT = Math.min(howlT, rnd(0.5, 3));
    if (m.boss) api.boss = { m, name: def.name };
    ANIM[type](m, 0.016);
    return m;
  },
  damage(m, dmg, dir) {
    if (!m || !m.alive) return false;
    m.hp -= dmg; m.hitT = 0.1;
    if (dir) { _v.set(dir.x, 0, dir.z); if (_v.lengthSq() > 1e-6) { _v.normalize(); m.kb.addScaledVector(_v, m.def.knock * (m.type === 'wolf' ? 1 : 1)); } }
    if (m.type === 'wolf' && m.ai.st === 'lunge') { setSt(m, 'recover', 1.1); m.ai.back = true; m.ai.cd = 2.5; }
    if (m.type === 'wolf' && m.ai.st === 'windup') { setSt(m, 'circle', 0.8); }
    if (m.type === 'shade') { m.glitchT = 0.3; }
    if (m.type === 'hollow' && m.ai.st === 'windup' && dmg > m.maxHp * 0.12) { setSt(m, 'recover', 0.7); m.ai.cd = 1.4; }
    if (m.hp <= 0) { m.hp = 0; die(m); return true; }
    return false;
  },
  update(dt) {
    dt = Math.min(dt || 0, 0.1); if (dt <= 0) return;
    time += dt;
    const core = NF.core, scene = core && core.scene;
    const pl = core && core.player;
    C.P = pl && pl.pos ? pl.pos : null; C.torch = !!(pl && pl.torchLit); C.night = (NF.state && NF.state.night) || 1;
    // напрям погляду (камера має пріоритет — саме її бачить гравець)
    let lx = 0, lz = 0;
    if (core && core.camera && core.camera.getWorldDirection) { core.camera.getWorldDirection(_v); lx = _v.x; lz = _v.z; }
    if (Math.hypot(lx, lz) < 0.05 && pl && pl.facing) { lx = pl.facing.x; lz = pl.facing.z; }
    const ll = Math.hypot(lx, lz); if (ll > 0.001) { C.lookX = lx / ll; C.lookZ = lz / ll; }
    const f = NF.state && NF.state.fire;
    C.fireOn = !!(f && f.pos && f.radius > 0 && f.burning !== false); if (C.fireOn) { C.fx = f.pos.x; C.fz = f.pos.z; C.fr = f.radius; }
    // зграя
    let nW = 0; for (const m of list) if (m.type === 'wolf') nW++;
    C.nWolves = nW; C.maxLungers = 1 + Math.floor(nW / 5) + (C.night > 25 ? 1 : 0); C.lungers = 0;
    // виття
    howlT -= dt;
    if (howlT <= 0) { howlT = rnd(14, 28); const w = list.find(o => o.type === 'wolf'); if (w) sfx('wolf_howl', w.pos, 0.8); }
    const arr = list.slice();
    for (const m of arr) {
      if (!m.alive) continue;
      m.curSp = 0;
      const P = C.P; m.dist = P ? Math.hypot(m.pos.x - P.x, m.pos.z - P.z) : 0;
      const ai = m.type === 'wolf' ? aiWolf : m.type === 'shade' ? aiShade : m.type === 'hollow' ? aiHollow : aiStag;
      ai(m, dt);
    }
    // м'яке розсування
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const a = list[i];
      for (let j = i + 1; j < n; j++) {
        const b = list[j], dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, R = (a.radius + b.radius) * 0.9;
        if (Math.abs(dx) > R || Math.abs(dz) > R) continue;
        const d = Math.hypot(dx, dz);
        if (d >= R) continue;
        const nx = d > 0.001 ? dx / d : 1, nz = d > 0.001 ? dz / d : 0, ov = (R - d) * Math.min(1, dt * 9), ma = a.def.mass, mb = b.def.mass, wa = mb / (ma + mb), wb = ma / (ma + mb);
        a.pos.x -= nx * ov * wa; a.pos.z -= nz * ov * wa; b.pos.x += nx * ov * wb; b.pos.z += nz * ov * wb;
      }
      if (C.P) {        // не стають на гравця
        const dx = a.pos.x - C.P.x, dz = a.pos.z - C.P.z, d = Math.hypot(dx, dz), R = a.radius * 0.8 + 0.35;
        if (d < R && d > 0.001 && a.ai.st !== 'lunge' && a.ai.st !== 'charge') { const ov = (R - d) * Math.min(1, dt * 8); a.pos.x += dx / d * ov; a.pos.z += dz / d * ov; }
      }
    }
    // завершення руху й анімації
    for (const m of arr) {
      if (!m.alive) continue;
      finalize(m, dt);
      m.sp = damp(m.sp, m.curSp, m.type === 'shade' ? 20 : 9, dt);
      if (m.dist > 140) { m.mesh.visible = false; continue; }
      m.mesh.visible = true;
      ANIM[m.type](m, dt);
      // спалах при влучанні
      if (m.hitT > 0) { m.hitT -= dt; if (!m.flash) { m.flash = true; m.bodyMeshes.forEach(o => o.mesh.material = M.flash()); } }
      else if (m.flash) { m.flash = false; m.bodyMeshes.forEach(o => o.mesh.material = o.mat); }
    }
    // вмираючі
    for (let i = dying.length - 1; i >= 0; i--) {
      const m = dying[i];
      finalizeDying(m, dt);
      if (animDying(m, dt)) { if (scene) scene.remove(m.mesh); dying.splice(i, 1); }
    }
    // бос
    if (api.boss && (!api.boss.m.alive)) api.boss = null;
  },
  clear() {
    const scene = NF.core && NF.core.scene;
    for (const m of list) { if (scene) scene.remove(m.mesh); m.alive = false; }
    for (const m of dying) { if (scene) scene.remove(m.mesh); }
    list.length = 0; dying.length = 0; api.boss = null;
  },
  count() { return list.length; }
};

function removeNow(m) {
  const i = list.indexOf(m); if (i >= 0) list.splice(i, 1);
  m.alive = false; if (NF.core && NF.core.scene) NF.core.scene.remove(m.mesh);
  if (api.boss && api.boss.m === m) api.boss = null;
}
function die(m) {
  m.alive = false;
  const i = list.indexOf(m); if (i >= 0) list.splice(i, 1);
  if (m.flash) { m.flash = false; m.bodyMeshes.forEach(o => o.mesh.material = o.mat); }
  m.b.rig.visible = true; m.mesh.visible = true;
  dying.push(m); m.dT = 0;
  NF.emit('kill', { type: m.type, pos: m.pos.clone() });
  if (m.type === 'stag') { api.boss = null; sfx('roar', m.pos, 1); }
  if (m.type === 'shade') sfx('shade_whisper', m.pos, 1);
}
function finalize(m, dt) {
  const p = m.pos;
  if (m.kb.lengthSq() > 1e-4) { p.x += m.kb.x * dt; p.z += m.kb.z * dt; m.kb.multiplyScalar(Math.exp(-7 * dt)); } else m.kb.set(0, 0, 0);
  if (!m.boss && C.fireOn) {
    const dx = p.x - C.fx, dz = p.z - C.fz, d = Math.hypot(dx, dz), R = C.fr + 0.2;
    if (d < R) { const k = d > 0.001 ? 1 / d : 0; if (d > 0.001) { p.x = C.fx + dx * k * R; p.z = C.fz + dz * k * R; } else { p.x = C.fx + R; } }
  }
  const W = NF.world;
  if (W && W.collide) { const r = W.collide(p, m.radius * 0.7); if (r && r.isVector3 && r !== p) p.copy(r); }
  p.y = H(p.x, p.z);
  const g = m.mesh; g.rotation.y = m.yaw;
  const k = m.type === 'wolf' || m.type === 'stag' ? 1 : m.type === 'hollow' ? 0.5 : 0.25;
  const fx = Math.sin(m.yaw) * 0.9, fz = Math.cos(m.yaw) * 0.9, pitch = Math.atan2(H(p.x + fx, p.z + fz) - H(p.x - fx, p.z - fz), 1.8) * k;
  m.b.rig.rotation.x = damp(m.b.rig.rotation.x, -clamp(pitch, -0.5, 0.5), 8, dt);
}
function finalizeDying(m, dt) {
  const p = m.pos;
  if (m.kb.lengthSq() > 1e-4) { p.x += m.kb.x * dt; p.z += m.kb.z * dt; m.kb.multiplyScalar(Math.exp(-6 * dt)); }
  p.y = H(p.x, p.z);
}
})();
