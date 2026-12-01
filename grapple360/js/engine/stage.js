// Сцена three.js: рендерер, татамі, світло, камера з орбітальним керуванням (360°).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const VIEWS = {
  front: [0, 78],
  back: [180, 78],
  left: [90, 78],
  right: [-90, 78],
  top: [0, 3],
  iso: [38, 62],
  low: [20, 88],
};
export const VIEW_NAMES = Object.keys(VIEWS);

function makeMatTexture() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#26354b';
  g.fillRect(0, 0, S, S);
  // плитки 1м (поле 10м)
  const tile = S / 10;
  for (let i = 0; i <= 10; i++) {
    g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.09)';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(i * tile, 0); g.lineTo(i * tile, S); g.stroke();
    g.beginPath(); g.moveTo(0, i * tile); g.lineTo(S, i * tile); g.stroke();
  }
  // центральне коло
  g.strokeStyle = 'rgba(255,122,61,0.55)';
  g.lineWidth = 6;
  g.beginPath(); g.arc(S / 2, S / 2, tile * 2.9, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.10)';
  g.lineWidth = 3;
  g.beginPath(); g.arc(S / 2, S / 2, tile * 1.2, 0, Math.PI * 2); g.stroke();
  // плавне згасання до країв
  g.globalCompositeOperation = 'destination-in';
  const grad = g.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.75, 'rgba(0,0,0,0.85)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export class Stage {
  /**
   * @param {HTMLElement|null} container  елемент, у який додається canvas (null — offscreen, потрібен opts.canvas або створиться сам)
   * @param {object} opts { background?: css-колір (якщо не задано — прозорий), autoRotate, size:[w,h], pixelRatio, autoStart, fov }
   */
  constructor(container, opts = {}) {
    this.opts = { autoRotate: false, autoStart: true, fov: 38, ...opts };
    this.container = container;
    const canvas = opts.canvas || document.createElement('canvas');
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, alpha: opts.background == null, powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(opts.pixelRatio || Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    if (opts.background == null) this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    if (opts.background != null) this.scene.background = new THREE.Color(opts.background);

    this.camera = new THREE.PerspectiveCamera(this.opts.fov, 1.6, 0.05, 60);
    this.target = new THREE.Vector3(0, 0.5, 0);
    this.viewDist = 3.6;
    this._setSpherical(VIEWS.iso[0], VIEWS.iso[1], this.viewDist);

    this._buildEnvironment();

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 9;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.rotateSpeed = 0.9;
    this.controls.zoomSpeed = 0.8;
    this.controls.autoRotate = !!this.opts.autoRotate;
    this.controls.autoRotateSpeed = this.opts.autoRotateSpeed || 1.6;
    this.controls.target.copy(this.target);
    this.controls.addEventListener('start', () => { this._tween = null; this.userInteracting = true; this.emitInteract(); });
    this.controls.addEventListener('end', () => { this.userInteracting = false; });
    this._interactCbs = [];

    this._listeners = new Set();
    this._tween = null;
    this._pov = null;
    this._visible = true;
    this._last = performance.now();
    this._raf = 0;
    this.disposed = false;

    if (opts.size) {
      this.setSize(opts.size[0], opts.size[1]);
    } else if (container) {
      container.appendChild(canvas);
      canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none;';
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(container);
      this.resize();
      if ('IntersectionObserver' in window) {
        this._io = new IntersectionObserver((e) => { this._visible = e[0].isIntersecting; }, { threshold: 0 });
        this._io.observe(container);
      }
    }
    this._loop = this._loop.bind(this);
    if (this.opts.autoStart && !opts.size) this.start();
  }

  onUserInteract(fn) { this._interactCbs.push(fn); }
  emitInteract() { for (const f of this._interactCbs) f(); }

  _buildEnvironment() {
    const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x1b2434, 0.95);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(2.6, 6, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -2.6; key.shadow.camera.right = 2.6;
    key.shadow.camera.top = 2.6; key.shadow.camera.bottom = -2.6;
    key.shadow.camera.near = 1; key.shadow.camera.far = 14;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    key.shadow.radius = 3;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fb0ff, 0.9);
    rim.position.set(-3.5, 2.8, -4);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffb48a, 0.45);
    fill.position.set(-4, 1.5, 3);
    this.scene.add(fill);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(5, 64),
      new THREE.MeshStandardMaterial({ map: makeMatTexture(), transparent: true, roughness: 0.95, metalness: 0, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.renderOrder = -2;
    this.floor = floor;
    this.scene.add(floor);

    this.root = new THREE.Group();
    this.scene.add(this.root);
  }

  _setSpherical(azDeg, polarDeg, dist) {
    const az = THREE.MathUtils.degToRad(azDeg), po = THREE.MathUtils.degToRad(polarDeg);
    this.camera.position.set(
      this.target.x + dist * Math.sin(po) * Math.sin(az),
      this.target.y + dist * Math.cos(po),
      this.target.z + dist * Math.sin(po) * Math.cos(az),
    );
    this.camera.lookAt(this.target);
  }

  setSize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  resize() {
    if (!this.container) return;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (w < 2 || h < 2) return;
    this.setSize(w, h);
    // На вузьких екранах трохи відсуваємо камеру
    this._aspectFit();
  }

  _aspectFit() {
    // нічого: орбіта сама тримає дистанцію; метод залишено для розширення
  }

  /** Плавний перехід камери до іменованого виду (front/back/left/right/top/iso/low). */
  setView(name, { animate = true, dist = null } = {}) {
    const v = VIEWS[name] || VIEWS.iso;
    this._pov = null;
    this.controls.enabled = true;
    this.camera.fov = this.opts.fov; this.camera.updateProjectionMatrix();
    const d = dist || this.viewDist;
    const az = THREE.MathUtils.degToRad(v[0]), po = THREE.MathUtils.degToRad(v[1]);
    const toPos = new THREE.Vector3(
      this.target.x + d * Math.sin(po) * Math.sin(az),
      this.target.y + d * Math.cos(po),
      this.target.z + d * Math.sin(po) * Math.cos(az),
    );
    this.moveCamera(toPos, this.target.clone(), animate ? 750 : 0);
  }

  moveCamera(toPos, toTarget, ms = 700) {
    if (!ms) {
      this.camera.position.copy(toPos); this.controls.target.copy(toTarget); this.target.copy(toTarget);
      this.camera.lookAt(toTarget); this.controls.update(); this._tween = null; return;
    }
    this._tween = {
      t0: performance.now(), ms,
      fromPos: this.camera.position.clone(), toPos: toPos.clone(),
      fromTarget: this.controls.target.clone(), toTarget: toTarget.clone(),
    };
  }

  /** Вид від першої особи: provider() -> {pos: Vector3, quat: Quaternion} або null для виходу. */
  setPOV(provider, fov = 72) {
    if (!provider) { this._pov = null; this.controls.enabled = true; this.camera.fov = this.opts.fov; this.camera.updateProjectionMatrix(); return; }
    this._pov = provider;
    this._tween = null;
    this.controls.enabled = false;
    this.camera.fov = fov; this.camera.updateProjectionMatrix();
  }

  get isPOV() { return !!this._pov; }

  /** Зсуває ціль орбіти (і камеру разом з нею), зберігаючи відносний ракурс. */
  shiftTarget(newTarget) {
    if (this._pov) return;
    const delta = newTarget.clone().sub(this.controls.target);
    this.controls.target.add(delta);
    this.target.copy(this.controls.target);
    this.camera.position.add(delta);
    if (this._tween) { this._tween.toPos.add(delta); this._tween.toTarget.add(delta); this._tween.fromPos.add(delta); this._tween.fromTarget.add(delta); }
  }

  addFrameListener(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }

  start() { if (!this._raf && !this.disposed) { this._last = performance.now(); this._raf = requestAnimationFrame(this._loop); } }
  stop() { cancelAnimationFrame(this._raf); this._raf = 0; }

  _loop(now) {
    this._raf = requestAnimationFrame(this._loop);
    if (!this._visible || document.hidden) { this._last = now; return; }
    const dt = Math.min((now - this._last) / 1000, 0.1);
    this._last = now;
    this.step(dt, now / 1000);
    this.render();
  }

  step(dt, time) {
    if (this._tween) {
      const tw = this._tween;
      const k = Math.min((performance.now() - tw.t0) / tw.ms, 1);
      const e = k * k * (3 - 2 * k);
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, e);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
      this.target.copy(this.controls.target);
      if (k >= 1) this._tween = null;
    }
    for (const fn of this._listeners) fn(dt, time);
    if (this._pov) {
      const p = this._pov();
      if (p) { this.camera.position.copy(p.pos); this.camera.quaternion.copy(p.quat); }
    } else {
      this.controls.update();
    }
  }

  render() { this.renderer.render(this.scene, this.camera); }

  /** Розмістити камеру так, щоб у кадр вліз sphere (для мініатюр). */
  frameSphere(center, radius, viewName = 'iso') {
    const v = VIEWS[viewName] || VIEWS.iso;
    const fovV = THREE.MathUtils.degToRad(this.camera.fov);
    const fovH = 2 * Math.atan(Math.tan(fovV / 2) * this.camera.aspect);
    const dist = (radius / Math.sin(Math.min(fovV, fovH) / 2)) * 1.02;
    this.target.copy(center);
    this.controls.target.copy(center);
    this._pov = null;
    this._setSpherical(v[0], v[1], dist);
    this.controls.update();
    this.viewDist = dist;
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this._ro?.disconnect(); this._io?.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose?.();
      if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { m.map?.dispose?.(); m.dispose?.(); }); }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    this.canvas.remove();
  }
}
