// Валідація технік у Node.
//   node tools/validate.mjs                    — усі техніки
//   node tools/validate.mjs guard-pass.js      — один файл із js/data/techniques/
//   node tools/validate.mjs --id armbar-closed — одна техніка за id
// Код виходу 1, якщо є errors.
import './register.mjs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const idIdx = args.indexOf('--id');
const onlyId = idIdx >= 0 ? args[idIdx + 1] : null;
const quiet = args.includes('--quiet');
const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--id');

const { validateAll } = await import('../js/engine/validate.js');
let list;
if (file) {
  const p = file.includes('/') ? path.resolve(file) : path.join(root, 'js/data/techniques', file);
  list = (await import(pathToFileURL(p).href)).default;
} else {
  list = (await import('../js/data/techniques/index.js')).TECHNIQUES;
}
if (onlyId) list = list.filter((t) => t.id === onlyId);

const res = validateAll(list);
let nErr = 0, nWarn = 0;
for (const r of res) {
  nErr += r.errors.length; nWarn += r.warnings.length;
  if (quiet && !r.errors.length && !r.warnings.length) continue;
  const mark = r.errors.length ? '✗' : r.warnings.length ? '△' : '✓';
  console.log(`${mark} ${r.id}`);
  r.errors.forEach((m) => console.log('   ERROR  ', m));
  r.warnings.forEach((m) => console.log('   WARN   ', m));
  if (!quiet) r.notes.forEach((m) => console.log('   note   ', m));
}
console.log(`\nТехнік: ${res.length}, помилок: ${nErr}, попереджень: ${nWarn}`);
process.exit(nErr ? 1 : 0);
