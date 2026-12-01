// Допоміжні шаблони поз для удушень (chokes.js). Не входить у каталог технік.
// Усі шаблони повертають {A, B}; A — той, хто душить (синій), B — суперник.

/**
 * Контроль спини. Обидва сидять/напівлежать обличчям у +X: B спиною притиснутий до грудей A,
 * ноги A обхоплюють таз B «гачками» зсередини стегон, руки A — «пояс безпеки».
 */
export function backControl() {
  const A = {
    pelvis: [-0.3, 0.13, 0], rot: [90, -12, 0], chest: [0, 0, 0], head: [0, 4, 10],
    handR: { at: 'B.chest', off: [0.1, 0.0, -0.1] },
    handL: { at: 'B.chest', off: [0.1, -0.06, -0.13] },
    elbowL: 'out-back', elbowR: 'out-back',
    footL: { at: 'B.hipL', off: [0.12, 0.1, 0.0] },
    footR: { at: 'B.hipR', off: [0.12, 0.1, 0.0] },
    kneeL: 'out-fwd', kneeR: 'out-fwd',
  };
  const B = {
    pelvis: [0.0, 0.12, 0], rot: [90, -24, 0], chest: [0, 0, 0], head: [0, 0, 0],
    handL: { local: [0.14, -0.4, 0.2] }, handR: { local: [-0.14, -0.4, 0.2] },
    footL: [0.8, 0.08, -0.22], footR: [0.8, 0.08, 0.22],
    kneeL: 'fwd', kneeR: 'fwd',
  };
  return { A, B };
}
