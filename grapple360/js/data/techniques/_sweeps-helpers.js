// Допоміжні функції та шаблони поз для файлу sweeps.js (гра знизу: свіпи, відновлення гарду).
// Усі вектори — у світових координатах: X вздовж бійців, Y вгору, Z до камери "front".

const RAD = 180 / Math.PI;
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Орієнтація тіла за напрямками: head — куди дивиться голова (вздовж хребта), front — куди дивляться груди.
 * Повертає [yaw, pitch, roll] для поля `rot`. Напр. на спині головою в -X: ori([-1,0,0],[0,1,0]) = [90,-90,0].
 */
export function ori(head, front) {
  const Y = norm(head);
  const Z = norm(front.map((x, i) => x - dot(front, Y) * Y[i]));
  const X = cross(Y, Z);
  const m23 = Z[1];
  const x = Math.asin(-Math.max(-1, Math.min(1, m23)));
  let y, z;
  if (Math.abs(m23) < 0.9999999) { y = Math.atan2(Z[0], Z[2]); z = Math.atan2(X[1], Y[1]); }
  else { y = Math.atan2(-X[2], X[0]); z = 0; }
  return [y, x, z].map((v) => Math.round(v * RAD * 10) / 10);
}
