// Дзеркальне відображення техніки (для лівшів): X -> -X, L <-> R.

const swapLR = (s) => (typeof s === 'string' ? s.replace(/(L|R)$/, (m) => (m === 'L' ? 'R' : 'L')) : s);
const flipVec = (v) => [-v[0], v[1], v[2]];

export function mirrorRef(s) {
  return swapLR(s);
}

export function mirrorPoint(p) {
  if (Array.isArray(p)) return flipVec(p);
  if (typeof p === 'string') return swapLR(p);
  if (p && p.local) return { ...p, local: flipVec(p.local) };
  if (p && p.at) return { ...p, at: swapLR(p.at), off: p.off ? flipVec(p.off) : p.off };
  return p;
}

export function mirrorPose(pose) {
  if (!pose) return pose;
  const out = {};
  for (const [k, v] of Object.entries(pose)) {
    if (k === 'pelvis') out.pelvis = flipVec(v);
    else if (k === 'rot' || k === 'chest' || k === 'head') out[k] = [-v[0], v[1], -v[2]];
    else if (/^(hand|foot)[LR]$/.test(k)) out[swapLR(k)] = mirrorPoint(v);
    else if (/^(elbow|knee|toe)[LR]$/.test(k)) out[swapLR(k)] = Array.isArray(v) ? flipVec(v) : v;
    else out[k] = v;
  }
  return out;
}

function mirrorHighlight(h) {
  if (typeof h === 'string') return swapLR(h);
  return { ...h, joint: swapLR(h.joint) };
}
function mirrorArrow(a) {
  return { ...a, from: mirrorPoint(a.from), to: mirrorPoint(a.to) };
}

export function mirrorTechnique(tech) {
  return {
    ...tech,
    steps: tech.steps.map((s) => ({
      ...s,
      pose: s.pose ? { A: mirrorPose(s.pose.A), B: mirrorPose(s.pose.B) } : s.pose,
      highlights: s.highlights ? s.highlights.map(mirrorHighlight) : s.highlights,
      arrows: s.arrows ? s.arrows.map(mirrorArrow) : s.arrows,
    })),
  };
}
