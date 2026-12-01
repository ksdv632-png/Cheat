// Допоміжні пози для технік проходу гарду (guard-pass.js).
// Усі пози — у системі координат SPEC: наземні позиції вздовж осі X, голова нижнього в -X.
import { sideControl, mount, closedGuard } from '../../engine/poses.js';

export { sideControl, mount, closedGuard };

/**
 * B лежить на спині (голова в -X), коліна зігнуті. `phi` — на скільки градусів таз повернуто
 * ногами в бік -Z (груди лишаються рівно). Ноги прив'язані до таза через `local`, тому слідують за ним.
 */
export function bFlat({ phi = 0, x = 0.14, y = 0.14, z = 0, spread = 0.15, reach = -0.5, chest = 14, knee = 'fwd-out' } = {}) {
  return {
    pelvis: [x, y, z], rot: [90 + phi, -92, 0], chest: [0, chest, -phi], head: [0, 12, 0],
    handL: { local: [0.12, -0.1, 0.3] }, handR: { local: [-0.12, -0.1, 0.3] },
    footL: { local: [spread, reach, -0.05] }, footR: { local: [-spread, reach, -0.05] },
    elbowL: 'out-down', elbowR: 'out-down',
    kneeL: knee, kneeR: knee, toeL: 'down', toeR: 'down',
  };
}

/** B у відкритому гарді: стопи на тазі А. */
export function bOpenGuard({ x = 0.14, y = 0.14 } = {}) {
  return {
    pelvis: [x, y, 0], rot: [90, -93, 0], chest: [0, 14, 0], head: [0, 12, 0],
    handL: { local: [0.12, -0.1, 0.3] }, handR: { local: [-0.12, -0.1, 0.3] },
    footL: { at: 'A.hipL', off: [-0.08, -0.06, 0] }, footR: { at: 'A.hipR', off: [-0.08, -0.06, 0] },
    elbowL: 'out-down', elbowR: 'out-down',
    kneeL: 'fwd-out', kneeR: 'fwd-out', toeL: 'down', toeR: 'down',
  };
}

/** A у стійці над ногами B, обличчям у -X (позиція x,z — таз). */
export function aStance({ x = 0.64, z = 0, y = 0.78, pitch = 24, yaw = -90, front = [0.44, 0.28], back = [1.02, -0.22] } = {}) {
  return {
    pelvis: [x, y, z], rot: [yaw, pitch, 0], chest: [0, 4, 0], head: [0, -10, 0],
    footL: [front[0] + x - 0.64, 0.09, front[1] + z], footR: [back[0] + x - 0.64, 0.09, back[1] + z],
    kneeL: 'fwd', kneeR: 'fwd', toeL: null, toeR: 'back',
  };
}

/** Бічний контроль: А у фінальній позиції (трохи вище по грудях, ніж базовий шаблон), B лежить рівно. */
export function sideControlPair({ top = 'A' } = {}) {
  const t = sideControl({ top });
  return t;
}

/** Напрямок носка «стопа плоско на татамі» для таза з нахилом pitch (градуси) уперед. */
export function toeFlat(pitch) {
  const r = (pitch * Math.PI) / 180;
  return [0, Math.sin(r), Math.cos(r)];
}

/**
 * Напрямок коліна/носка для таза з нахилом pitch (градуси вперед), заданий у СВІТОВИХ координатах
 * «вперед (f) / угору (u)» і боковою складовою side (+ назовні для лівої ноги).
 */
export function pole(pitch, f = 1, u = 0, side = 0) {
  const r = (pitch * Math.PI) / 180;
  return [side, f * Math.sin(r) + u * Math.cos(r), f * Math.cos(r) - u * Math.sin(r)];
}

/** Напрямок коліна «вперед по горизонталі» для таза з нахилом pitch; side — бічна складова (+ назовні для лівої ноги). */
export function kn(pitch, side = 0) {
  const r = (pitch * Math.PI) / 180;
  return [side, Math.sin(r), Math.cos(r)];
}

/**
 * Напівгард: А зверху (збоку з +Z), його права нога затиснута між ногами В.
 * В лежить на спині, ноги обвивають праву гомілку А.
 */
export function halfGuardPair() {
  return {
    A: {
      pelvis: [0.3, 0.38, 0.27], rot: [-90, 52, 0], chest: [0, 8, 0], head: [0, -12, 0],
      footR: [1.04, 0.09, 0.1], kneeR: pole(52, 0.2, -1), toeR: 'back',
      footL: [1.0, 0.09, 0.55], kneeL: pole(52, 0.2, -1), toeL: 'back',
      handR: { at: 'B.head', off: [0.04, 0.1, -0.08] },
      handL: { at: 'B.shoulderR', off: [0.0, 0.1, 0.0] },
      elbowL: 'out-down', elbowR: 'out',
    },
    B: {
      pelvis: [0.12, 0.15, 0], rot: [90, -92, 0], chest: [0, 12, 0], head: [0, 12, 0],
      footL: { at: 'A.kneeR', off: [0.3, 0.1, -0.07] }, footR: { at: 'A.kneeR', off: [0.34, 0.14, 0.07] },
      kneeL: 'fwd-out', kneeR: 'fwd-out', toeL: 'down', toeR: 'down',
      handL: { at: 'A.shoulderR', off: [0.04, -0.06, -0.08] }, handR: { local: [-0.14, -0.1, 0.3] },
      elbowL: 'out-down', elbowR: 'out-down',
    },
  };
}

/**
 * B лежить на спині, ноги зігнуті до грудей (коліна біля грудей). phi — поворот таза ногами в бік -Z;
 * y/pitch — висота таза та нахил (для «штабеля» таз піднято, спина закруглена); lift — висота стоп над тазом.
 */
export function bFold({ phi = 0, x = 0.14, y = 0.2, pitch = -100, chest = 16, lift = 0.58, spread = 0.1 } = {}) {
  return {
    pelvis: [x, y, 0], rot: [90 + phi, pitch, 0], chest: [0, chest, -phi], head: [0, 14, 0],
    handL: { local: [0.12, -0.1, 0.3] }, handR: { local: [-0.12, -0.1, 0.3] },
    footL: { local: [spread, -0.12, lift] }, footR: { local: [-spread, -0.12, lift] },
    elbowL: 'out-down', elbowR: 'out-down', kneeL: 'up-out', kneeR: 'up-out', toeL: null, toeR: null,
  };
}
