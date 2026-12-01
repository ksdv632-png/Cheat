// Рендерить контактний лист техніки (кроки × ракурси) у PNG, який можна переглянути.
//
//   node tools/shots.mjs --file guard-pass.js [--tech knee-slice] [--cams front,iso,top] [--steps all|0,2,4]
//                        [--w 360] [--h 240] [--mirror] [--out /tmp/x.png]
//   node tools/shots.mjs --mod js/data/techniques/_templates.js
//
// У консоль виводиться звіт валідатора та шлях до PNG (відкрий його інструментом Read).
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const get = (k, d = null) => { const i = args.indexOf('--' + k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const has = (k) => args.includes('--' + k);

const params = new URLSearchParams();
for (const k of ['file', 'mod', 'tech', 'cams', 'steps', 'w', 'h', 'fit']) if (get(k)) params.set(k, get(k));
if (has('mirror')) params.set('mirror', '1');

const outDir = path.join(os.tmpdir(), 'grapple360-shots');
fs.mkdirSync(outDir, { recursive: true });
const name = (get('tech') || get('file') || path.basename(get('mod') || 'all')).replace(/[^\w.-]+/g, '_');
const out = get('out') || path.join(outDir, `${name}${has('mirror') ? '-mirror' : ''}.png`);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srv = await serve(0, root);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle', '--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const logs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  await page.goto(`${srv.url}/tools/preview.html?${params}`);
  await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 180000 });
  const report = await page.evaluate(() => window.__report);
  await page.locator('#grid').screenshot({ path: out });
  for (const t of report.techniques || []) {
    const mark = t.errors.length ? '✗' : t.warnings.length ? '△' : '✓';
    console.log(`${mark} ${t.id}`);
    t.errors.forEach((m) => console.log('   ERROR ', m));
    t.warnings.forEach((m) => console.log('   WARN  ', m));
    t.notes.forEach((m) => console.log('   note  ', m));
  }
  if (report.fatal) console.log('FATAL:', report.fatal);
  logs.slice(0, 10).forEach((l) => console.log(l));
  console.log('PNG →', out);
} finally {
  await browser.close();
  srv.close();
}
