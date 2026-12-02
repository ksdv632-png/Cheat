/* core.js — рушій і світ «99 ночей у лісі». Three.js r150 (глобальний THREE). Пише у window.NF: input, world, core. */
(function () {
'use strict';
const NF = window.NF = window.NF || {};
const T = THREE;
const cfg = NF.cfg = NF.cfg || { worldSize: 400, dayLen: 150, nightLen: 120, maxNights: 99, quality: 'medium' };
const WS = cfg.worldSize || 400, HALF = WS / 2;
const QL = {
  low:    { pr: 1,   shadow: 0,    trees: 950,  bushes: 260, rocks: 90,  grassD: 0.10, fernD: 0.014, range: 50, fly: 60,  seg: 110, aa: false, stars: 500,  mush: 40 },
  medium: { pr: 1.5, shadow: 1536, trees: 1900, bushes: 480, rocks: 150, grassD: 0.30, fernD: 0.030, range: 66, fly: 120, seg: 170, aa: true,  stars: 1000, mush: 70 },
  high:   { pr: 2,   shadow: 2048, trees: 2800, bushes: 700, rocks: 220, grassD: 0.34, fernD: 0.045, range: 84, fly: 180, seg: 210, aa: true,  stars: 1600, mush: 100 }
};
const Q = QL[cfg.quality] || QL.medium;
const CM = !!(T.ColorManagement && T.ColorManagement.enabled);

/* ---------- утиліти ---------- */
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rngMake(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash2(ix, iz, s) { let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vnoise(x, z, s) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, s), b = hash2(ix + 1, iz, s), c = hash2(ix, iz + 1, s), d = hash2(ix + 1, iz + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, s, o) { let f = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { f += a * vnoise(x, z, s + i * 17); n += a; x *= 2.03; z *= 2.03; a *= 0.5; } return f / n; }
function pnoise(x, y, p, s) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % p) + p) % p, x1 = (x0 + 1) % p, y0 = ((iy % p) + p) % p, y1 = (y0 + 1) % p;
  const a = hash2(x0, y0, s), b = hash2(x1, y0, s), c = hash2(x0, y1, s), d = hash2(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const lin = c => Math.pow(c, 2.2);
function hx(s) { const n = parseInt(s.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; } // sRGB дисплейний
const rgbL = a => [lin(a[0]), lin(a[1]), lin(a[2])];
function setLin(col, a) { col.setRGB(lin(a[0]), lin(a[1]), lin(a[2])); return col; }
function sRGBTex(t) { if (T.sRGBEncoding !== undefined) t.encoding = T.sRGBEncoding; else if (T.SRGBColorSpace) t.colorSpace = T.SRGBColorSpace; return t; }
function dataTex(w, h, fn) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fn(x, y), i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] === undefined ? 255 : c[3]; }
  const t = new T.DataTexture(d, w, h, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
function radialTex(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(s => gr.addColorStop(s[0], s[1])); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new T.CanvasTexture(c); return sRGBTex(t);
}

/* ---------- input ---------- */
const input = NF.input = NF.input || {};
input.move = input.move || { x: 0, y: 0 };   // x: праворуч +, y: вперед +
input.lookDX = input.lookDX || 0; input.lookDY = input.lookDY || 0; input.sprint = !!input.sprint;
const PK = ['interact', 'attack', 'jump', 'inventory', 'craft', 'pause', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5'];
input.pressed = input.pressed || {}; PK.forEach(k => { if (input.pressed[k] === undefined) input.pressed[k] = false; });
input.held = input.held || { attack: false }; if (input.held.attack === undefined) input.held.attack = false;

/* ---------- світ: ландшафт ---------- */
const zones = []; // рівні майданчики
function baseH(x, z) { return (fbm(x * 0.010, z * 0.010, 11, 3) - 0.5) * 22 + (fbm(x * 0.045, z * 0.045, 23, 2) - 0.5) * 3.2; }
function heightAt(x, z) {
  const d = Math.sqrt(x * x + z * z);
  let h = baseH(x, z) * ss(16, 40, d);
  for (let i = 0; i < zones.length; i++) {
    const zn = zones[i], dx = x - zn.x, dz = z - zn.z, dd = Math.sqrt(dx * dx + dz * dz);
    if (dd < zn.r + 8) { const w = 1 - ss(zn.r, zn.r + 8, dd); h = h * (1 - w) + zn.h * w; }
  }
  return h;
}
function campMask(x, z) { return ss(15, 30, Math.sqrt(x * x + z * z)); }
const C_MOSS = rgbL(hx('#2c4a20')), C_MOSS2 = rgbL(hx('#3a5426')), C_LEAF = rgbL(hx('#573d20')), C_DIRT = rgbL(hx('#47372a')), C_GRAV = rgbL(hx('#5f5d55')), C_PACK = rgbL(hx('#58473a'));
function groundColor(x, z, slope, out) {
  const n1 = fbm(x * 0.03, z * 0.03, 5, 3), n2 = vnoise(x * 0.17, z * 0.17, 9), n3 = vnoise(x * 0.6, z * 0.6, 4);
  const t1 = ss(0.36, 0.64, n1), t2 = ss(0.58, 0.78, n2), t3 = ss(0.35, 0.6, slope);
  let r = lerp(C_MOSS[0], C_MOSS2[0], ss(.3, .7, n3)), g = lerp(C_MOSS[1], C_MOSS2[1], ss(.3, .7, n3)), b = lerp(C_MOSS[2], C_MOSS2[2], ss(.3, .7, n3));
  r = lerp(r, C_LEAF[0], t1 * 0.8); g = lerp(g, C_LEAF[1], t1 * 0.8); b = lerp(b, C_LEAF[2], t1 * 0.8);
  r = lerp(r, C_DIRT[0], t2); g = lerp(g, C_DIRT[1], t2); b = lerp(b, C_DIRT[2], t2);
  r = lerp(r, C_GRAV[0], t3); g = lerp(g, C_GRAV[1], t3); b = lerp(b, C_GRAV[2], t3);
  let pk = 1 - ss(8, 18, Math.sqrt(x * x + z * z));
  for (let i = 0; i < zones.length; i++) { const zn = zones[i], dx = x - zn.x, dz = z - zn.z; pk = Math.max(pk, (1 - ss(zn.r * .55, zn.r + 3, Math.sqrt(dx * dx + dz * dz))) * 0.85); }
  pk *= 0.55 + 0.45 * n3;
  r = lerp(r, C_PACK[0], pk); g = lerp(g, C_PACK[1], pk); b = lerp(b, C_PACK[2], pk);
  const v = 0.8 + 0.4 * n2; out[0] = r * v; out[1] = g * v; out[2] = b * v; return out;
}

/* ---------- рендерер, сцена, камера ---------- */
const container = document.getElementById('game') || document.body;
const renderer = new T.WebGLRenderer({ antialias: Q.aa, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
renderer.setSize(window.innerWidth, window.innerHeight);
if (T.sRGBEncoding !== undefined) renderer.outputEncoding = T.sRGBEncoding; else if (T.SRGBColorSpace) renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = Q.shadow > 0; renderer.shadowMap.type = T.PCFSoftShadowMap;
const canvas = renderer.domElement;
canvas.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;display:block;touch-action:none;z-index:0;outline:none';
canvas.tabIndex = -1;
container.insertBefore(canvas, container.firstChild);
const scene = new T.Scene();
scene.fog = new T.FogExp2(0x8a9a98, 0.018);
const camera = new T.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 620);
scene.add(camera);
const pxU = { value: 800 };        // масштаб розміру точок
const windT = { value: 0 };        // час вітру
const nightU = { value: 0 };       // нічний фактор для шейдерів

/* ---------- геометрія: вершинні кольори ---------- */
const _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _v = new T.Vector3(), _s = new T.Vector3(), _v2 = new T.Vector3();
function mat(px, py, pz, rx, ry, rz, sx, sy, sz) { _e.set(rx || 0, ry || 0, rz || 0); _q.setFromEuler(_e); _v.set(px || 0, py || 0, pz || 0); _s.set(sx === undefined ? 1 : sx, sy === undefined ? (sx === undefined ? 1 : sx) : sy, sz === undefined ? (sx === undefined ? 1 : sx) : sz); return new T.Matrix4().compose(_v, _q, _s); }
function cArr(c) { return Array.isArray(c) ? c : (typeof c === 'string' ? hx(c) : hx('#' + ('000000' + c.toString(16)).slice(-6))); }
function part(geo, color, m, o) {
  o = o || {};
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (m) g.applyMatrix4(m);
  const P = g.attributes.position, n = P.count;
  if (o.jit) {
    const j = o.jit;
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), qx = Math.round(x * 40), qy = Math.round(y * 40), qz = Math.round(z * 40);
      P.setXYZ(i, x + (hash2(qx, qy * 31 + qz, 1) - .5) * 2 * j, y + (hash2(qx * 7 + qz, qy, 2) - .5) * 2 * j, z + (hash2(qz, qx * 13 + qy, 3) - .5) * 2 * j);
    }
  }
  g.computeVertexNormals(); g.deleteAttribute('uv');
  const base = rgbL(cArr(color)), N = g.attributes.normal, col = new Float32Array(n * 3);
  let y0 = 1e9, y1 = -1e9; for (let i = 0; i < n; i++) { const y = P.getY(i); if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const gr = o.grad || [1, 1], fv = o.fv === undefined ? 0.14 : o.fv, mc = o.moss ? rgbL(cArr(o.moss)) : null, mt = o.mossT === undefined ? 0.55 : o.mossT;
  const span = Math.max(1e-4, y1 - y0);
  for (let t = 0; t < n; t += 3) {
    const cx = (P.getX(t) + P.getX(t + 1) + P.getX(t + 2)) / 3, cz = (P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3, cy = (P.getY(t) + P.getY(t + 1) + P.getY(t + 2)) / 3;
    const tv = 1 + (hash2(Math.round(cx * 30), Math.round(cy * 30) * 17 + Math.round(cz * 30), 5) - .5) * 2 * fv;
    const ny = (N.getY(t) + N.getY(t + 1) + N.getY(t + 2)) / 3;
    for (let k = 0; k < 3; k++) {
      const i = t + k, gg = lerp(gr[0], gr[1], (P.getY(i) - y0) / span) * tv;
      let r = base[0], gC = base[1], b = base[2];
      if (mc) { const w = ss(mt, mt + 0.25, ny); r = lerp(r, mc[0], w); gC = lerp(gC, mc[1], w); b = lerp(b, mc[2], w); }
      col[i * 3] = r * gg; col[i * 3 + 1] = gC * gg; col[i * 3 + 2] = b * gg;
    }
  }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  return g;
}
function merge(list) {
  let n = 0; list.forEach(g => n += g.attributes.position.count);
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3); let o = 0;
  list.forEach(g => { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; g.dispose(); });
  const r = new T.BufferGeometry(); r.setAttribute('position', new T.BufferAttribute(P, 3)); r.setAttribute('normal', new T.BufferAttribute(N, 3)); r.setAttribute('color', new T.BufferAttribute(C, 3));
  r.computeBoundingSphere(); r.computeBoundingBox(); return r;
}
const RAND = rngMake(1337);
function addWind(m, hRef, amp, grass) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uWT = windT;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz;
      #else
        vec3 ip = vec3(0.0);
      #endif
      float gust = 0.65 + 0.35 * sin(uWT * 0.23 + ip.x * 0.02);
      float w1 = sin(uWT * 1.25 + ip.x * 0.13 + ip.z * 0.09 + position.y * ${grass ? '1.6' : '0.25'});
      float w2 = sin(uWT * 2.4 + ip.z * 0.31 + ip.x * 0.17);
      float bend = pow(max(position.y, 0.0) / ${hRef.toFixed(2)}, ${grass ? '1.6' : '2.0'}) * ${amp.toFixed(3)} * gust;
      transformed.x += (w1 + 0.45 * w2) * bend;
      transformed.z += (w2 * 0.8 + 0.3 * w1) * bend * 0.7;`);
  };
  m.customProgramCacheKey = () => 'wind' + hRef + '_' + amp + (grass ? 'g' : 't');
  return m;
}
const matTree = addWind(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), 8, 0.30);
const matOak = addWind(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), 6.5, 0.22);
const matBush = addWind(new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), 1.4, 0.07);
const matRock = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.02 });
const matOre = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15, emissive: new T.Color(0x2a1608), emissiveIntensity: 0.6 });
const matMush = new T.MeshBasicMaterial({ vertexColors: true });
const matGrass = addWind(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), 0.9, 0.34, true);
const matFern = addWind(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), 0.7, 0.20, true);
const matProp = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.03, side: T.DoubleSide });
const matGlowB = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });

/* ---------- моделі рослин ---------- */
const defs = {};
function G(geo, c, x, y, z, rx, ry, rz, sx, sy, sz, o) { return part(geo, c, mat(x, y, z, rx, ry, rz, sx, sy, sz), o); }
function buildSpruce(v) {
  const L = [], th = v ? 2.6 : 2.0, layers = v ? 7 : 5, step = v ? 1.15 : 1.4;
  L.push(G(new T.CylinderGeometry(0.15, 0.32, th + 2, 6), '#4a3626', 0, (th + 2) / 2, 0, 0, 0, 0, 1, 1, 1, { grad: [0.6, 1.0] }));
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1), y = th * 0.62 + i * step, R = (v ? 1.75 : 2.35) * (1 - t * 0.8) + 0.2, h = (v ? 2.0 : 2.5) * (1 - t * 0.28) + 0.25;
    const base = v ? ['#245c4a', '#2c6f55'] : ['#2a6a38', '#3a8044'];
    L.push(G(new T.ConeGeometry(R, h, 8, 1), base[i % 2], 0, y + h / 2, 0, 0, RAND() * 6.28, 0, 1, 1, 1, { jit: 0.16, grad: [0.45, 1.2], fv: 0.16 }));
  }
  return merge(L);
}
function buildBirch() {
  const L = [];
  L.push(G(new T.CylinderGeometry(0.09, 0.19, 5.4, 6), '#d9d5c6', 0.05, 2.7, 0, 0, 0, 0.03, 1, 1, 1, { grad: [0.7, 1.05], fv: 0.08 }));
  for (let i = 0; i < 8; i++) { const y = 0.5 + i * 0.62 + RAND() * 0.2, r = lerp(0.19, 0.1, y / 5.4) * 1.08; L.push(G(new T.CylinderGeometry(r, r, 0.07 + RAND() * 0.09, 6), '#25211d', y * 0.011 + 0.05, y, 0, 0, 0, 0, 1, 1, 1, { fv: 0.05 })); }
  for (let i = 0; i < 3; i++) L.push(G(new T.CylinderGeometry(0.03, 0.06, 1.8, 5), '#cfcabb', 0.1 + Math.cos(i * 2.1) * 0.5, 3.8 + i * 0.5, Math.sin(i * 2.1) * 0.5, Math.sin(i * 2.1) * 0.9, 0, -Math.cos(i * 2.1) * 0.9, 1, 1, 1, {}));
  const cs = ['#8fb03c', '#7aa03a', '#a8b848', '#6e9a36', '#98b040'];
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.4, rr = i === 0 ? 0 : 0.85, r = 0.95 + RAND() * 0.55; L.push(G(new T.IcosahedronGeometry(r, 0), cs[i % 5], Math.cos(a) * rr + 0.1, 4.7 + (i % 3) * 0.7 + (i === 0 ? 0.6 : 0), Math.sin(a) * rr, RAND() * 3, RAND() * 3, RAND() * 3, 1, 0.82, 1, { jit: 0.1, grad: [0.55, 1.25], fv: 0.16 })); }
  return merge(L);
}
function buildOak() {
  const L = [];
  L.push(G(new T.CylinderGeometry(0.34, 0.62, 2.8, 7), '#4b3a2a', 0, 1.4, 0, 0, 0, 0, 1, 1, 1, { grad: [0.6, 1.0], jit: 0.04 }));
  L.push(G(new T.ConeGeometry(1.0, 0.9, 7, 1), '#42321f', 0, 0.35, 0, 0, 0, 0, 1, 1, 1, { jit: 0.1 }));
  for (let i = 0; i < 4; i++) { const a = i * 1.7 + 0.5; L.push(G(new T.CylinderGeometry(0.1, 0.2, 2.4, 5), '#4b3a2a', Math.cos(a) * 0.8, 3.3, Math.sin(a) * 0.8, Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7, 1, 1, 1, {})); }
  const cs = ['#4c7a2a', '#436f26', '#587f2e', '#3b6a26', '#5b8531', '#46712a'];
  for (let i = 0; i < 8; i++) { const a = i * 0.9 + RAND(), rr = i === 0 ? 0 : 1.5 + RAND() * 0.8, r = 1.35 + RAND() * 0.75; L.push(G(new T.IcosahedronGeometry(r, 0), cs[i % 6], Math.cos(a) * rr, 4.4 + RAND() * 1.4 + (i === 0 ? 1 : 0), Math.sin(a) * rr, RAND() * 3, RAND() * 3, RAND() * 3, 1, 0.78, 1, { jit: 0.14, grad: [0.5, 1.25], fv: 0.17 })); }
  return merge(L);
}
function buildDead() {
  const L = [];
  L.push(G(new T.CylinderGeometry(0.08, 0.3, 5.2, 6), '#5d5448', 0, 2.6, 0, 0, 0, 0.05, 1, 1, 1, { grad: [0.6, 1.1], jit: 0.04, fv: 0.18 }));
  for (let i = 0; i < 7; i++) { const a = i * 2.4, y = 2 + i * 0.45, len = 1.8 - i * 0.12; L.push(G(new T.CylinderGeometry(0.02, 0.07, len, 4), '#645a4d', Math.cos(a) * len * 0.35, y, Math.sin(a) * len * 0.35, Math.sin(a) * 1.0, 0, -Math.cos(a) * 1.0, 1, 1, 1, {})); }
  return merge(L);
}
function buildBush(berry) {
  const L = [], cs = ['#3f6e34', '#35602c', '#4a7a38', '#2f5a2a'];
  for (let i = 0; i < 4; i++) { const a = i * 1.6, rr = i ? 0.45 : 0, r = 0.5 + RAND() * 0.25; L.push(G(new T.IcosahedronGeometry(r, 0), cs[i], Math.cos(a) * rr, 0.38 + i * 0.05, Math.sin(a) * rr, RAND() * 3, RAND() * 3, 0, 1, 0.8, 1, { jit: 0.07, grad: [0.55, 1.2] })); }
  if (berry) for (let i = 0; i < 10; i++) { const a = i * 2.39, rr = 0.55 + (i % 3) * 0.1; L.push(G(new T.OctahedronGeometry(0.075, 0), '#c8283c', Math.cos(a) * rr * 0.9, 0.35 + (i % 4) * 0.14, Math.sin(a) * rr * 0.9, 0, 0, 0, 1, 1, 1, { fv: 0.05 })); }
  return merge(L);
}
function buildRock(v) {
  const L = [];
  if (v === 0) L.push(G(new T.DodecahedronGeometry(1, 0), '#8c8c8a', 0, 0.55, 0, 0.3, 0.7, 0.1, 1, 0.72, 0.9, { jit: 0.13, moss: '#4e7838', mossT: 0.5, grad: [0.7, 1.1], fv: 0.12 }));
  else { L.push(G(new T.IcosahedronGeometry(1, 1), '#7c7b78', 0, 0.45, 0, 0.1, 1.9, 0.2, 1.1, 0.6, 0.85, { jit: 0.2, moss: '#4e7838', mossT: 0.45, grad: [0.7, 1.1], fv: 0.1 })); L.push(G(new T.DodecahedronGeometry(0.55, 0), '#8e8d89', 0.9, 0.25, 0.5, 1, 0.3, 0.2, 1, 0.8, 1, { jit: 0.08, moss: '#4e7838' })); }
  return merge(L);
}
function buildOre() {
  const L = [];
  L.push(G(new T.DodecahedronGeometry(1, 0), '#55545a', 0, 0.5, 0, 0.2, 0.4, 0.1, 1, 0.75, 0.9, { jit: 0.12, grad: [0.7, 1.1] }));
  const cc = ['#e0883a', '#f0a050', '#cf6f2a', '#6ac8d8'];
  for (let i = 0; i < 5; i++) { const a = i * 1.3 + 0.3; L.push(G(new T.ConeGeometry(0.17, 0.7 + (i % 3) * 0.2, 5, 1), cc[i % 4], Math.cos(a) * 0.5, 0.75, Math.sin(a) * 0.5, Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7, 1, 1, 1, { fv: 0.1 })); }
  return merge(L);
}
function buildMush() {
  const L = [], caps = ['#35e8c8', '#a066ff', '#4ad0ff', '#ff82c0'];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7, rr = i ? 0.2 : 0, s = i ? 0.7 - i * 0.1 : 1, h = 0.22 * s;
    L.push(G(new T.CylinderGeometry(0.035 * s, 0.05 * s, h, 5), '#cfe8e0', Math.cos(a) * rr, h / 2, Math.sin(a) * rr, 0, 0, 0, 1, 1, 1, { fv: 0.05 }));
    L.push(G(new T.SphereGeometry(0.15 * s, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), caps[i], Math.cos(a) * rr, h, Math.sin(a) * rr, 0, 0, 0, 1, 0.8, 1, { grad: [0.55, 1.15], fv: 0.08 }));
  }
  return merge(L);
}
function buildLog() {
  const L = [];
  L.push(G(new T.CylinderGeometry(0.34, 0.4, 4.4, 7), '#5a4332', 0, 0.3, 0, 0, 0, Math.PI / 2, 1, 1, 1, { jit: 0.02, moss: '#4e7838', mossT: 0.62, fv: 0.1 }));
  L.push(G(new T.CylinderGeometry(0.06, 0.1, 1.0, 4), '#5a4332', 0.7, 0.62, 0.15, 0.9, 0, 0.3, 1, 1, 1, {}));
  return merge(L);
}
function buildGrass() {
  const L = [], cols = ['#2c4a1e', '#365628', '#406230'];
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7 + RAND() * 0.5, rr = RAND() * 0.25, h = 0.3 + RAND() * 0.4, w = 0.05 + RAND() * 0.03, lean = 0.3 + RAND() * 0.6;
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr, dx = Math.cos(a + 1.57) * w, dz = Math.sin(a + 1.57) * w, tx = Math.cos(a) * lean * h, tz = Math.sin(a) * lean * h;
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([cx - dx, 0, cz - dz, cx + dx, 0, cz + dz, cx + tx, h, cz + tz]), 3));
    const c = rgbL(hx(cols[i % 3])), bc = [c[0] * 0.28, c[1] * 0.3, c[2] * 0.25];
    const col = new Float32Array([bc[0], bc[1], bc[2], bc[0], bc[1], bc[2], c[0] * 1.45, c[1] * 1.5, c[2] * 1.2]);
    g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    L.push(g);
  }
  return merge(L);
}
function buildFern() {
  const L = [];
  for (let f = 0; f < 7; f++) {
    const a = f / 7 * 6.283 + RAND() * 0.3, len = 0.75 + RAND() * 0.3, segs = 4, pos = [], col = [], nor = [], idx = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, r = t * len, y = 0.08 + Math.sin(t * 2.2) * 0.45 * len - t * t * 0.1, hw = 0.16 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.1)) + 0.01;
      const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
      pos.push(dx * r + px * hw, y, dz * r + pz * hw, dx * r - px * hw, y, dz * r - pz * hw);
      const c = rgbL(hx('#3b6b2c')), k = 0.5 + t * 0.9; col.push(c[0] * k, c[1] * k, c[2] * k, c[0] * k, c[1] * k, c[2] * k); nor.push(0, 1, 0, 0, 1, 0);
    }
    for (let s = 0; s < segs; s++) { const i = s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    L.push(g.toNonIndexed());
  }
  return merge(L);
}
defs.spruceA = { geo: buildSpruce(0), mat: matTree, shadow: true };
defs.spruceB = { geo: buildSpruce(1), mat: matTree, shadow: true };
defs.birch = { geo: buildBirch(), mat: matTree, shadow: true };
defs.oak = { geo: buildOak(), mat: matOak, shadow: true };
defs.dead = { geo: buildDead(), mat: matTree, shadow: true };
defs.bush = { geo: buildBush(false), mat: matBush, shadow: false };
defs.berry = { geo: buildBush(true), mat: matBush, shadow: false };
defs.rockA = { geo: buildRock(0), mat: matRock, shadow: true };
defs.rockB = { geo: buildRock(1), mat: matRock, shadow: true };
defs.ore = { geo: buildOre(), mat: matOre, shadow: true };
defs.mush = { geo: buildMush(), mat: matMush, shadow: false };
defs.log = { geo: buildLog(), mat: matRock, shadow: true };
const grassGeo = buildGrass(), fernGeo = buildFern();

/* ---------- колізії та вузли ---------- */
const CELL = 6, GN = Math.ceil((WS + 80) / CELL);
const cgrid = new Array(GN * GN);
const ngrid = new Array(GN * GN);
const gi = (x, z) => (clamp(Math.floor((z + HALF + 40) / CELL), 0, GN - 1)) * GN + clamp(Math.floor((x + HALF + 40) / CELL), 0, GN - 1);
function addCollider(x, z, r, owner) {
  const c = { x, z, r, owner: owner || null }, rr = r + 1.0;
  const x0 = Math.floor((x - rr + HALF + 40) / CELL), x1 = Math.floor((x + rr + HALF + 40) / CELL), z0 = Math.floor((z - rr + HALF + 40) / CELL), z1 = Math.floor((z + rr + HALF + 40) / CELL);
  for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) { if (xx < 0 || zz < 0 || xx >= GN || zz >= GN) continue; const k = zz * GN + xx; (cgrid[k] || (cgrid[k] = [])).push(c); }
  return c;
}
const nodes = [];
function addNode(type, sub, x, y, z, r, hp, loot, extra) {
  const n = { type, sub, pos: new T.Vector3(x, y, z), hp, maxHp: hp, alive: true, radius: r, loot: loot || null, id: nodes.length, inst: null, yaw: 0, sc: 1, sy: 1, col: null, def: null, shake: 0 };
  if (extra) Object.assign(n, extra);
  nodes.push(n); const k = gi(x, z); (ngrid[k] || (ngrid[k] = [])).push(n); return n;
}
function collide(pos, radius) {
  let hit = false;
  const lim = HALF - 6;
  if (pos.x > lim) { pos.x = lim; hit = true; } else if (pos.x < -lim) { pos.x = -lim; hit = true; }
  if (pos.z > lim) { pos.z = lim; hit = true; } else if (pos.z < -lim) { pos.z = -lim; hit = true; }
  const cell = cgrid[gi(pos.x, pos.z)];
  if (cell) for (let i = 0; i < cell.length; i++) {
    const c = cell[i]; if (c.owner && !c.owner.alive) continue;
    const dx = pos.x - c.x, dz = pos.z - c.z, rr = c.r + radius, d2 = dx * dx + dz * dz;
    if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.0001; pos.x = c.x + dx / d * rr; pos.z = c.z + dz / d * rr; hit = true; }
  }
  return hit;
}
function nearestNode(pos, maxDist, types) {
  let best = null, bd = maxDist * maxDist;
  const cr = Math.ceil(maxDist / CELL) + 1, cx = Math.floor((pos.x + HALF + 40) / CELL), cz = Math.floor((pos.z + HALF + 40) / CELL);
  const ts = types ? (typeof types === 'string' ? [types] : types) : null;
  for (let zz = Math.max(0, cz - cr); zz <= Math.min(GN - 1, cz + cr); zz++) for (let xx = Math.max(0, cx - cr); xx <= Math.min(GN - 1, cx + cr); xx++) {
    const cell = ngrid[zz * GN + xx]; if (!cell) continue;
    for (let i = 0; i < cell.length; i++) {
      const n = cell[i]; if (!n.alive) continue; if (ts && ts.indexOf(n.type) < 0) continue;
      const dx = n.pos.x - pos.x, dz = n.pos.z - pos.z, d2 = dx * dx + dz * dz; if (d2 < bd) { bd = d2; best = n; }
    }
  }
  return best;
}

/* ---------- розставляння: місця дітей, табори ---------- */
const campPos = new T.Vector3(0, 0, 0);
const kidSpots = [], camps = [];
{
  const r = rngMake(777), kinds = ['cave', 'hut', 'ruins', 'fallen', 'tower'], dists = [78, 112, 142, 168, 96], offs = [0.2, 0.0, -0.1, 0.1, -0.2];
  for (let i = 0; i < 5; i++) { const a = (i * 72 + 18) * Math.PI / 180 + offs[i], d = dists[i] + (r() - 0.5) * 8; kidSpots.push({ pos: new T.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d), kind: kinds[i], rescued: false, kid: null, index: i }); }
  const ck = ['hunter', 'lumber', 'scout', 'ritual', 'wagon', 'hunter'], cd = [60, 88, 126, 158, 112, 175];
  for (let i = 0; i < 6; i++) { const a = (i * 60 + 54) * Math.PI / 180 + (r() - 0.5) * 0.12, d = cd[i] + (r() - 0.5) * 6; camps.push({ pos: new T.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d), looted: false, kind: ck[i], index: i }); }
  kidSpots.forEach(s => { zones.push({ x: s.pos.x, z: s.pos.z, r: 7.5, h: 0 }); }); camps.forEach(s => { zones.push({ x: s.pos.x, z: s.pos.z, r: 6, h: 0 }); });
  zones.forEach(zn => { zn.h = baseH(zn.x, zn.z) * ss(16, 40, Math.sqrt(zn.x * zn.x + zn.z * zn.z)); });
  kidSpots.forEach((s, i) => { s.pos.y = zones[i].h; }); camps.forEach((s, i) => { s.pos.y = zones[5 + i].h; });
}
const avoid = []; // [x,z,r] — де не ставити дерева
avoid.push([0, 0, 21]); kidSpots.forEach(s => avoid.push([s.pos.x, s.pos.z, 11])); camps.forEach(s => avoid.push([s.pos.x, s.pos.z, 9]));
function blocked(x, z, extra) { for (let i = 0; i < avoid.length; i++) { const a = avoid[i], dx = x - a[0], dz = z - a[1], r = a[2] + (extra || 0); if (dx * dx + dz * dz < r * r) return true; } return false; }

const ground = (function () {
  const S = WS + 70, seg = Q.seg, g = new T.PlaneGeometry(S, S, seg, seg); g.rotateX(-Math.PI / 2);
  const P = g.attributes.position, n = P.count, col = new Float32Array(n * 3), tmp = [0, 0, 0];
  for (let i = 0; i < n; i++) P.setY(i, heightAt(P.getX(i), P.getZ(i)));
  g.computeVertexNormals(); const N = g.attributes.normal;
  for (let i = 0; i < n; i++) { groundColor(P.getX(i), P.getZ(i), 1 - N.getY(i), tmp); col[i * 3] = tmp[0]; col[i * 3 + 1] = tmp[1]; col[i * 3 + 2] = tmp[2]; }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  const tex = sRGBTex(dataTex(128, 128, (x, y) => { const a = pnoise(x / 128 * 8, y / 128 * 8, 8, 1), b = pnoise(x / 128 * 32, y / 128 * 32, 32, 2), sp = hash2(x, y, 8) > 0.97 ? 0.55 : 1; const v = (0.62 + 0.3 * a + 0.2 * b) * sp; const k = clamp(v, 0, 1) * 255; return [k, k, k * 0.97]; }));
  tex.repeat.set(S / 5, S / 5); tex.anisotropy = 4;
  const m = new T.MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 1, metalness: 0 });
  const mesh = new T.Mesh(g, m); mesh.receiveShadow = true; scene.add(mesh); return mesh;
})();

/* ---------- інстансинг чанками ---------- */
const CH = 100;
const chunkMeshes = [];
const ZERO = new T.Matrix4().makeScale(0, 0, 0);
function sharedGeo(base, cx, cy, cz, rad) {
  const g = new T.BufferGeometry(); for (const k in base.attributes) g.setAttribute(k, base.attributes[k]); if (base.index) g.setIndex(base.index);
  g.boundingSphere = new T.Sphere(new T.Vector3(cx, cy, cz), rad); return g;
}
function itemMatrix(it, out) { _e.set(it.tx || 0, it.yaw, it.tz || 0, 'YXZ'); _q.setFromEuler(_e); _v.set(it.x, it.y, it.z); _s.set(it.sc, it.sy === undefined ? it.sc : it.sy, it.sc); return out.compose(_v, _q, _s); }
function buildInst(defName, items) {
  if (!items.length) return;
  const d = defs[defName], rad0 = d.geo.boundingSphere.radius, groups = {};
  items.forEach(it => { const k = Math.floor((it.x + HALF) / CH) + ',' + Math.floor((it.z + HALF) / CH); (groups[k] || (groups[k] = [])).push(it); });
  for (const k in groups) {
    const L = groups[k]; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, ms = 0;
    L.forEach(it => { x0 = Math.min(x0, it.x); x1 = Math.max(x1, it.x); y0 = Math.min(y0, it.y); y1 = Math.max(y1, it.y); z0 = Math.min(z0, it.z); z1 = Math.max(z1, it.z); ms = Math.max(ms, it.sc, it.sy || 0); });
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + 3, cz = (z0 + z1) / 2, rad = Math.sqrt((x1 - x0) ** 2 + (z1 - z0) ** 2 + (y1 - y0) ** 2) / 2 + rad0 * ms + 4;
    const mesh = new T.InstancedMesh(sharedGeo(d.geo, cx, cy, cz, rad), d.mat, L.length);
    for (let i = 0; i < L.length; i++) {
      const it = L[i]; mesh.setMatrixAt(i, itemMatrix(it, _m)); if (it.col) mesh.setColorAt(i, it.col);
      if (it.node) { it.node.inst = { mesh, idx: i }; it.node.def = d; it.node.defName = defName; }
    }
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = d.shadow && Q.shadow > 0; mesh.receiveShadow = d.shadow && Q.shadow > 0 && defName !== 'mush'; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    scene.add(mesh); chunkMeshes.push(mesh);
  }
}
const _cc = new T.Color();
function tint(base, jr, jg, jb, r) { const k = 0.82 + r() * 0.36; _cc.setRGB(clamp(k + (r() - .5) * jr, 0, 2), clamp(k + (r() - .5) * jg, 0, 2), clamp(k + (r() - .5) * jb, 0, 2)); return _cc.clone(); }

/* ---------- заселення лісу ---------- */
const treeNodes = [], mushPts = [];
(function populate() {
  const r = rngMake(4242), L = { spruceA: [], spruceB: [], birch: [], oak: [], dead: [], bush: [], berry: [], rockA: [], rockB: [], ore: [], mush: [], log: [] };
  const occ = new Set(), okSpot = (x, z, c) => { const k = Math.floor(x / c) * 10007 + Math.floor(z / c); if (occ.has(k)) return false; occ.add(k); return true; };
  function tree(x, z) {
    const n3 = fbm(x * 0.012 + 40, z * 0.012, 31, 3), n4 = fbm(x * 0.011 - 70, z * 0.011 + 20, 37, 3), rr = r();
    let kind = 'spruceA'; if (rr < 0.035) kind = 'dead'; else if (n3 > 0.58 && rr < 0.8) kind = 'birch'; else if (n4 > 0.57 && rr < 0.8) kind = 'oak'; else if (rr < 0.52) kind = 'spruceB';
    const sc = kind === 'spruceA' || kind === 'spruceB' ? 0.8 + r() * 0.75 : 0.8 + r() * 0.5, y = heightAt(x, z) - 0.1, yaw = r() * 6.28;
    const hp = { spruceA: 34, spruceB: 34, birch: 24, oak: 48, dead: 16 }[kind] * (0.8 + sc * 0.3);
    const n = addNode('tree', kind, x, y, z, 0.5, Math.round(hp), { wood: Math.max(2, Math.round(sc * 3)) }, { yaw, sc, sy: sc * (0.92 + r() * 0.2) });
    n.radius = { spruceA: 0.42, spruceB: 0.36, birch: 0.26, oak: 0.62, dead: 0.3 }[kind] * sc + 0.1; addCollider(x, z, n.radius, n);
    let col; if (kind === 'birch') col = tint(null, 0.25, 0.2, 0.1, r); else if (kind === 'oak') col = tint(null, 0.3, 0.2, 0.1, r); else col = tint(null, 0.2, 0.2, 0.2, r);
    n.col = col; n.cellK = null; L[kind].push({ x, y, z, yaw, sc, sy: n.sy, col, node: n }); treeNodes.push(n);
  }
  let placed = 0, tries = 0; const target = Q.trees;
  while (placed < target && tries < target * 40) {
    tries++; let x, z;
    if (placed < target * 0.38) { const a = r() * 6.283, d = 20 + Math.sqrt(r()) * 85; x = Math.cos(a) * d; z = Math.sin(a) * d; } else { x = (r() - 0.5) * (WS - 10); z = (r() - 0.5) * (WS - 10); }
    if (blocked(x, z)) continue;
    const dens = 0.18 + 0.82 * ss(0.30, 0.58, fbm(x * 0.02 + 9, z * 0.02 - 5, 51, 3)); if (r() > dens) continue;
    const d0 = Math.sqrt(x * x + z * z); if (d0 < 30 && r() > (d0 - 20) / 12) continue;
    if (!okSpot(x, z, 3.1)) continue; tree(x, z); placed++;
  }
  // кущі, ягідні кущі
  const nb = Q.bushes; for (let i = 0, t = 0; i < nb && t < nb * 20; t++) {
    const x = (r() - 0.5) * (WS - 10), z = (r() - 0.5) * (WS - 10), a = r() * 6.283, dd = 17 + r() * 60, px = i < nb * 0.4 ? Math.cos(a) * dd : x, pz = i < nb * 0.4 ? Math.sin(a) * dd : z;
    if (blocked(px, pz, -3)) continue; if (!okSpot(px, pz, 2.0)) continue;
    const berry = r() < 0.12, sc = 0.8 + r() * 0.7, y = heightAt(px, pz), yaw = r() * 6.28;
    const n = addNode(berry ? 'berry' : 'bush', berry ? 'berry' : 'bush', px, y, pz, 0.5 * sc, berry ? 4 : 5, berry ? { berry: 3 } : { fiber: 2 }, { yaw, sc, sy: sc * 0.9 });
    const col = tint(null, 0.25, 0.2, 0.2, r); n.col = col; (berry ? L.berry : L.bush).push({ x: px, y, z: pz, yaw, sc, sy: n.sy, col, node: n }); i++;
  }
  // каміння
  const nr = Q.rocks; for (let i = 0, t = 0; i < nr && t < nr * 30; t++) {
    const a = r() * 6.283, dd = 24 + Math.sqrt(r()) * (i < nr * .5 ? 80 : 170), x = Math.cos(a) * dd, z = Math.sin(a) * dd;
    if (blocked(x, z, -2) || !okSpot(x, z, 3)) continue;
    const sc = 0.55 + r() * r() * 2.0, v = r() < 0.5 ? 'rockA' : 'rockB', y = heightAt(x, z) - 0.12 * sc, yaw = r() * 6.28;
    const n = addNode('rock', v, x, y, z, 0.9 * sc, Math.round(30 + sc * 22), { stone: Math.max(1, Math.round(sc * 2)) }, { yaw, sc, sy: sc * (0.8 + r() * 0.5) });
    addCollider(x, z, 0.82 * sc + 0.05, n); const col = tint(null, 0.15, 0.15, 0.15, r); n.col = col; L[v].push({ x, y, z, yaw, sc, sy: n.sy, col, node: n }); i++;
  }
  // руда
  for (let i = 0, t = 0; i < 16 && t < 800; t++) {
    const a = r() * 6.283, dd = 45 + r() * 135, x = Math.cos(a) * dd, z = Math.sin(a) * dd; if (blocked(x, z, -2) || !okSpot(x, z, 3)) continue;
    const sc = 0.9 + r() * 0.5, y = heightAt(x, z) - 0.1, yaw = r() * 6.28, n = addNode('ore', 'ore', x, y, z, 0.9 * sc, 90, { ore: 2, stone: 1 }, { yaw, sc, sy: sc });
    addCollider(x, z, 0.8 * sc, n); L.ore.push({ x, y, z, yaw, sc, sy: sc, col: new T.Color(1, 1, 1), node: n }); i++;
  }
  // світні гриби
  for (let i = 0, t = 0; i < Q.mush && t < 3000; t++) {
    const a = r() * 6.283, dd = 14 + r() * 175, x = Math.cos(a) * dd, z = Math.sin(a) * dd; if (blocked(x, z, -6) || !okSpot(x, z, 1.5)) continue;
    if (fbm(x * 0.03 + 3, z * 0.03, 61, 2) < 0.45 && r() < 0.8) continue;
    const sc = 0.9 + r() * 1.1, y = heightAt(x, z) - 0.02, yaw = r() * 6.28, n = addNode('mushroom', 'mush', x, y, z, 0.3, 1, { mushroom: 2 }, { yaw, sc, sy: sc });
    L.mush.push({ x, y, z, yaw, sc, sy: sc, col: null, node: n }); mushPts.push([x, y + 0.25 * sc, z, 0.45 * sc]); i++;
  }
  // повалені колоди
  for (let i = 0, t = 0; i < 38 && t < 800; t++) {
    const a = r() * 6.283, dd = 22 + r() * 165, x = Math.cos(a) * dd, z = Math.sin(a) * dd; if (blocked(x, z, -2) || !okSpot(x, z, 4)) continue;
    const sc = 0.9 + r() * 0.7, y = heightAt(x, z), yaw = r() * 3.14, n = addNode('log', 'log', x, y, z, 0.7, 26, { wood: 3 }, { yaw, sc, sy: sc });
    const ex = Math.cos(yaw) * 1.4 * sc, ez = -Math.sin(yaw) * 1.4 * sc; addCollider(x + ex, z + ez, 0.5 * sc, n); addCollider(x - ex, z - ez, 0.5 * sc, n);
    L.log.push({ x, y, z, yaw, sc, sy: sc, col: tint(null, 0.15, 0.15, 0.15, r), node: n }); i++;
  }
  for (const k in L) buildInst(k, L[k]);
})();

/* ---------- декор: будівник ---------- */
function Bd() { this.p = []; this.g = []; this.cols = []; this.halos = []; this.kid = [0, 0, 0]; }
Bd.prototype = {
  add(geo, c, x, y, z, rx, ry, rz, sx, sy, sz, o) { this.p.push(part(geo, c, mat(x, y, z, rx, ry, rz, sx, sy, sz), o)); return this; },
  addG(geo, c, x, y, z, rx, ry, rz, sx, sy, sz, o) { this.g.push(part(geo, c, mat(x, y, z, rx, ry, rz, sx, sy, sz), Object.assign({ fv: 0 }, o))); return this; },
  box(c, w, h, d, x, y, z, ry, o) { return this.add(new T.BoxGeometry(w, h, d), c, x, y, z, 0, ry || 0, 0, 1, 1, 1, o); },
  cyl(c, rt, rb, h, x, y, z, rx, ry, rz, o, seg) { return this.add(new T.CylinderGeometry(rt, rb, h, seg || 7), c, x, y, z, rx, ry, rz, 1, 1, 1, o); },
  rock(c, r, x, y, z, sx, sy, sz, ry, o) { return this.add(new T.DodecahedronGeometry(r, 0), c, x, y, z, 0.3, ry || 0, 0.1, sx, sy, sz, Object.assign({ jit: r * 0.12, moss: '#4e7838', mossT: 0.5, grad: [0.7, 1.1] }, o)); },
  col(x, z, r) { this.cols.push([x, z, r]); return this; },
  halo(x, y, z, c, size) { this.halos.push([x, y, z, c, size]); return this; },
  // триба-призма: ширина w, висота h, довжина l; вісь по z
  tent(c, w, h, l, x, z, ry, door) {
    const hw = w / 2, hl = l / 2, v = [[-hw, 0, hl], [hw, 0, hl], [0, h, hl], [-hw, 0, -hl], [hw, 0, -hl], [0, h, -hl]];
    const tris = [[0, 2, 3], [2, 5, 3], [1, 4, 2], [2, 4, 5], [3, 5, 4]]; // ліво, право, зад; (передня відкрита)
    const pos = []; tris.forEach(t => t.forEach(i => pos.push(v[i][0], v[i][1], v[i][2])));
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    const gp = part(g, c, mat(x, 0, z, 0, ry, 0), { fv: 0.08, grad: [0.75, 1.1] }); this.p.push(gp);
    if (door !== false) { // темна внутрішність + відкинуті клапани
      const f = new T.BufferGeometry(); f.setAttribute('position', new T.Float32BufferAttribute([-hw, 0, hl - .05, hw, 0, hl - .05, 0, h, hl - .05], 3));
      this.p.push(part(f, '#0e0b08', mat(x, 0, z, 0, ry, 0), { fv: 0 }));
      this.add(new T.BoxGeometry(hw * 0.5, h * 0.95, 0.05), c, 0, 0, 0, 0, 0, 0, 1, 1, 1, {}); this.p.pop().dispose();
    }
    return this;
  }
};
function finishDecor(b, x, z, yaw, castS) {
  const y = heightAt(x, z), M = mat(x, y, z, 0, yaw, 0), res = { props: null, glow: null, cols: [], halos: [], kid: null };
  const cs = Math.cos(yaw), sn = Math.sin(yaw), wx = (lx, lz) => x + lx * cs + lz * sn, wz = (lx, lz) => z - lx * sn + lz * cs;
  if (b.p.length) { const g = merge(b.p); g.applyMatrix4(M); res.props = new T.Mesh(g, matProp); res.props.castShadow = castS !== false && Q.shadow > 0; res.props.receiveShadow = Q.shadow > 0; scene.add(res.props); }
  if (b.g.length) { const g = merge(b.g); g.applyMatrix4(M); res.glow = new T.Mesh(g, matGlowB); scene.add(res.glow); }
  b.cols.forEach(c => { addCollider(wx(c[0], c[1]), wz(c[0], c[1]), c[2]); });
  b.halos.forEach(h => { haloAdd(wx(h[0], h[2]), y + h[1], wz(h[0], h[2]), h[3], h[4]); });
  res.kid = new T.Vector3(wx(b.kid[0], b.kid[2]), y, wz(b.kid[0], b.kid[2])); return res;
}
const haloList = [];
function haloAdd(x, y, z, c, size) { const a = cArr(c); haloList.push(x, y, z, a[0], a[1], a[2], size); }
mushPts.forEach(m => haloAdd(m[0], m[1], m[2], '#3fe8d0', m[3] * 2.2));

function addTentProps(b, c, x, z, ry, sc) { b.tent(c, 3.0 * sc, 1.9 * sc, 3.6 * sc, x, z, ry); }
function lantern(b, x, y, z) { b.box('#2a2622', 0.2, 0.05, 0.2, x, y - 0.17, z, 0, {}); b.box('#2a2622', 0.2, 0.05, 0.2, x, y + 0.17, z, 0, {}); b.addG(new T.BoxGeometry(0.15, 0.28, 0.15), '#ffc070', x, y, z, 0, 0, 0, 1, 1, 1, {}); b.halo(x, y, z, '#ffb25a', 2.4); }
function barrel(b, x, z, h) { b.cyl('#5b4330', 0.32, 0.32, 0.85, x, 0.42, z, 0, 0, 0, { fv: 0.1 }, 9); b.cyl('#2a2a2c', 0.34, 0.34, 0.06, x, 0.2, z, 0, 0, 0, {}, 9); b.cyl('#2a2a2c', 0.34, 0.34, 0.06, x, 0.65, z, 0, 0, 0, {}, 9); }
function crate(b, x, z, ry, s) { s = s || 1; b.box('#6a4f35', 1.0 * s, 0.7 * s, 0.8 * s, x, 0.35 * s, z, ry, { fv: 0.12 }); b.box('#7a5b3c', 1.06 * s, 0.07 * s, 0.86 * s, x, 0.72 * s, z, ry, {}); b.box('#2b2b2d', 1.03 * s, 0.07 * s, 0.1 * s, x, 0.35 * s, z + 0.35 * s, ry, {}); }
function stoneRing(b, x, z, r, n, ash) {
  for (let i = 0; i < n; i++) { const a = i / n * 6.283; b.rock('#76756f', 0.3 + (i % 3) * 0.04, x + Math.cos(a) * r, 0.12, z + Math.sin(a) * r, 1, 0.65, 1, i, { moss: null, jit: 0.04 }); }
  if (ash) b.cyl('#161412', r * 0.85, r * 0.85, 0.04, x, 0.03, z, 0, 0, 0, { fv: 0.2 }, 10);
}
function logPile(b, x, z, ry) { for (let i = 0; i < 6; i++) { const row = i < 3 ? 0 : 1, k = i < 3 ? i : i - 3 + 0.5; b.add(new T.CylinderGeometry(0.2, 0.2, 2.6, 7), '#5e4631', Math.cos(ry) * 0 + (k - 1) * 0.4, 0.2 + row * 0.34, 0, Math.PI / 2, ry, 0, 1, 1, 1, { fv: 0.1 }); } b.col(0, 0, 1.2); }

/* ---------- табір гравця ---------- */
const campProps = new Bd();
const glowPts = []; // [x,y,z,r,g,b,size]
(function () {
  const b = campProps;
  // намет
  const tx = -7.2, tz = -3.2, tyaw = Math.atan2(-tx, -tz) + 0.15; // двері до вогню
  b.tent('#8a7650', 3.1, 2.0, 3.8, tx, tz, tyaw);
  const cs = Math.cos(tyaw), sn = Math.sin(tyaw);
  b.add(new T.CylinderGeometry(0.05, 0.05, 3.9, 5), '#4a3626', tx, 2.0, tz, Math.PI / 2, tyaw, 0, 1, 1, 1, {});
  b.add(new T.CylinderGeometry(0.05, 0.06, 2.1, 5), '#4a3626', tx + sn * 1.95, 1.0, tz + cs * 1.95, 0, 0, 0, 1, 1, 1, {});
  b.add(new T.CylinderGeometry(0.05, 0.06, 2.1, 5), '#4a3626', tx - sn * 1.95, 1.0, tz - cs * 1.95, 0, 0, 0, 1, 1, 1, {});
  // латки та мотузки на наметі
  for (let i = 0; i < 4; i++) { const a = (i - 1.5) * 0.9, sd = i % 2 ? 1 : -1; b.add(new T.BoxGeometry(0.5, 0.04, 0.4), i % 2 ? '#5d6a4a' : '#6e5a3c', tx + cs * a * 0.6 + sn * 0, 0.9, tz - sn * a * 0.6, 0, 0, 0, 1, 1, 1, {}); b.p.pop().dispose(); }
  // спальник біля входу
  b.cyl('#3b4a5c', 0.28, 0.28, 1.6, tx + sn * 0.0 + cs * 0.3, 0.3, tz + cs * 0.3 - sn * 0.3, 0, tyaw + 0.3, Math.PI / 2, { fv: 0.1 }, 8);
  for (let k = -1; k <= 1; k++) b.col(tx + (-cs) * k * 1.3 * 0 + sn * k * 1.3, tz + cs * k * 1.3, 1.05);
  // кілки
  for (let i = 0; i < 4; i++) { const sx = i < 2 ? -1 : 1, sz = i % 2 ? 1 : -1; b.cyl('#4a3626', 0.025, 0.04, 0.4, tx + (sx * 1.9) * cs + (sz * 2.5) * sn, 0.15, tz - (sx * 1.9) * sn + (sz * 2.5) * cs, 0.3, 0, 0, {}, 4); }
  // лавки-колоди
  [[Math.PI * 0.82, 3.6], [Math.PI * 0.1, 3.7], [-Math.PI * 0.45, 3.7]].forEach((a, i) => {
    const x = Math.cos(a[0]) * a[1], z = Math.sin(a[0]) * a[1], yawL = -a[0] + Math.PI / 2;
    b.add(new T.CylinderGeometry(0.26, 0.28, 2.5, 8), '#5a4332', x, 0.3, z, 0, 0, 0, 1, 1, 1, {}); b.p.pop().dispose();
    b.cyl('#5a4332', 0.26, 0.28, 2.5, x, 0.3, z, Math.PI / 2, 0, 0, { moss: '#4e7838', mossT: 0.7, fv: 0.1, jit: 0.015 }, 8);
    // повернути: створимо як окремий part із потрібним yaw
    b.p.pop(); b.p.push(part(new T.CylinderGeometry(0.26, 0.28, 2.5, 8), '#5a4332', mat(x, 0.3, z, 0, yawL, Math.PI / 2), { moss: '#4e7838', mossT: 0.9, fv: 0.1, jit: 0.015 }));
    b.p.push(part(new T.CylinderGeometry(0.2, 0.2, 0.02, 8), '#b8935a', mat(x + Math.sin(yawL) * 1.25, 0.3, z + Math.cos(yawL) * 1.25, Math.PI / 2, yawL, 0), { fv: 0.05 }));
    const dx = Math.sin(yawL) * 0.75, dz = Math.cos(yawL) * 0.75; b.col(x + dx, z + dz, 0.38); b.col(x - dx, z - dz, 0.38); b.col(x, z, 0.38);
  });
  // ящик, бочка, мішки
  crate(b, 5.6, -3.4, 0.4, 1); crate(b, 6.5, -2.4, -0.2, 0.8); b.add(new T.BoxGeometry(0.5, 0.35, 0.35), '#8d7a52', 5.5, 1.05, -3.4, 0, 0.6, 0, 1, 1, 1, { jit: 0.03 }); barrel(b, 6.7, -4.4); barrel(b, 5.0, -5.1);
  b.col(5.9, -3.2, 1.0); b.col(6.7, -4.4, 0.45); b.col(5.0, -5.1, 0.45);
  lantern(b, 5.5, 1.35, -3.4);
  // рюкзак біля лавки
  b.add(new T.BoxGeometry(0.5, 0.65, 0.3), '#6a4a2a', -3.0, 0.55, 2.0, 0, 0.5, 0, 1, 1, 1, { jit: 0.02 }); b.add(new T.BoxGeometry(0.42, 0.25, 0.25), '#4f3a22', -3.0, 0.4, 2.2, 0, 0.5, 0, 1, 1, 1, {});
  // кільце каміння біля вогню (власні мішки зроблено у fire) ; жердини з мотузкою та ліхтарями
  const P1 = [-8.5, -9.5], P2 = [8.5, -9.0], PH = 3.3;
  [P1, P2].forEach(p => { b.cyl('#4a3626', 0.09, 0.14, PH + 0.3, p[0], (PH + 0.3) / 2, p[1], 0, 0, 0, { fv: 0.1 }, 6); b.col(p[0], p[1], 0.18); });
  const SEG = 14; let prev = null;
  for (let i = 0; i <= SEG; i++) { const t = i / SEG, x = lerp(P1[0], P2[0], t), z = lerp(P1[1], P2[1], t), y = PH - Math.sin(t * Math.PI) * 0.55; if (prev) { const dx = x - prev[0], dy = y - prev[1], dz = z - prev[2], len = Math.sqrt(dx * dx + dy * dy + dz * dz); const g = new T.CylinderGeometry(0.018, 0.018, len, 4); const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx, dy, dz).normalize()); const m = new T.Matrix4().compose(new T.Vector3((x + prev[0]) / 2, (y + prev[1]) / 2, (z + prev[2]) / 2), q, new T.Vector3(1, 1, 1)); b.p.push(part(g, '#9a8860', m, { fv: 0 })); } prev = [x, y, z]; }
  for (let i = 1; i <= 5; i++) { const t = i / 6, x = lerp(P1[0], P2[0], t), z = lerp(P1[1], P2[1], t), y = PH - Math.sin(t * Math.PI) * 0.55; lantern(b, x, y - 0.3, z); b.cyl('#9a8860', 0.012, 0.012, 0.25, x, y - 0.12, z, 0, 0, 0, {}, 3); }
})();
const campGroup = (function () {
  const b = campProps, res = finishDecor(b, 0, 0, 0);
  // ліхтарі: halos уже додані; прибираємо дубль-колайдери немає
  return res;
})();
// колайдери табору (вогонь)
addCollider(0, 0, 1.25, null);

/* ---------- місця дітей і покинуті табори ---------- */
function buildSpot(s) {
  const b = new Bd(), kind = s.kind, x = s.pos.x, z = s.pos.z, yaw = Math.atan2(-x, -z);
  if (kind === 'cave') {
    b.rock('#6c6b68', 2.6, -2.7, 1.3, 0, 1, 1.1, 1.2, 0.3, { jit: 0.25 }); b.col(-2.7, 0, 2.3);
    b.rock('#706f6a', 2.5, 2.8, 1.2, 0.2, 1, 1.05, 1.15, 1.1, { jit: 0.25 }); b.col(2.8, 0.2, 2.2);
    b.rock('#66655f', 2.1, 0, 3.1, -0.6, 1.9, 0.75, 1.2, 0.5, { jit: 0.25 });
    b.rock('#62615b', 4.2, 0, 1.9, -4.2, 1, 0.8, 1, 2.0, { jit: 0.4 }); b.col(-1.5, -4.0, 3.2); b.col(1.8, -4.0, 3.0);
    b.rock('#7a7973', 1.0, -1.8, 0.4, 3.2, 1.2, 0.7, 1, 0.2, {}); b.rock('#7a7973', 0.7, 2.4, 0.3, 3.6, 1, 0.7, 1, 0.9, {});
    b.addG(new T.PlaneGeometry(3.2, 3.2), '#050608', 0, 1.5, -2.55, 0, 0, 0, 1, 1, 1, {});
    b.halo(0, 1.0, 0.4, '#ffb060', 3.2); b.cyl('#3a352f', 0.03, 0.04, 0.5, 1.4, 0.25, 0.8, 0, 0, 0, {}, 4); b.addG(new T.ConeGeometry(0.07, 0.2, 5), '#ffb060', 1.4, 0.6, 0.8, 0, 0, 0, 1, 1, 1, {}); b.kid = [-0.2, 0, -0.2];
  } else if (kind === 'hut') {
    const wc = '#6b5238', wc2 = '#5a4430';
    for (let i = 0; i < 7; i++) { const yy = 0.18 + i * 0.33, o = { fv: 0.12, jit: 0.015 }; b.cyl(i % 2 ? wc : wc2, 0.16, 0.16, 4.2, 0, yy, -1.9, 0, 0, Math.PI / 2, o, 6); b.cyl(i % 2 ? wc : wc2, 0.16, 0.16, 3.8, -2.05, yy, 0, Math.PI / 2, 0, 0, o, 6); b.cyl(i % 2 ? wc2 : wc, 0.16, 0.16, 3.8, 2.05, yy, 0, Math.PI / 2, 0, 0, o, 6); if (i < 2 || i > 4) { b.cyl(wc, 0.16, 0.16, 1.5, -1.45, yy, 1.9, 0, 0, Math.PI / 2, o, 6); b.cyl(wc2, 0.16, 0.16, 1.5, 1.45, yy, 1.9, 0, 0, Math.PI / 2, o, 6); } else { b.cyl(wc, 0.16, 0.16, 0.9, -1.75, yy, 1.9, 0, 0, Math.PI / 2, o, 6); b.cyl(wc2, 0.16, 0.16, 0.9, 1.75, yy, 1.9, 0, 0, Math.PI / 2, o, 6); } }
    // дах: два схили з дощок
    b.box('#4a3a2a', 4.9, 0.14, 2.9, 0, 3.0, -0.0, 0, {}); b.p.pop().dispose();
    b.p.push(part(new T.BoxGeometry(5.0, 0.16, 2.7), '#4d3b2b', mat(0, 2.95, 1.05, 0.62, 0, 0), { fv: 0.14, moss: '#4e7838', mossT: 0.4 }));
    b.p.push(part(new T.BoxGeometry(5.0, 0.16, 2.7), '#493826', mat(0, 2.95, -1.05, -0.62, 0, 0), { fv: 0.14, moss: '#4e7838', mossT: 0.4 }));
    b.box('#3e2f22', 4.3, 0.1, 3.8, 0, 0.05, 0, 0, {}); b.tent('#5b4630', 4.2, 1.0, 4.0, 0, 0, 0, false); b.p.pop().dispose();
    for (let t = -1.7; t <= 1.7; t += 0.62) { b.col(-2.05, t, 0.35); b.col(2.05, t, 0.35); b.col(t * 1.15, -1.9, 0.35); }
    b.col(-1.7, 1.9, 0.5); b.col(1.7, 1.9, 0.5);
    b.addG(new T.BoxGeometry(0.5, 0.9, 0.02), '#b8864a', 1.3, 1.3, -1.78, 0, 0, 0, 1, 1, 1, {}); lantern(b, -1.4, 2.0, 1.0); b.halo(0, 1.4, 0.2, '#ffb060', 3.5);
    barrel(b, -1.5, -1.2); crate(b, 1.3, -1.2, 0.2, 0.8); b.kid = [0.0, 0, 0.5];
  } else if (kind === 'ruins') {
    b.cyl('#4a4944', 3.9, 4.0, 0.2, 0, 0.06, 0, 0, 0, 0, { fv: 0.12, jit: 0.02 }, 12);
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, rx = Math.cos(a) * 4.2, rz = Math.sin(a) * 4.2, h = i % 3 === 0 ? 1.4 : 3.2 + (i % 2); b.cyl('#8d8a82', 0.45, 0.52, h, rx, h / 2, rz, 0, 0, 0, { moss: '#4e7838', mossT: 0.7, jit: 0.03, fv: 0.1 }, 7); if (h > 3) b.box('#7a776f', 1.2, 0.35, 1.2, rx, h + 0.15, rz, a, { jit: 0.03 }); b.col(rx, rz, 0.65); }
    b.box('#85827a', 5.2, 0.6, 1.0, 0, 3.7, -4.2, 0, {}); b.p.pop().dispose();
    for (let i = 0; i < 8; i++) { const a = RAND() * 6.28, d = 2 + RAND() * 5; b.add(new T.BoxGeometry(0.5 + RAND() * 0.6, 0.35 + RAND() * 0.3, 0.5 + RAND() * 0.4), '#7f7c74', Math.cos(a) * d, 0.2, Math.sin(a) * d, 0.1, RAND() * 3, 0.1, 1, 1, 1, { jit: 0.04, moss: '#4e7838', mossT: 0.6 }); }
    b.cyl('#9a978e', 0.6, 0.7, 0.5, 0, 0.3, -1.5, 0, 0, 0, { jit: 0.02 }, 8); b.add(new T.SphereGeometry(0.35, 7, 5), '#a09d94', 0, 1.05, -1.5, 0, 0, 0, 1, 1, 1, { jit: 0.02 }); b.col(0, -1.5, 0.75);
    b.cyl('#2b2a28', 0.1, 0.12, 0.5, 1.1, 0.25, 0.4, 0, 0, 0, {}, 5); b.addG(new T.ConeGeometry(0.08, 0.25, 5), '#7fd8ff', 1.1, 0.62, 0.4, 0, 0, 0, 1, 1, 1, {}); b.halo(1.1, 0.6, 0.4, '#6fc8ff', 3.0); b.kid = [-0.4, 0.06, 0.4];
  } else if (kind === 'fallen') {
    b.cyl('#5a4332', 1.25, 1.35, 10, 0.0, 1.2, -1.5, 0, 0.1, Math.PI / 2, { jit: 0.05, moss: '#4e7838', mossT: 0.55, fv: 0.12, grad: [0.8, 1.1] }, 9);
    b.cyl('#4a392a', 2.7, 2.8, 0.7, -5.4, 2.0, -1.0, 0, 0.1, Math.PI / 2 + 0.1, { jit: 0.2, moss: '#4e7838', mossT: 0.5, fv: 0.15 }, 9);
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; b.add(new T.ConeGeometry(0.35, 2.4, 5), '#463627', -5.8, 2.0 + Math.sin(a) * 1.7, -1.0 + Math.cos(a) * 1.7, 0, 0, Math.PI / 2 + Math.sin(a) * 0.6, 1, 1, 1, { jit: 0.06 }); }
    for (let i = 0; i < 4; i++) b.cyl('#5a4332', 0.12, 0.25, 2.2, 1.0 + i * 1.7, 2.2, -2.0 - (i % 2) * 0.5, 0.5 + i * 0.2, 0, 0.3, { fv: 0.12 }, 5);
    for (let i = -2; i <= 2; i++) b.col(i * 2.1 + 0.2, -1.5, 1.4); b.col(-5.4, -1.0, 2.2);
    b.rock('#7a7973', 0.6, 2.5, 0.2, 0.7, 1, 0.7, 1, 0.3, {}); b.rock('#7a7973', 0.45, -1.5, 0.15, 0.9, 1, 0.7, 1, 1, {});
    b.cyl('#2b2a28', 0.1, 0.12, 0.5, -1.6, 0.25, 0.9, 0, 0, 0, {}, 5); b.addG(new T.ConeGeometry(0.08, 0.25, 5), '#ffb060', -1.6, 0.62, 0.9, 0, 0, 0, 1, 1, 1, {}); b.halo(-1.6, 0.6, 0.9, '#ffb060', 3.0); b.kid = [0.0, 0, 0.7];
  } else { // tower
    const lh = 4.4; [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]].forEach(p => { b.cyl('#5a4332', 0.17, 0.22, lh, p[0], lh / 2, p[1], p[1] * 0.02, 0, -p[0] * 0.03, { fv: 0.12, jit: 0.015 }, 6); b.col(p[0], p[1], 0.35); });
    for (let i = 0; i < 2; i++) { const yy = 1.2 + i * 1.5; b.cyl('#4f3b2a', 0.07, 0.07, 3.3, 0, yy, -1.4, 0, 0, Math.PI / 2, {}, 5); b.cyl('#4f3b2a', 0.07, 0.07, 3.3, 0, yy, 1.4, 0, 0, Math.PI / 2, {}, 5); b.cyl('#4f3b2a', 0.07, 0.07, 3.3, -1.4, yy + 0.4, 0, Math.PI / 2, 0, 0, {}, 5); b.cyl('#4f3b2a', 0.07, 0.07, 3.3, 1.4, yy + 0.4, 0, Math.PI / 2, 0, 0, {}, 5); }
    b.box('#4f3b2a', 3.8, 0.22, 3.8, 0, lh + 0.05, 0, 0, { fv: 0.14 });
    for (let i = 0; i < 4; i++) { const a = i * 1.571; b.box('#5a4332', i % 2 ? 0.1 : 3.6, 0.9, i % 2 ? 3.6 : 0.1, Math.sin(a) * 1.8 * (i % 2 ? 1 : 0), lh + 0.6, Math.cos(a) * 1.8 * (i % 2 ? 0 : 1) , 0, { fv: 0.12 }); }
    b.add(new T.ConeGeometry(2.9, 1.4, 4), '#47382a', 0, lh + 2.4, 0, 0, 0.785, 0, 1, 1, 1, { fv: 0.14, moss: '#4e7838', mossT: 0.5 }); for (const p of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) b.cyl('#5a4332', 0.1, 0.1, 1.9, p[0], lh + 1.1, p[1], 0, 0, 0, {}, 5);
    for (let i = 0; i < 9; i++) b.box('#5a4332', 0.6, 0.06, 0.08, -0.8 + 0, 0.3 + i * 0.5, 1.75, 0, {}), 0; b.cyl('#4f3b2a', 0.05, 0.05, 4.4, -1.1, 2.2, 1.75, 0.1, 0, 0, {}, 4); b.cyl('#4f3b2a', 0.05, 0.05, 4.4, -0.5, 2.2, 1.75, 0.1, 0, 0, {}, 4);
    lantern(b, 0.3, lh + 1.6, 0); b.halo(0, 1.0, 0, '#ffb060', 2.5); crate(b, 0.8, 0.4, 0.5, 0.8); b.kid = [-0.4, 0, -0.2];
  }
  b.halo(0, 1.5, 0, '#ffd8a0', 0.01);
  const r = finishDecor(b, x, z, yaw); s.decor = r; s.kidWorld = r.kid; s.yaw = yaw;
}
function buildCamp(c) {
  const b = new Bd(), x = c.pos.x, z = c.pos.z, yaw = Math.atan2(-x, -z) + Math.PI + (c.index - 2) * 0.5, k = c.kind;
  if (k === 'hunter') {
    b.tent('#6b6a48', 2.4, 1.5, 2.8, -1.5, -0.8, 0.4); b.cols.push([-1.5, -0.8, 1.4]);
    stoneRing(b, 2.0, 1.0, 0.8, 8, true); for (let i = 0; i < 3; i++) b.cyl('#1e1a17', 0.1, 0.1, 1.2, 2.0, 0.1 + i * 0.05, 1.0, Math.PI / 2, i * 1.1, 0, {}, 5);
    crate(b, -0.5, 2.2, 0.5, 0.9); b.col(-0.5, 2.2, 0.8);
    b.cyl('#4a3626', 0.05, 0.06, 2.1, 3.7, 1.0, -1.2, 0, 0, 0, {}, 5); b.cyl('#4a3626', 0.05, 0.06, 2.1, 5.0, 1.0, -1.2, 0, 0, 0, {}, 5); b.cyl('#4a3626', 0.04, 0.04, 1.5, 4.35, 2.0, -1.2, 0, 0, Math.PI / 2, {}, 5);
    b.add(new T.BoxGeometry(0.6, 0.9, 0.04), '#7a5a3a', 4.1, 1.5, -1.2, 0, 0.1, 0, 1, 1, 1, { jit: 0.03 }); b.add(new T.BoxGeometry(0.6, 0.8, 0.04), '#69503a', 4.7, 1.55, -1.2, 0, -0.1, 0, 1, 1, 1, { jit: 0.03 });
    b.add(new T.BoxGeometry(0.5, 0.2, 1.6), '#62523a', 2.6, 0.08, -2.5, 0, 0.3, 0, 1, 1, 1, {});
  } else if (k === 'lumber') {
    logPile(b, -2.2, -1.2, 0.2); b.cyl('#5a4332', 0.55, 0.65, 0.7, 2.0, 0.35, 1.0, 0, 0, 0, { fv: 0.12 }, 8); b.col(2, 1, 0.65);
    b.box('#c8b48a', 0.3, 0.05, 0.3, 2.0, 0.72, 1.0, 0.4, {}); b.add(new T.BoxGeometry(0.1, 0.8, 0.1), '#5a3f28', 2.2, 1.1, 1.1, 0.2, 0, 0.7, 1, 1, 1, {}); b.add(new T.BoxGeometry(0.1, 0.25, 0.4), '#7a7a80', 2.1, 1.45, 1.0, 0.2, 0, 0.7, 1, 1, 1, { fv: 0.05 });
    b.tent('#6a5a3e', 2.6, 1.6, 3.0, 1.8, -3.0, -0.3); b.col(1.8, -3.0, 1.5); barrel(b, -0.4, 2.0); crate(b, 0.4, 2.7, 0.3, 0.7);
    for (let i = 0; i < 3; i++) b.cyl('#5a4332', 0.18, 0.2, 0.6, -3.5 + i * 0.3, 0.3, 2.6 - i * 0.5, 0, 0, 0, {}, 6);
  } else if (k === 'scout') {
    b.tent('#4f6b54', 2.8, 1.8, 3.2, 0, -1.0, 0.1); b.col(0, -1.0, 1.5);
    b.add(new T.BoxGeometry(0.6, 0.8, 0.4), '#6a4a2a', 1.8, 0.4, 0.6, 0, 0.5, 0, 1, 1, 1, { jit: 0.03 }); b.cyl('#3b4a5c', 0.22, 0.22, 1.5, -1.6, 0.25, 1.2, 0, 0.4, Math.PI / 2, { fv: 0.1 }, 8);
    stoneRing(b, 2.8, 2.2, 0.7, 7, true); b.cyl('#4a3626', 0.05, 0.06, 3.0, -2.6, 1.5, 0.2, 0, 0, 0.1, {}, 5); b.add(new T.BoxGeometry(0.9, 0.55, 0.03), '#8a3030', -2.2, 2.6, 0.2, 0, 0, 0.1, 1, 1, 1, { jit: 0.03 });
    crate(b, 1.0, 1.9, -0.3, 0.8); b.col(1.0, 1.9, 0.7); b.halo(1.0, 1.0, 1.9, '#ffb060', 1.2); lantern(b, 0.4, 0.75, 1.9);
  } else if (k === 'ritual') {
    for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283, h = 1.6 + (i % 3) * 0.5; b.add(new T.BoxGeometry(0.55, h, 0.4), '#595960', Math.cos(a) * 3.2, h / 2 - 0.05, Math.sin(a) * 3.2, 0.05, -a, 0.06, 1, 1, 1, { jit: 0.06, moss: '#4e7838', mossT: 0.7 }); b.col(Math.cos(a) * 3.2, Math.sin(a) * 3.2, 0.5); }
    b.cyl('#3a1010', 2.6, 2.6, 0.04, 0, 0.03, 0, 0, 0, 0, { fv: 0.25 }, 12); b.cyl('#1a0a0a', 1.0, 1.0, 0.06, 0, 0.06, 0, 0, 0, 0, { fv: 0.2 }, 6);
    b.rock('#44444a', 0.7, 0, 0.35, 0, 1.2, 0.6, 1, 0.5, {});
    for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 0.3; b.cyl('#d8d0b8', 0.05, 0.05, 0.28, Math.cos(a) * 1.5, 0.14, Math.sin(a) * 1.5, 0, 0, 0, {}, 5); b.addG(new T.ConeGeometry(0.04, 0.12, 4), '#8fd0ff', Math.cos(a) * 1.5, 0.34, Math.sin(a) * 1.5, 0, 0, 0, 1, 1, 1, {}); b.halo(Math.cos(a) * 1.5, 0.4, Math.sin(a) * 1.5, '#7ac4ff', 1.1); }
    b.add(new T.SphereGeometry(0.16, 6, 5), '#d8d4c4', 0.5, 0.2, 0.9, 0, 0, 0, 1, 0.9, 1, { jit: 0.01 });
  } else { // wagon
    b.box('#5b4430', 3.2, 0.2, 1.7, 0, 0.85, 0, 0.0, { fv: 0.12 }); b.box('#4f3a28', 3.2, 0.5, 0.1, 0, 1.2, 0.85, 0, { fv: 0.12 }); b.box('#4f3a28', 3.2, 0.5, 0.1, 0, 1.2, -0.85, 0, { fv: 0.12 }); b.box('#4f3a28', 0.1, 0.5, 1.7, -1.55, 1.2, 0, 0, { fv: 0.12 });
    b.p.pop(); b.p.push(part(new T.BoxGeometry(0.1, 0.5, 1.7), '#4f3a28', mat(-1.55, 1.2, 0, 0, 0, 0), {}));
    b.add(new T.CylinderGeometry(0.62, 0.62, 0.1, 10), '#3e2f22', 0.9, 0.62, 0.95, Math.PI / 2, 0, 0, 1, 1, 1, { jit: 0.02 }); b.add(new T.CylinderGeometry(0.62, 0.62, 0.1, 10), '#3e2f22', 0.9, 0.62, -0.95, Math.PI / 2, 0, 0, 1, 1, 1, { jit: 0.02 });
    b.add(new T.CylinderGeometry(0.62, 0.62, 0.1, 10), '#3e2f22', -2.6, 0.1, 0.8, 0.1, 0, 0.1, 1, 1, 1, { jit: 0.02 }); b.cyl('#4a3626', 0.06, 0.06, 2.6, 2.8, 0.7, 0.0, 0, 0, Math.PI / 2 + 0.15, {}, 5);
    b.add(new T.BoxGeometry(3.2, 0.06, 1.8), '#8b7a58', 0, 2.2, 0, 0.4, 0, 0.2, 1, 1, 1, { jit: 0.05 });
    barrel(b, -3.4, 0.7); crate(b, -2.2, -2.0, 0.6, 0.9); crate(b, 2.5, 2.1, -0.4, 0.8); b.col(0, 0, 1.9); b.col(-3.4, 0.7, 0.45); b.col(-2.2, -2.0, 0.8);
  }
  const r = finishDecor(b, x, z, yaw); c.decor = r;
}
kidSpots.forEach(buildSpot); camps.forEach(buildCamp);

/* ---------- небо, зорі, місяць ---------- */
const TMF = T.ShaderChunk.encodings_fragment ? 'encodings_fragment' : 'colorspace_fragment';
const cloudTex = dataTex(256, 256, (x, y) => { let f = 0, a = 0.5, n = 0; for (let o = 0; o < 5; o++) { const p = 4 << o; f += a * pnoise(x / 256 * p, y / 256 * p, p, o * 7 + 3); n += a; a *= 0.52; } const v = clamp(f / n, 0, 1) * 255; return [v, v, v, 255]; });
cloudTex.encoding !== undefined && (cloudTex.encoding = T.LinearEncoding);
const skyU = {
  uTop: { value: new T.Color() }, uHor: { value: new T.Color() }, uSunDir: { value: new T.Vector3(0, 1, 0) }, uSunCol: { value: new T.Color() }, uMoonDir: { value: new T.Vector3(0, -1, 0) },
  uMoonVis: { value: 0 }, uSunVis: { value: 1 }, uClouds: { value: cloudTex }, uTime: { value: 0 }, uCloudLit: { value: new T.Color() }, uCloudDark: { value: new T.Color() }, uCover: { value: 0.85 }
};
const skyMesh = new T.Mesh(new T.SphereGeometry(520, 24, 14), new T.ShaderMaterial({
  uniforms: skyU, side: T.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vDir; void main(){ vDir=position; vec4 p=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*p; }',
  fragmentShader: `varying vec3 vDir; uniform vec3 uTop,uHor,uSunDir,uSunCol,uMoonDir,uCloudLit,uCloudDark; uniform float uMoonVis,uSunVis,uTime,uCover; uniform sampler2D uClouds;
  void main(){ vec3 d=normalize(vDir); float h=d.y;
    vec3 col=mix(uHor,uTop,pow(clamp(h,0.0,1.0),0.5));
    float sd=max(dot(d,uSunDir),0.0), md=max(dot(d,uMoonDir),0.0);
    col+=uSunCol*(pow(sd,5.0)*0.25+pow(sd,60.0)*0.5)*uSunVis;
    col+=vec3(0.30,0.40,0.7)*(pow(md,30.0)*0.12+pow(md,300.0)*0.2)*uMoonVis;
    vec2 uv=d.xz/(max(h,0.0)+0.3)*0.65+uTime*vec2(0.006,0.0025);
    float c=texture2D(uClouds,uv).r*0.62+texture2D(uClouds,uv*2.9+7.0).r*0.38;
    float a=smoothstep(0.40,0.74,c)*smoothstep(-0.02,0.2,h)*uCover;
    vec3 cc=mix(uCloudDark,uCloudLit,smoothstep(0.42,0.9,c)); cc+=uSunCol*pow(sd,6.0)*0.2*uSunVis;
    col=mix(col,cc,a*0.93);
    col=mix(uHor,col,smoothstep(-0.14,0.02,h));
    gl_FragColor=vec4(col,1.0);
    #include <tonemapping_fragment>
    #include <${TMF}>
  }`
}));
skyMesh.frustumCulled = false; skyMesh.renderOrder = -10; scene.add(skyMesh);
const starGeo = (function () {
  const n = Q.stars, P = new Float32Array(n * 3), C = new Float32Array(n * 3), r = rngMake(99);
  for (let i = 0; i < n; i++) { let y = r() * 1.05 - 0.05, a = r() * 6.283, rr = Math.sqrt(Math.max(0, 1 - y * y)), b = 0.25 + Math.pow(r(), 3) * 0.75, tn = r(); P[i * 3] = Math.cos(a) * rr * 480; P[i * 3 + 1] = y * 480; P[i * 3 + 2] = Math.sin(a) * rr * 480; C[i * 3] = b * (0.85 + tn * 0.15); C[i * 3 + 1] = b * 0.92; C[i * 3 + 2] = b * (1.0 - tn * 0.15); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('color', new T.BufferAttribute(C, 3)); return g;
})();
const starMat = new T.PointsMaterial({ size: 1.7 * Math.min(window.devicePixelRatio || 1, Q.pr), sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
const stars = new T.Points(starGeo, starMat); stars.frustumCulled = false; stars.renderOrder = -9; scene.add(stars);
const moonTex = (function () {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 20, 128, 128, 120); gr.addColorStop(0, '#f4f1e6'); gr.addColorStop(0.9, '#d9d6c8'); gr.addColorStop(1, '#bdbbb0');
  g.fillStyle = gr; g.beginPath(); g.arc(128, 128, 112, 0, 6.283); g.fill();
  const r = rngMake(5); g.globalAlpha = 0.25; for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 95, rad = 5 + r() * 18; g.fillStyle = r() < .6 ? '#8a8a88' : '#fff'; g.beginPath(); g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, rad, 0, 6.283); g.fill(); }
  return sRGBTex(new T.CanvasTexture(c));
})();
const moonMesh = new T.Mesh(new T.CircleGeometry(1, 32), new T.MeshBasicMaterial({ map: moonTex, transparent: true, fog: false, depthWrite: false, toneMapped: false })); moonMesh.scale.setScalar(30); moonMesh.renderOrder = -8; moonMesh.frustumCulled = false; scene.add(moonMesh);
const glowTex = radialTex([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.35)'], [0.6, 'rgba(255,255,255,0.08)'], [1, 'rgba(255,255,255,0)']]);
const moonGlow = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: glowTex, color: 0x8aa4e8, transparent: true, opacity: 0.5, blending: T.AdditiveBlending, fog: false, depthWrite: false, toneMapped: false })); moonGlow.scale.setScalar(210); moonGlow.renderOrder = -8; moonGlow.frustumCulled = false; scene.add(moonGlow);
const sunGlow = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: glowTex, color: 0xffd7a0, transparent: true, opacity: 0.3, blending: T.AdditiveBlending, fog: false, depthWrite: false, toneMapped: false })); sunGlow.scale.setScalar(260); sunGlow.renderOrder = -8; sunGlow.frustumCulled = false; scene.add(sunGlow);

/* ---------- світло ---------- */
const hemi = new T.HemisphereLight(0xaabbcc, 0x443322, 0.8); scene.add(hemi);
const sun = new T.DirectionalLight(0xffffff, 1.5); sun.castShadow = Q.shadow > 0; scene.add(sun); scene.add(sun.target);
if (Q.shadow > 0) { const sc = sun.shadow.camera, e = cfg.quality === 'high' ? 46 : 38; sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e; sc.near = 1; sc.far = 260; sun.shadow.mapSize.set(Q.shadow, Q.shadow); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06; sun.shadow.radius = 2.5; }
const lightDir = new T.Vector3(0.3, 0.8, 0.2), sunDir = new T.Vector3(), moonDir = new T.Vector3();

/* ---------- цикл світла ---------- */
const KEY_SRC = [
  { t: 0.00, top: '#5f6e80', hor: '#a89a94', dc: '#ffcfa6', di: 0.9, hs: '#8d9bac', hg: '#3c3a30', hi: 0.55, st: 0.1, nt: 0.1, fd: 0.020, cl: '#d9c4bc', cd: '#78747c' },
  { t: 0.08, top: '#6c8296', hor: '#a9b8b8', dc: '#fff1da', di: 1.1, hs: '#a6bccb', hg: '#454a39', hi: 0.66, st: 0, nt: 0, fd: 0.017, cl: '#e6ebee', cd: '#8a97a2' },
  { t: 0.30, top: '#7890a2', hor: '#b6c6c4', dc: '#fffaf0', di: 1.25, hs: '#b4c8d4', hg: '#4a503c', hi: 0.72, st: 0, nt: 0, fd: 0.015, cl: '#f0f4f4', cd: '#98a6ae' },
  { t: 0.46, top: '#74899a', hor: '#b2bfbb', dc: '#fff2d8', di: 1.15, hs: '#aec2cf', hg: '#4a4a38', hi: 0.7, st: 0, nt: 0, fd: 0.016, cl: '#ece9e4', cd: '#939fa6' },
  { t: 0.55, top: '#444a68', hor: '#c58a68', dc: '#ff9558', di: 1.1, hs: '#7a7690', hg: '#33293a', hi: 0.55, st: 0.15, nt: 0.35, fd: 0.021, cl: '#e8a888', cd: '#4a4258' },
  { t: 0.62, top: '#171c3a', hor: '#4a4058', dc: '#7584c8', di: 0.55, hs: '#3a4575', hg: '#17141f', hi: 0.42, st: 0.75, nt: 0.85, fd: 0.027, cl: '#5a5068', cd: '#1c1c30' },
  { t: 0.72, top: '#060a1e', hor: '#0f1830', dc: '#6c88d0', di: 0.6, hs: '#243566', hg: '#0b0c15', hi: 0.4, st: 1, nt: 1, fd: 0.031, cl: '#2a3452', cd: '#0c1022' },
  { t: 0.86, top: '#04071a', hor: '#0a1228', dc: '#5f78bc', di: 0.5, hs: '#1f2e5e', hg: '#0a0b14', hi: 0.36, st: 1, nt: 1, fd: 0.033, cl: '#222c48', cd: '#0a0e1e' },
  { t: 0.95, top: '#0c1428', hor: '#27293c', dc: '#7a88b8', di: 0.45, hs: '#2b3660', hg: '#12121a', hi: 0.38, st: 0.5, nt: 0.6, fd: 0.029, cl: '#3a3c58', cd: '#161a2c' }
];
const KEYS = KEY_SRC.map(k => ({ t: k.t, top: hx(k.top), hor: hx(k.hor), dc: hx(k.dc), hs: hx(k.hs), hg: hx(k.hg), cl: hx(k.cl), cd: hx(k.cd), di: k.di, hi: k.hi, st: k.st, nt: k.nt, fd: k.fd }));
KEYS.push(Object.assign({}, KEYS[0], { t: 1.0 }));
const cur = { top: [0, 0, 0], hor: [0, 0, 0], dc: [0, 0, 0], hs: [0, 0, 0], hg: [0, 0, 0], cl: [0, 0, 0], cd: [0, 0, 0], di: 0, hi: 0, st: 0, nt: 0, fd: 0.02 };
const COLS = ['top', 'hor', 'dc', 'hs', 'hg', 'cl', 'cd'], NUMS = ['di', 'hi', 'st', 'nt', 'fd'];
let tod = 0.3, nightF = 0, todSet = false;
const skyDirOf = (s, out) => { const a = Math.PI * s; out.set(Math.cos(a) * 0.9, Math.sin(a) * 0.82, -0.4); return out.normalize(); };
function setTimeOfDay(t) {
  t = ((t % 1) + 1) % 1; tod = t; todSet = true;
  let i = 0; while (i < KEYS.length - 2 && t >= KEYS[i + 1].t) i++;
  const a = KEYS[i], b = KEYS[i + 1], f0 = (t - a.t) / (b.t - a.t), f = f0 * f0 * (3 - 2 * f0);
  COLS.forEach(k => { for (let j = 0; j < 3; j++) cur[k][j] = lerp(a[k][j], b[k][j], f); }); NUMS.forEach(k => cur[k] = lerp(a[k], b[k], f));
  nightF = cur.nt;
  skyDirOf(clamp((t - 0.02) / 0.54, -0.5, 1.5), sunDir);
  const ms = t >= 0.5 ? (t - 0.58) / 0.42 : (t + 0.42) / 0.42; skyDirOf(clamp(ms, -0.5, 1.5), moonDir); moonDir.z = 0.3; moonDir.normalize();
  const sw = ss(-0.02, 0.2, sunDir.y); lightDir.copy(moonDir).lerp(sunDir, sw).normalize(); if (lightDir.y < 0.22) { lightDir.y = 0.22; lightDir.normalize(); }
  setLin(skyU.uTop.value, cur.top); setLin(skyU.uHor.value, cur.hor); setLin(skyU.uCloudLit.value, cur.cl); setLin(skyU.uCloudDark.value, cur.cd);
  skyU.uSunDir.value.copy(sunDir); skyU.uMoonDir.value.copy(moonDir); setLin(skyU.uSunCol.value, cur.dc);
  skyU.uSunVis.value = ss(-0.08, 0.1, sunDir.y); skyU.uMoonVis.value = ss(-0.05, 0.2, moonDir.y) * (1 - sw);
  setLin(scene.fog.color, cur.hor); scene.fog.density = cur.fd;
  setLin(hemi.color, cur.hs); setLin(hemi.groundColor, cur.hg); hemi.intensity = cur.hi;
  setLin(sun.color, cur.dc); sun.intensity = cur.di;
  starMat.opacity = cur.st * 0.95; nightU.value = nightF;
  moonMesh.visible = moonGlow.visible = skyU.uMoonVis.value > 0.01; moonMesh.material.opacity = 0.2 + 0.8 * skyU.uMoonVis.value; moonGlow.material.opacity = 0.55 * skyU.uMoonVis.value;
  sunGlow.visible = skyU.uSunVis.value > 0.01; sunGlow.material.opacity = 0.35 * skyU.uSunVis.value * (1 - 0.65 * ss(0.2, 0.7, sunDir.y));
  matMush.color.setScalar(0.45 + 0.9 * nightF);
  NF.core && (NF.core.tod = t);
}

/* ---------- частинки: шейдери ---------- */
const PARTV = 'uniform float uPx;';
function ptsMat(vs, fs, blending, extraU) {
  return new T.ShaderMaterial({ uniforms: Object.assign({ uPx: pxU, uTime: windT }, extraU || {}), vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending: blending, fog: false, toneMapped: false });
}
function seedGeo(n, seed, extra) {
  const g = new T.BufferGeometry(), r = rngMake(seed), A = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) A[i] = r();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aSeed', new T.BufferAttribute(A, 4)); return g;
}
const flameMat = ptsMat(`uniform float uPx,uTime,uScale,uLit; attribute vec4 aSeed; varying float vAge; varying float vK;
  void main(){ float life=0.5+aSeed.x*0.55; float age=fract(uTime/life+aSeed.y); float ang=aSeed.z*6.2831+aSeed.x*9.0;
    float rad=aSeed.w*0.42*uScale*(1.0-age*0.75);
    vec3 p=vec3(cos(ang)*rad,0.08+age*(0.9+aSeed.x*0.9)*1.5*uScale,sin(ang)*rad);
    p.x+=sin(uTime*3.0+aSeed.y*30.0)*0.14*age*uScale; p.z+=cos(uTime*2.6+aSeed.z*30.0)*0.14*age*uScale;
    vAge=age; vK=uLit; vec4 mv=modelViewMatrix*vec4(p,1.0);
    float s=(0.55+0.5*aSeed.w)*uScale*(1.0-age*0.6)*uLit; gl_PointSize=min(s*uPx/-mv.z,220.0); gl_Position=projectionMatrix*mv; }`,
  `varying float vAge; varying float vK; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=1.0-smoothstep(0.0,1.0,d); a*=a;
    vec3 c=mix(vec3(1.0,0.9,0.45),vec3(1.0,0.42,0.06),smoothstep(0.0,0.4,vAge)); c=mix(c,vec3(0.5,0.08,0.02),smoothstep(0.4,1.0,vAge));
    gl_FragColor=vec4(c,a*pow(1.0-vAge,1.1)*0.85*vK); }`, T.AdditiveBlending, { uScale: { value: 1 }, uLit: { value: 1 } });
const sparkMat = ptsMat(`uniform float uPx,uTime,uScale,uLit; attribute vec4 aSeed; varying float vA;
  void main(){ float life=1.0+aSeed.x*1.8; float t=fract(uTime/life+aSeed.y)*life; float k=t/life;
    float ang=aSeed.z*6.2831; float v=0.4+aSeed.w*1.2; vec3 p=vec3(cos(ang)*v*t*0.6+sin(uTime*0.7+aSeed.x*9.0)*0.3*t, 0.4*uScale+(2.2+aSeed.x*2.6)*t*uScale-0.9*t*t, sin(ang)*v*t*0.6+0.5*t);
    vA=(1.0-k)*(0.5+0.5*sin(uTime*18.0+aSeed.y*60.0))*uLit; vec4 mv=modelViewMatrix*vec4(p,1.0); gl_PointSize=min(0.075*uPx/-mv.z,9.0)*(1.0-k*0.5); gl_Position=projectionMatrix*mv; }`,
  `varying float vA; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=1.0-smoothstep(0.2,1.0,d); gl_FragColor=vec4(1.0,0.62,0.2,a*vA); }`, T.AdditiveBlending, { uScale: { value: 1 }, uLit: { value: 1 } });
const smokeMat = ptsMat(`uniform float uPx,uTime,uScale,uLit; attribute vec4 aSeed; varying float vA;
  void main(){ float life=4.0+aSeed.x*3.0; float age=fract(uTime/life+aSeed.y); vec3 p=vec3(sin(aSeed.z*20.0+uTime*0.5)*0.3*age, 1.2*uScale+age*6.0*uScale, cos(aSeed.w*20.0+uTime*0.4)*0.3*age); p.x+=age*age*2.5;
    vA=sin(age*3.14159)*0.16*uLit; vec4 mv=modelViewMatrix*vec4(p,1.0); gl_PointSize=min((0.9+age*3.2)*uScale*uPx/-mv.z,300.0); gl_Position=projectionMatrix*mv; }`,
  `varying float vA; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=1.0-smoothstep(0.0,1.0,d); gl_FragColor=vec4(0.32,0.30,0.30,a*a*vA); }`, T.NormalBlending, { uScale: { value: 1 }, uLit: { value: 1 } });
const fireflyMat = ptsMat(`uniform float uPx,uTime,uNight; uniform vec3 uPlayer; attribute vec4 aSeed; varying float vA; varying vec3 vC;
  void main(){ float S=64.0; vec2 rel=mod(vec2(aSeed.x*S,aSeed.y*S)-uPlayer.xz+S*0.5,S)-S*0.5; float t=uTime*(0.25+aSeed.w*0.4);
    rel+=vec2(sin(t*1.3+aSeed.z*20.0),cos(t*1.1+aSeed.x*30.0))*1.6;
    vec3 p=vec3(uPlayer.x+rel.x,uPlayer.y+0.4+aSeed.z*2.8+sin(t*2.0+aSeed.y*9.0)*0.35,uPlayer.z+rel.y);
    float edge=1.0-smoothstep(0.55,1.0,length(rel)/(S*0.5)); float bl=pow(0.5+0.5*sin(uTime*(1.2+aSeed.w*2.0)+aSeed.z*40.0),2.0);
    vA=edge*mix(0.22,1.0,uNight)*mix(1.0,0.2+0.8*bl,uNight); vC=mix(vec3(0.95,0.95,0.85),vec3(0.7,1.0,0.3),uNight);
    vec4 mv=viewMatrix*vec4(p,1.0); gl_PointSize=min(mix(0.05,0.17,uNight)*uPx/-mv.z,40.0); gl_Position=projectionMatrix*mv; }`,
  `varying float vA; varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=1.0-smoothstep(0.0,1.0,d); a*=a; gl_FragColor=vec4(vC,a*vA); }`, T.AdditiveBlending, { uNight: nightU, uPlayer: { value: new T.Vector3() } });
const fireflies = new T.Points(seedGeo(Q.fly, 5), fireflyMat); fireflies.frustumCulled = false; scene.add(fireflies);

/* ---------- відблиски: ліхтарі, гриби, лампи ---------- */
const haloU = { uA: { value: 0 } };
const halo = (function () {
  const n = haloList.length / 7, P = new Float32Array(n * 3), S = new Float32Array(n), C = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const o = i * 7; P[i * 3] = haloList[o]; P[i * 3 + 1] = haloList[o + 1]; P[i * 3 + 2] = haloList[o + 2]; C[i * 3] = haloList[o + 3]; C[i * 3 + 1] = haloList[o + 4]; C[i * 3 + 2] = haloList[o + 5]; S[i] = haloList[o + 6]; }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('aSize', new T.BufferAttribute(S, 1)); g.setAttribute('aCol', new T.BufferAttribute(C, 3)); g.computeBoundingSphere();
  const m = ptsMat(`uniform float uPx; attribute float aSize; attribute vec3 aCol; varying vec3 vC; void main(){ vC=aCol; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=min(aSize*uPx/-mv.z,160.0); gl_Position=projectionMatrix*mv; }`,
    `uniform float uA; varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=1.0-smoothstep(0.0,1.0,d); a*=a; gl_FragColor=vec4(vC,a*uA); }`, T.AdditiveBlending, haloU);
  const p = new T.Points(g, m); p.frustumCulled = false; scene.add(p); return p;
})();

/* ---------- багаття ---------- */
const FIRE_SCALE = [0.62, 0.85, 1.1, 1.4, 1.75], FIRE_RAD = [10, 13, 17, 21, 26];
const fireGroup = new T.Group(); fireGroup.position.set(0, 0, 0); scene.add(fireGroup);
const fireLight = new T.PointLight(0xffa050, 6, 30, 2); fireLight.position.set(0, 1.3, 0); fireLight.castShadow = false; setLin(fireLight.color, hx('#ff9a48')); fireGroup.add(fireLight);
const fireProps = new T.Mesh(new T.BufferGeometry(), matProp); fireProps.castShadow = Q.shadow > 0; fireProps.receiveShadow = false; fireGroup.add(fireProps);
const coalMat = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }); const coalMesh = new T.Mesh(new T.BufferGeometry(), coalMat); fireGroup.add(coalMesh);
const flames = new T.Points(seedGeo(300, 11), flameMat), sparks = new T.Points(seedGeo(90, 12), sparkMat), smoke = new T.Points(seedGeo(16, 13), smokeMat);
[flames, sparks, smoke].forEach(p => { p.frustumCulled = false; fireGroup.add(p); }); smoke.renderOrder = 2; flames.renderOrder = 3; sparks.renderOrder = 4;
const groundGlow = new T.Mesh(new T.CircleGeometry(1, 24), new T.MeshBasicMaterial({ map: glowTex, color: 0xff9040, transparent: true, opacity: 0.5, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false })); groundGlow.rotation.x = -Math.PI / 2; groundGlow.position.y = 0.06; groundGlow.renderOrder = 1; fireGroup.add(groundGlow);
const fire = { level: 1, radius: 10, pos: campPos, light: fireLight, group: fireGroup, lit: 1, litT: 1, scale: 0.62 };
function dirMat(x, y, z, dx, dy, dz) { const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx, dy, dz).normalize()); return new T.Matrix4().compose(new T.Vector3(x, y, z), q, new T.Vector3(1, 1, 1)); }
fire.setLevel = function (lv) {
  lv = clamp(Math.round(lv) || 1, 1, 5); const first = fire.level !== lv || !fire.built; fire.level = lv; fire.radius = FIRE_RAD[lv - 1]; fire.scale = FIRE_SCALE[lv - 1];
  if (!first) return; fire.built = true;
  const L = [], C = [], nl = [3, 4, 5, 7, 9][lv - 1], ns = [8, 10, 12, 15, 18][lv - 1], sr = 1.0 + 0.1 * lv, sc = fire.scale;
  for (let i = 0; i < ns; i++) { const a = i / ns * 6.283 + 0.2, s = 0.26 + 0.04 * (i % 3) + lv * 0.02; L.push(part(new T.DodecahedronGeometry(s, 0), i % 2 ? '#807f78' : '#6d6c66', mat(Math.cos(a) * sr, s * 0.45, Math.sin(a) * sr, 0.3 * i, i, 0.1, 1.15, 0.7, 1), { jit: 0.04, moss: null, grad: [0.55, 1.2] })); }
  L.push(part(new T.CylinderGeometry(sr * 0.92, sr * 0.92, 0.05, 14), '#15110e', mat(0, 0.03, 0), { fv: 0.2 }));
  for (let i = 0; i < nl; i++) {
    const a = i / nl * 6.283, len = 1.1 + 0.12 * lv, lean = 0.55; const dx = -Math.cos(a) * lean, dz = -Math.sin(a) * lean;
    const m = dirMat(Math.cos(a) * 0.5 * sc ** 0.5, 0.5 + 0.05 * lv, Math.sin(a) * 0.5 * sc ** 0.5, dx, 1, dz); L.push(part(new T.CylinderGeometry(0.07 + 0.01 * lv, 0.1 + 0.01 * lv, len, 6), i % 2 ? '#3a2a20' : '#2c211a', m, { fv: 0.15, jit: 0.01, grad: [0.4, 1.0] }));
    const m2 = dirMat(Math.cos(a + 0.3) * 0.35, 0.12, Math.sin(a + 0.3) * 0.35, Math.sin(a), 0.1, -Math.cos(a)); L.push(part(new T.CylinderGeometry(0.09, 0.09, 1.3 + 0.1 * lv, 6), '#2a1f18', m2, { fv: 0.12, grad: [0.4, 1.0] }));
    C.push(part(new T.IcosahedronGeometry(0.12 + 0.02 * lv, 0), '#ff6a1a', mat(Math.cos(a) * 0.3, 0.1, Math.sin(a) * 0.3, i, i, 0, 1, 0.6, 1), { fv: 0.3, grad: [0.6, 1.4] }));
  }
  fireProps.geometry.dispose(); fireProps.geometry = merge(L); coalMesh.geometry.dispose(); coalMesh.geometry = merge(C);
  flames.geometry.setDrawRange(0, 60 + lv * 48); sparks.geometry.setDrawRange(0, 20 + lv * 14); smoke.geometry.setDrawRange(0, 6 + lv * 2);
  [flameMat, sparkMat, smokeMat].forEach(m => m.uniforms.uScale.value = sc); groundGlow.scale.setScalar(fire.radius * 0.62); fireLight.distance = fire.radius * 1.9;
  fire.baseI = 5.5 + lv * 1.6; fireLight.position.y = 1.0 + 0.35 * lv;
};
fire.setLit = function (b) { fire.litT = b ? 1 : 0; };
let fireT = 0;
fire.update = function (dt) {
  fire.lit += (fire.litT - fire.lit) * (1 - Math.exp(-3 * dt)); fireT += dt;
  const L = fire.lit, f = 1 + 0.13 * Math.sin(fireT * 13) + 0.09 * Math.sin(fireT * 23.7 + 1.3) + 0.06 * Math.sin(fireT * 41 + 0.5) + (Math.random() - 0.5) * 0.06;
  const ember = fire.litT ? 0 : 0.07;
  fireLight.intensity = fire.baseI * (L + ember) * f; fireLight.position.x = Math.sin(fireT * 7.3) * 0.12; fireLight.position.z = Math.cos(fireT * 6.1) * 0.12;
  flameMat.uniforms.uLit.value = L; sparkMat.uniforms.uLit.value = L; smokeMat.uniforms.uLit.value = L * 0.8 + ember * 2;
  groundGlow.material.opacity = (0.3 + 0.35 * nightF) * (L + ember * 2) * (0.92 + 0.08 * f); coalMat.color.setScalar(0.35 + 0.65 * L * (0.85 + 0.15 * f));
};
fire.setLevel(1);

/* ---------- динамічні вузли: тряска, падіння ---------- */
const shakers = [], fallers = [], _it = { x: 0, y: 0, z: 0, yaw: 0, sc: 1, sy: 1, tx: 0, tz: 0 };
function nodeMatrix(n, tx, tz, out) { _it.x = n.pos.x; _it.y = n.pos.y; _it.z = n.pos.z; _it.yaw = n.yaw; _it.sc = n.sc; _it.sy = n.sy; _it.tx = tx; _it.tz = tz; return itemMatrix(_it, out); }
function setInst(n, m) { if (!n.inst) return; n.inst.mesh.setMatrixAt(n.inst.idx, m); n.inst.mesh.instanceMatrix.needsUpdate = true; }
function damageNode(n, dmg, from) {
  if (!n || !n.alive) return false; n.hp -= dmg || 1;
  if (n.hp <= 0) {
    n.alive = false; n.shake = 0; setInst(n, ZERO);
    if (n.type === 'tree' && n.inst) {
      const m = new T.InstancedMesh(n.def.geo, n.def.mat, 1); m.setMatrixAt(0, nodeMatrix(n, 0, 0, _m)); if (n.col) m.setColorAt(0, n.col); m.frustumCulled = false; m.castShadow = Q.shadow > 0; scene.add(m);
      let dx = n.pos.x - (from ? from.x : player.pos.x), dz = n.pos.z - (from ? from.z : player.pos.z); const l = Math.sqrt(dx * dx + dz * dz) || 1; dx /= l; dz /= l;
      fallers.push({ n, m, t: 0, dx, dz, dur: 1.3 + n.sc * 0.3 });
    }
    return true;
  }
  if (n.inst && shakers.indexOf(n) < 0) shakers.push(n); n.shake = 0.38; return false;
}
function reviveNode(n) { if (!n) return; n.alive = true; n.hp = n.maxHp; n.shake = 0; if (n.inst) setInst(n, nodeMatrix(n, 0, 0, _m)); }
const _qa = new T.Quaternion(), _qb = new T.Quaternion(), _ax = new T.Vector3(), _up = new T.Vector3(0, 1, 0);
function worldUpdate(dt) {
  for (let i = shakers.length - 1; i >= 0; i--) { const n = shakers[i]; n.shake -= dt; if (n.shake <= 0 || !n.alive) { shakers.splice(i, 1); if (n.alive) setInst(n, nodeMatrix(n, 0, 0, _m)); continue; } const a = n.shake * 0.18 / Math.max(0.7, n.sc * 0.6), p = n.shake * 55; setInst(n, nodeMatrix(n, Math.sin(p) * a * 0.5, Math.cos(p * 0.9) * a, _m)); }
  for (let i = fallers.length - 1; i >= 0; i--) {
    const f = fallers[i]; f.t += dt; const n = f.n; let a;
    if (f.t < f.dur) { const k = f.t / f.dur; a = k * k * 1.5; } else { const k = f.t - f.dur; a = 1.5 + Math.exp(-k * 6) * Math.sin(k * 26) * 0.04; }
    a = Math.min(a, 1.53); _ax.set(f.dz, 0, -f.dx); _qa.setFromAxisAngle(_ax, a); _qb.setFromAxisAngle(_up, n.yaw); _qa.multiply(_qb);
    _v.set(n.pos.x, n.pos.y, n.pos.z); _s.set(n.sc, n.sy, n.sc); if (f.t > f.dur + 7) { const k = clamp(1 - (f.t - f.dur - 7) / 1.5, 0, 1); _s.multiplyScalar(k); if (k <= 0) { scene.remove(f.m); f.m.dispose(); fallers.splice(i, 1); continue; } }
    f.m.setMatrixAt(0, _m.compose(_v, _qa, _s)); f.m.instanceMatrix.needsUpdate = true;
  }
}

/* ---------- дрібна рослинність: плитки трави та папороті ---------- */
const TILE = 40, tiles = new Map(), tilePool = [], capG = Math.ceil(Q.grassD * TILE * TILE), capF = Math.ceil(Q.fernD * TILE * TILE), gtmp = [0, 0, 0];
function newTileMesh(base, mt, cap) { const m = new T.InstancedMesh(sharedGeo(base, 0, 0, 0, 40), mt, cap); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.setColorAt(0, new T.Color(1, 1, 1)); m.matrixAutoUpdate = false; m.receiveShadow = false; m.castShadow = false; scene.add(m); return m; }
function fillTile(t, tx, tz) {
  const r = rngMake(hash2(tx, tz, 77) * 4294967295 | 0), x0 = tx * TILE, z0 = tz * TILE;
  const fill = (mesh, cap, isFern) => {
    let n = 0;
    for (let k = 0; k < cap; k++) {
      const x = x0 + r() * TILE, z = z0 + r() * TILE, d = Math.sqrt(x * x + z * z), dens = 0.35 + 0.65 * ss(0.3, 0.62, fbm(x * 0.05 + 4, z * 0.05, 71, 2));
      if (r() > ss(10, 19, d) * dens * (isFern ? (0.4 + 0.6 * ss(.4, .6, fbm(x * 0.03, z * 0.03 + 8, 83, 2))) : 1)) continue;
      let skip = false; for (let q = 0; q < zones.length; q++) { const zn = zones[q], dx = x - zn.x, dz = z - zn.z; if (dx * dx + dz * dz < zn.r * zn.r * 0.5 && (zn.r > 6.4 || !isFern) && r() < 0.9) { skip = true; break; } } if (skip) continue;
      const y = heightAt(x, z); _it.x = x; _it.y = y - 0.03; _it.z = z; _it.yaw = r() * 6.28; _it.sc = (isFern ? 0.8 : 0.7) + r() * (isFern ? 0.7 : 1.0); _it.sy = _it.sc * (isFern ? 1 : 0.85 + r() * 0.5); _it.tx = (r() - .5) * 0.2; _it.tz = (r() - .5) * 0.2;
      mesh.setMatrixAt(n, itemMatrix(_it, _m)); groundColor(x, z, 0, gtmp); const v = 0.85 + r() * 0.5;
      _cc.setRGB(clamp((0.55 + gtmp[0] * 5.5) * v, 0, 2), clamp((0.6 + gtmp[1] * 3.2) * v, 0, 2), clamp((0.45 + gtmp[2] * 5) * v, 0, 2)); mesh.setColorAt(n, _cc); n++;
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; mesh.visible = n > 0;
    const bs = mesh.geometry.boundingSphere; bs.center.set(x0 + TILE / 2, heightAt(x0 + TILE / 2, z0 + TILE / 2) + 2, z0 + TILE / 2); bs.radius = TILE * 0.72 + 9;
  };
  fill(t.g, capG, false); fill(t.f, capF, true);
}
function updateTiles(px, pz, maxNew) {
  const rg = Q.range, cx0 = Math.floor((px - rg) / TILE), cx1 = Math.floor((px + rg) / TILE), cz0 = Math.floor((pz - rg) / TILE), cz1 = Math.floor((pz + rg) / TILE);
  tiles.forEach((t, k) => { const dx = (t.tx + 0.5) * TILE - px, dz = (t.tz + 0.5) * TILE - pz; if (dx * dx + dz * dz > (rg + TILE) * (rg + TILE)) { t.g.visible = t.f.visible = false; tilePool.push(t); tiles.delete(k); } });
  let made = 0;
  for (let tz = cz0; tz <= cz1; tz++) for (let tx = cx0; tx <= cx1; tx++) {
    const k = tx + ',' + tz; if (tiles.has(k)) continue; const dx = (tx + 0.5) * TILE - px, dz = (tz + 0.5) * TILE - pz; if (dx * dx + dz * dz > (rg + TILE * 0.5) * (rg + TILE * 0.5)) continue;
    if (made >= maxNew) return; const t = tilePool.pop() || { g: newTileMesh(grassGeo, matGrass, capG), f: newTileMesh(fernGeo, matFern, capF) }; t.tx = tx; t.tz = tz; fillTile(t, tx, tz); tiles.set(k, t); made++;
  }
}

/* ---------- гравець ---------- */
const WALK = 4.3, RUN = 7.6, GRAV = 24, JUMP = 8.3;
const player = {
  pos: new T.Vector3(3.2, 0, 5.0), vel: new T.Vector3(), yaw: Math.PI, speed: 0, sprinting: false, onGround: true, torchLit: false, facing: new T.Vector3(0, 0, -1),
  mesh: null, action: 'idle', actionT: 0, actionDur: 0, moving: false, radius: 0.4
};
player.pos.y = heightAt(player.pos.x, player.pos.z);
player.yaw = Math.atan2(-player.pos.x, -player.pos.z);
if (typeof NF.makeCharacter === 'function') player.mesh = NF.makeCharacter({}); else { player.mesh = new T.Group(); const bm = new T.Mesh(new T.CapsuleGeometry(0.35, 1.1, 4, 8), new T.MeshStandardMaterial({ color: 0xc08040 })); bm.position.y = 0.9; player.mesh.add(bm); }
player.mesh.traverse(o => { if (o.isMesh) { o.castShadow = Q.shadow > 0; } }); scene.add(player.mesh);
const animS = { speed: 0, sprint: false, action: 'idle', actionT: 0 };
player.playAction = function (name, dur) { player.action = name; player.actionDur = dur || 0.5; player.actionT = 0; };
let heldName = null, stepAcc = 0;
const cam = { yaw: Math.atan2(player.pos.x, player.pos.z) + 0.0, pitch: 0.32, dist: 5.4, cur: 5.4, shake: 0 };
cam.yaw = player.yaw + Math.PI; // дивимось у бік табору/вперед
const camT = new T.Vector3(), camTg = new T.Vector3(), _cd = new T.Vector3(), _cp = new T.Vector3();
let camInit = false, fovCur = 64, settingsT = 0, SET = { sens: 1, fov: 64 };
function readSettings() {
  try { const s = NF.settings || JSON.parse(localStorage.getItem('nf_set') || '{}'); const sv = s.sens !== undefined ? s.sens : (s.sensitivity !== undefined ? s.sensitivity : 1), fv = s.fov !== undefined ? s.fov : 64; SET.sens = clamp(+sv || 1, 0.1, 5); SET.fov = clamp(+fv || 64, 50, 100); } catch (e) { }
}
readSettings();
const isDead = () => { const s = NF.state; return !!(s && (s.over || (typeof s.hp === 'number' && s.hp <= 0))); };
let corePaused = false, started = false, lockOk = true;

function playerUpdate(dt) {
  const st = NF.state, dead = isDead(), P = player, mv = input.move;
  let mx = mv.x, my = mv.y; const ml = Math.sqrt(mx * mx + my * my); if (ml > 1) { mx /= ml; my /= ml; }
  if (dead) { mx = my = 0; }
  const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
  let wx = (-sy) * my + cy * mx, wz = (-cy) * my - sy * mx; // вперед = (-sin,-cos), праворуч = (cos,-sin)
  const moving = Math.min(ml, 1) > 0.05; P.moving = moving;
  const stam = st && typeof st.stamina === 'number' ? st.stamina : 100;
  P.sprinting = !!(input.sprint && moving && stam > 1 && !dead);
  const sp = (P.sprinting ? RUN : WALK) * Math.min(1, ml);
  const ta = 1 - Math.exp(-(P.onGround ? 14 : 3.5) * dt);
  P.vel.x += (wx * sp - P.vel.x) * ta; P.vel.z += (wz * sp - P.vel.z) * ta;
  if (input.pressed.jump && P.onGround && !dead) { P.vel.y = JUMP; P.onGround = false; input.pressed.jump = false; }
  P.pos.x += P.vel.x * dt; P.pos.z += P.vel.z * dt;
  collide(P.pos, P.radius); collide(P.pos, P.radius);
  P.vel.y -= GRAV * dt; P.pos.y += P.vel.y * dt;
  const gh = heightAt(P.pos.x, P.pos.z);
  if (P.pos.y <= gh) { P.pos.y = gh; P.vel.y = 0; P.onGround = true; } else if (P.onGround && P.vel.y <= 0 && P.pos.y - gh < 0.45) { P.pos.y = gh; P.vel.y = 0; } else P.onGround = false;
  P.speed = Math.sqrt(P.vel.x * P.vel.x + P.vel.z * P.vel.z);
  // повернення
  const atk = input.held.attack || P.action === 'attack' || P.action === 'chop';
  let ty = P.yaw; if (atk) ty = cam.yaw + Math.PI; else if (P.speed > 0.5) ty = Math.atan2(P.vel.x, P.vel.z);
  let df = ty - P.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); P.yaw += df * (1 - Math.exp(-(atk ? 20 : 12) * dt));
  P.facing.set(Math.sin(P.yaw), 0, Math.cos(P.yaw));
  P.mesh.position.copy(P.pos); P.mesh.rotation.y = P.yaw;
  P.torchLit = !!(st && st.held === 'torch');
  // кроки
  if (P.onGround && P.speed > 1) { stepAcc += P.speed * dt; const L = P.sprinting ? 3.3 : 2.2; if (stepAcc > L) { stepAcc = 0; NF.emit('sfx', { name: 'step', pos: P.pos, vol: P.sprinting ? 1 : 0.7 }); } } else if (P.speed <= 1) stepAcc = 1.4;
  // дія
  if (dead) { if (P.action !== 'dead') P.playAction('dead', 1); }
  else if (P.action !== 'idle') { P.actionT += dt / Math.max(0.05, P.actionDur); if (P.actionT >= 1) { if (P.action === 'dead' || P.action === 'sit') P.actionT = 1; else { P.action = 'idle'; P.actionT = 0; } } }
  // предмет у руці
  const hn = st && st.held && st.held !== 'fists' ? st.held : null; if (hn !== heldName) { heldName = hn; if (typeof NF.attachHeld === 'function') NF.attachHeld(P.mesh, hn); }
}
player.update = playerUpdate;
NF.on('hit:player', () => { cam.shake = Math.min(0.5, cam.shake + 0.3); if (player.action !== 'dead') player.playAction('hurt', 0.45); });
NF.on('sfx', e => {
  if (!e) return; const n = e.name;
  if (n === 'swing') { const s = NF.state; const h = s && s.held; const nn = (h === 'axe' || h === 'pickaxe') ? nearestNode(player.pos, 3.2, null) : null; player.playAction(nn ? 'chop' : 'attack', 0.42); }
  else if (n === 'chop' || n === 'mine') { if (player.action !== 'chop') player.playAction('chop', 0.4); }
  else if (n === 'win') player.playAction('cheer', 4);
});
NF.on('win', () => player.playAction('cheer', 4));

/* ---------- камера ---------- */
function camPointBlocked(x, y, z) {
  const gh = heightAt(x, z); if (y < gh + 0.35) return true;
  const cell = cgrid[gi(x, z)]; if (cell) for (let i = 0; i < cell.length; i++) {
    const c = cell[i]; if (c.owner && !c.owner.alive) continue; if (c.r < 0.2) continue;
    const dx = x - c.x, dz = z - c.z, rr = c.r + 0.25; if (dx * dx + dz * dz < rr * rr) { const o = c.owner; const top = o && (o.type === 'rock' || o.type === 'ore') ? c.r * 1.3 : (o && o.type === 'log' ? 0.8 : 4); if (y < heightAt(c.x, c.z) + top) return true; }
  }
  return false;
}
function cameraUpdate(dt) {
  const P = player;
  if (!camInit) { camT.copy(P.pos); camInit = true; cam.cur = cam.dist; }
  const kx = 1 - Math.exp(-16 * dt), ky = 1 - Math.exp(-10 * dt);
  camT.x += (P.pos.x - camT.x) * kx; camT.z += (P.pos.z - camT.z) * kx; camT.y += (P.pos.y - camT.y) * ky;
  const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  _cd.set(sy * cp, sp, cy * cp);
  camTg.set(camT.x + cy * 0.6, camT.y + 1.55, camT.z - sy * 0.6);
  let md = cam.dist; const steps = 9;
  for (let s = 1; s <= steps; s++) { const d = s / steps * cam.dist; if (camPointBlocked(camTg.x + _cd.x * d, camTg.y + _cd.y * d, camTg.z + _cd.z * d)) { md = Math.max(1.4, (s - 1) / steps * cam.dist - 0.1); break; } }
  cam.cur += (md - cam.cur) * (1 - Math.exp(-(md < cam.cur ? 30 : 3) * dt));
  _cp.copy(camTg).addScaledVector(_cd, cam.cur);
  const gh = heightAt(_cp.x, _cp.z) + 0.45; if (_cp.y < gh) _cp.y = gh;
  if (cam.shake > 0.001) { cam.shake *= Math.exp(-7 * dt); _cp.x += (Math.random() - .5) * cam.shake * 0.25; _cp.y += (Math.random() - .5) * cam.shake * 0.25; }
  camera.position.copy(_cp); camera.lookAt(camTg);
  const tf = SET.fov + (P.sprinting && P.speed > 3 ? 9 : 0); fovCur += (tf - fovCur) * (1 - Math.exp(-6 * dt));
  if (Math.abs(camera.fov - fovCur) > 0.01) { camera.fov = fovCur; camera.updateProjectionMatrix(); }
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); window.addEventListener('orientationchange', () => setTimeout(resize, 200));

/* ---------- введення ---------- */
const keys = {};
const KM = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
function syncMove() {
  const x = (keys.r ? 1 : 0) - (keys.l ? 1 : 0), y = (keys.f ? 1 : 0) - (keys.b ? 1 : 0);
  input.move.x = x; input.move.y = y;
}
const isTyping = e => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
window.addEventListener('keydown', e => {
  if (isTyping(e)) return; const c = e.code;
  if (KM[c]) { if (!keys[KM[c]]) { keys[KM[c]] = true; syncMove(); } e.preventDefault(); return; }
  if (c === 'ShiftLeft' || c === 'ShiftRight') { input.sprint = true; return; }
  if (e.repeat) { if (c === 'Space') e.preventDefault(); if (c === 'KeyF') input.held.attack = true; return; }
  const p = input.pressed;
  if (c === 'Space') { p.jump = true; e.preventDefault(); } else if (c === 'KeyE') p.interact = true; else if (c === 'KeyF') { p.attack = true; input.held.attack = true; }
  else if (c === 'KeyI') p.inventory = true; else if (c === 'KeyC') p.craft = true; else if (c === 'Escape') p.pause = true;
  else if (c.length === 6 && c.slice(0, 5) === 'Digit' && c[5] >= '1' && c[5] <= '5') p['slot' + c[5]] = true;
});
window.addEventListener('keyup', e => {
  const c = e.code;
  if (KM[c]) { keys[KM[c]] = false; syncMove(); return; }
  if (c === 'ShiftLeft' || c === 'ShiftRight') input.sprint = false; else if (c === 'KeyF') input.held.attack = false;
});
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; syncMove(); input.sprint = false; input.held.attack = false; });
const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
const locked = () => document.pointerLockElement === canvas;
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('mousedown', e => {
  if (corePaused || (NF.state && NF.state.paused)) return;
  if (e.button === 0) {
    if (!locked() && lockOk && !isTouch) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { lockOk = false; }); } catch (er) { lockOk = false; } return; }
    input.pressed.attack = true; input.held.attack = true;
  } else if (e.button === 2) dragLook = true;
});
window.addEventListener('mouseup', e => { if (e.button === 0) input.held.attack = false; if (e.button === 2) dragLook = false; });
document.addEventListener('pointerlockerror', () => { lockOk = false; });
document.addEventListener('pointerlockchange', () => { if (!locked() && started && !corePaused && !(NF.state && NF.state.paused) && !isTouch) input.pressed.pause = true; });
let dragLook = false;
window.addEventListener('mousemove', e => {
  if (locked()) { input.lookDX += e.movementX || 0; input.lookDY += e.movementY || 0; } else if (dragLook) { input.lookDX += e.movementX || 0; input.lookDY += e.movementY || 0; }
});
const touchLook = {};
canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && e.clientX > window.innerWidth * 0.35) { touchLook[e.pointerId] = [e.clientX, e.clientY]; try { canvas.setPointerCapture(e.pointerId); } catch (er) { } } });
canvas.addEventListener('pointermove', e => { const t = touchLook[e.pointerId]; if (t) { input.lookDX += (e.clientX - t[0]) * 1.2; input.lookDY += (e.clientY - t[1]) * 1.2; t[0] = e.clientX; t[1] = e.clientY; } });
const endTouch = e => { delete touchLook[e.pointerId]; };
canvas.addEventListener('pointerup', endTouch); canvas.addEventListener('pointercancel', endTouch);

/* ---------- інтерактивні об'єкти та діти ---------- */
const interactables = [];
function addInteractable(o) { interactables.push(o); return o; }
function removeInteractable(o) { const i = interactables.indexOf(o); if (i >= 0) interactables.splice(i, 1); }
let promptText = null;
function interactUpdate() {
  let best = null, bd = 1e9; const px = player.pos.x, pz = player.pos.z, py = player.pos.y;
  for (let i = 0; i < interactables.length; i++) {
    const o = interactables[i]; if (o.enabled && !o.enabled()) continue; const dx = o.pos.x - px, dz = o.pos.z - pz, r = o.radius || 2.5, d2 = dx * dx + dz * dz;
    if (d2 < r * r && Math.abs(o.pos.y - py) < 4 && d2 < bd) { bd = d2; best = o; }
  }
  const txt = best ? '[E] ' + best.label : null;
  if (txt !== promptText) { promptText = txt; if (NF.ui && typeof NF.ui.setPrompt === 'function') NF.ui.setPrompt(txt); }
  if (best && input.pressed.interact && !isDead()) { input.pressed.interact = false; try { best.action && best.action(); } catch (e) { console.error(e); } }
}
const kids = [];
kidSpots.forEach((s, i) => {
  const kid = typeof NF.makeKid === 'function' ? NF.makeKid(i) : (function () { const g = new T.Group(); const m = new T.Mesh(new T.CapsuleGeometry(0.25, 0.5, 3, 6), new T.MeshStandardMaterial({ color: 0x80a0c0 })); m.position.y = 0.55; g.add(m); return g; })();
  kid.position.copy(s.kidWorld); kid.rotation.y = s.yaw + (i % 2 ? 0.5 : -0.5); kid.traverse(o => { if (o.isMesh) o.castShadow = Q.shadow > 0; }); scene.add(kid); s.kid = kid; s.state = 'sit'; s.st = 0;
  s.homePos = new T.Vector3(); const a = 0.7 + i * 1.25; s.homePos.set(Math.cos(a) * 5.6, 0, Math.sin(a) * 5.6 - 0.5); s.homePos.y = heightAt(s.homePos.x, s.homePos.z);
  kids.push({ s, anim: { speed: 0, sprint: false, action: 'sit', actionT: 0 } });
  if (typeof NF.animateCharacter === 'function') NF.animateCharacter(kid, 0.6, kids[i].anim);
  addInteractable({ pos: s.kidWorld, radius: 3.0, label: 'Врятувати дитину', enabled: () => !s.rescued && !(NF.state && NF.state.kids && NF.state.kids[i] && NF.state.kids[i].rescued), action: () => { if (NF.game && typeof NF.game.rescueKid === 'function') NF.game.rescueKid(i); } });
});
camps.forEach((c, i) => addInteractable({ pos: c.pos, radius: 4.5, label: 'Обшукати табір', enabled: () => !c.looted && NF.game && typeof NF.game.lootCamp === 'function', action: () => { NF.game.lootCamp(i, c); } }));
function rescueKidVis(i, instant) {
  const s = kidSpots[i]; if (!s || s.rescued) return; s.rescued = true;
  if (instant) { s.state = 'home'; s.kid.position.copy(s.homePos); s.kid.rotation.y = Math.atan2(-s.homePos.x, -s.homePos.z); } else { s.state = 'cheer'; s.st = 0; }
}
function kidReset(i) { const s = kidSpots[i]; s.rescued = false; s.state = 'sit'; s.kid.position.copy(s.kidWorld); s.kid.rotation.y = s.yaw + (i % 2 ? 0.5 : -0.5); }
NF.on('kid:rescued', i => rescueKidVis(i, false));
function kidsUpdate(dt) {
  const st = NF.state;
  for (let i = 0; i < kids.length; i++) {
    const s = kids[i].s, a = kids[i].anim, want = !!(st && st.kids && st.kids[i] && st.kids[i].rescued);
    if (want && !s.rescued) rescueKidVis(i, true); else if (!want && s.rescued && st && st.kids) kidReset(i);
    const k = s.kid, dx = k.position.x - player.pos.x, dz = k.position.z - player.pos.z, near = dx * dx + dz * dz < 75 * 75;
    if (s.state === 'cheer') { s.st += dt; a.action = 'cheer'; a.actionT = (s.st % 1.6) / 1.6; a.speed = 0; if (s.st > 1.8) { s.state = 'walk'; } }
    else if (s.state === 'walk') {
      const tx = s.homePos.x - k.position.x, tz = s.homePos.z - k.position.z, d = Math.sqrt(tx * tx + tz * tz);
      if (d < 0.3) { s.state = 'home'; a.action = 'idle'; a.speed = 0; } else { const sp = 3.6 * dt; k.position.x += tx / d * Math.min(sp, d); k.position.z += tz / d * Math.min(sp, d); k.position.y = heightAt(k.position.x, k.position.z); const ty = Math.atan2(tx, tz); let df = ty - k.rotation.y; df = Math.atan2(Math.sin(df), Math.cos(df)); k.rotation.y += df * (1 - Math.exp(-10 * dt)); a.action = 'idle'; a.speed = 0.6; a.sprint = false; }
    } else if (s.state === 'home') { a.action = 'idle'; a.speed = 0; const ty = Math.atan2(-k.position.x, -k.position.z); let df = ty - k.rotation.y; df = Math.atan2(Math.sin(df), Math.cos(df)); k.rotation.y += df * (1 - Math.exp(-4 * dt)); }
    else { a.action = 'sit'; a.actionT = (a.actionT + dt * 0.5) % 1; a.speed = 0; if (!near) continue; }
    if ((near || s.state !== 'sit') && typeof NF.animateCharacter === 'function') NF.animateCharacter(k, dt, a);
  }
}

/* ---------- публічне API ---------- */
const world = NF.world = {
  size: WS, heightAt, campPos, nodes, damageNode, reviveNode, nearestNode, collide, camps, kidSpots, colliders: cgrid,
  addObject: m => { scene.add(m); return m; }, removeObject: m => { scene.remove(m); return m; }, groundColor, rescueKidVisual: rescueKidVis, kidReset
};
const core = NF.core = {
  scene, camera, renderer, player, interactables, addInteractable, removeInteractable, fire, cam, input, tod,
  setTimeOfDay, setPaused(b) { corePaused = !!b; if (NF.state) NF.state.paused = !!b; if (b && locked()) { try { document.exitPointerLock(); } catch (e) { } } },
  start() { if (started) return; started = true; last = performance.now(); updateTiles(player.pos.x, player.pos.z, 999); requestAnimationFrame(loop); },
  render() { renderer.render(scene, camera); },
  setQuality(q) { if (!QL[q]) return; cfg.quality = q; const Q2 = QL[q]; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q2.pr)); resize(); }
};
NF.on('pause', b => { if (b && locked()) { try { document.exitPointerLock(); } catch (e) { } } });

/* ---------- цикл ---------- */
let last = 0, lastTod = -1, snapX = 0, snapZ = 0, fireStateLevel = 0;
const stepShadow = () => {
  if (Q.shadow <= 0) return;
  const e = sun.shadow.camera.right, tex = 2 * e / Q.shadow; snapX = Math.round(player.pos.x / tex) * tex; snapZ = Math.round(player.pos.z / tex) * tex;
  sun.target.position.set(snapX, player.pos.y, snapZ); sun.position.set(snapX + lightDir.x * 110, player.pos.y + lightDir.y * 110, snapZ + lightDir.z * 110); sun.target.updateMatrixWorld();
  sun.castShadow = sun.intensity > 0.05;
};
function frame(dt) {
  const st = NF.state;
  // налаштування
  settingsT -= dt; if (settingsT <= 0) { settingsT = 2; readSettings(); }
  // огляд
  const sens = 0.0024 * SET.sens; cam.yaw -= input.lookDX * sens; cam.pitch = clamp(cam.pitch + input.lookDY * sens, -0.2, 1.3); input.lookDX = 0; input.lookDY = 0;
  if (st && typeof st.tod === 'number' && Math.abs(st.tod - lastTod) > 0.0004) { lastTod = st.tod; setTimeOfDay(st.tod); }
  interactUpdate();
  playerUpdate(dt);
  if (NF.game && typeof NF.game.update === 'function') NF.game.update(dt);
  if (NF.monsters && typeof NF.monsters.update === 'function') NF.monsters.update(dt);
  // анімація гравця
  animS.speed = clamp(player.speed / RUN, 0, 1); animS.sprint = player.sprinting; animS.action = player.action; animS.actionT = player.actionT;
  if (typeof NF.animateCharacter === 'function') NF.animateCharacter(player.mesh, dt, animS);
  kidsUpdate(dt); envUpdate(dt);
  if (NF.ui && typeof NF.ui.update === 'function') NF.ui.update(dt);
  if (NF.audio && typeof NF.audio.update === 'function') NF.audio.update(dt);
  cameraUpdate(dt); skyFollow(dt); stepShadow();
}
function envUpdate(dt) {
  windT.value += dt; skyU.uTime.value = windT.value;
  const f = NF.state && NF.state.fire;
  if (f) { if (f.level && f.level !== fire.level) fire.setLevel(f.level); fire.setLit(f.burning !== false); }
  fire.update(dt); worldUpdate(dt);
  fireflyMat.uniforms.uPlayer.value.copy(player.pos);
  haloU.uA.value = 0.15 + 0.85 * nightF; haloU.uA.value *= 0.9 + 0.1 * Math.sin(windT.value * 7);
  tileT -= dt; if (tileT <= 0) { tileT = 0.2; updateTiles(player.pos.x, player.pos.z, 2); }
}
let tileT = 0;
function skyFollow() {
  const cp = camera.position; skyMesh.position.copy(cp); stars.position.copy(cp);
  moonMesh.position.copy(cp).addScaledVector(moonDir, 430); moonMesh.lookAt(cp); moonGlow.position.copy(moonMesh.position); moonGlow.lookAt(cp);
  sunGlow.position.copy(cp).addScaledVector(sunDir, 450); sunGlow.lookAt(cp);
  const h = renderer.domElement.height; pxU.value = h / (2 * Math.tan(camera.fov * Math.PI / 360));
}
function loop(now) {
  requestAnimationFrame(loop);
  let dt = (now - last) / 1000; last = now; if (!(dt > 0)) dt = 0.016; dt = Math.min(dt, 0.05);
  const paused = corePaused || (NF.state && NF.state.paused);
  if (!paused) frame(dt); else { skyFollow(); }
  renderer.render(scene, camera);
  const p = input.pressed; for (let i = 0; i < PK.length; i++) p[PK[i]] = false;
  // pause: Esc має дійти до UI навіть на паузі, тому обробляється самим UI
}
NF.world.update = envUpdate;
setTimeOfDay(0.3);
// початковий кадр: плитки трави
updateTiles(player.pos.x, player.pos.z, 999);
})();
