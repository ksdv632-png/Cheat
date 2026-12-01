// Базові константи манекена. Усі розміри — у метрах.
// Система координат (three.js): X — вправо (з камери "front"), Y — вгору, Z — до камери "front".
// Постать за замовчуванням дивиться в +Z, її ЛІВА сторона = +X (локально), права = -X.

export const DEG = Math.PI / 180;

export const DIM = {
  pelvisToWaist: 0.22,
  waistToNeck: 0.30,
  neckToHead: 0.19,
  shoulderHalf: 0.19,
  shoulderDrop: 0.05,
  hipHalf: 0.10,
  upperArm: 0.30,
  foreArm: 0.31, // до центру кисті
  thigh: 0.44,
  shin: 0.42, // до щиколотки
  footLen: 0.17,
  headR: 0.105,
  ankleH: 0.08,
};

const arm = (s) => ({
  side: s, root: 'shoulder' + s, mid: 'elbow' + s, end: 'hand' + s,
  l1: DIM.upperArm, l2: DIM.foreArm, frame: 'chest', pole: 'elbow' + s, kind: 'arm',
});
const leg = (s) => ({
  side: s, root: 'hip' + s, mid: 'knee' + s, end: 'ankle' + s,
  l1: DIM.thigh, l2: DIM.shin, frame: 'pelvis', pole: 'knee' + s, kind: 'leg',
});

// Ключі, якими автор задає цілі кінцівок (footL = щиколотка лівої ноги)
export const LIMBS = { handL: arm('L'), handR: arm('R'), footL: leg('L'), footR: leg('R') };
export const TARGET_KEYS = ['handL', 'handR', 'footL', 'footR'];
export const POLE_KEYS = ['elbowL', 'elbowR', 'kneeL', 'kneeR'];
export const TOE_KEYS = ['toeL', 'toeR']; // необов'язковий напрямок носка (у системі координат тазу)
export const SIDE_SIGN = { L: 1, R: -1 };

export const JOINT_NAMES = [
  'pelvis', 'waist', 'chest', 'neck', 'head',
  'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR',
  'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'toeL', 'toeR',
];

const ALIASES = {
  wristL: 'handL', wristR: 'handR',
  footL: 'ankleL', footR: 'ankleR',
  belly: 'waist', hips: 'pelvis', torso: 'chest',
};
export function normJoint(name) {
  return ALIASES[name] || name;
}

// Якщо суглоб кінцівки ще не пораховано (перший прохід) — беремо корінь кінцівки
export function fallbackJoint(name) {
  const m = /^(elbow|hand)(L|R)$/.exec(name);
  if (m) return 'shoulder' + m[2];
  const n = /^(knee|ankle|toe)(L|R)$/.exec(name);
  if (n) return 'hip' + n[2];
  return null;
}

// У якій системі координат тіла задається body-space зміщення для суглоба
export function frameOf(joint) {
  if (joint === 'head') return 'head';
  if (/^(pelvis|hip|knee|ankle|toe)/.test(joint)) return 'pelvis';
  return 'chest';
}

export const FIGHTER_IDS = ['A', 'B'];
