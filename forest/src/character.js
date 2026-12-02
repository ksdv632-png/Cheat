/* character.js — персонаж-дослідник, діти, предмети в руці, процедурна анімація.
   Глобальний THREE, пише лише в window.NF. */
(function () {
  'use strict';
  const NF = window.NF = window.NF || {};
  const T = THREE;

  // ---------- утиліти ----------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  const shade = (hex, k) => new T.Color(hex).multiplyScalar(k).getHex();
  const mix = (a, b, t) => new T.Color(a).lerp(new T.Color(b), t).getHex();

  // ключові кадри з плавною інтерполяцією: k = [t0,v0,t1,v1,...]
  function kf(t, k) {
    if (t <= k[0]) return k[1];
    for (let i = 2; i < k.length; i += 2) {
      if (t <= k[i]) {
        const u = (t - k[i - 2]) / (k[i] - k[i - 2]);
        const s = u * u * (3 - 2 * u);
        return k[i - 1] + (k[i + 1] - k[i - 1]) * s;
      }
    }
    return k[k.length - 1];
  }

  // ---------- кеші ----------
  const matCache = {};
  function M(color, o) {
    o = o || {};
    const r = o.r != null ? o.r : 0.82, m = o.m || 0, em = o.em != null ? o.em : 0.1;
    const key = [color, r, m, o.flat === false ? 0 : 1, o.vc ? 1 : 0, em, o.side || 0].join('|');
    let mt = matCache[key];
    if (!mt) {
      mt = new T.MeshStandardMaterial({
        color: o.vc ? 0xffffff : color, vertexColors: !!o.vc,
        roughness: r, metalness: m, flatShading: o.flat !== false,
        emissive: new T.Color(color).multiplyScalar(em)
      });
      if (o.side) mt.side = o.side;
      matCache[key] = mt;
    }
    return mt;
  }
  // матеріал із вершинними кольорами (кеш за базовим кольором — лише для емісії)
  const VC = (base, o) => M(base, Object.assign({ vc: true }, o || {}));

  const geoCache = {};
  function G(key, fn) { return geoCache[key] || (geoCache[key] = fn()); }

  let OUT = null;
  function outlineMat() {
    return OUT || (OUT = new T.MeshBasicMaterial({ color: 0x120d1a, side: T.BackSide }));
  }

  // вертикальний градієнт через вершинні кольори
  function vgeo(geo, top, bot) {
    geo.computeBoundingBox();
    const bb = geo.boundingBox, pos = geo.attributes.position, n = pos.count;
    const arr = new Float32Array(n * 3);
    const ct = new T.Color(top), cb = new T.Color(bot), c = new T.Color();
    const h = Math.max(1e-5, bb.max.y - bb.min.y);
    for (let i = 0; i < n; i++) {
      c.copy(cb).lerp(ct, (pos.getY(i) - bb.min.y) / h);
      arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new T.BufferAttribute(arr, 3));
    return geo;
  }
  // смуги (шарф)
  function stripeGeo(geo, c1, c2, bands) {
    geo.computeBoundingBox();
    const bb = geo.boundingBox, pos = geo.attributes.position, n = pos.count;
    const arr = new Float32Array(n * 3), a = new T.Color(c1), b = new T.Color(c2);
    const h = Math.max(1e-5, bb.max.y - bb.min.y);
    for (let i = 0; i < n; i++) {
      const t = (pos.getY(i) - bb.min.y) / h;
      const c = (Math.floor(t * bands + 0.001) % 2) ? a : b;
      arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new T.BufferAttribute(arr, 3));
    return geo;
  }

  let OUTLINES = true;
  // part(parent, geo, mat, [x,y,z], {rot:[x,y,z], scl:k|[x,y,z], ol:true|k, cast:false})
  function part(parent, geo, mat, p, o) {
    o = o || {};
    const m = new T.Mesh(geo, mat);
    if (p) m.position.set(p[0], p[1], p[2]);
    if (o.rot) m.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
    if (o.scl != null) { if (typeof o.scl === 'number') m.scale.setScalar(o.scl); else m.scale.set(o.scl[0], o.scl[1], o.scl[2]); }
    m.castShadow = o.cast !== false;
    if (o.ol && OUTLINES) {
      const ol = new T.Mesh(geo, outlineMat());
      ol.scale.setScalar(typeof o.ol === 'number' ? o.ol : 1.07);
      m.add(ol);
    }
    parent.add(m);
    return m;
  }
  const node = (parent, x, y, z, name) => { const g = new T.Group(); g.position.set(x, y, z); if (name) g.name = name; parent.add(g); return g; };

  // сегмент-«кістка» між двома точками (конічний циліндр)
  const _up = new T.Vector3(0, 1, 0), _d = new T.Vector3(), _q = new T.Quaternion();
  function seg(parent, a, b, r1, r2, mat, sides) {
    const A = new T.Vector3(a[0], a[1], a[2]), B = new T.Vector3(b[0], b[1], b[2]);
    _d.subVectors(B, A); const len = _d.length();
    const m = new T.Mesh(new T.CylinderGeometry(r2, r1, len, sides || 6), mat);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    m.quaternion.copy(_q.setFromUnitVectors(_up, _d.normalize()));
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  // ---------- текстури обличчя ----------
  const faceCache = {};
  function faceTex(expr, eyeCol, browCol, freckles) {
    const key = [expr, eyeCol, browCol, freckles ? 1 : 0].join('|');
    if (faceCache[key]) return faceCache[key];
    const W = 512, H = 416;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const css = h => '#' + new T.Color(h).getHexString();
    const eyeC = css(eyeCol), eyeD = css(shade(eyeCol, 0.45)), eyeL = css(mix(eyeCol, 0xffffff, 0.4));
    const brow = css(browCol);
    const mouthC = '#5a2530';
    const ex = 114, ey = 232;
    c.lineCap = 'round'; c.lineJoin = 'round';

    // щічки
    [-1, 1].forEach(s => {
      const g = c.createRadialGradient(W / 2 + s * 176, ey + 84, 4, W / 2 + s * 176, ey + 84, 52);
      const strong = expr === 'happy' || expr === 'sad';
      g.addColorStop(0, strong ? 'rgba(255,96,110,0.55)' : 'rgba(255,110,120,0.36)');
      g.addColorStop(1, 'rgba(255,110,120,0)');
      c.fillStyle = g; c.fillRect(W / 2 + s * 176 - 60, ey + 24, 120, 120);
    });
    if (freckles) {
      c.fillStyle = 'rgba(150,80,50,0.55)';
      [-1, 1].forEach(s => { for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(W / 2 + s * (150 + (i % 3) * 22), ey + 62 + Math.floor(i / 3) * 22 + (i % 2) * 6, 5, 0, 7); c.fill(); } });
    }

    function openEye(cx, cy, wide, half) {
      const rx = 40 * (wide || 1), ry = 56 * (wide || 1);
      c.save();
      if (half) { c.beginPath(); c.rect(cx - 70, cy - ry * 0.35, 140, 200); c.clip(); }
      c.fillStyle = '#fbf7f2'; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.fill();
      const ig = c.createLinearGradient(0, cy - ry, 0, cy + ry);
      ig.addColorStop(0, eyeD); ig.addColorStop(0.45, eyeC); ig.addColorStop(1, eyeL);
      c.fillStyle = ig; c.beginPath(); c.ellipse(cx, cy + 3, rx * 0.8, ry * 0.84, 0, 0, 7); c.fill();
      c.fillStyle = '#140c14'; c.beginPath(); c.ellipse(cx, cy + 3, rx * (expr === 'scared' ? 0.28 : 0.46), ry * (expr === 'scared' ? 0.34 : 0.56), 0, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(cx - rx * 0.28, cy - ry * 0.32, 11 * (wide || 1), 0, 7); c.fill();
      c.beginPath(); c.arc(cx + rx * 0.32, cy + ry * 0.38, 5.5 * (wide || 1), 0, 7); c.fill();
      c.restore();
      c.strokeStyle = '#2a1820'; c.lineWidth = 7;
      c.beginPath(); c.ellipse(cx, cy, rx + 1, ry + 1, 0, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
    }
    function closedEye(cx, cy, up) {
      c.strokeStyle = '#2a1820'; c.lineWidth = 9;
      c.beginPath();
      if (up) { c.moveTo(cx - 40, cy + 14); c.quadraticCurveTo(cx, cy - 34, cx + 40, cy + 14); }
      else { c.moveTo(cx - 40, cy); c.quadraticCurveTo(cx, cy + 22, cx + 40, cy); }
      c.stroke();
    }
    function browLine(cx, side, outerDy, innerDy, w) {
      // side=-1 — ліве на екрані; внутрішній кінець ближче до центру
      const oy = ey - 88 + outerDy, iy = ey - 88 + innerDy;
      c.strokeStyle = brow; c.lineWidth = w || 14;
      c.beginPath(); c.moveTo(cx - side * 44, oy); c.quadraticCurveTo(cx, Math.min(oy, iy) - 8, cx + side * 40, iy); c.stroke();
    }
    function tear(cx, cy) {
      c.fillStyle = 'rgba(120,190,255,0.85)';
      c.beginPath(); c.moveTo(cx, cy); c.quadraticCurveTo(cx - 22, cy + 38, cx, cy + 56); c.quadraticCurveTo(cx + 22, cy + 38, cx, cy); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(cx - 5, cy + 40, 5, 0, 7); c.fill();
    }
    const L = W / 2 - ex, R = W / 2 + ex;

    if (expr === 'normal' || expr === 'focus' || expr === 'scared') {
      const f = expr === 'focus';
      openEye(L, ey, 1, f); openEye(R, ey, 1, f);
      if (f) { browLine(L, -1, -14, 10); browLine(R, 1, -14, 10); }
      else if (expr === 'scared') { browLine(L, -1, 8, -12); browLine(R, 1, 8, -12); }
      else { browLine(L, -1, -4, 0); browLine(R, 1, -4, 0); }
      c.strokeStyle = mouthC; c.lineWidth = 8; c.beginPath();
      if (f) { c.moveTo(W / 2 - 34, 336); c.lineTo(W / 2 + 34, 336); }
      else if (expr === 'scared') { c.moveTo(W / 2 - 30, 340); c.quadraticCurveTo(W / 2, 322, W / 2 + 30, 340); }
      else { c.moveTo(W / 2 - 36, 326); c.quadraticCurveTo(W / 2, 354, W / 2 + 36, 326); }
      c.stroke();
    } else if (expr === 'blink') {
      closedEye(L, ey, false); closedEye(R, ey, false);
      browLine(L, -1, -4, 0); browLine(R, 1, -4, 0);
      c.strokeStyle = mouthC; c.lineWidth = 8; c.beginPath(); c.moveTo(W / 2 - 36, 326); c.quadraticCurveTo(W / 2, 354, W / 2 + 36, 326); c.stroke();
    } else if (expr === 'hurt') {
      c.strokeStyle = '#2a1820'; c.lineWidth = 11;
      c.beginPath(); c.moveTo(L - 34, ey - 34); c.lineTo(L + 26, ey + 2); c.lineTo(L - 34, ey + 34); c.stroke();
      c.beginPath(); c.moveTo(R + 34, ey - 34); c.lineTo(R - 26, ey + 2); c.lineTo(R + 34, ey + 34); c.stroke();
      browLine(L, -1, 10, -18); browLine(R, 1, 10, -18);
      c.fillStyle = mouthC; c.beginPath(); c.ellipse(W / 2, 336, 30, 32, 0, 0, 7); c.fill();
      c.fillStyle = '#d6586a'; c.beginPath(); c.ellipse(W / 2, 348, 18, 12, 0, 0, 7); c.fill();
    } else if (expr === 'dead') {
      c.strokeStyle = '#2a1820'; c.lineWidth = 11;
      [L, R].forEach(x => { c.beginPath(); c.moveTo(x - 28, ey - 28); c.lineTo(x + 28, ey + 28); c.moveTo(x + 28, ey - 28); c.lineTo(x - 28, ey + 28); c.stroke(); });
      browLine(L, -1, 4, -6); browLine(R, 1, 4, -6);
      c.strokeStyle = mouthC; c.lineWidth = 8; c.beginPath(); c.moveTo(W / 2 - 34, 340); c.bezierCurveTo(W / 2 - 14, 326, W / 2 + 14, 354, W / 2 + 34, 338); c.stroke();
    } else if (expr === 'happy') {
      closedEye(L, ey + 6, true); closedEye(R, ey + 6, true);
      browLine(L, -1, -12, -6); browLine(R, 1, -12, -6);
      c.fillStyle = mouthC; c.beginPath(); c.moveTo(W / 2 - 62, 306); c.quadraticCurveTo(W / 2, 306, W / 2 + 62, 306); c.quadraticCurveTo(W / 2 + 54, 384, W / 2, 384); c.quadraticCurveTo(W / 2 - 54, 384, W / 2 - 62, 306); c.fill();
      c.fillStyle = '#fbf7f2'; c.fillRect(W / 2 - 46, 306, 92, 15);
      c.fillStyle = '#e0607a'; c.beginPath(); c.ellipse(W / 2, 372, 30, 14, 0, Math.PI, 0, true); c.fill();
    } else if (expr === 'sad') {
      openEye(L, ey + 4, 1.12); openEye(R, ey + 4, 1.12);
      // вологий блиск
      c.fillStyle = 'rgba(140,200,255,0.5)';
      [L, R].forEach(x => { c.beginPath(); c.ellipse(x, ey + 44, 38, 11, 0, 0, 7); c.fill(); });
      browLine(L, -1, 12, -22); browLine(R, 1, 12, -22);
      tear(L - 14, ey + 62); tear(R + 14, ey + 62);
      c.fillStyle = mouthC; c.beginPath(); c.moveTo(W / 2 - 34, 346); c.quadraticCurveTo(W / 2, 308, W / 2 + 34, 346); c.quadraticCurveTo(W / 2, 330, W / 2 - 34, 346); c.fill();
      c.strokeStyle = mouthC; c.lineWidth = 8; c.beginPath(); c.moveTo(W / 2 - 38, 348); c.quadraticCurveTo(W / 2, 306, W / 2 + 38, 348); c.stroke();
    }
    const tex = new T.CanvasTexture(cv);
    tex.anisotropy = 4;
    faceCache[key] = tex;
    return tex;
  }

  // ---------- побудова персонажа ----------
  const HY = 0.83;           // висота стегон
  const THIGH = 0.40, SHIN = 0.40;

  const DEF_OUTFIT = {
    jacket: 0xe0782f, accent: 0xf2e6c8, pants: 0x4b4a63, boots: 0x6a4630, boot2: 0xc9b99a,
    scarf: 0x2aa6a0, scarf2: 0xf2e6c8, pack: 0x6d7d3c, glove: 0x3a2a20, belt: 0x3b2a1e
  };

  function build(o) {
    const kid = !!o.kid;
    const S = kid ? 0.58 : 1;
    const skin = o.skin != null ? o.skin : 0xf1c7a1;
    const hair = o.hair != null ? o.hair : 0x5b3a22;
    const ou = Object.assign({}, DEF_OUTFIT, o.outfit || {});
    const eyeCol = o.eye != null ? o.eye : 0x4a8f6a;
    OUTLINES = NF.cfg ? NF.cfg.quality !== 'low' : true;

    const g = new T.Group(); g.name = kid ? 'kid' : 'character';
    const body = node(g, 0, 0, 0, 'body'); body.scale.setScalar(S);
    const root = node(body, 0, 0, 0, 'root');
    const hips = node(root, 0, HY, 0, 'hips');

    const skinM = M(skin, { r: 0.7, flat: false, em: 0.12 });
    const gloveM = M(o.mitten != null ? o.mitten : ou.glove, { r: 0.85 });

    // таз
    part(hips, vgeo(new T.CylinderGeometry(0.185, 0.17, 0.2, 8), shade(ou.pants, 1.0), shade(ou.pants, 0.7)), VC(ou.pants),
      [0, -0.02, 0], { scl: [1, 1, 0.7], ol: true });

    // ноги
    function makeLeg(side) {
      const leg = node(hips, side * 0.1, -0.03, 0, side > 0 ? 'legL' : 'legR');
      part(leg, vgeo(new T.CylinderGeometry(0.089, 0.07, THIGH, 8), shade(ou.pants, 1.05), shade(ou.pants, 0.78)), VC(ou.pants),
        [0, -THIGH / 2, 0], { ol: true });
      const shin = node(leg, 0, -THIGH, 0, side > 0 ? 'shinL' : 'shinR');
      part(shin, vgeo(new T.CylinderGeometry(0.071, 0.062, 0.4, 8), shade(ou.pants, 0.95), shade(ou.pants, 0.72)), VC(ou.pants),
        [0, -0.2, 0], { ol: true });
      part(shin, new T.SphereGeometry(0.068, 8, 6), M(shade(ou.pants, 0.62)), [0, 0.0, 0.045], { scl: [1, 0.8, 0.8] });   // наколінник
      // чобіт
      part(shin, vgeo(new T.CylinderGeometry(0.088, 0.078, 0.22, 8), shade(ou.boots, 1.12), shade(ou.boots, 0.8)), VC(ou.boots),
        [0, -0.29, 0], { ol: true });
      part(shin, new T.CylinderGeometry(0.098, 0.092, 0.06, 8), M(ou.boot2, { r: 1 }), [0, -0.17, 0], { ol: true });  // хутряна манжета
      part(shin, new T.BoxGeometry(0.15, 0.1, 0.3), M(ou.boots), [0, -0.345, 0.075], { ol: true });
      part(shin, new T.SphereGeometry(0.078, 8, 6), M(ou.boots), [0, -0.345, 0.205], { scl: [1, 0.85, 1] });
      part(shin, new T.BoxGeometry(0.158, 0.035, 0.37), M(0x2a2018, { r: 0.95 }), [0, -0.384, 0.09]);   // підошва
      part(shin, new T.BoxGeometry(0.045, 0.012, 0.11), M(ou.boot2), [0, -0.292, 0.1]);                 // шнурівка
      part(shin, new T.BoxGeometry(0.07, 0.012, 0.012), M(ou.boot2), [0, -0.285, 0.1]);
      return { leg, shin };
    }
    const lgL = makeLeg(1), lgR = makeLeg(-1);

    // торс
    const torso = node(hips, 0, 0.03, 0, 'torso');
    part(torso, vgeo(new T.CylinderGeometry(0.188, 0.168, 0.54, 8), mix(ou.jacket, 0xffffff, 0.14), shade(ou.jacket, 0.72)), VC(ou.jacket, { r: 0.78 }),
      [0, 0.27, 0], { scl: [1, 1, 0.64], ol: true });
    part(torso, new T.CylinderGeometry(0.19, 0.185, 0.07, 8), M(shade(ou.jacket, 0.55)), [0, 0.03, 0], { scl: [1, 1, 0.66], ol: 1.04 }); // край куртки
    // блискавка та кишені
    part(torso, new T.BoxGeometry(0.022, 0.5, 0.012), M(ou.accent, { r: 0.5, m: 0.2 }), [0, 0.28, 0.127]);
    if (!kid) {
      [-1, 1].forEach(s => {
        part(torso, new T.BoxGeometry(0.1, 0.075, 0.03), M(shade(ou.jacket, 0.82)), [s * 0.1, 0.12, 0.112], { rot: [0.1, 0, -s * 0.08], ol: 1.1 });
        part(torso, new T.BoxGeometry(0.1, 0.02, 0.034), M(ou.accent), [s * 0.1, 0.152, 0.113], { rot: [0.1, 0, -s * 0.08] });
      });
      // світловідбивна смуга на грудях
      part(torso, new T.BoxGeometry(0.34, 0.025, 0.012), M(ou.accent, { r: 0.4, em: 0.25 }), [0, 0.4, 0.118], { scl: [1, 1, 1] });
    }

    // пояс
    if (!kid) {
      part(torso, new T.CylinderGeometry(0.196, 0.192, 0.06, 8), M(ou.belt, { r: 0.9 }), [0, 0.065, 0], { scl: [1, 1, 0.67] });
      part(torso, new T.BoxGeometry(0.06, 0.05, 0.02), M(0xd8b24a, { r: 0.3, m: 0.7, em: 0.2 }), [0, 0.065, 0.133]);
      [-1, 1].forEach(s => {
        part(torso, new T.BoxGeometry(0.085, 0.1, 0.07), M(shade(ou.belt, 1.25), { r: 0.9 }), [s * 0.165, 0.02, 0.05], { rot: [0, s * 0.3, s * 0.08], ol: 1.08 });
        part(torso, new T.BoxGeometry(0.09, 0.03, 0.075), M(shade(ou.belt, 0.8), { r: 0.9 }), [s * 0.165, 0.065, 0.05], { rot: [0, s * 0.3, s * 0.08] });
      });
      part(torso, new T.BoxGeometry(0.09, 0.09, 0.06), M(shade(ou.belt, 1.15)), [0.0, 0.025, -0.115], { ol: 1.08 });
      // ніж у піхвах
      part(torso, new T.BoxGeometry(0.035, 0.17, 0.035), M(0x2e231c), [-0.075, -0.04, 0.115], { rot: [0.1, 0, 0.12] });
    }

    // каптур (опущений) та комір
    part(torso, vgeo(new T.SphereGeometry(0.15, 10, 8), mix(ou.jacket, 0xffffff, 0.05), shade(ou.jacket, 0.62)), VC(ou.jacket),
      [0, 0.55, -0.1], { scl: [1.15, 0.7, 0.85], ol: true });
    part(torso, new T.TorusGeometry(0.11, 0.05, 6, 12), M(ou.scarf, { r: 0.95 }), [0, 0.55, 0.01], { rot: [Math.PI / 2, 0, 0], scl: [1, 1.05, 1.1], ol: true });
    const knot = part(torso, new T.SphereGeometry(0.06, 8, 6), M(ou.scarf2, { r: 0.95 }), [0.08, 0.52, 0.08], { ol: true });
    // хвости шарфа
    const tail1 = node(torso, 0.1, 0.52, -0.1, 'scarfTail1');
    part(tail1, stripeGeo(new T.BoxGeometry(0.1, 0.24, 0.025, 1, 6, 1), ou.scarf, ou.scarf2, 6), VC(ou.scarf, { r: 0.95 }), [0, -0.12, 0], { ol: true });
    const tail2 = node(tail1, 0, -0.24, 0, 'scarfTail2');
    part(tail2, stripeGeo(new T.BoxGeometry(0.1, 0.2, 0.025, 1, 6, 1), ou.scarf2, ou.scarf, 6), VC(ou.scarf, { r: 0.95 }), [0, -0.1, 0], { ol: true });
    part(tail2, new T.BoxGeometry(0.1, 0.03, 0.03), M(ou.scarf2, { r: 1 }), [0, -0.205, 0]);

    // рюкзак
    let pack = null;
    if (!kid) {
      pack = node(torso, 0, 0.3, -0.2, 'pack');
      part(pack, vgeo(new T.BoxGeometry(0.3, 0.38, 0.16), mix(ou.pack, 0xffffff, 0.1), shade(ou.pack, 0.7)), VC(ou.pack, { r: 0.9 }), [0, 0, 0], { ol: true });
      part(pack, new T.BoxGeometry(0.315, 0.1, 0.175), M(shade(ou.pack, 1.18), { r: 0.9 }), [0, 0.17, 0.005], { ol: true });
      part(pack, new T.BoxGeometry(0.2, 0.15, 0.06), M(shade(ou.pack, 0.85), { r: 0.9 }), [0, -0.1, -0.1], { ol: true });
      part(pack, new T.BoxGeometry(0.2, 0.012, 0.062), M(ou.accent), [0, -0.05, -0.1]);
      part(pack, new T.BoxGeometry(0.04, 0.1, 0.01), M(0x2e231c), [0, 0.15, -0.095]);
      // спальник
      part(pack, new T.CylinderGeometry(0.075, 0.075, 0.36, 10), M(0x3f6f8f, { r: 0.95 }), [0, -0.235, -0.01], { rot: [0, 0, Math.PI / 2], ol: true });
      [-0.1, 0.1].forEach(x => part(pack, new T.CylinderGeometry(0.079, 0.079, 0.025, 10), M(0xe8dcc0), [x, -0.235, -0.01], { rot: [0, 0, Math.PI / 2] }));
      // кружка
      part(pack, new T.CylinderGeometry(0.035, 0.03, 0.07, 8), M(0xb8c0c8, { r: 0.35, m: 0.6, em: 0.15 }), [0.17, -0.05, -0.02], { ol: true });
      // ремені
      [-1, 1].forEach(s => {
        part(torso, new T.BoxGeometry(0.05, 0.03, 0.27), M(shade(ou.pack, 0.6), { r: 0.95 }), [s * 0.12, 0.575, -0.02], { rot: [0.0, 0, 0] });
        part(torso, new T.BoxGeometry(0.05, 0.32, 0.02), M(shade(ou.pack, 0.6), { r: 0.95 }), [s * 0.11, 0.4, 0.128], { rot: [0, 0, s * 0.02] });
      });
      part(torso, new T.BoxGeometry(0.2, 0.025, 0.02), M(shade(ou.pack, 0.6)), [0, 0.38, 0.13]);
    }

    // руки
    function makeArm(side) {
      const arm = node(torso, side * 0.24, 0.47, 0, side > 0 ? 'armL' : 'armR');
      part(arm, new T.SphereGeometry(0.08, 8, 6), M(ou.jacket, { r: 0.78 }), [0, 0, 0], { ol: true });
      part(arm, vgeo(new T.CylinderGeometry(0.07, 0.058, 0.3, 8), mix(ou.jacket, 0xffffff, 0.06), shade(ou.jacket, 0.78)), VC(ou.jacket, { r: 0.78 }),
        [0, -0.15, 0], { ol: true });
      part(arm, new T.CylinderGeometry(0.074, 0.074, 0.03, 8), M(ou.accent, { r: 0.45, em: 0.2 }), [0, -0.1, 0]);
      const fore = node(arm, 0, -0.3, 0, side > 0 ? 'foreL' : 'foreR');
      part(fore, new T.SphereGeometry(0.058, 8, 6), M(shade(ou.jacket, 0.85), { r: 0.78 }), [0, 0, 0]);
      part(fore, vgeo(new T.CylinderGeometry(0.058, 0.05, 0.25, 8), shade(ou.jacket, 0.95), shade(ou.jacket, 0.72)), VC(ou.jacket, { r: 0.78 }),
        [0, -0.125, 0], { ol: true });
      part(fore, new T.CylinderGeometry(0.06, 0.057, 0.045, 8), M(shade(ou.jacket, 0.5)), [0, -0.235, 0], { ol: 1.05 });
      const hand = node(fore, 0, -0.29, 0, side > 0 ? 'handL' : 'handR');
      part(hand, new T.SphereGeometry(0.058, 8, 6), gloveM, [0, 0.0, 0], { scl: [1, 1.05, 1.05], ol: true });
      part(hand, new T.SphereGeometry(0.028, 6, 5), gloveM, [side * -0.045, 0.01, 0.035]);
      return { arm, fore, hand };
    }
    const aL = makeArm(1), aR = makeArm(-1);

    // голова
    const head = node(torso, 0, 0.56, 0, 'head');
    head.scale.setScalar(kid ? 1.42 : 1.14);
    part(head, new T.CylinderGeometry(0.058, 0.066, 0.1, 8), skinM, [0, 0.02, 0]);
    const skull = part(head, new T.SphereGeometry(0.19, 22, 16), skinM, [0, 0.17, 0.0], { scl: [1, 1.04, 1], ol: 1.045 });
    part(head, new T.SphereGeometry(0.045, 8, 6), skinM, [0.19, 0.15, -0.01], { scl: [0.5, 1, 0.8] });
    part(head, new T.SphereGeometry(0.045, 8, 6), skinM, [-0.19, 0.15, -0.01], { scl: [0.5, 1, 0.8] });
    part(head, new T.SphereGeometry(0.02, 8, 6), M(shade(skin, 0.94), { r: 0.7, flat: false }), [0, 0.135, 0.188], { scl: [1, 0.9, 0.95] }); // ніс
    // обличчя
    const faceGeo = G('face', () => new T.SphereGeometry(0.192, 28, 16, Math.PI / 2 - 0.9, 1.8, Math.PI / 2 - 0.7, 1.4));
    const faceMat = new T.MeshStandardMaterial({
      map: faceTex('normal', eyeCol, shade(hair, 0.7), o.freckles), transparent: true, roughness: 0.8, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false,
      emissive: 0x201510, emissiveMap: null
    });
    const face = new T.Mesh(faceGeo, faceMat); face.position.copy(skull.position); face.scale.set(1, 1.04, 1); face.renderOrder = 2;
    head.add(face);

    // волосся / головні убори
    const hairM = M(hair, { r: 0.85, em: 0.12 });
    const hairMd = M(shade(hair, 0.8), { r: 0.85, em: 0.1 });
    const hairNodes = [];
    const hy = 0.17;
    const style = o.hairStyle || 'short';
    function hairCap(cover, tilt, rad) {
      const cap = part(head, new T.SphereGeometry(rad || 0.2, 20, 14, 0, Math.PI * 2, 0, cover), hairM, [0, hy + 0.005, -0.005], { rot: [tilt, 0, 0], scl: [1, 1.04, 1], ol: 1.035 });
      return cap;
    }
    function fringe(n, cm, size) {
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * (1.7 / n) * 0.9;
        const m = part(head, new T.ConeGeometry(0.05 * (size || 1), 0.12 * (size || 1), 5), cm || hairM,
          [Math.sin(a) * 0.185, hy + 0.1 - Math.abs(a) * 0.04, Math.cos(a) * 0.17], { rot: [Math.PI - 0.35, a, 0] });
        m.rotation.order = 'YXZ'; m.rotation.set(Math.PI - 0.5, a, 0);
        hairNodes.push(m);
      }
    }
    if (style === 'short' || style === 'cap' || style === 'earmuff' || style === 'bob') {
      hairCap(1.5, -0.32, 0.2);
      part(head, new T.SphereGeometry(0.18, 12, 10), hairM, [0, hy - 0.03, -0.065], { scl: [1.04, 1.0, 0.95], ol: 1.04 });
      fringe(5, hairM, kid ? 1.15 : 1);
      if (style === 'short') {
        const ah = part(head, new T.ConeGeometry(0.035, 0.12, 5), hairM, [0.02, hy + 0.2, 0.03], { rot: [0.3, 0, -0.5] }); hairNodes.push(ah);
        const sp = part(head, new T.ConeGeometry(0.05, 0.1, 5), hairMd, [-0.07, hy + 0.17, -0.02], { rot: [0.2, 0, 0.5] }); hairNodes.push(sp);
      }
    }
    if (style === 'pigtails') {
      hairCap(1.5, -0.32, 0.2);
      part(head, new T.SphereGeometry(0.18, 12, 10), hairM, [0, hy - 0.03, -0.065], { scl: [1.04, 1.0, 0.95], ol: 1.04 });
      fringe(5, hairM, 1.2);
      [-1, 1].forEach(s => {
        const pt = node(head, s * 0.2, hy + 0.04, -0.045);
        part(pt, new T.SphereGeometry(0.035, 8, 6), M(o.ribbon || 0xf0e060, { r: 0.6 }), [0, 0.0, 0]);
        const sw = node(pt, 0, 0, 0); sw.rotation.z = s * 0.25;
        part(sw, new T.ConeGeometry(0.08, 0.24, 7), hairM, [0, -0.14, 0], { rot: [Math.PI, 0, 0], ol: 1.05 });
        hairNodes.push(sw);
      });
    }
    if (style === 'spiky') {
      hairCap(1.5, -0.32, 0.2);
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * Math.PI * 2, rr = i === 0 ? 0 : 0.11;
        const sp = part(head, new T.ConeGeometry(0.06, 0.16, 5), hairM, [Math.sin(a) * rr, hy + 0.2, Math.cos(a) * rr - 0.01], { rot: [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5] });
        hairNodes.push(sp);
      }
      fringe(5, hairM, 1.1);
    }
    if (style === 'beanie') {
      hairCap(1.1, -0.2, 0.2);
      part(head, new T.SphereGeometry(0.218, 18, 12, 0, Math.PI * 2, 0, 1.2), M(o.hat || 0xe0709a, { r: 0.95 }), [0, hy + 0.025, -0.012], { rot: [-0.18, 0, 0], scl: [1, 1.05, 1], ol: 1.035 });
      part(head, new T.TorusGeometry(0.205, 0.03, 6, 20), M(shade(o.hat || 0xe0709a, 0.8), { r: 1 }), [0, hy + 0.082, 0.017], { rot: [Math.PI / 2 - 0.18, 0, 0], ol: 1.1 });
      const pom = part(head, new T.SphereGeometry(0.055, 8, 6), M(0xf6efe0, { r: 1 }), [0, hy + 0.27, -0.045], { ol: 1.08 }); hairNodes.push(pom);
      // коси з-під шапки
      [-1, 1].forEach(s => part(head, new T.SphereGeometry(0.05, 8, 6), hairM, [s * 0.19, hy - 0.05, -0.0], { scl: [0.8, 1.5, 1] }));
    }
    if (style === 'cap') {
      part(head, new T.SphereGeometry(0.218, 18, 12, 0, Math.PI * 2, 0, 1.28), M(o.hat || 0x2f7bd1, { r: 0.85 }), [0, hy + 0.03, -0.012], { rot: [-0.14, 0, 0], scl: [1, 1.04, 1], ol: 1.035 });
      part(head, new T.CylinderGeometry(0.16, 0.19, 0.022, 14, 1, false, -1.15, 2.3), M(shade(o.hat || 0x2f7bd1, 0.8), { r: 0.85 }), [0, hy + 0.07, 0.12], { rot: [0.12, 0, 0], ol: 1.1 });
      part(head, new T.SphereGeometry(0.03, 6, 5), M(0xf0f0f0), [0, hy + 0.255, -0.03]);
    }
    if (style === 'earmuff') {
      part(head, new T.TorusGeometry(0.215, 0.018, 6, 20, Math.PI), M(0x40414e, { r: 0.6, m: 0.3 }), [0, hy, -0.0], { rot: [0, 0, 0] });
      [-1, 1].forEach(s => part(head, new T.SphereGeometry(0.075, 10, 8), M(o.muff || 0xf0f0f0, { r: 1 }), [s * 0.22, hy - 0.01, -0.0], { scl: [0.6, 1, 1], ol: 1.07 }));
    }
    if (style === 'bob') {
      [-1, 1].forEach(s => part(head, new T.SphereGeometry(0.1, 10, 8), hairM, [s * 0.15, hy - 0.08, -0.03], { scl: [0.75, 1.3, 1], ol: 1.05 }));
      // стрічка-бант
      const bw = part(head, new T.ConeGeometry(0.04, 0.08, 4), M(o.ribbon || 0xe05a8a), [0.11, hy + 0.2, 0.06], { rot: [0, 0, -1.3] });
      part(head, new T.ConeGeometry(0.04, 0.08, 4), M(o.ribbon || 0xe05a8a), [0.2, hy + 0.17, 0.06], { rot: [0, 0, 1.3] });
      part(head, new T.SphereGeometry(0.022, 6, 5), M(o.ribbon || 0xe05a8a), [0.155, hy + 0.19, 0.065]);
      hairNodes.push(bw);
    }
    if (o.glasses) {
      [-1, 1].forEach(s => part(head, new T.TorusGeometry(0.052, 0.008, 6, 14), M(0x30303c, { r: 0.4, m: 0.4 }), [s * 0.08, hy - 0.01, 0.192], { rot: [0, 0, 0] }));
      part(head, new T.BoxGeometry(0.05, 0.008, 0.008), M(0x30303c), [0, hy + 0.0, 0.195]);
    }
    if (kid && !o.noScarf) { /* шарф у дітей є завжди — дрібніший */ }

    // скелет
    const rig = {
      body, root, hips, torso, head, pack, face, faceMat,
      armL: aL.arm, foreL: aL.fore, handL: aL.hand,
      armR: aR.arm, foreR: aR.fore, handR: aR.hand,
      legL: lgL.leg, shinL: lgL.shin, legR: lgR.leg, shinR: lgR.shin,
      tail1, tail2, hair: hairNodes, knot
    };
    g.userData.rig = rig;
    g.userData.kid = kid;
    g.userData.eyeCol = eyeCol;
    g.userData.browCol = shade(hair, 0.7);
    g.userData.freckles = !!o.freckles;
    g.userData.faceCur = 'normal';
    g.userData.held = null;
    g.userData.heldName = null;
    g.userData.anim = newAnim(kid);
    return g;
  }

  function setFace(g, expr) {
    const U = g.userData;
    if (U.faceCur === expr) return;
    U.faceCur = expr;
    U.rig.faceMat.map = faceTex(expr, U.eyeCol, U.browCol, U.freckles);
  }

  // ---------- публічне створення ----------
  NF.makeCharacter = function (opts) {
    opts = opts || {};
    return build({
      skin: opts.skin, hair: opts.hair, outfit: opts.outfit, eye: opts.eye, hairStyle: opts.hairStyle, freckles: opts.freckles
    });
  };

  const KID_VARIANTS = [
    { skin: 0xf3cfb0, hair: 0x4a2c1a, eye: 0x6b3d1e, hairStyle: 'pigtails', ribbon: 0xf0e060,
      outfit: { jacket: 0xd8465a, accent: 0xf6e6c8, pants: 0x3b4a7a, boots: 0x7a3b2b, boot2: 0xf0e6d0, scarf: 0xf0c040, scarf2: 0xfff2c0 } },
    { skin: 0xd9a77c, hair: 0x2a1a12, eye: 0x2d5fa8, hairStyle: 'cap', hat: 0x2f7bd1,
      outfit: { jacket: 0xf2b92c, accent: 0xffffff, pants: 0x2f4d7a, boots: 0x2f3f6a, boot2: 0xd8d8d8, scarf: 0xe04a3a, scarf2: 0xffd8c0 } },
    { skin: 0xf6d6c0, hair: 0xc4672a, eye: 0x2e8a5a, hairStyle: 'beanie', hat: 0xe0709a, freckles: true,
      outfit: { jacket: 0x3aa56a, accent: 0xfff2d0, pants: 0x5a4a6a, boots: 0x5a3a2a, boot2: 0xe8dcc0, scarf: 0xf6efe0, scarf2: 0xe0709a } },
    { skin: 0xb67c55, hair: 0x151219, eye: 0x3a2a1a, hairStyle: 'earmuff', muff: 0xe8504a,
      outfit: { jacket: 0x3d7fe0, accent: 0xe8f2ff, pants: 0x30343f, boots: 0x30343f, boot2: 0xc8c8d0, scarf: 0xe8504a, scarf2: 0xffffff } },
    { skin: 0xf0c8a0, hair: 0xe6c35a, eye: 0x4a6fb0, hairStyle: 'bob', ribbon: 0xe05a8a, glasses: true,
      outfit: { jacket: 0x8a5ad0, accent: 0xf6e0ff, pants: 0x4a3a6a, boots: 0x3a2a4a, boot2: 0xe0d0f0, scarf: 0xf06a9a, scarf2: 0xffe0ee } }
  ];
  NF.makeKid = function (variant) {
    const v = ((((variant | 0) % 5) + 5) % 5);
    const d = KID_VARIANTS[v];
    const g = build({
      kid: true, skin: d.skin, hair: d.hair, outfit: d.outfit, eye: d.eye, hairStyle: d.hairStyle,
      ribbon: d.ribbon, hat: d.hat, muff: d.muff, glasses: d.glasses, freckles: d.freckles, mitten: d.outfit.scarf
    });
    g.userData.variant = v;
    g.userData.anim.phase = v * 1.7;
    g.userData.anim.t = v * 2.3;
    return g;
  };

  // ---------- предмети в руці ----------
  let glowTex = null;
  function glowTexture() {
    if (glowTex) return glowTex;
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,220,150,0.95)'); gr.addColorStop(0.35, 'rgba(255,150,60,0.4)'); gr.addColorStop(1, 'rgba(255,100,20,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
    glowTex = new T.CanvasTexture(cv);
    return glowTex;
  }

  const steel = () => M(0xa9b6c4, { r: 0.38, m: 0.55, em: 0.22 });
  const woodGeo = (rt, rb, h, top, bot) => vgeo(new T.CylinderGeometry(rt, rb, h, 8), top, bot);

  const ITEM = {
    axe() {
      const g = new T.Group();
      part(g, G('axeH', () => woodGeo(0.022, 0.03, 1.0, 0xb98a5a, 0x7a4f2c)), VC(0x9a6a3c, { r: 0.85 }), [0, 0.3, 0], { ol: 1.1 });
      part(g, new T.CylinderGeometry(0.036, 0.036, 0.22, 8), M(0x3b2a1e, { r: 0.95 }), [0, 0.02, 0]);
      part(g, new T.SphereGeometry(0.036, 8, 6), M(0x4a3524), [0, -0.2, 0]);
      part(g, G('axeHead', () => {
        const sh = new T.Shape();
        sh.moveTo(0, 0); sh.lineTo(0.07, 0.025); sh.lineTo(0.16, -0.08);
        sh.quadraticCurveTo(0.225, 0.075, 0.16, 0.235);
        sh.lineTo(0.07, 0.135); sh.lineTo(0, 0.16); sh.closePath();
        const geo = new T.ExtrudeGeometry(sh, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 });
        geo.translate(0, 0, -0.018); geo.rotateY(-Math.PI / 2);
        return geo;
      }), steel(), [0, 0.58, 0.025], { ol: 1.06 });
      part(g, new T.BoxGeometry(0.06, 0.1, 0.07), M(0x7e8a96, { r: 0.4, m: 0.5 }), [0, 0.66, -0.06], { ol: 1.06 });
      part(g, new T.CylinderGeometry(0.04, 0.04, 0.05, 8), M(0x6b5a48, { r: 0.6, m: 0.3 }), [0, 0.5, 0]);
      part(g, new T.BoxGeometry(0.008, 0.2, 0.01), M(0xeef4fb, { r: 0.2, m: 0.3, em: 0.5 }), [0, 0.66, 0.23], { rot: [0.0, 0, 0] });
      g.userData.hold = { rx: 1.5, k: 0.88 };
      return g;
    },
    pickaxe() {
      const g = new T.Group();
      part(g, G('pickH', () => woodGeo(0.022, 0.03, 1.05, 0xb98a5a, 0x7a4f2c)), VC(0x9a6a3c, { r: 0.85 }), [0, 0.33, 0], { ol: 1.1 });
      part(g, new T.CylinderGeometry(0.036, 0.036, 0.22, 8), M(0x3b2a1e, { r: 0.95 }), [0, 0.02, 0]);
      part(g, new T.SphereGeometry(0.036, 8, 6), M(0x4a3524), [0, -0.2, 0]);
      const hd = node(g, 0, 0.8, 0);
      const sm = steel();
      for (const s of [-1, 1]) {
        let prev = [0, 0, 0];
        for (let i = 1; i <= 5; i++) {
          const z = s * i * 0.065;
          const nxt = [0, -(i * 0.065) * (i * 0.065) * 1.7, z];
          seg(hd, prev, nxt, 0.034 - (i - 1) * 0.0055, 0.034 - i * 0.0055, sm, 6);
          prev = nxt;
        }
      }
      part(hd, new T.BoxGeometry(0.07, 0.09, 0.09), M(0x7e8a96, { r: 0.4, m: 0.5 }), [0, 0, 0], { ol: 1.07 });
      part(hd, new T.SphereGeometry(0.03, 6, 5), M(0xeef4fb, { r: 0.2, em: 0.6 }), [0, -0.13, 0.33]);
      g.userData.hold = { rx: 1.5 };
      return g;
    },
    spear() {
      const g = new T.Group();
      part(g, G('spearH', () => woodGeo(0.02, 0.024, 1.75, 0xc9a06a, 0x8a5a30)), VC(0xa87a4a, { r: 0.85 }), [0, 0.42, 0], { ol: 1.1 });
      part(g, new T.CylinderGeometry(0.03, 0.03, 0.2, 8), M(0x3b2a1e, { r: 0.95 }), [0, 0.0, 0]);
      part(g, new T.SphereGeometry(0.03, 8, 6), M(0x6b5a48, { m: 0.3, r: 0.6 }), [0, -0.46, 0]);
      part(g, new T.CylinderGeometry(0.03, 0.026, 0.1, 8), M(0x6b5a48, { r: 0.5, m: 0.4 }), [0, 1.27, 0]);
      part(g, G('spearTip', () => {
        const sh = new T.Shape();
        sh.moveTo(0, 0); sh.quadraticCurveTo(0.075, 0.07, 0.01, 0.3); sh.lineTo(0, 0.33); sh.lineTo(-0.01, 0.3); sh.quadraticCurveTo(-0.075, 0.07, 0, 0);
        const geo = new T.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 });
        geo.translate(0, 0, -0.007);
        return geo;
      }), steel(), [0, 1.3, 0], { ol: 1.08 });
      part(g, new T.CylinderGeometry(0.03, 0.03, 0.04, 8), M(0xc04030, { r: 0.9 }), [0, 1.2, 0]);
      // китиця
      const tas = node(g, 0, 1.18, 0); tas.userData.sway = true;
      part(tas, new T.ConeGeometry(0.04, 0.2, 6), M(0xc04030, { r: 0.95 }), [0, -0.1, 0], { rot: [Math.PI, 0, 0] });
      part(g, new T.BoxGeometry(0.01, 0.2, 0.05), M(0xf0e6c8, { r: 1 }), [0.03, 1.08, 0], { rot: [0, 0, 0.3] });
      g.userData.hold = { rx: 1.5, py: 0.0 };
      return g;
    },
    club() {
      const g = new T.Group();
      part(g, G('clubGeo', () => {
        const pts = [[0.001, -0.2], [0.03, -0.2], [0.03, -0.1], [0.04, 0.1], [0.05, 0.3], [0.075, 0.5], [0.095, 0.62], [0.085, 0.72], [0.05, 0.77], [0.001, 0.78]]
          .map(p => new T.Vector2(p[0], p[1]));
        return vgeo(new T.LatheGeometry(pts, 9), 0x9a6e44, 0x5e3b20);
      }), VC(0x7a5030, { r: 0.9 }), [0, 0, 0], { ol: 1.08 });
      for (let i = 0; i < 3; i++) part(g, new T.TorusGeometry(0.036, 0.011, 5, 9), M(0xd8c89a, { r: 1 }), [0, -0.12 + i * 0.05, 0], { rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2, y = 0.58 + (i % 2) * 0.11;
        part(g, new T.ConeGeometry(0.018, 0.06, 5), M(0x9aa6b2, { r: 0.4, m: 0.5, em: 0.2 }), [Math.sin(a) * 0.1, y, Math.cos(a) * 0.1], { rot: [Math.cos(a) * 1.5707, 0, -Math.sin(a) * 1.5707] });
      }
      g.userData.hold = { rx: 1.5 };
      return g;
    },
    bow() {
      const g = new T.Group();
      const arcG = G('bowArc', () => {
        const t = new T.TorusGeometry(0.46, 0.02, 6, 18, Math.PI * 0.8);
        t.rotateZ(-Math.PI * 0.4); t.rotateY(-Math.PI / 2); t.translate(0, 0, -0.46);
        return t;
      });
      part(g, arcG, M(0x8a5a30, { r: 0.8 }), [0, 0.4, 0], { ol: 1.15 });
      part(g, new T.CylinderGeometry(0.03, 0.03, 0.14, 8), M(0x3b2a1e), [0, 0.4, 0]);
      part(g, new T.CylinderGeometry(0.004, 0.004, 0.88, 4), M(0xf0e6c8, { em: 0.3 }), [0, 0.4, -0.30]);
      g.userData.hold = { rx: 1.5, ry: 1.5707 };
      return g;
    },
    torch() {
      const g = new T.Group();
      part(g, G('torchH', () => woodGeo(0.022, 0.03, 0.72, 0xb98a5a, 0x6e4526)), VC(0x8a5a30, { r: 0.9 }), [0, 0.2, 0], { ol: 1.1 });
      part(g, new T.CylinderGeometry(0.05, 0.034, 0.17, 8), M(0x2a2018, { r: 1, em: 0.05 }), [0, 0.62, 0], { ol: 1.06 });
      part(g, new T.TorusGeometry(0.045, 0.011, 5, 9), M(0xc8b890, { r: 1 }), [0, 0.57, 0], { rot: [Math.PI / 2, 0, 0] });
      part(g, new T.TorusGeometry(0.05, 0.011, 5, 9), M(0xc8b890, { r: 1 }), [0, 0.65, 0], { rot: [Math.PI / 2, 0, 0] });
      part(g, new T.SphereGeometry(0.03, 8, 6), M(0x4a3524), [0, -0.16, 0]);
      const fl = node(g, 0, 0.7, 0);
      const flameGeo = G('flame', () => new T.LatheGeometry([[0.001, 0], [0.05, 0.025], [0.07, 0.09], [0.055, 0.17], [0.025, 0.26], [0.001, 0.34]].map(p => new T.Vector2(p[0], p[1])), 8));
      const mk = (col, op, k) => {
        const mat = new T.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false });
        const m = new T.Mesh(flameGeo, mat); m.scale.set(k, k, k); fl.add(m); return m;
      };
      const f1 = mk(0xff7a1c, 0.85, 1.0), f2 = mk(0xffc040, 0.9, 0.72), f3 = mk(0xfff4c0, 0.95, 0.42);
      const spr = new T.Sprite(new T.SpriteMaterial({ map: glowTexture(), color: 0xffa050, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0.8 }));
      spr.scale.set(1.0, 1.0, 1); spr.position.set(0, 0.15, 0); fl.add(spr);
      const light = new T.PointLight(0xffa24a, 1.6, 9, 2); light.position.set(0, 0.2, 0.05); light.castShadow = false; fl.add(light);
      const embers = [];
      for (let i = 0; i < 4; i++) {
        const e = new T.Sprite(new T.SpriteMaterial({ map: glowTexture(), color: 0xffc070, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
        e.scale.setScalar(0.05); fl.add(e); embers.push(e);
      }
      const ph = Math.random() * 100;
      g.userData.update = function (t) {
        const a = t * 11 + ph, b = t * 17 + ph * 1.7, c = t * 5.3 + ph * 0.6;
        const k = 1 + Math.sin(a) * 0.07 + Math.sin(b) * 0.05;
        f1.scale.set(1 + Math.sin(b) * 0.1, k * 1.05, 1 + Math.cos(a) * 0.1);
        f2.scale.set(0.72 + Math.sin(a) * 0.06, 0.72 * (1 + Math.sin(b + 1) * 0.12), 0.72 + Math.cos(b) * 0.06);
        f3.scale.set(0.42, 0.42 * (1 + Math.sin(a + 2) * 0.12), 0.42);
        fl.rotation.z = Math.sin(c) * 0.08; fl.rotation.x = Math.cos(c * 1.3) * 0.08;
        light.intensity = 1.5 + Math.sin(a) * 0.22 + Math.sin(b) * 0.16 + Math.sin(t * 29 + ph) * 0.07;
        spr.material.opacity = 0.7 + Math.sin(a) * 0.1;
        const s = 0.95 + Math.sin(b) * 0.08; spr.scale.set(s, s, 1);
        for (let i = 0; i < embers.length; i++) {
          const u = (t * 0.7 + i * 0.25 + ph) % 1;
          embers[i].position.set(Math.sin(u * 6 + i * 2) * 0.07, 0.1 + u * 0.55, Math.cos(u * 5 + i) * 0.05);
          embers[i].material.opacity = (1 - u) * 0.9;
        }
      };
      g.userData.hold = { rx: 1.5 };
      return g;
    }
  };

  NF.attachHeld = function (group, name) {
    if (!group || !group.userData || !group.userData.rig) return null;
    const U = group.userData, hand = U.rig.handR;
    if (U.held) { hand.remove(U.held); U.held = null; }
    U.heldName = null;
    if (!name || !ITEM[name]) return null;
    const holder = new T.Group(); holder.name = 'held_' + name;
    const it = ITEM[name]();
    const h = it.userData.hold || {};
    it.rotation.set(h.rx || 0, h.ry || 0, h.rz || 0);
    it.position.set(h.px || 0, h.py || 0, h.pz || 0);
    it.scale.setScalar(h.k || 1);
    holder.add(it);
    holder.userData.update = it.userData.update || null;
    holder.userData.item = it;
    hand.add(holder);
    U.held = holder; U.heldName = name;
    return holder;
  };

  // ---------- анімація ----------
  const KEYS = ['ry', 'rpz', 'rx', 'rz', 'hy', 'hrx', 'hry', 'hrz', 'tx', 'ty', 'tz', 'hdx', 'hdy', 'hdz',
    'alx', 'alz', 'flx', 'arx', 'arz', 'frx', 'wx', 'llx', 'llz', 'slx', 'lrx', 'lrz', 'srx', 'tw'];
  function newAnim(kid) {
    const c = {}, p = {};
    KEYS.forEach(k => { c[k] = 0; p[k] = 0; });
    return { c, p, t: Math.random() * 10, phase: 0, move: 0, run: 0, action: 'idle', at: 0, blinkT: 1.5 + Math.random() * 3, blink: 0, kid: kid, sprintBlend: 0 };
  }
  const DUR = { chop: 0.75, attack: 0.55, hurt: 0.55, dead: 1.3, sit: 1, cheer: 1, idle: 1 };

  // ключові кадри
  const CH = {
    arx: [0, -0.35, 0.4, -2.75, 0.46, -2.8, 0.62, -1.05, 0.78, -0.9, 1, -0.35],
    frx: [0, -1.0, 0.4, -0.55, 0.62, -0.3, 0.78, -0.4, 1, -1.0],
    wx: [0, 0, 0.4, -0.5, 0.62, 0.55, 0.8, 0.5, 1, 0],
    tx: [0, 0, 0.4, -0.28, 0.62, 0.48, 0.82, 0.36, 1, 0],
    ty: [0, 0, 0.4, -0.15, 0.62, 0.15, 1, 0],
    hy: [0, 0, 0.4, 0.0, 0.62, -0.08, 0.85, -0.05, 1, 0],
    hdx: [0, 0, 0.4, -0.22, 0.62, 0.25, 1, 0],
    llx: [0, 0, 0.5, 0, 0.62, -0.5, 0.85, -0.4, 1, 0],
    slx: [0, 0, 0.5, 0, 0.62, 0.5, 0.85, 0.4, 1, 0],
    lrx: [0, 0, 0.5, 0, 0.62, 0.35, 0.85, 0.3, 1, 0],
    alx: [0, 0, 0.4, 0.6, 0.62, -0.5, 1, 0],
    rpz: [0, 0, 0.45, -0.03, 0.62, 0.08, 1, 0]
  };
  const AT = { // slash / thrust
    arx: [0, -0.35, 0.3, -1.7, 0.4, -1.75, 0.55, -1.3, 0.75, -0.9, 1, -0.35],
    arz: [0, -0.08, 0.3, -0.9, 0.55, 0.3, 0.8, 0.0, 1, -0.08],
    frx: [0, -1.0, 0.3, -0.7, 0.55, -0.35, 1, -1.0],
    wx: [0, 0, 0.3, -0.3, 0.55, 0.8, 1, 0],
    ty: [0, 0, 0.3, -0.75, 0.42, -0.8, 0.58, 0.8, 0.8, 0.5, 1, 0],
    tx: [0, 0, 0.3, -0.1, 0.55, 0.22, 1, 0],
    hdy: [0, 0, 0.3, 0.5, 0.58, -0.4, 1, 0],
    hy: [0, 0, 0.3, 0.0, 0.55, -0.1, 0.85, -0.04, 1, 0],
    llx: [0, 0, 0.35, 0.2, 0.55, -0.7, 0.85, -0.5, 1, 0],
    slx: [0, 0, 0.45, 0.1, 0.55, 0.7, 0.85, 0.5, 1, 0],
    lrx: [0, 0, 0.35, -0.2, 0.55, 0.5, 0.85, 0.4, 1, 0],
    srx: [0, 0, 0.4, 0.3, 0.55, 0.2, 1, 0],
    rpz: [0, 0, 0.3, -0.05, 0.55, 0.12, 0.85, 0.06, 1, 0],
    alx: [0, 0, 0.3, 0.5, 0.55, -0.6, 1, 0],
    alz: [0, 0.08, 0.3, 0.5, 0.55, 0.2, 1, 0.08]
  };
  const TH = { // спис: випад
    arx: [0, -0.35, 0.28, -0.25, 0.4, -0.15, 0.52, -1.5, 0.75, -1.4, 1, -0.35],
    arz: [0, -0.08, 0.28, 0.1, 0.52, 0.05, 1, -0.08],
    frx: [0, -1.0, 0.28, -2.0, 0.52, -0.08, 0.75, -0.2, 1, -1.0],
    wx: [0, 0, 0.28, -0.1, 0.52, 1.35, 0.8, 1.2, 1, 0],
    ty: [0, 0, 0.28, -0.55, 0.52, 0.35, 1, 0],
    tx: [0, 0, 0.28, -0.08, 0.52, 0.25, 0.85, 0.15, 1, 0],
    hy: [0, 0, 0.28, 0.0, 0.52, -0.12, 0.85, -0.07, 1, 0],
    llx: [0, 0, 0.28, 0.25, 0.52, -0.95, 0.85, -0.7, 1, 0],
    slx: [0, 0, 0.28, 0.1, 0.52, 0.6, 0.85, 0.5, 1, 0],
    lrx: [0, 0, 0.28, -0.25, 0.52, 0.7, 0.85, 0.5, 1, 0],
    srx: [0, 0, 0.5, 0.3, 0.7, 0.3, 1, 0],
    rpz: [0, 0, 0.28, -0.1, 0.52, 0.2, 0.85, 0.12, 1, 0],
    alx: [0, 0, 0.28, 0.3, 0.52, -0.4, 1, 0],
    alz: [0, 0.08, 0.5, 0.5, 1, 0.08]
  };

  function resetPose(p) { for (let i = 0; i < KEYS.length; i++) p[KEYS[i]] = 0; }

  NF.animateCharacter = function (g, dt, s) {
    if (!g || !g.userData || !g.userData.rig) return;
    const U = g.userData, R = U.rig, A = U.anim, c = A.c, P = A.p, kid = U.kid;
    s = s || {};
    dt = clamp(dt || 0.016, 0, 0.1);
    A.t += dt;
    const t = A.t;
    let action = s.action || 'idle';
    if (action !== A.action) { A.action = action; A.at = 0; }
    A.at += dt;
    const dur = DUR[action] || 1;
    let aT = typeof s.actionT === 'number' ? clamp(s.actionT, 0, 1) : clamp(A.at / dur, 0, 1);
    if (action === 'dead' && typeof s.actionT === 'number') aT = Math.max(aT, clamp(A.at / dur, 0, 1) * 0.0 + aT);
    const held = U.heldName;

    // --- ходьба ---
    const sp = clamp(s.speed || 0, 0, 1.3);
    const moving = (action === 'idle' || action === 'chop' || action === 'attack' || action === 'hurt');
    const mvT = moving ? sstep(0.02, 0.2, sp) : 0;
    A.move += (mvT - A.move) * (1 - Math.exp(-dt * 10));
    const runT = s.sprint ? 1 : clamp((sp - 0.55) / 0.3, 0, 1);
    A.run += (runT - A.run) * (1 - Math.exp(-dt * 6));
    const mv = A.move, run = A.run;
    if (mvT > 0.01) A.phase += dt * lerp(6.4, 11.2, run) * (0.7 + 0.3 * clamp(sp / 0.5, 0, 1));
    const ph = A.phase, sn = Math.sin(ph), cs = Math.cos(ph);
    const breath = Math.sin(t * 1.9 + (A.kid ? 1 : 0));
    const idle = 1 - mv;

    resetPose(P);
    let rate = 14;

    // базова ходьба/ідл
    const Al = lerp(0.5, 0.98, run) * mv;
    P.llx = -Al * sn; P.lrx = Al * sn;
    const K = lerp(0.75, 1.55, run);
    P.slx = mv * (0.1 + K * Math.max(0, cs)); P.srx = mv * (0.1 + K * Math.max(0, -cs));
    P.llz = 0.02; P.lrz = -0.02;
    const Aa = lerp(0.45, 1.0, run) * mv;
    P.alx = Aa * sn; P.arx = -Aa * sn;
    P.flx = -(0.12 + 0.95 * run * mv) - 0.08 * mv;
    P.frx = P.flx;
    P.alz = 0.08 + 0.015 * breath * idle + 0.03 * mv; P.arz = -(0.08 + 0.015 * breath * idle + 0.03 * mv);
    P.hy = 0.026 * Math.cos(2 * ph) * mv * (1 + run) - 0.01 * breath * idle;
    P.hry = -0.13 * sn * mv * (1 + run * 0.5);
    P.ty = 0.1 * sn * mv * (1 + run * 0.5);
    P.hrz = 0.025 * sn * mv;
    P.tz = -0.03 * sn * mv;
    P.rx = mv * (0.03 + 0.2 * run);
    P.tx = -0.015 * breath * idle + mv * run * 0.06;
    P.hdx = -P.rx * 0.8 - mv * run * 0.06;
    P.hdy = Math.sin(t * 0.55) * 0.22 * idle * (action === 'idle' ? 1 : 0.2) + (-P.ty) * 0.6;
    P.hdz = Math.sin(t * 0.37 + 1) * 0.04 * idle;
    // перенесення ваги
    P.hrz += Math.sin(t * 0.43) * 0.02 * idle;
    P.rz = Math.sin(t * 0.43) * 0.01 * idle;
    // стійка з предметом
    if (held) {
      const torch = held === 'torch';
      P.arx = (torch ? -0.5 : -0.25) + mv * sn * 0.25;
      P.arz = -(torch ? 0.3 : 0.2);
      P.frx = torch ? -1.2 : -0.8 - 0.2 * run * mv;
      P.wx = torch ? 0.05 : (held === 'spear' ? -0.05 : held === 'bow' ? 0.2 : 0.5);
      if (torch) P.arx += -0.04 * breath * idle;
    }
    let face = (s.sprint && mv > 0.5) ? 'focus' : 'normal';

    // --- дії ---
    if (action === 'chop') {
      rate = 30;
      for (const k in CH) P[k] += (k === 'arx' || k === 'frx' || k === 'wx') ? (kf(aT, CH[k]) - P[k]) : kf(aT, CH[k]);
      P.arz = 0.18; face = 'focus';
      if (!held) { P.wx = P.wx; }
    } else if (action === 'attack') {
      rate = 30;
      const tb = held === 'spear' ? TH : AT;
      for (const k in tb) {
        if (k === 'arx' || k === 'arz' || k === 'frx' || k === 'wx') P[k] = kf(aT, tb[k]);
        else P[k] += kf(aT, tb[k]);
      }
      face = 'focus';
    } else if (action === 'hurt') {
      rate = 22;
      const b = Math.sin(Math.PI * clamp(aT * 1.25, 0, 1)) * (1 - sstep(0.7, 1, aT) * 0.2);
      P.tx = -0.45 * b; P.hdx = -0.4 * b; P.rpz = -0.12 * b; P.hy = -0.05 * b; P.ry = 0;
      P.alx = 0.6 * b; P.alz = 0.7 * b + 0.08; P.arx = (held ? -0.3 : 0.5 * b); P.arz = -(0.7 * b + 0.08) * (held ? 0.3 : 1);
      P.flx = -0.5 * b; if (!held) P.frx = -0.5 * b;
      P.llx = 0.35 * b; P.slx = 0.3 * b; P.lrx = -0.3 * b; P.srx = 0.2 * b;
      P.tz = 0.1 * Math.sin(aT * 40) * (1 - aT) * 0.5;
      P.hdz = 0.18 * b;
      face = 'hurt';
    } else if (action === 'dead') {
      rate = 9;
      const p = clamp(aT, 0, 1);
      const stag = sstep(0, 0.35, p), fall = sstep(0.3, 1, p);
      P.hy = -0.22 * stag + 0.0;
      P.llx = -0.9 * stag; P.slx = 1.5 * stag; P.lrx = -0.5 * stag; P.srx = 1.4 * stag;
      P.tx = 0.3 * stag; P.hdx = -0.3 * stag + 0.3 * fall;
      P.rx = 1.52 * fall * fall * (3 - 2 * fall) * 0.5 + 1.52 * fall * 0.5;
      P.ry = 0.17 * fall; P.rpz = 0.08 * fall;
      P.hy = lerp(P.hy, -0.0, fall);
      P.llx = lerp(P.llx, -0.05, fall); P.slx = lerp(P.slx, 0.1, fall); P.lrx = lerp(P.lrx, 0.1, fall); P.srx = lerp(P.srx, 0.1, fall);
      P.alx = 0.2 * stag + 1.0 * fall; P.alz = 0.5 * fall + 0.08; P.arx = (held ? -0.5 : 0.2) * stag + 1.0 * fall; P.arz = -(0.5 * fall + 0.08);
      P.flx = -0.3 * fall; P.frx = -0.3 * fall; P.wx = 0;
      P.hdy = 0.9 * fall; P.tx = lerp(P.tx, 0, fall);
      P.tw = 0;
      face = 'dead';
    } else if (action === 'sit') {
      rate = 7;
      if (!kid) {
        P.hy = -0.69; P.hrx = 0;
        P.llx = -1.42; P.lrx = -1.42; P.llz = -0.18; P.lrz = 0.18;
        P.slx = 0.16; P.srx = 0.16;
        P.tx = -0.12 + 0.015 * breath; P.ty = 0.1; P.hdx = 0.28 + 0.02 * breath; P.hdy = 0.2 * Math.sin(t * 0.4) + 0.1;
        P.alx = 0.55; P.alz = 0.28; P.flx = -0.2; P.arx = 0.55; P.arz = -0.28; P.frx = -0.2;
        if (held) { P.arx = -0.5; P.frx = -1.2; P.arz = -0.05; }
        P.ry = 0; P.rx = 0;
        face = 'normal';
      } else {
        // дитина сидить, обійнявши коліна, плаче й труситься
        const sob = Math.sin(t * 6.0 + A.phase) * 0.5 + 0.5;
        const trem = Math.sin(t * 41 + A.phase) * 0.012 + Math.sin(t * 27) * 0.008;
        P.hy = -0.62;
        P.llx = -2.0; P.lrx = -2.0; P.llz = -0.12; P.lrz = 0.12;
        P.slx = 2.25; P.srx = 2.25;
        P.tx = 0.3 + 0.05 * sob; P.hdx = 0.02 + 0.12 * sob; P.hdy = 0.0;
        P.alx = -1.15; P.arx = -1.15; P.alz = -0.55; P.arz = 0.55; P.flx = -1.55; P.frx = -1.55; P.wx = 0;
        P.tz = trem * 4; P.rz = trem; P.hdz = Math.sin(t * 2.2 + A.phase) * 0.1;
        face = 'sad';
      }
    } else if (action === 'cheer') {
      rate = 14;
      const w = t * 8.5, b = Math.abs(Math.sin(w * 0.5));
      P.hy = 0.14 * b - 0.04 * (1 - b);
      P.llx = -0.5 * (1 - b) - 0.15; P.lrx = -0.5 * (1 - b) - 0.15; P.slx = 0.9 * (1 - b); P.srx = 0.9 * (1 - b);
      P.llz = 0.1; P.lrz = -0.1;
      P.alx = -2.7 + Math.sin(w) * 0.3; P.arx = -2.7 - Math.sin(w) * 0.3; P.alz = 0.4; P.arz = -0.4;
      P.flx = -0.35; P.frx = -0.35; P.wx = held ? -0.5 : 0;
      if (held) { P.arx = -2.9 + Math.sin(w) * 0.2; P.arz = -0.15; }
      P.tx = -0.12; P.hdx = -0.25; P.tz = Math.sin(w * 0.5) * 0.1; P.hdz = Math.sin(w * 0.5) * 0.12; P.ty = Math.sin(w * 0.5) * 0.15;
      face = 'happy';
    }

    // --- плавне наближення ---
    const k = 1 - Math.exp(-dt * rate);
    for (let i = 0; i < KEYS.length; i++) { const key = KEYS[i]; c[key] += (P[key] - c[key]) * k; }

    // --- застосування ---
    R.root.position.y = c.ry; R.root.position.z = c.rpz; R.root.rotation.set(c.rx, 0, c.rz);
    R.hips.position.y = HY + c.hy; R.hips.rotation.set(c.hrx, c.hry, c.hrz);
    R.torso.rotation.set(c.tx, c.ty, c.tz);
    const br = 1 + 0.014 * breath * (1 - 0.5 * mv) * (action === 'sit' && kid ? 3.5 : 1);
    R.torso.scale.set(1 + 0.008 * breath, br, 1 + 0.01 * breath);
    R.head.rotation.set(c.hdx, c.hdy, c.hdz);
    R.armL.rotation.set(c.alx, 0, c.alz); R.foreL.rotation.x = c.flx;
    R.armR.rotation.set(c.arx, 0, c.arz); R.foreR.rotation.x = c.frx; R.handR.rotation.x = c.wx;
    R.legL.rotation.set(c.llx, 0, c.llz); R.shinL.rotation.x = c.slx;
    R.legR.rotation.set(c.lrx, 0, c.lrz); R.shinR.rotation.x = c.srx;

    // шарф, волосся — вторинна анімація
    const wind = 0.22 + (mv * (0.25 + run * 0.9)) + (action === 'cheer' ? 0.2 : 0);
    R.tail1.rotation.x = wind + Math.sin(t * 3.1 + ph * 0.3) * 0.07 + Math.sin(t * 7.3) * 0.02 * mv;
    R.tail1.rotation.z = 0.06 + Math.sin(t * 2.3) * 0.06;
    R.tail2.rotation.x = 0.15 + wind * 0.5 + Math.sin(t * 4.1 + 1.3) * 0.12;
    R.tail2.rotation.z = Math.sin(t * 2.9 + 0.5) * 0.08;
    const hl = R.hair;
    for (let i = 0; i < hl.length; i++) {
      const hn = hl[i];
      if (hn.userData.rx0 === undefined) { hn.userData.rx0 = hn.rotation.x; hn.userData.rz0 = hn.rotation.z; }
      hn.rotation.x = hn.userData.rx0 + Math.sin(t * 2.4 + i) * 0.04 + mv * 0.15 * Math.sin(ph + i);
    }
    if (R.pack) { R.pack.rotation.x = 0.02 + mv * 0.05 * Math.sin(2 * ph + 1); }

    // предмет
    if (U.held) {
      if (U.held.userData.update) U.held.userData.update(t);
      const it = U.held.userData.item;
      if (it && it.children) { for (let i = 0; i < it.children.length; i++) { const ch = it.children[i]; if (ch.userData.sway) ch.rotation.x = Math.sin(t * 3 + i) * 0.2 + mv * 0.6; } }
    }

    // обличчя / кліпання
    if (face === 'normal' || face === 'focus') {
      A.blinkT -= dt;
      if (A.blinkT < 0) { A.blink = 0.13; A.blinkT = 2.2 + Math.random() * 3.5; }
      if (A.blink > 0) { A.blink -= dt; face = 'blink'; }
    }
    if (action === 'sit' && kid && Math.sin(t * 0.9 + A.phase) > 0.93) face = 'scared';
    setFace(g, face);
  };

  NF.characterModule = { version: 1 };
})();
