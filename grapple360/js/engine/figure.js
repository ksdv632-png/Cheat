// Візуалізація бійця-манекена за результатом solver.js
import * as THREE from 'three';
import { DIM, JOINT_NAMES } from './constants.js';

const SPHERE = new THREE.SphereGeometry(1, 22, 16);
const taper = (rt, rb) => new THREE.CylinderGeometry(rt, rb, 1, 16, 1, false);
const GEO = {
  upperArm: taper(0.053, 0.043),
  foreArm: taper(0.043, 0.034),
  thigh: taper(0.09, 0.067),
  shin: taper(0.066, 0.045),
  neck: taper(0.048, 0.055),
  foot: taper(0.043, 0.036),
  belt: new THREE.CylinderGeometry(1, 1, 0.05, 32, 1, true),
};

const _Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _v = new THREE.Vector3();

function placeLimb(mesh, a, b) {
  _d.subVectors(a, b); // +Y (товстий кінець) дивиться на проксимальний суглоб
  const len = _d.length() || 1e-4;
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_Y, _d.divideScalar(len));
  mesh.scale.set(1, len, 1);
}

function rotated(q, x, y, z) {
  return _v.set(x, y, z).applyQuaternion(q);
}

const BONES = [
  ['pelvis', 'waist'], ['waist', 'neck'], ['neck', 'head'],
  ['neck', 'shoulderL'], ['neck', 'shoulderR'], ['pelvis', 'hipL'], ['pelvis', 'hipR'],
  ['shoulderL', 'elbowL'], ['elbowL', 'handL'], ['shoulderR', 'elbowR'], ['elbowR', 'handR'],
  ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['ankleL', 'toeL'],
  ['hipR', 'kneeR'], ['kneeR', 'ankleR'], ['ankleR', 'toeR'],
];

export const FIGHTER_STYLE = {
  A: { top: '#2f6df6', bottom: '#2557cf', belt: '#15171c', label: 'Ти' },
  B: { top: '#f0523f', bottom: '#cc4030', belt: '#f2f2f2', label: 'Суперник' },
};

export class Figure {
  constructor({ top = '#2f6df6', bottom = '#2557cf', skin = '#e9b98f', hair = '#2a1c14', belt = '#15171c', ghost = false, label = null } = {}) {
    this.group = new THREE.Group();
    this.ghost = ghost;
    this.xray = false;
    this._mats = [];
    this._halos = new Map();
    this._baseOpacity = ghost ? 0.2 : 1;

    const mat = (color, extra = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02, ...extra });
      if (ghost) { m.transparent = true; m.opacity = 0.2; m.depthWrite = false; }
      this._mats.push(m);
      return m;
    };
    const mTop = mat(top), mBottom = mat(bottom), mSkin = mat(skin, { roughness: 0.75 });
    const mHair = mat(hair, { roughness: 0.9 }), mBelt = mat(belt, { roughness: 0.5 }), mNose = mat('#d49a74', { roughness: 0.8 });
    this._skinMat = mSkin;

    const add = (geo, m) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = !ghost;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      return mesh;
    };
    const P = (this.p = {});
    P.pelvis = add(SPHERE, mBottom); P.pelvis.scale.set(0.17, 0.115, 0.115);
    P.abdomen = add(SPHERE, mTop); P.abdomen.scale.set(0.15, 0.14, 0.1);
    P.chest = add(SPHERE, mTop); P.chest.scale.set(0.19, 0.17, 0.12);
    P.belt = add(GEO.belt, mBelt); P.belt.scale.set(0.162, 1, 0.112);
    P.neck = add(GEO.neck, mSkin);
    P.head = add(SPHERE, mSkin); P.head.scale.setScalar(DIM.headR);
    P.hair = add(SPHERE, mHair); P.hair.scale.setScalar(DIM.headR + 0.002);
    P.nose = add(SPHERE, mNose); P.nose.scale.setScalar(0.017);
    for (const s of ['L', 'R']) {
      P['upperArm' + s] = add(GEO.upperArm, mTop);
      P['foreArm' + s] = add(GEO.foreArm, mTop);
      P['thigh' + s] = add(GEO.thigh, mBottom);
      P['shin' + s] = add(GEO.shin, mBottom);
      P['foot' + s] = add(GEO.foot, mSkin);
      P['shoulder' + s] = add(SPHERE, mTop); P['shoulder' + s].scale.setScalar(0.064);
      P['elbow' + s] = add(SPHERE, mTop); P['elbow' + s].scale.setScalar(0.047);
      P['hand' + s] = add(SPHERE, mSkin); P['hand' + s].scale.setScalar(0.053);
      P['hip' + s] = add(SPHERE, mBottom); P['hip' + s].scale.setScalar(0.092);
      P['knee' + s] = add(SPHERE, mBottom); P['knee' + s].scale.setScalar(0.07);
      P['ankle' + s] = add(SPHERE, mSkin); P['ankle' + s].scale.setScalar(0.047);
      P['toe' + s] = add(SPHERE, mSkin); P['toe' + s].scale.setScalar(0.038);
    }

    // Скелет для режиму X-ray
    const pos = new Float32Array(BONES.length * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.skeleton = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true, opacity: 0.9 }));
    this.skeleton.renderOrder = 20;
    this.skeleton.frustumCulled = false;
    this.skeleton.visible = false;
    this.group.add(this.skeleton);

    this.labelSprite = null;
    if (label && !ghost) this.setLabel(label, top);
    this.last = null;
  }

  setLabel(text, color = '#2f6df6') {
    if (this.labelSprite) {
      this.group.remove(this.labelSprite);
      this.labelSprite.material.map.dispose();
      this.labelSprite.material.dispose();
      this.labelSprite = null;
    }
    if (!text) return;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 72;
    const x = c.getContext('2d');
    x.fillStyle = 'rgba(8,12,20,0.78)';
    const r = 30;
    x.beginPath(); x.roundRect(8, 8, 240, 56, r); x.fill();
    x.lineWidth = 4; x.strokeStyle = color; x.stroke();
    x.fillStyle = '#fff'; x.font = '700 30px system-ui, sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, 128, 38);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(0.46, 0.13, 1);
    sp.renderOrder = 30;
    this.labelSprite = sp;
    this.group.add(sp);
  }

  setLabelVisible(v) { if (this.labelSprite) this.labelSprite.visible = v; }

  /** Режим просвічування: напівпрозоре тіло + видимий скелет */
  setXray(on) {
    this.xray = on;
    this.skeleton.visible = on && !this.ghost;
    for (const m of this._mats) {
      m.transparent = on || this.ghost;
      m.opacity = on ? 0.28 : this._baseOpacity;
      m.depthWrite = !(on || this.ghost);
      m.needsUpdate = true;
    }
  }

  setVisible(v) { this.group.visible = v; }

  /** Підсвітити суглоб (null колір — вимкнути). */
  setHighlight(joint, color) {
    let h = this._halos.get(joint);
    if (!color) { if (h) h.visible = false; return; }
    if (!h) {
      h = new THREE.Mesh(SPHERE, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
      h.renderOrder = 15;
      h.userData.joint = joint;
      this._halos.set(joint, h);
      this.group.add(h);
    }
    h.material.color.set(color);
    h.visible = true;
    h.scale.setScalar(/^(hand|toe|ankle)/.test(joint) ? 0.095 : 0.12);
    if (this.last) h.position.copy(this.last.joints[joint] || this.last.joints.pelvis);
  }

  clearHighlights() { for (const h of this._halos.values()) h.visible = false; }

  tick(time) {
    const k = 1 + 0.18 * Math.sin(time * 6);
    for (const h of this._halos.values()) {
      if (!h.visible) continue;
      const j = h.userData.joint;
      h.scale.setScalar((j.startsWith('hand') || j.startsWith('toe') || j.startsWith('ankle') ? 0.095 : 0.12) * k);
    }
  }

  update(res) {
    this.last = res;
    const j = res.joints, f = res.frames, P = this.p;
    P.pelvis.position.copy(j.pelvis).addScaledVector(rotated(f.pelvis, 0, 0.02, 0), 1);
    P.pelvis.quaternion.copy(f.pelvis);
    P.abdomen.position.copy(j.waist).addScaledVector(rotated(f.mid, 0, -0.03, 0), 1);
    P.abdomen.quaternion.copy(f.mid);
    P.chest.position.copy(j.waist).lerp(j.neck, 0.52);
    P.chest.quaternion.copy(f.chest);
    P.belt.position.copy(j.pelvis).add(rotated(f.pelvis, 0, 0.1, 0));
    P.belt.quaternion.copy(f.pelvis);
    placeLimb(P.neck, j.neck, j.head);
    P.head.position.copy(j.head);
    P.hair.position.copy(j.head).add(rotated(f.head, 0, 0.013, -0.022));
    P.nose.position.copy(j.head).add(rotated(f.head, 0, -0.006, 0.104));
    for (const s of ['L', 'R']) {
      placeLimb(P['upperArm' + s], j['shoulder' + s], j['elbow' + s]);
      placeLimb(P['foreArm' + s], j['elbow' + s], j['hand' + s]);
      placeLimb(P['thigh' + s], j['hip' + s], j['knee' + s]);
      placeLimb(P['shin' + s], j['knee' + s], j['ankle' + s]);
      placeLimb(P['foot' + s], j['ankle' + s], j['toe' + s]);
      for (const n of ['shoulder', 'elbow', 'hand', 'hip', 'knee', 'ankle', 'toe']) P[n + s].position.copy(j[n + s]);
    }
    if (this.labelSprite) this.labelSprite.position.copy(j.head).add(new THREE.Vector3(0, 0.3, 0));
    for (const [name, h] of this._halos) if (h.visible) h.position.copy(j[name] || j.pelvis);
    if (this.skeleton.visible) {
      const arr = this.skeleton.geometry.attributes.position.array;
      BONES.forEach(([a, b], i) => {
        arr[i * 6] = j[a].x; arr[i * 6 + 1] = j[a].y; arr[i * 6 + 2] = j[a].z;
        arr[i * 6 + 3] = j[b].x; arr[i * 6 + 4] = j[b].y; arr[i * 6 + 5] = j[b].z;
      });
      this.skeleton.geometry.attributes.position.needsUpdate = true;
    }
  }

  dispose() {
    for (const m of this._mats) m.dispose();
    for (const h of this._halos.values()) h.material.dispose();
    this.skeleton.geometry.dispose(); this.skeleton.material.dispose();
    if (this.labelSprite) { this.labelSprite.material.map.dispose(); this.labelSprite.material.dispose(); }
    this.group.removeFromParent();
  }
}

export { JOINT_NAMES };
