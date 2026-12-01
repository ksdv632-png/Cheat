// Мініатюри технік: один спільний offscreen-рендерер (щоб не вичерпати WebGL-контексти).
import * as THREE from 'three';
import { Stage } from './stage.js';
import { Player } from './player.js';
import { sceneBounds } from './solver.js';

let shared = null;
const cache = new Map();
let chain = Promise.resolve();

function ensure(w, h) {
  if (!shared) {
    const stage = new Stage(null, { background: '#0e1624', size: [w, h], pixelRatio: 1, autoStart: false });
    const player = new Player(stage, { ghost: false, labels: false, follow: false });
    shared = { stage, player, w, h };
  }
  if (shared.w !== w || shared.h !== h) { shared.stage.setSize(w, h); shared.w = w; shared.h = h; }
  return shared;
}

/**
 * Рендерить кадр техніки у dataURL (JPEG). Запити виконуються по черзі.
 * @param {object} tech
 * @param {{step?:number, view?:string, w?:number, h?:number, mirror?:boolean, quality?:number, labels?:boolean}} o
 */
export function renderThumb(tech, o = {}) {
  const step = o.step ?? tech.thumb ?? tech.steps.length - 1;
  const view = o.view || 'iso';
  const w = o.w || 480, h = o.h || 300;
  const key = `${tech.id}|${step}|${view}|${w}x${h}|${!!o.mirror}|${o.fit || ''}|${!!o.labels}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  const job = chain.then(() => {
    const { stage, player } = ensure(w, h);
    player.setOption('labels', !!o.labels);
    player.load(tech, { mirror: !!o.mirror });
    player.showStep(step);
    if (o.fit === 'all') {
      stage.frameSphere(player.extentCenter, Math.max(player.extentRadius, 0.9), view);
    } else {
      const box = sceneBounds(player.result);
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      stage.frameSphere(sphere.center, Math.max(sphere.radius, 0.7), view);
    }
    stage.render();
    const url = stage.canvas.toDataURL('image/jpeg', o.quality ?? 0.85);
    cache.set(key, url);
    return url;
  });
  chain = job.catch(() => {});
  return job;
}

export function disposeThumbs() {
  if (shared) { shared.player.dispose(); shared.stage.dispose(); shared = null; }
  cache.clear();
}
