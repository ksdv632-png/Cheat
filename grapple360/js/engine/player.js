// Програвач техніки: таймлайн кроків, інтерполяція поз, привиди, стрілки, підсвічування, камери.
import * as THREE from 'three';
import { Figure, FIGHTER_STYLE } from './figure.js';
import { normalizePose, solveScene, resolvePoint, sceneBounds, DEFAULT_SPEC } from './solver.js';
import { mirrorTechnique } from './mirror.js';

const EASE = {
  smooth: (x) => x * x * x * (x * (x * 6 - 15) + 10),
  linear: (x) => x,
  in: (x) => x * x,
  out: (x) => 1 - (1 - x) * (1 - x),
  snap: (x) => (x < 0.5 ? 0 : 1),
};

export const HL_COLORS = { grip: '#ffd23f', target: '#ff4d6d', force: '#3ee6a8', default: '#ffd23f' };

/** Будує нормалізовані specs для кожного кроку (з наслідуванням попереднього кроку). */
export function compileTechnique(tech) {
  const specs = [];
  let prev = { A: DEFAULT_SPEC, B: DEFAULT_SPEC };
  tech.steps.forEach((s, i) => {
    const pose = s.pose || {};
    const cur = { A: normalizePose(pose.A || {}, prev.A), B: normalizePose(pose.B || {}, prev.B) };
    specs.push(cur);
    prev = cur;
  });
  let t = 0;
  const timeline = tech.steps.map((s, i) => {
    const dur = i === 0 ? 0 : s.dur ?? 1.2;
    const hold = s.hold ?? (i === 0 ? 1.0 : 0.9);
    const seg = { start: t, arrive: t + dur, end: t + dur + hold, ease: s.ease || 'smooth' };
    t = seg.end;
    return seg;
  });
  return { specs, timeline, duration: t };
}

export class Player {
  constructor(stage, opts = {}) {
    this.stage = stage;
    this.opts = { ghost: 'next', xray: false, labels: true, arrows: true, highlights: true, follow: true, ...opts };
    this.mode = 'auto'; // 'auto' — суцільне відтворення; 'step' — зупинка після кожного кроку
    this.speed = 1;
    this.loop = false;
    this.playing = false;
    this.time = 0;
    this.active = 0;
    this._seek = null;
    this._ls = {};
    this.tech = null;
    this.mirror = false;
    this.povMode = null;

    this.figs = {
      A: new Figure({ ...FIGHTER_STYLE.A, label: FIGHTER_STYLE.A.label }),
      B: new Figure({ ...FIGHTER_STYLE.B, label: FIGHTER_STYLE.B.label }),
    };
    this.ghosts = { A: new Figure({ ...FIGHTER_STYLE.A, ghost: true }), B: new Figure({ ...FIGHTER_STYLE.B, ghost: true }) };
    for (const f of [...Object.values(this.figs), ...Object.values(this.ghosts)]) stage.root.add(f.group);
    this.arrowGroup = new THREE.Group();
    this.trailGroup = new THREE.Group();
    stage.root.add(this.arrowGroup, this.trailGroup);
    this.arrows = [];
    this._tick = this._tick.bind(this);
    this._off = stage.addFrameListener(this._tick);
    stage.onUserInteract(() => { if (this.povMode) this.setView('iso'); });
  }

  // ---------- події ----------
  on(ev, fn) { (this._ls[ev] ||= new Set()).add(fn); return () => this._ls[ev].delete(fn); }
  emit(ev, data) { this._ls[ev]?.forEach((f) => f(data)); }

  // ---------- завантаження ----------
  load(tech, { mirror = this.mirror, step = 0, view = null } = {}) {
    this.srcTech = tech;
    this.mirror = mirror;
    this.tech = mirror ? mirrorTechnique(tech) : tech;
    const c = compileTechnique(this.tech);
    this.specs = c.specs; this.timeline = c.timeline; this.duration = c.duration;
    this.playing = false; this._seek = null;
    this.time = this.timeline[Math.min(step, this.timeline.length - 1)].arrive;
    this.active = -1;
    this._computeExtent();
    this._applyTime(true);
    this._rebuildTrails();
    this.emit('load', tech);
    this.stage.viewDist = this.fitDistance;
    if (this._res) {
      const a = this._res.A.joints.pelvis, b = this._res.B.joints.pelvis;
      const c = new THREE.Vector3((a.x + b.x) / 2, 0.5, (a.z + b.z) / 2);
      this.stage.controls.target.copy(c); this.stage.target.copy(c);
    }
    this.setView(view || tech.view || 'iso', { animate: false });
    return this;
  }

  setMirror(on) {
    if (!this.srcTech || on === this.mirror) return;
    const t = this.time, mode = this.povMode;
    this.load(this.srcTech, { mirror: on });
    this.time = t; this._applyTime(true);
    if (mode) this.setView(mode, { animate: false });
  }

  get stepCount() { return this.tech ? this.tech.steps.length : 0; }
  get step() { return this.tech?.steps[this.active]; }

  _computeExtent() {
    const box = new THREE.Box3();
    this.specs.forEach((s, i) => {
      const r = solveScene(s);
      box.union(sceneBounds(r));
    });
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(Math.max(size.x, size.y, size.z) / 2 + 0.25, 0.95);
    const fov = THREE.MathUtils.degToRad(this.stage.camera.fov);
    this.fitDistance = Math.min(7, Math.max(2.6, (radius / Math.sin(fov / 2)) * 1.0));
    this.extentCenter = box.getCenter(new THREE.Vector3());
    this.extentRadius = radius;
  }

  // ---------- керування ----------
  play() {
    if (!this.tech) return;
    if (this.time >= this.duration - 0.01) this.time = 0;
    this._seek = null; this.playing = true; this.emit('play');
  }
  pause() { this.playing = false; this._seek = null; this.emit('pause'); }
  toggle() { this.playing ? this.pause() : this.play(); }
  setSpeed(s) { this.speed = s; this.emit('speed', s); }
  setLoop(on) { this.loop = on; }
  setMode(m) { this.mode = m; this.emit('mode', m); }

  setTime(t) {
    this.time = Math.min(Math.max(t, 0), this.duration);
    this._seek = null;
    this._applyTime();
  }

  /** Плавно перейти до кроку i (час прибуття). */
  goToStep(i, { instant = false } = {}) {
    i = Math.min(Math.max(i, 0), this.stepCount - 1);
    const t = this.timeline[i].arrive;
    this.playing = false;
    if (instant) { this.time = t; this._seek = null; this._applyTime(); this.emit('pause'); return; }
    this._seek = t;
    this.emit('pause');
  }
  next() { const cur = this._arrivedStep(); if (cur < this.stepCount - 1) this.goToStep(cur + 1); }
  prev() { const cur = this._arrivedStep(); this.goToStep(this.time - this.timeline[cur].arrive > 0.05 ? cur : cur - 1); }
  restart() { this.setTime(0); }

  _arrivedStep() {
    let r = 0;
    for (let i = 0; i < this.timeline.length; i++) if (this.timeline[i].arrive <= this.time + 1e-4) r = i;
    return r;
  }

  // ---------- камера ----------
  setView(name, { animate = true } = {}) {
    this.povMode = null;
    if (name === 'povA' || name === 'povB') {
      this.povMode = name;
      const id = name === 'povA' ? 'A' : 'B';
      const q = new THREE.Quaternion(), tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.12);
      this.stage.setPOV(() => {
        const r = this._res?.[id];
        if (!r) return null;
        const f = r.frames.head;
        const off = new THREE.Vector3(0, 0.03, 0.1).applyQuaternion(f);
        q.copy(f).multiply(tilt);
        return { pos: r.joints.head.clone().add(off), quat: q };
      });
      this.emit('view', name);
      return;
    }
    this.stage.setPOV(null);
    this.stage.viewDist = this.fitDistance || this.stage.viewDist;
    this.stage.setView(name, { animate, dist: this.fitDistance });
    this.emit('view', name);
  }

  setOption(k, v) {
    this.opts[k] = v;
    if (k === 'xray') { for (const f of Object.values(this.figs)) f.setXray(v); }
    if (k === 'labels') { for (const f of Object.values(this.figs)) f.setLabelVisible(v); }
    if (k === 'arrows') this.arrowGroup.visible = !!v;
    if (k === 'highlights') this._refreshActive(true);
    if (k === 'ghost') this._applyTime(true);
    this.emit('option', { key: k, value: v });
  }

  // ---------- основний цикл ----------
  _tick(dt, now) {
    if (!this.tech) return;
    this._now = now;
    let changed = false;
    if (this._seek != null) {
      const dir = Math.sign(this._seek - this.time);
      const rate = (dir < 0 ? 2.2 : 1.1) * Math.max(this.speed, 0.5) + 0.2;
      this.time += dir * dt * rate;
      if ((dir > 0 && this.time >= this._seek) || (dir < 0 && this.time <= this._seek) || dir === 0) { this.time = this._seek; this._seek = null; }
      changed = true;
    } else if (this.playing) {
      const prev = this.time;
      this.time += dt * this.speed;
      if (this.mode === 'step') {
        for (let i = 1; i < this.timeline.length; i++) {
          const a = this.timeline[i].arrive;
          if (prev < a - 1e-4 && this.time >= a) { this.time = a; this.playing = false; this.emit('pause'); break; }
        }
      }
      if (this.time >= this.duration) {
        if (this.loop) this.time = 0;
        else { this.time = this.duration; this.playing = false; this.emit('end'); this.emit('pause'); }
      }
      changed = true;
    }
    if (changed) this._applyTime(true);
    for (const f of Object.values(this.figs)) f.tick(now);
    this._followCamera(dt);
    this._updateArrows(now);
  }

  _locate(t) {
    const tl = this.timeline;
    let i = 0;
    for (let k = 0; k < tl.length; k++) if (tl[k].start <= t + 1e-6) i = k;
    return i;
  }

  _applyTime(force = false) {
    if (!this.tech) return;
    const t = this.time;
    const i = this._locate(t);
    const seg = this.timeline[i];
    let I = this.specs[i], J = I, a = 0;
    if (i > 0 && t < seg.arrive) {
      const k = (t - seg.start) / Math.max(seg.arrive - seg.start, 1e-6);
      a = (EASE[seg.ease] || EASE.smooth)(Math.min(Math.max(k, 0), 1));
      I = this.specs[i - 1]; J = this.specs[i];
    }
    try {
      this._res = solveScene(I, J, a);
    } catch (e) {
      if (!this._errShown) { console.error('[Player] помилка пози', this.tech?.id, e); this._errShown = true; }
      return;
    }
    this.figs.A.update(this._res.A);
    this.figs.B.update(this._res.B);
    this._updateGhost(i);
    if (i !== this.active || force === 'refresh') { this.active = i; this._refreshActive(); this.emit('step', i); }
    this.emit('time', { t, duration: this.duration, step: i });
  }

  _updateGhost(i) {
    const mode = this.opts.ghost;
    const j = mode === 'prev' ? i - 1 : i + 1;
    const show = !!mode && j >= 0 && j < this.specs.length;
    for (const id of ['A', 'B']) this.ghosts[id].setVisible(show);
    if (!show) return;
    if (this._ghostKey !== `${j}`) {
      this._ghostKey = `${j}`;
      this._ghostRes = solveScene(this.specs[j]);
    }
    this.ghosts.A.update(this._ghostRes.A);
    this.ghosts.B.update(this._ghostRes.B);
  }

  _refreshActive() {
    this._ghostKey = null;
    const step = this.tech.steps[this.active];
    for (const f of Object.values(this.figs)) f.clearHighlights();
    if (this.opts.highlights && step?.highlights) {
      for (const h of step.highlights) {
        const spec = typeof h === 'string' ? { joint: h } : h;
        const [id, jn] = spec.joint.split('.');
        const color = spec.color || HL_COLORS[spec.kind || (id === 'B' ? 'target' : 'grip')] || HL_COLORS.default;
        const j = jn.replace(/^wrist/, 'hand').replace(/^foot/, 'ankle');
        this.figs[id]?.setHighlight(j, color);
      }
    }
    this._buildArrows(step);
  }

  // ---------- стрілки ----------
  _buildArrows(step) {
    for (const a of this.arrows) { this.arrowGroup.remove(a.group); a.group.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); }
    this.arrows = [];
    for (const spec of step?.arrows || []) {
      const color = spec.color || HL_COLORS[spec.kind || 'force'];
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 10), mat);
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 14), mat);
      shaft.renderOrder = head.renderOrder = 25;
      const group = new THREE.Group();
      group.add(shaft, head);
      this.arrowGroup.add(group);
      this.arrows.push({ spec, group, shaft, head, mat });
    }
  }

  _updateArrows(now) {
    if (!this.arrows.length || !this._res) return;
    const up = new THREE.Vector3(0, 1, 0);
    for (const a of this.arrows) {
      let from, to;
      try { from = resolvePoint(a.spec.from, this._res); to = resolvePoint(a.spec.to, this._res); } catch { continue; }
      const dir = to.clone().sub(from);
      const len = dir.length();
      if (len < 0.02) { a.group.visible = false; continue; }
      a.group.visible = true;
      dir.divideScalar(len);
      const headLen = 0.12;
      const shaftLen = Math.max(len - headLen, 0.01);
      a.shaft.scale.set(1, shaftLen, 1);
      a.shaft.position.copy(from).addScaledVector(dir, shaftLen / 2);
      a.head.position.copy(from).addScaledVector(dir, shaftLen + headLen / 2);
      const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
      a.shaft.quaternion.copy(q); a.head.quaternion.copy(q);
      a.mat.opacity = 0.65 + 0.3 * Math.sin(now * 5);
    }
  }

  // ---------- сліди (траєкторії) ----------
  setTrails(list) { this.trailList = list; this._rebuildTrails(); }
  _rebuildTrails() {
    for (const c of [...this.trailGroup.children]) { this.trailGroup.remove(c); c.geometry.dispose(); c.material.dispose(); }
    if (!this.trailList?.length || !this.tech) return;
    const N = 90;
    const pts = this.trailList.map(() => []);
    for (let k = 0; k <= N; k++) {
      const t = (k / N) * this.duration;
      const i = this._locate(t), seg = this.timeline[i];
      let I = this.specs[i], J = I, a = 0;
      if (i > 0 && t < seg.arrive) { a = (EASE[seg.ease] || EASE.smooth)((t - seg.start) / Math.max(seg.arrive - seg.start, 1e-6)); I = this.specs[i - 1]; J = this.specs[i]; }
      const r = solveScene(I, J, a);
      this.trailList.forEach((name, n) => {
        const [id, jn] = name.split('.');
        pts[n].push(r[id].joints[jn].clone());
      });
    }
    const colors = ['#ffd23f', '#3ee6a8', '#ff4d6d', '#7aa7ff'];
    pts.forEach((p, n) => {
      const g = new THREE.BufferGeometry().setFromPoints(p);
      const m = new THREE.LineBasicMaterial({ color: colors[n % colors.length], transparent: true, opacity: 0.85, depthTest: false });
      const line = new THREE.Line(g, m);
      line.renderOrder = 18;
      this.trailGroup.add(line);
    });
  }

  // ---------- камера: слідкування ----------
  _followCamera(dt) {
    if (!this.opts.follow || !this._res || this.stage.isPOV) return;
    const a = this._res.A.joints.pelvis, b = this._res.B.joints.pelvis;
    const tgt = new THREE.Vector3((a.x + b.x) / 2, Math.min(Math.max((a.y + b.y) / 2 * 0.8 + 0.1, 0.3), 0.85), (a.z + b.z) / 2);
    const cur = this.stage.controls.target;
    const k = 1 - Math.exp(-dt * 3);
    this.stage.shiftTarget(cur.clone().lerp(tgt, k));
  }

  // ---------- для мініатюр/інструментів ----------
  /** Миттєво виставити крок i (повністю прибув) і оновити фігури. */
  showStep(i) {
    this.playing = false; this._seek = null;
    this.time = this.timeline[Math.min(Math.max(i, 0), this.timeline.length - 1)].arrive;
    this._applyTime(true);
  }
  get result() { return this._res; }

  dispose() {
    this._off?.();
    this.stage.setPOV(null);
    for (const f of [...Object.values(this.figs), ...Object.values(this.ghosts)]) f.dispose();
    this._buildArrows(null);
    this.arrowGroup.removeFromParent();
    for (const c of [...this.trailGroup.children]) { c.geometry.dispose(); c.material.dispose(); }
    this.trailGroup.removeFromParent();
  }
}
