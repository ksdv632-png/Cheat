// Сторінка техніки: 3D-програвач 360° (Stage + Player), керування, кроки, інфо, прогрес, пов'язані техніки.
import { h, icon, loadCSS, toast } from '../core/dom.js';
import { store } from '../core/store.js';
import { bus } from '../core/events.js';
import { TECHNIQUES, techById, relatedTo, catById, beltById, posById, searchTechniques } from '../data/index.js';
import { ROLES, GI_MODES } from '../data/meta.js';
import { renderRadar, hasRadar } from '../ui/radar.js';
import { buildRelated, buildPrevNext } from '../ui/player-related.js';
import { buildTextSteps } from '../ui/player-steps.js';
import { stopSpeak } from '../core/voice.js';

const STATUSES = [
  { id: 'learning', label: 'Вивчаю', icon: 'book', msg: 'Позначено: вивчаю' },
  { id: 'learned', label: 'Вивчено', icon: 'checkCircle', msg: 'Техніку вивчено! +30 XP', xp: true },
  { id: 'mastered', label: 'Відточено', icon: 'trophy', msg: 'Техніку відточено! +50 XP', xp: true },
];

const raf = () => new Promise((res) => { let done = false; const f = () => { if (!done) { done = true; res(); } }; requestAnimationFrame(f); setTimeout(f, 90); });

function estimateDuration(t) {
  return t.steps.reduce((sum, s, i) => sum + (i === 0 ? 0 : s.dur ?? 1.2) + (s.hold ?? (i === 0 ? 1.0 : 0.9)), 0);
}

// ---------- сторінка «не знайдено» ----------
function notFound(el, id) {
  const words = String(id).replace(/[-_]+/g, ' ');
  let found = [];
  try { found = searchTechniques(words).slice(0, 5); } catch { /* ignore */ }
  const rnd = TECHNIQUES.length ? TECHNIQUES[Math.floor(Math.random() * TECHNIQUES.length)] : null;
  document.title = 'Техніку не знайдено · Grapple360';
  el.append(h('div.page.tp-page',
    h('div.tp-404',
      h('div.tp-404-ic', icon('search', { size: 40 })),
      h('span.eyebrow', 'Помилка 404'),
      h('h1', 'Техніку не знайдено'),
      h('p', 'Схоже, техніки ', h('code', id), ' немає в каталозі — можливо, її перейменували або посилання застаріло.'),
      h('div.row.tp-404-actions',
        h('a.btn.primary', { href: '#/techniques' }, icon('grid', { size: 18 }), 'До каталогу технік'),
        rnd ? h('a.btn', { href: `#/technique/${encodeURIComponent(rnd.id)}` }, icon('dice', { size: 18 }), 'Випадкова техніка') : null,
      ),
      found.length ? h('div.tp-404-sug', h('h3', 'Можливо, ти шукав:'), h('div.row', found.map((t) => h('a.chip', { href: `#/technique/${encodeURIComponent(t.id)}` }, t.name.uk)))) : null,
    )));
}

// ---------- шапка ----------
function buildHead(tech, getCtrl) {
  const cat = catById(tech.category);
  const belt = beltById(tech.belt);
  const posChip = (id, label) => {
    const p = posById(id);
    return h('a.chip.tp-pos', { href: `#/positions?pos=${encodeURIComponent(id)}`, title: `${label} на карті позицій` },
      icon('map', { size: 15 }), h('span', p?.name.uk || id), p?.name.en && p.name.en !== p.name.uk ? h('small', p.name.en) : null);
  };
  const favBtn = h('button.btn.tp-fav', { type: 'button', 'aria-pressed': 'false', onclick: () => {
    const on = store.toggleFavorite(tech.id);
    paintFav();
    toast(on ? 'Додано до вибраного' : 'Прибрано з вибраного', { icon: on ? 'starFill' : 'star', ms: 1500 });
  } });
  const paintFav = () => {
    const on = store.isFavorite(tech.id);
    favBtn.setAttribute('aria-pressed', String(on));
    favBtn.replaceChildren(icon(on ? 'starFill' : 'star', { size: 18 }), h('span', on ? 'У вибраному' : 'Вибране'));
  };
  paintFav();

  const stBtns = STATUSES.map((s) => h('button', { type: 'button', 'aria-pressed': 'false', dataset: { st: s.id }, onclick: () => {
    const cur = store.getProgress(tech.id).status;
    if (cur === s.id) { if (s.id !== 'learning') { store.setStatus(tech.id, 'learning'); toast('Статус знято: знову вивчаєш', { icon: 'book', ms: 1600 }); } return; }
    store.setStatus(tech.id, s.id);
    toast(s.msg, { icon: s.icon, tone: s.xp ? 'gold' : '', ms: 2600 });
  } }, icon(s.icon, { size: 16 }), h('span', s.label)));
  const paintStatus = () => {
    const cur = store.getProgress(tech.id).status;
    stBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.st === cur)));
  };
  paintStatus();
  const offs = [bus.on('store:progress', paintStatus), bus.on('store:favorites', paintFav)];

  const shareBtn = h('button.btn', { type: 'button', title: 'Скопіювати посилання на цей крок і ракурс', onclick: () => {
    const c = getCtrl();
    if (c) c.share(); else navigator.clipboard?.writeText(location.href).then(() => toast('Посилання скопійовано', { icon: 'copy', tone: 'good' }), () => toast('Не вдалося скопіювати', { tone: 'bad' }));
  } }, icon('share', { size: 18 }), h('span', 'Поділитися'));

  const diff = h('span.tp-diff', { title: `Складність ${tech.difficulty} з 5` }, h('span.dots-diff', [1, 2, 3, 4, 5].map((k) => h('i', { class: k <= tech.difficulty ? 'on' : '' }))), h('small', `Складність ${tech.difficulty}/5`));
  const badges = h('div.tp-badges',
    h('span.badge.cat', { style: { '--c': cat?.color } }, cat?.uk || tech.category),
    h('span.tp-belt', h('i.belt-pill', { style: { '--b': belt?.color } }), h('span', `${belt?.uk || tech.belt} пояс`)),
    diff,
    h('span.badge', GI_MODES[tech.gi] || 'Gi / No-Gi'),
    h('span.badge.accent', `Роль: ${(ROLES[tech.role] || tech.role).toLowerCase()}`),
  );
  const route = h('div.tp-route', { 'aria-label': 'Звідки і куди' },
    h('span.tp-route-l', 'Звідки'), posChip(tech.from, 'Початкова позиція'),
    h('span.tp-route-arrow', icon('arrowRight', { size: 18 })),
    h('span.tp-route-l', 'Куди'), posChip(tech.to, 'Результат'),
  );

  const el = h('header.tp-head',
    h('nav.tp-crumbs', { 'aria-label': 'Навігація' }, h('a', { href: '#/techniques' }, icon('chevronLeft', { size: 15 }), 'Усі техніки'), h('span', '/'), h('span', cat?.uk || tech.category)),
    h('div.tp-title-row',
      h('div.tp-titles', h('h1', tech.name.uk), h('div.tp-en', tech.name.en)),
      h('div.tp-actions', favBtn, h('div.tp-seg.status', { role: 'group', 'aria-label': 'Мій прогрес' }, stBtns), shareBtn),
    ),
    h('div.tp-meta', badges, route),
  );
  return { el, destroy: () => offs.forEach((f) => f && f()) };
}

// ---------- інформаційні блоки ----------
function buildInfo(tech) {
  const list = (items, kind) => h('ul.tp-list.' + kind, (items || []).map((x) => h('li', icon(kind === 'good' ? 'checkCircle' : 'x', { size: 18 }), h('span', x))));
  const belt = beltById(tech.belt);
  const toRole = tech.toRole && tech.toRole !== tech.role ? ` · ${(ROLES[tech.toRole] || tech.toRole).toLowerCase()}` : '';
  const dl = h('dl.tp-facts',
    fact('Пояс', h('span.tp-belt', h('i.belt-pill', { style: { '--b': belt?.color } }), belt?.uk || tech.belt)),
    fact('Складність', h('span.dots-diff', [1, 2, 3, 4, 5].map((k) => h('i', { class: k <= tech.difficulty ? 'on' : '' })))),
    fact('Режим', GI_MODES[tech.gi] || '—'),
    fact('Старт', `${posById(tech.from)?.name.uk || tech.from} · ${(ROLES[tech.role] || tech.role).toLowerCase()}`),
    fact('Результат', `${posById(tech.to)?.name.uk || tech.to}${toRole}`),
    fact('Кроків', `${tech.steps.length} · ≈ ${Math.round(estimateDuration(tech))} с`),
  );
  const tags = (tech.tags || []).length ? h('div.tp-tags', tech.tags.map((t) => h('a.chip', { href: `#/techniques?q=${encodeURIComponent(t)}` }, '#' + t))) : null;
  const radar = hasRadar(tech.radar)
    ? h('div.tp-card.tp-radar-card', h('h2', 'Характеристики'), renderRadar(tech.radar), h('p.muted.tp-radar-note', 'Шкала 0–5. Для «Ризику» більше значення — небезпечніше.'))
    : null;
  return h('section.tp-info',
    h('div.tp-info-main',
      h('div.tp-card', h('h2', 'Про техніку'), h('p.tp-summary', tech.summary)),
      h('div.tp-two',
        h('div.tp-card', h('h2', icon('check', { size: 22 }), 'Поради'), list(tech.tips, 'good')),
        h('div.tp-card', h('h2', icon('x', { size: 22 }), 'Типові помилки'), list(tech.mistakes, 'bad')),
      ),
    ),
    h('aside.tp-info-side', radar, h('div.tp-card', h('h2', 'Деталі'), dl, tags)),
  );
}
const fact = (k, v) => h('div', h('dt', k), h('dd', v));

// ---------- завантаження ----------
export async function mount(el, { params, query }) {
  loadCSS('css/pages/technique.css');
  const id = params.id;
  const tech = techById(id);
  if (!tech) { notFound(el, id); return () => {}; }
  document.title = `${tech.name.uk} · Grapple360`;

  let ctrl = null, stage = null, player = null, disposed = false;
  const cleanups = [];
  const head = buildHead(tech, () => ctrl);

  const viewport = h('div.viewport.tp-viewport', { role: 'group', 'aria-label': `3D-перегляд: ${tech.name.uk}` },
    h('div.skeleton-load', h('div.tp-loader', h('i'), h('i'), h('i')), h('span', 'Готуємо 3D-сцену…')));
  const stageEl = h('div.tp-stage', viewport);
  const accsSlot = h('div.tp-accs-slot');
  const colL = h('div.tp-col-l', stageEl, accsSlot);
  const colR = h('div.tp-col-r');
  const page = h('div.page.tp-page', head.el, h('div.tp-main', colL, colR), buildInfo(tech));
  el.append(page);

  // прогрес: перегляд
  try { store.recordView(id); } catch (e) { console.warn('[store]', e); }

  const related = buildRelated(relatedTo(tech), () => import('../engine/index.js').then((m) => m.renderThumb));
  if (related.el) page.append(related.el);
  const pn = buildPrevNext(tech);
  if (pn) page.append(pn);

  // ---- 3D-рушій ----
  const showFallback = (reason, detail) => {
    stage = null;
    viewport.className = 'tp-viewport tp-fallback';
    viewport.replaceChildren(
      h('div.tp-fb-ic', icon('info', { size: 36 })),
      h('h2', reason),
      h('p', detail || 'Ти все одно можеш вивчити техніку за текстовими кроками нижче.'),
      h('div.row', h('button.btn.primary', { type: 'button', onclick: () => window.dispatchEvent(new HashChangeEvent('hashchange')) }, icon('rotate', { size: 18 }), 'Спробувати знову'), h('a.btn', { href: '#/techniques' }, 'До каталогу')),
    );
    stageEl.classList.add('tp-nostage');
    colR.replaceChildren(h('div.tp-card.tp-textmode', h('h2', 'Кроки техніки'), buildTextSteps(tech)));
    page.classList.add('tp-text-only');
  };

  try {
    await raf();
    if (disposed) return () => {};
    const [engine, ui] = await Promise.all([
      import('../engine/index.js'),
      Promise.all([import('../ui/player-controller.js'), import('../ui/player-controls.js'), import('../ui/player-steps.js'), import('../ui/player-shortcuts.js')]),
    ]);
    const [{ Controller }, { buildControls, buildOverlay }, { buildSteps }, { buildHelp, attachShortcuts }] = ui;
    try {
      stage = new engine.Stage(viewport, { autoRotate: false });
    } catch (e) {
      console.warn('[technique] WebGL недоступний:', e);
      showFallback('3D-перегляд недоступний', 'Твій браузер або пристрій не зміг запустити WebGL (апаратне прискорення вимкнено чи не підтримується). Спробуй оновити браузер, увімкнути апаратне прискорення або відкрити сторінку на іншому пристрої.');
      stage = null;
    }
    if (stage) {
      viewport.querySelector('.skeleton-load')?.remove();
      player = new engine.Player(stage);
      ctrl = new Controller({ tech, stage, player, host: stageEl, fxHost: viewport });
      ctrl.start(query || {});

      const overlay = buildOverlay(ctrl);
      const help = buildHelp(ctrl);
      const controls = buildControls(ctrl, { help });
      const steps = buildSteps(ctrl);
      viewport.append(overlay.el);
      stageEl.append(controls.dock, help.el);
      accsSlot.append(controls.accs);
      colR.append(steps.now, steps.list);
      cleanups.push(overlay.destroy, controls.destroy, steps.destroy, attachShortcuts(ctrl, help));

      // повний екран: акордеони переїжджають у картку програвача й згортаються
      let wasFs = false;
      cleanups.push(ctrl.on((s) => {
        if (s.fullscreen === wasFs) return;
        wasFs = s.fullscreen;
        if (s.fullscreen) { controls.setAccsOpen(false); stageEl.append(controls.accs); }
        else { accsSlot.append(controls.accs); controls.setAccsOpen(controls.desk); }
      }));

      // втрата WebGL-контексту
      const lost = h('div.tp-lost', h('b', 'Графічний контекст втрачено'), h('span', 'Браузер звільнив GPU. Натисни, щоб відновити сцену.'), h('button.btn.primary.small', { type: 'button', onclick: () => window.dispatchEvent(new HashChangeEvent('hashchange')) }, 'Відновити'));
      lost.hidden = true;
      viewport.append(lost);
      const onLost = (e) => { e.preventDefault(); lost.hidden = false; };
      stage.canvas.addEventListener('webglcontextlost', onLost);
      cleanups.push(() => stage?.canvas.removeEventListener('webglcontextlost', onLost));

      stage.canvas.setAttribute('aria-label', `${tech.name.uk}: 3D-модель, обертання мишею чи пальцем`);
      stage.canvas.setAttribute('role', 'img');
    }
  } catch (e) {
    console.error('[technique] помилка рушія', e);
    try { ctrl?.dispose(); player?.dispose(); stage?.dispose(); } catch { /* ignore */ }
    ctrl = player = null;
    showFallback('Не вдалося запустити 3D-рушій', `Технічна помилка: ${e?.message || e}. Текстові кроки доступні нижче.`);
  }

  return () => {
    disposed = true;
    stopSpeak();
    for (const f of cleanups) { try { f?.(); } catch (e) { console.error('[cleanup]', e); } }
    try { ctrl?.dispose(); } catch (e) { console.error('[cleanup ctrl]', e); }
    try { player?.dispose(); } catch (e) { console.error('[cleanup player]', e); }
    try { stage?.dispose(); } catch (e) { console.error('[cleanup stage]', e); }
    head.destroy(); related.destroy();
    ctrl = player = stage = null;
  };
}
