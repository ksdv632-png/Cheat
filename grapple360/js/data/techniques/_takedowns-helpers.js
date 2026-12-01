// Допоміжні функції для takedowns.js (не входить у каталог технік).
import { stance, sideControl, closedGuard, shift } from '../../engine/poses.js';
import { mirrorPose } from '../../engine/mirror.js';

const DEG = Math.PI / 180;

export { shift, closedGuard, sideControl };
export const mirrorPair = (pair) => ({ A: mirrorPose(pair.A), B: mirrorPose(pair.B) });

/** Напрямок носка (у системі таза), щоб стопа лежала горизонтально, коли таз нахилений на pitch°. */
export const flat = (pitch = 0) => [0, Math.sin(pitch * DEG), Math.cos(pitch * DEG)];

/** Боротьбова стійка: як stance(), але з нормальними носками (не провалюються під підлогу). */
export function wstance(x, z, yaw, { crouch = 0.1, lean = 12 } = {}) {
  return { ...stance(x, z, yaw, { crouch }), chest: [0, lean, 0], head: [0, -lean * 0.8, 0], toeL: 'fwd', toeR: 'fwd' };
}

/** Лежить на спині на татамі, голова спрямована за yaw (yaw −90 → голова в +X, 90 → в −X, 180 → в +Z, 0 → в −Z). */
export function onBack(x, z = 0, yaw = -90, { y = 0.13 } = {}) {
  const hx = -Math.sin(yaw * DEG), hz = -Math.cos(yaw * DEG); // напрям на голову
  const lx = Math.cos(yaw * DEG), lz = -Math.sin(yaw * DEG); // ліва сторона тіла
  const f = (k) => [x - hx * 0.5 + lx * 0.2 * k, 0.08, z - hz * 0.5 + lz * 0.2 * k];
  return {
    pelvis: [x, y, z], rot: [yaw, -90, 0], chest: [0, 0, 0], head: [0, 0, 0],
    handL: { local: [0.08, -0.14, 0.28] }, handR: { local: [-0.08, -0.14, 0.28] },
    footL: f(1), footR: f(-1), kneeL: 'fwd', kneeR: 'fwd', toeL: 'down', toeR: 'down',
  };
}

/** Боєць у польоті (для кидків): таз, тангаж (pitch) тулуба; кінцівки "вільні" й рухаються разом із тілом. */
export function air(pelvis, pitch, yaw = -90, o = {}) {
  return {
    pelvis, rot: [yaw, pitch, 0], chest: [0, -8, 0], head: [0, 8, 0],
    handL: { local: [0.3, -0.12, 0.22] }, handR: { local: [-0.3, -0.12, 0.22] },
    footL: { local: [0.1, -0.76, 0.1] }, footR: { local: [-0.1, -0.78, -0.04] },
    kneeL: 'fwd', kneeR: 'fwd', toeL: 'down', toeR: 'down', ...o,
  };
}

// ---- поворот пози навколо осі Y на 180° (x,z -> -x,-z): корисно для зеркального розміщення "зверху" ----
const n3 = (a) => [-a[0], a[1], -a[2]];
function turnTarget(t) {
  if (Array.isArray(t)) return n3(t);
  if (t && t.at && (t.space || 'world') === 'world') return { ...t, off: t.off ? n3(t.off) : t.off };
  return t;
}
function turnPose(p) {
  const o = { ...p };
  if (p.pelvis) o.pelvis = n3(p.pelvis);
  if (p.rot) o.rot = [p.rot[0] + 180, p.rot[1], p.rot[2]];
  for (const k of ['handL', 'handR', 'footL', 'footR']) if (p[k] !== undefined) o[k] = turnTarget(p[k]);
  return o;
}
export const turn180 = (pair) => ({ A: turnPose(pair.A), B: turnPose(pair.B) });

/**
 * Бічний контроль: A зверху, B лежить на спині ГОЛОВОЮ В +X; A лежить упоперек з боку −Z (далі від камери).
 * Тазом B стоїть у точці (x, z).
 */
export function sideControlAt(x = 0, z = 0) {
  const p = turn180(sideControl({ top: 'A' }));
  return { A: shift(p.A, [x, 0, z]), B: shift(p.B, [x, 0, z]) };
}
