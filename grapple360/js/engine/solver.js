// Розв'язувач пози: "опис пози" -> позиції суглобів (IK для рук і ніг).
// Працює і в браузері, і в Node (потрібен лише three).
import * as THREE from 'three';
import { DEG, DIM, LIMBS, TARGET_KEYS, POLE_KEYS, TOE_KEYS, SIDE_SIGN, normJoint, fallbackJoint, frameOf } from './constants.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const UP = new THREE.Vector3(0, 1, 0);

/** [yaw, pitch, roll] у градусах -> Quaternion (Euler YXZ) */
export function eulerQ(r) {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler((r[1] || 0) * DEG, (r[0] || 0) * DEG, (r[2] || 0) * DEG, 'YXZ'),
  );
}

// ---------- Парсинг пози автора ----------

const POLE_WORDS = (sg) => ({
  out: [sg, 0, 0], in: [-sg, 0, 0], fwd: [0, 0, 1], back: [0, 0, -1], up: [0, 1, 0], down: [0, -1, 0],
});

export function parsePole(p, key) {
  if (Array.isArray(p)) return p.slice();
  const side = key.endsWith('L') ? 'L' : 'R';
  const words = POLE_WORDS(SIDE_SIGN[side]);
  const out = [0, 0, 0];
  for (const w of String(p).split(/[-+ ,]+/).filter(Boolean)) {
    const v = words[w];
    if (!v) throw new Error(`Невідомий напрямок коліна/ліктя "${w}" (є: out,in,fwd,back,up,down)`);
    out[0] += v[0]; out[1] += v[1]; out[2] += v[2];
  }
  return out;
}

export function parseTarget(t) {
  if (Array.isArray(t)) return { kind: 'world', v: t };
  if (typeof t === 'string') return { kind: 'ref', at: t, off: [0, 0, 0], space: 'world' };
  if (t && t.local) return { kind: 'local', v: t.local };
  if (t && t.at) return { kind: 'ref', at: t.at, off: t.off || [0, 0, 0], space: t.space || 'world' };
  throw new Error('Некоректна ціль кінцівки: ' + JSON.stringify(t));
}

const DEFAULT_RAW = {
  pelvis: [0, 0.93, 0], rot: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0],
  handL: { local: [0.08, -0.54, 0.05] }, handR: { local: [-0.08, -0.54, 0.05] },
  footL: { local: [0.05, -0.85, 0.02] }, footR: { local: [-0.05, -0.85, 0.02] },
  elbowL: [0.5, -0.8, -0.35], elbowR: [-0.5, -0.8, -0.35],
  kneeL: [0.2, 0, 1], kneeR: [-0.2, 0, 1],
};

/** Нормалізує "сиру" позу автора у внутрішній spec; відсутні поля беруться з base (попередній крок). */
export function normalizePose(raw = {}, base = null) {
  const b = base || DEFAULT_SPEC;
  const s = {
    pelvis: raw.pelvis ?? b.pelvis,
    rot: raw.rot ?? b.rot,
    chest: raw.chest ?? b.chest,
    head: raw.head ?? b.head,
    targets: { ...b.targets },
    poles: { ...b.poles },
    toes: { ...(b.toes || {}) },
  };
  for (const k of TARGET_KEYS) if (raw[k] !== undefined) s.targets[k] = parseTarget(raw[k]);
  for (const k of POLE_KEYS) if (raw[k] !== undefined) s.poles[k] = parsePole(raw[k], k);
  for (const k of TOE_KEYS) if (raw[k] !== undefined) s.toes[k] = raw[k] === null ? null : parsePole(raw[k], k);
  return s;
}

export const DEFAULT_SPEC = (() => {
  const s = { pelvis: DEFAULT_RAW.pelvis, rot: DEFAULT_RAW.rot, chest: DEFAULT_RAW.chest, head: DEFAULT_RAW.head, targets: {}, poles: {}, toes: {} };
  for (const k of TARGET_KEYS) s.targets[k] = parseTarget(DEFAULT_RAW[k]);
  for (const k of POLE_KEYS) s.poles[k] = parsePole(DEFAULT_RAW[k], k);
  return s;
})();

// ---------- Геометрія ----------

function lerp3(p, q, a) {
  return [p[0] + (q[0] - p[0]) * a, p[1] + (q[1] - p[1]) * a, p[2] + (q[2] - p[2]) * a];
}

function computeRoots(I, J, a) {
  const pelvis = V(lerp3(I.pelvis, J.pelvis, a));
  const qP = eulerQ(I.rot).slerp(eulerQ(J.rot), a);
  const qCr = eulerQ(I.chest).slerp(eulerQ(J.chest), a);
  const qHr = eulerQ(I.head).slerp(eulerQ(J.head), a);
  const qMid = qP.clone().multiply(new THREE.Quaternion().slerp(qCr, 0.5));
  const qC = qP.clone().multiply(qCr);
  const qH = qC.clone().multiply(qHr);

  const waist = pelvis.clone().add(UP.clone().multiplyScalar(DIM.pelvisToWaist).applyQuaternion(qMid));
  const neck = waist.clone().add(UP.clone().multiplyScalar(DIM.waistToNeck).applyQuaternion(qC));
  const head = neck.clone().add(UP.clone().multiplyScalar(DIM.neckToHead).applyQuaternion(qH));
  const chest = waist.clone().lerp(neck, 0.6);
  const sh = (sg) => neck.clone().add(new THREE.Vector3(sg * DIM.shoulderHalf, -DIM.shoulderDrop, 0).applyQuaternion(qC));
  const hp = (sg) => pelvis.clone().add(new THREE.Vector3(sg * DIM.hipHalf, 0, 0).applyQuaternion(qP));

  return {
    joints: { pelvis, waist, chest, neck, head, shoulderL: sh(1), shoulderR: sh(-1), hipL: hp(1), hipR: hp(-1) },
    frames: { pelvis: qP, chest: qC, head: qH, mid: qMid },
  };
}

function solveTwoBone(root, target, pole, l1, l2) {
  const d = target.clone().sub(root);
  const dist = d.length();
  const reach = l1 + l2;
  const minD = Math.abs(l1 - l2) + 1e-3;
  const cd = Math.min(Math.max(dist, minD), reach - 1e-4);
  const u = dist > 1e-6 ? d.divideScalar(dist) : new THREE.Vector3(0, -1, 0);
  const end = root.clone().addScaledVector(u, cd);
  const a = (l1 * l1 - l2 * l2 + cd * cd) / (2 * cd);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  let perp = pole.clone().addScaledVector(u, -pole.dot(u));
  if (perp.lengthSq() < 1e-6) {
    perp = Math.abs(u.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    perp.addScaledVector(u, -perp.dot(u));
  }
  perp.normalize();
  const mid = root.clone().addScaledVector(u, a).addScaledVector(perp, h);
  return { mid, end, over: Math.max(0, dist - reach), dist };
}

function resolveRef(T, ctx) {
  const dot = T.at.indexOf('.');
  if (dot < 0) throw new Error(`Посилання "${T.at}" має мати вигляд "A.handL" / "B.neck"`);
  const fid = T.at.slice(0, dot);
  const jn = normJoint(T.at.slice(dot + 1));
  const src = fid === ctx.id ? ctx.self : ctx.other;
  if (!src) throw new Error(`Невідомий боєць "${fid}" у посиланні "${T.at}"`);
  let p = src.joints[jn];
  if (!p) { const fb = fallbackJoint(jn); if (fb) p = src.joints[fb]; }
  if (!p) throw new Error(`Невідомий суглоб "${jn}" у посиланні "${T.at}"`);
  const off = V(T.off);
  if (T.space === 'body') off.applyQuaternion(src.frames[frameOf(jn)] || src.frames.chest);
  return p.clone().add(off);
}

function evalTarget(T, limb, ctx, rootPos, frameQ) {
  if (T.kind === 'world') return V(T.v);
  if (T.kind === 'local') return rootPos.clone().add(V(T.v).applyQuaternion(frameQ));
  return resolveRef(T, ctx);
}

/** Точка довільного формату (для стрілок/підсвічувань): [x,y,z] | 'A.handL' | {at, off, space} */
export function resolvePoint(p, scene) {
  if (Array.isArray(p)) return V(p);
  const T = typeof p === 'string' ? { at: p, off: [0, 0, 0], space: 'world' } : { off: [0, 0, 0], space: 'world', ...p };
  const fid = T.at.slice(0, T.at.indexOf('.'));
  return resolveRef(T, { id: fid, self: scene[fid], other: scene[fid === 'A' ? 'B' : 'A'] });
}

function solveLimbs(id, I, J, a, roots, state) {
  const joints = {};
  for (const k in roots.joints) joints[k] = roots.joints[k].clone();
  const other = id === 'A' ? 'B' : 'A';
  const ctx = {
    id,
    self: { joints, frames: roots.frames },
    other: state[other] || null,
  };
  const issues = [];
  for (const key of TARGET_KEYS) {
    const L = LIMBS[key];
    const frameQ = L.frame === 'chest' ? roots.frames.chest : roots.frames.pelvis;
    const rootPos = joints[L.root];
    const tI = evalTarget(I.targets[key], L, ctx, rootPos, frameQ);
    const tJ = J === I ? tI : evalTarget(J.targets[key], L, ctx, rootPos, frameQ);
    const target = tI.lerp(tJ, a);
    const poleLocal = lerp3(I.poles[L.pole], J.poles[L.pole], a);
    const pole = V(poleLocal).normalize().applyQuaternion(frameQ);
    const sol = solveTwoBone(rootPos, target, pole, L.l1, L.l2);
    joints[L.mid] = sol.mid;
    joints[L.end] = sol.end;
    if (sol.over > 0.03) issues.push({ id, limb: key, over: sol.over, need: sol.dist, reach: L.l1 + L.l2 });
    if (L.kind === 'leg') {
      // Стопа: за підказкою toeL/toeR, інакше перпендикулярно гомілці, у бік, куди "дивиться" коліно
      const hI = I.toes?.['toe' + L.side], hJ = J.toes?.['toe' + L.side];
      let dir;
      if (hI || hJ) {
        dir = V(hI && hJ ? lerp3(hI, hJ, a) : hI || hJ).normalize().applyQuaternion(frameQ);
      } else {
        const shin = sol.end.clone().sub(sol.mid).normalize();
        dir = pole.clone().addScaledVector(shin, -pole.dot(shin));
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1).applyQuaternion(roots.frames.pelvis);
        dir.normalize();
      }
      joints['toe' + L.side] = sol.end.clone().addScaledVector(dir, DIM.footLen);
    }
  }
  return { joints, frames: roots.frames, issues };
}

/**
 * Розв'язує сцену з двома бійцями.
 * sI, sJ — {A: spec, B: spec}; a — інтерполяція між I та J (0..1).
 * Повертає {A: {joints, frames, issues}, B: {...}}
 */
export function solveScene(sI, sJ = sI, a = 0) {
  const ids = ['A', 'B'];
  const roots = {};
  const state = {};
  for (const id of ids) {
    roots[id] = computeRoots(sI[id], sJ[id], a);
    state[id] = { joints: roots[id].joints, frames: roots[id].frames, issues: [] };
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const id of ids) {
      state[id] = solveLimbs(id, sI[id], sJ[id], a, roots[id], state);
    }
  }
  return state;
}

export function sceneBounds(scene) {
  const box = new THREE.Box3();
  for (const id of ['A', 'B']) for (const k in scene[id].joints) box.expandByPoint(scene[id].joints[k]);
  return box;
}
