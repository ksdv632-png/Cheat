// Node-loader: мапить bare-специфікатор 'three' та 'three/addons/*' на вендорну копію.
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../js/vendor/three/', import.meta.url));
export async function resolve(specifier, context, next) {
  if (specifier === 'three') return { url: pathToFileURL(root + 'three.module.js').href, shortCircuit: true };
  if (specifier.startsWith('three/addons/')) return { url: pathToFileURL(root + 'addons/' + specifier.slice(13)).href, shortCircuit: true };
  return next(specifier, context);
}
