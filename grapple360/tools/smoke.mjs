// Смоук-тест застосунку: відкриває кожну сторінку та збирає помилки консолі.
//   node tools/smoke.mjs [route ...]    напр.: node tools/smoke.mjs /techniques /technique/open-closed-guard-kneeling
//   --shot — зберегти скріншоти в /tmp/grapple360-shots/<prefix>page-*.png; --mobile — вузький екран; --prefix=abc_ — префікс файлів
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const shot = args.includes('--shot');
const mobile = args.includes('--mobile');
const prefix = (args.find((a) => a.startsWith('--prefix=')) || '').slice(9);
let routes = args.filter((a) => a.startsWith('/'));
if (!routes.length) routes = ['/', '/techniques', '/technique/open-closed-guard-kneeling', '/positions', '/roll', '/train', '/quiz', '/progress', '/glossary'];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srv = await serve(0, root);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle', '--no-sandbox'] });
const out = path.join(os.tmpdir(), 'grapple360-shots');
fs.mkdirSync(out, { recursive: true });
let bad = 0;
try {
  const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  for (const r of routes) {
    const page = await ctx.newPage();
    const errs = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    page.on('response', (res) => { if (res.status() >= 400 && !/\/(palette|achievements|voice)\.js$|favicon\.ico$/.test(res.url())) errs.push(`HTTP ${res.status()} ${res.url()}`); });
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    await page.goto(`${srv.url}/#${r}`);
    await page.waitForTimeout(1800);
    const title = await page.evaluate(() => document.querySelector('#view h1, #view h2')?.textContent?.trim() || '(без заголовка)');
    const hs = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    const real = errs.filter((e) => !/GPU stall|GL Driver/.test(e));
    console.log(`${real.length ? '✗' : '✓'} ${r}  — ${title}${hs ? '  [горизонтальний скрол!]' : ''}`);
    real.slice(0, 5).forEach((e) => console.log('    ', e));
    if (real.length) bad++;
    if (shot) await page.screenshot({ path: path.join(out, `${prefix}page-${r.replace(/\W+/g, '_') || 'home'}${mobile ? '-m' : ''}.png`), fullPage: false });
    await page.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(shot ? `Знімки: ${out}` : '');
process.exit(bad ? 1 : 0);
