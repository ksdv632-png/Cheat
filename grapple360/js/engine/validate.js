// Валідатор техніки: схема + геометрія (досяжність, підлога, проникнення тіл).
// Працює в Node (tools/validate.mjs) і в браузері (tools/preview.html).
import * as THREE from 'three';
import { CATEGORY_IDS, BELT_IDS } from '../data/meta.js';
import { POSITION_IDS } from '../data/positions.js';
import { JOINT_NAMES, TARGET_KEYS, POLE_KEYS, TOE_KEYS, normJoint } from './constants.js';
import { solveScene } from './solver.js';
import { compileTechnique } from './player.js';

const POSE_KEYS = new Set(['pelvis', 'rot', 'chest', 'head', ...TARGET_KEYS, ...POLE_KEYS, ...TOE_KEYS]);
const ROLES = ['top', 'bottom', 'standing'];

// Капсули для перевірки проникнення: [суглоб1, суглоб2, радіус]
const CAPS = [
  ['pelvis', 'waist', 0.12], ['waist', 'neck', 0.13], ['neck', 'head', 0.09],
  ['shoulderL', 'shoulderR', 0.06], ['hipL', 'hipR', 0.09],
  ...['L', 'R'].flatMap((s) => [
    ['shoulder' + s, 'elbow' + s, 0.05], ['elbow' + s, 'hand' + s, 0.045],
    ['hip' + s, 'knee' + s, 0.08], ['knee' + s, 'ankle' + s, 0.058], ['ankle' + s, 'toe' + s, 0.04],
  ]),
];
const FLOOR_R = { pelvis: 0.1, waist: 0.1, chest: 0.11, neck: 0.05, head: 0.105, shoulderL: 0.06, shoulderR: 0.06, elbowL: 0.05, elbowR: 0.05, handL: 0.05, handR: 0.05, hipL: 0.09, hipR: 0.09, kneeL: 0.07, kneeR: 0.07, ankleL: 0.05, ankleR: 0.05, toeL: 0.04, toeR: 0.04 };

const _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _r = new THREE.Vector3();
function segDist(p1, q1, p2, q2) {
  // Ericson, Real-Time Collision Detection
  _d1.subVectors(q1, p1); _d2.subVectors(q2, p2); _r.subVectors(p1, p2);
  const a = _d1.dot(_d1), e = _d2.dot(_d2), f = _d2.dot(_r);
  let s, t;
  const EPS = 1e-9;
  if (a <= EPS && e <= EPS) return p1.distanceTo(p2);
  if (a <= EPS) { s = 0; t = Math.min(Math.max(f / e, 0), 1); }
  else {
    const c = _d1.dot(_r);
    if (e <= EPS) { t = 0; s = Math.min(Math.max(-c / a, 0), 1); }
    else {
      const b = _d1.dot(_d2), den = a * e - b * b;
      s = den > EPS ? Math.min(Math.max((b * f - c * e) / den, 0), 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(Math.max(-c / a, 0), 1); }
      else if (t > 1) { t = 1; s = Math.min(Math.max((b - c) / a, 0), 1); }
    }
  }
  const c1 = p1.clone().addScaledVector(_d1, s), c2 = p2.clone().addScaledVector(_d2, t);
  return c1.distanceTo(c2);
}

function checkPointRef(p, where, errors) {
  const one = (ref) => {
    const m = /^([AB])\.(\w+)$/.exec(ref);
    if (!m) { errors.push(`${where}: некоректне посилання "${ref}" (потрібно "A.handL")`); return; }
    const j = normJoint(m[2]);
    if (!JOINT_NAMES.includes(j)) errors.push(`${where}: невідомий суглоб "${m[2]}" у "${ref}"`);
  };
  if (typeof p === 'string') one(p);
  else if (p && p.at) one(p.at);
  else if (!Array.isArray(p) && !(p && p.local)) errors.push(`${where}: некоректна точка ${JSON.stringify(p)}`);
}

/**
 * @returns {{errors:string[], warnings:string[], notes:string[]}}
 *  errors — треба виправити; warnings — геть неправдоподібно (недосяжні кінцівки, під підлогою);
 *  notes — інформація (перетини тіл).
 */
export function validateTechnique(tech, { depthWarn = 0.07 } = {}) {
  const errors = [], warnings = [], notes = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m), N = (m) => notes.push(m);

  if (!tech || typeof tech !== 'object') return { errors: ['Техніка не є об\'єктом'], warnings, notes };
  const id = tech.id;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id || '')) E(`id "${id}" має бути kebab-case (a-z, 0-9, дефіси)`);
  if (!tech.name?.uk) E('name.uk обов\'язкове');
  if (!tech.name?.en) E('name.en обов\'язкове');
  if (!CATEGORY_IDS.includes(tech.category)) E(`category "${tech.category}" не з ${CATEGORY_IDS.join('|')}`);
  if (!(tech.difficulty >= 1 && tech.difficulty <= 5)) E('difficulty має бути 1..5');
  if (!BELT_IDS.includes(tech.belt)) E(`belt має бути одним з ${BELT_IDS.join('|')}`);
  if (!ROLES.includes(tech.role)) E(`role має бути ${ROLES.join('|')}`);
  if (!POSITION_IDS.includes(tech.from)) E(`from "${tech.from}" немає в positions.js`);
  if (!POSITION_IDS.includes(tech.to)) E(`to "${tech.to}" немає в positions.js (для завершення — "tap")`);
  if (tech.toRole && !ROLES.includes(tech.toRole)) E('toRole має бути top|bottom|standing');
  if (!tech.summary || tech.summary.length < 20) E('summary (1–2 речення) обов\'язкове');
  if (!Array.isArray(tech.tips) || tech.tips.length < 2) E('tips: щонайменше 2 поради');
  if (!Array.isArray(tech.mistakes) || tech.mistakes.length < 2) E('mistakes: щонайменше 2 типові помилки');
  if (!Array.isArray(tech.steps) || tech.steps.length < 3) { E('steps: щонайменше 3 кроки'); return { errors, warnings, notes }; }

  tech.steps.forEach((s, i) => {
    const w = `крок ${i + 1}`;
    if (!s.title) E(`${w}: немає title`);
    if (!s.text || s.text.length < 25) E(`${w}: text закороткий (опиши, що робити і чому)`);
    if (s.dur != null && !(s.dur > 0 && s.dur < 6)) E(`${w}: dur 0..6 с`);
    if (s.hold != null && !(s.hold >= 0 && s.hold < 8)) E(`${w}: hold 0..8 с`);
    for (const id2 of ['A', 'B']) {
      const p = s.pose?.[id2];
      if (i === 0 && !(p && p.pelvis)) E(`${w}: у першому кроці pose.${id2}.pelvis обов'язковий`);
      if (p) for (const k of Object.keys(p)) if (!POSE_KEYS.has(k)) E(`${w}: pose.${id2}.${k} — невідомий ключ (є: ${[...POSE_KEYS].join(', ')})`);
    }
    for (const h of s.highlights || []) {
      const j = typeof h === 'string' ? h : h.joint;
      checkPointRef(j, `${w} highlights`, errors);
    }
    for (const a of s.arrows || []) {
      checkPointRef(a.from, `${w} arrow.from`, errors);
      checkPointRef(a.to, `${w} arrow.to`, errors);
    }
  });
  if (tech.thumb != null && !(tech.thumb >= 0 && tech.thumb < tech.steps.length)) E('thumb виходить за межі steps');
  if (errors.length) return { errors, warnings, notes };

  // Геометрія
  let compiled;
  try { compiled = compileTechnique(tech); } catch (e) { E('Помилка компіляції пози: ' + e.message); return { errors, warnings, notes }; }

  const seenReach = new Set(), seenFloor = new Set(), seenPen = new Map();
  const check = (scene, label) => {
    for (const fid of ['A', 'B']) {
      for (const iss of scene[fid].issues) {
        const key = `${fid}.${iss.limb}@${label}`;
        if (!seenReach.has(key)) { seenReach.add(key); W(`${label}: ${fid}.${iss.limb} не дотягується до цілі на ${(iss.over * 100).toFixed(0)} см (потрібно ${iss.need.toFixed(2)} м, довжина ${iss.reach.toFixed(2)} м)`); }
      }
      for (const [jn, r] of Object.entries(FLOOR_R)) {
        const y = scene[fid].joints[jn].y - r;
        if (y < -0.04) {
          const key = `${fid}.${jn}@${label}`;
          if (!seenFloor.has(key)) { seenFloor.add(key); W(`${label}: ${fid}.${jn} провалюється під підлогу на ${(-y * 100).toFixed(0)} см`); }
        }
      }
    }
    for (const [a1, a2, ra] of CAPS) {
      for (const [b1, b2, rb] of CAPS) {
        const d = segDist(scene.A.joints[a1], scene.A.joints[a2], scene.B.joints[b1], scene.B.joints[b2]);
        const depth = ra + rb - d;
        if (depth > depthWarn) {
          const k = `A.${a1}-${a2} × B.${b1}-${b2}`;
          const prev = seenPen.get(k);
          if (!prev || prev.depth < depth) seenPen.set(k, { depth, label });
        }
      }
    }
  };
  compiled.specs.forEach((spec, i) => {
    try {
      check(solveScene(spec), `крок ${i + 1}`);
      if (i > 0) check(solveScene(compiled.specs[i - 1], spec, 0.5), `перехід ${i}→${i + 1}`);
    } catch (e) { E(`крок ${i + 1}: ${e.message}`); }
  });
  [...seenPen.entries()].sort((a, b) => b[1].depth - a[1].depth).slice(0, 6)
    .forEach(([k, v]) => N(`перетин тіл ${(v.depth * 100).toFixed(0)} см: ${k} (${v.label})`));
  return { errors, warnings, notes };
}

/** Перевірка набору: унікальні id, посилання counters/leadsTo. */
export function validateAll(list) {
  const out = [];
  const ids = new Set();
  for (const t of list) {
    if (ids.has(t.id)) out.push({ id: t.id, errors: [`дублікат id "${t.id}"`], warnings: [], notes: [] });
    ids.add(t.id);
  }
  for (const t of list) {
    const r = validateTechnique(t);
    for (const k of ['counters', 'leadsTo', 'related']) {
      for (const ref of t[k] || []) if (!ids.has(ref)) r.warnings.push(`${k}: "${ref}" не існує (поки що)`);
    }
    out.push({ id: t.id, ...r });
  }
  return out;
}
