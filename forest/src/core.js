/* core.js — рушій і світ «99 ночей у лісі». Three.js r150 (глобальний THREE). Пише у window.NF: input, world, core. */
(function () {
'use strict';
const NF = window.NF = window.NF || {};
const T = THREE;
const cfg = NF.cfg = NF.cfg || { worldSize: 400, dayLen: 150, nightLen: 120, maxNights: 99, quality: 'medium' };
const WS = cfg.worldSize || 400, HALF = WS / 2;
const QL = {
  low:    { pr: 1,   shadow: 0,    trees: 950,  bushes: 260, rocks: 90,  grassD: 0.10, fernD: 0.014, range: 50, fly: 60,  seg: 110, aa: false, stars: 500,  mush: 40 },
  medium: { pr: 1.5, shadow: 1536, trees: 1900, bushes: 480, rocks: 150, grassD: 0.22, fernD: 0.030, range: 66, fly: 120, seg: 170, aa: true,  stars: 1000, mush: 70 },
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
const C_MOSS = rgbL(hx('#3d5a2a')), C_MOSS2 = rgbL(hx('#51662f')), C_LEAF = rgbL(hx('#6b4a26')), C_DIRT = rgbL(hx('#5a4630')), C_GRAV = rgbL(hx('#5f5d55')), C_PACK = rgbL(hx('#6a553b'));
function groundColor(x, z, slope, out) {
  const n1 = fbm(x * 0.03, z * 0.03, 5, 3), n2 = vnoise(x * 0.17, z * 0.17, 9), n3 = vnoise(x * 0.6, z * 0.6, 4);
  const t1 = ss(0.36, 0.64, n1), t2 = ss(0.58, 0.78, n2), t3 = ss(0.35, 0.6, slope);
  let r = lerp(C_MOSS[0], C_MOSS2[0], ss(.3, .7, n3)), g = lerp(C_MOSS[1], C_MOSS2[1], ss(.3, .7, n3)), b = lerp(C_MOSS[2], C_MOSS2[2], ss(.3, .7, n3));
  r = lerp(r, C_LEAF[0], t1 * 0.8); g = lerp(g, C_LEAF[1], t1 * 0.8); b = lerp(b, C_LEAF[2], t1 * 0.8);
  r = lerp(r, C_DIRT[0], t2); g = lerp(g, C_DIRT[1], t2); b = lerp(b, C_DIRT[2], t2);
  r = lerp(r, C_GRAV[0], t3); g = lerp(g, C_GRAV[1], t3); b = lerp(b, C_GRAV[2], t3);
  let pk = 1 - ss(11, 22, Math.sqrt(x * x + z * z));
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
renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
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
  const L = [], cols = ['#324f20', '#3c5e24', '#46702a'];
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + RAND() * 0.5, rr = RAND() * 0.22, h = 0.55 + RAND() * 0.55, w = 0.07 + RAND() * 0.04, lean = 0.2 + RAND() * 0.5;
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
