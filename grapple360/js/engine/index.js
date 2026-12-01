// Публічний API рушія
export { Stage, VIEW_NAMES } from './stage.js';
export { Player, compileTechnique, HL_COLORS } from './player.js';
export { Figure, FIGHTER_STYLE } from './figure.js';
export { solveScene, normalizePose, resolvePoint, sceneBounds } from './solver.js';
export { mirrorTechnique, mirrorPose } from './mirror.js';
export { renderThumb, disposeThumbs } from './thumbs.js';
export { validateTechnique, validateAll } from './validate.js';
export * as poses from './poses.js';
