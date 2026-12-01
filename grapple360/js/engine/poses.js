// Готові пози-шаблони та допоміжні функції для авторів технік.
// Усі шаблони повертають {A, B} — "сирі" пози (формат див. docs/SPEC.md).
//
// Орієнтація наземних позицій: бійці лежать уздовж осі X, тому камера "front" бачить профіль.
// Голова "нижнього" спрямована в -X, його ноги — у +X.

/** Зсунути позу бійця на вектор (зсуває pelvis та всі "світові" цілі-масиви). */
export function shift(pose, [dx = 0, dy = 0, dz = 0]) {
  const out = { ...pose };
  if (pose.pelvis) out.pelvis = [pose.pelvis[0] + dx, pose.pelvis[1] + dy, pose.pelvis[2] + dz];
  for (const k of ['handL', 'handR', 'footL', 'footR']) {
    if (Array.isArray(pose[k])) out[k] = [pose[k][0] + dx, pose[k][1] + dy, pose[k][2] + dz];
  }
  return out;
}

/** v([x,y,z], dx, dy, dz) — зручний "зсув вектора" для точок. */
export const v = (base, dx = 0, dy = 0, dz = 0) => [base[0] + dx, base[1] + dy, base[2] + dz];

/** Поміняти бійців місцями (A <-> B) у парі поз. */
export function swap(pair) {
  const sw = (s) => (typeof s === 'string' ? s.replace(/^([AB])\./, (m, c) => (c === 'A' ? 'B.' : 'A.')) : s);
  const fix = (p) => {
    const o = { ...p };
    for (const k of ['handL', 'handR', 'footL', 'footR']) {
      const t = p[k];
      if (typeof t === 'string') o[k] = sw(t);
      else if (t && t.at) o[k] = { ...t, at: sw(t.at) };
    }
    return o;
  };
  return { A: fix(pair.B), B: fix(pair.A) };
}

/** Бойова стійка (боєць у позиції x,z, обличчям у напрямку yaw — 0 = +Z, 90 = +X). */
export function stance(x, z, yaw, { crouch = 0 } = {}) {
  return {
    pelvis: [x, 0.93 - crouch, z], rot: [yaw, 0, 0], chest: [0, 4, 0], head: [0, -2, 0],
    handL: { local: [0.12, -0.3, 0.34] }, handR: { local: [-0.1, -0.26, 0.36] },
    footL: { local: [0.12, -0.84 + crouch, 0.2] }, footR: { local: [-0.1, -0.84 + crouch, -0.18] },
  };
}

/** Дві стійки одна проти одної вздовж осі X. A зліва (-X), дивиться на +X. */
export function standingPair({ gap = 1.1 } = {}) {
  return { A: stance(-gap / 2, 0, 90), B: stance(gap / 2, 0, -90) };
}

/** Клінч: обидва тримають одне одного за шию/біцепс. */
export function clinchPair() {
  const A = stance(-0.32, 0, 90, { crouch: 0.04 }), B = stance(0.32, 0, -90, { crouch: 0.04 });
  A.chest = [0, 10, 0]; B.chest = [0, 10, 0];
  A.handL = { at: 'B.neck', off: [-0.02, 0.0, 0.08] }; A.handR = { at: 'B.shoulderR', off: [-0.06, -0.08, 0] };
  B.handL = { at: 'A.neck', off: [0.02, 0.0, -0.08] }; B.handR = { at: 'A.shoulderL', off: [0.06, -0.08, 0] };
  return { A, B };
}

/**
 * Закритий гард. bottom — хто лежить у гарді ('A' за замовчуванням), інший — зверху.
 * Нижній лежить на спині головою в -X, верхній стоїть на колінах і дивиться в -X.
 */
export function closedGuard({ bottom = 'A' } = {}) {
  const top = bottom === 'A' ? 'B' : 'A';
  const bot = {
    pelvis: [0.12, 0.25, 0], rot: [90, -100, 0], chest: [0, 30, 0], head: [0, 12, 0],
    handL: `${top}.handR`, handR: `${top}.handL`,
    footL: { at: `${top}.pelvis`, off: [0.2, 0.16, 0.0] }, footR: { at: `${top}.pelvis`, off: [0.2, 0.16, 0.0] },
    kneeL: 'out-up', kneeR: 'out-up',
  };
  const up = {
    pelvis: [0.46, 0.4, 0], rot: [-90, 18, 0], chest: [0, 8, 0], head: [0, -4, 0],
    handL: { at: `${bottom}.chest`, off: [0.05, 0.1, 0.13] }, handR: { at: `${bottom}.chest`, off: [0.05, 0.1, -0.13] },
    footL: [0.6, 0.09, 0.2], footR: [0.6, 0.09, -0.2],
    kneeL: 'fwd', kneeR: 'fwd', toeL: 'back', toeR: 'back',
  };
  return { [bottom]: bot, [top]: up };
}

/**
 * Маунт. top — хто сидить зверху ('A' за замовчуванням).
 */
export function mount({ top = 'A' } = {}) {
  const bottom = top === 'A' ? 'B' : 'A';
  const bot = {
    pelvis: [0.0, 0.13, 0], rot: [90, -90, 0], chest: [0, 0, 0], head: [0, 0, 0],
    handL: { local: [0.08, -0.14, 0.28] }, handR: { local: [-0.08, -0.14, 0.28] },
    footL: [0.52, 0.08, -0.2], footR: [0.52, 0.08, 0.2],
    kneeL: 'fwd', kneeR: 'fwd', toeL: 'down', toeR: 'down',
  };
  const up = {
    pelvis: [-0.2, 0.44, 0], rot: [-90, 24, 0], chest: [0, 10, 0], head: [0, -8, 0],
    handL: { at: `${bottom}.neck`, off: [0.03, 0.09, 0.1] }, handR: { at: `${bottom}.neck`, off: [0.03, 0.09, -0.1] },
    footL: [0.12, 0.09, 0.3], footR: [0.12, 0.09, -0.3],
    kneeL: 'fwd', kneeR: 'fwd', toeL: 'back', toeR: 'back',
  };
  return { [top]: up, [bottom]: bot };
}

/**
 * Бічний контроль. top лежить впоперек (головою в -Z), bottom на спині (головою в -X).
 */
export function sideControl({ top = 'A' } = {}) {
  const bottom = top === 'A' ? 'B' : 'A';
  const bot = {
    pelvis: [0.0, 0.13, 0], rot: [90, -90, 0], chest: [0, 0, 0], head: [0, 0, 18],
    handL: { local: [0.1, -0.12, 0.28] }, handR: { local: [-0.1, -0.12, 0.28] },
    footL: [0.5, 0.08, -0.2], footR: [0.52, 0.08, 0.2],
    kneeL: 'fwd', kneeR: 'fwd', toeL: 'down', toeR: 'down',
  };
  const up = {
    pelvis: [-0.22, 0.2, 0.55], rot: [180, 78, 0], chest: [0, 6, 0], head: [0, 0, 0],
    handL: { at: `${bottom}.neck`, off: [0.05, 0.08, 0.0] }, handR: { at: `${bottom}.hipL`, off: [0.0, 0.07, 0.0] },
    footL: [0.2, 0.1, 0.95], footR: [-0.3, 0.1, 1.0],
    kneeL: 'back', kneeR: 'back', toeL: 'back', toeR: 'back',
  };
  return { [top]: up, [bottom]: bot };
}
