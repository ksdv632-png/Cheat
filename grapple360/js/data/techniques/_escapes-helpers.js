// Допоміжні функції для файлу escapes.js (виходи з поганих позицій).
// Службовий файл: не входить у каталог технік.

const RAD = Math.PI / 180;

/** Обертання точки (x,z) навколо осі Y на deg градусів (така ж конвенція, як у yaw рушія). */
function rotXZ(x, z, deg, cx, cz) {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  const dx = x - cx, dz = z - cz;
  return [cx + dx * c + dz * s, cz - dx * s + dz * c];
}

/** Повернути одну позу навколо вертикальної осі (cx, cz) на deg градусів. */
export function turnPose(pose, deg, cx = 0, cz = 0) {
  const out = { ...pose };
  const rp = (p) => {
    const [x, z] = rotXZ(p[0], p[2], deg, cx, cz);
    return [x, p[1], z];
  };
  if (pose.pelvis) out.pelvis = rp(pose.pelvis);
  if (pose.rot) out.rot = [pose.rot[0] + deg, pose.rot[1], pose.rot[2]];
  for (const k of ['handL', 'handR', 'footL', 'footR']) {
    const t = pose[k];
    if (Array.isArray(t)) out[k] = rp(t);
    else if (t && t.at && (!t.space || t.space === 'world') && t.off) {
      const [ox, oz] = rotXZ(t.off[0], t.off[2], deg, 0, 0);
      out[k] = { ...t, off: [ox, t.off[1], oz] };
    }
  }
  return out;
}

/** Повернути обох бійців (пару {A,B}) навколо вертикальної осі. */
export function turn(pair, deg, cx = 0, cz = 0) {
  return { A: turnPose(pair.A, deg, cx, cz), B: turnPose(pair.B, deg, cx, cz) };
}

/** Зсунути обох бійців (усе "світове") на вектор. */
export function moveAll(pair, [dx = 0, dy = 0, dz = 0]) {
  const mv = (p) => {
    const o = { ...p };
    if (p.pelvis) o.pelvis = [p.pelvis[0] + dx, p.pelvis[1] + dy, p.pelvis[2] + dz];
    for (const k of ['handL', 'handR', 'footL', 'footR']) {
      if (Array.isArray(p[k])) o[k] = [p[k][0] + dx, p[k][1] + dy, p[k][2] + dz];
    }
    return o;
  };
  return { A: mv(pair.A), B: mv(pair.B) };
}

/**
 * Орієнтація тіла за напрямками: head — куди дивиться «голова» (вздовж хребта від таза), face — куди дивляться груди/обличчя
 * (світові вектори, не обов'язково одиничні). Повертає [yaw, pitch, roll] у градусах для поля rot.
 * Приклади: на спині головою в -X → ori([-1,0,0],[0,1,0]) = [90,-90,0]; на правому боці лицем до +Z → ori([-1,0,0],[0,0,1]).
 */
export function ori(head, face) {
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const Y = norm(head);
  const f = norm(face);
  const d = dot(f, Y);
  const Z = norm([f[0] - d * Y[0], f[1] - d * Y[1], f[2] - d * Y[2]]);
  const X = cross(Y, Z);
  // матриця зі стовпцями X, Y, Z; Euler YXZ (як у three.js)
  const m23 = Z[1];
  const pitch = Math.asin(-Math.max(-1, Math.min(1, m23)));
  let yaw, roll;
  if (Math.abs(m23) < 0.9999999) { yaw = Math.atan2(Z[0], Z[2]); roll = Math.atan2(X[1], Y[1]); }
  else { yaw = Math.atan2(-X[2], X[0]); roll = 0; }
  const r = (x) => Math.round((x * 180) / Math.PI * 10) / 10;
  return [r(yaw), r(pitch), r(roll)];
}
