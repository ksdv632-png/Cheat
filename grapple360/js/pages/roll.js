// «Симулятор ролла» (#/roll): гра проти ШІ — обираєш техніку, вона програється в 3D, суперник може контрити.
import { h, icon, loadCSS, toast, shuffle, fmtTime, plural } from '../core/dom.js';
import { store } from '../core/store.js';
import { bus } from '../core/events.js';
import { TECHNIQUES, posById, catById } from '../data/index.js';
import { Stage, Player, poses } from '../engine/index.js';
import { PositionGraph } from '../ui/graph.js';
import { buildModel } from '../ui/graph-model.js';
import { techsFromIn, toRoleOf, normRole, COMPLEMENT, ROLE_NAMES, posName, techName, catColor } from '../ui/techutil.js';

const LEVELS = [
  { id: 'novice', uk: 'Новачок', mod: 0.14, sub: 0.08 },
  { id: 'mid', uk: 'Середній', mod: 0, sub: 0.18 },
  { id: 'pro', uk: 'Профі', mod: -0.14, sub: 0.3 },
];
const MAX_TURNS = 12;
const POS_PTS = { 'knee-on-belly': 2, mount: 4, 'high-mount': 4, 'back-control': 4 };
const POS_GRP = { 'high-mount': 'mount' };
const CAT_PTS = { takedown: 2, sweep: 2, 'guard-pass': 3 };
const SUB_RISK = { 'back-control': 0.9, mount: 0.7, 'high-mount': 0.8, 'north-south': 0.5, 'side-control': 0.45, 'scarf-hold': 0.55, 'knee-on-belly': 0.35 };
const BAD_TOP = new Set(Object.keys(SUB_RISK));
const ESCAPE_TO = { turtle: ['standing', 'standing'], 'front-headlock': ['standing', 'standing'], sprawl: ['standing', 'standing'] };
const UPGRADE = { 'side-control': ['mount', 4], 'knee-on-belly': ['mount', 4], mount: ['back-control', 4], 'high-mount': ['back-control', 4], turtle: ['back-control', 4], 'scarf-hold': ['side-control', 0], 'north-south': ['side-control', 0] };
const SCENES = {
  'standing|standing': () => poses.standingPair(), 'clinch|standing': () => poses.clinchPair(),
  'closed-guard|bottom': () => poses.closedGuard({ bottom: 'A' }), 'closed-guard|top': () => poses.closedGuard({ bottom: 'B' }),
  'mount|top': () => poses.mount({ top: 'A' }), 'mount|bottom': () => poses.mount({ top: 'B' }),
  'side-control|top': () => poses.sideControl({ top: 'A' }), 'side-control|bottom': () => poses.sideControl({ top: 'B' }),
};
const sceneTech = (key) => ({ id: '__scene', name: { uk: 'Позиція' }, steps: [{ title: 'Позиція', pose: SCENES[key]() }] });

const isBad = (pos, role) => (role === 'bottom' && (BAD_TOP.has(pos) || ['back-control', 'turtle', 'front-headlock'].includes(pos)));
const roleTxt = (r) => ROLE_NAMES[r] || r;

function generic(pos, role) {
  const fam = posById(pos)?.family;
  const g = (name, to, toRole, p, category = 'transition', en = '') => ({ generic: true, id: 'g:' + name, name: { uk: name, en }, to, toRole, p, category, difficulty: 2, role });
  if (role === 'standing') return [g('Захват і клінч', 'clinch', 'standing', 0.85), g('Базовий тейкдаун', 'half-guard', 'top', 0.45, 'takedown'), g('Потягнути гард', 'closed-guard', 'bottom', 0.8)];
  if (isBad(pos, role)) return [g('Креветка до гарду', 'open-guard', 'bottom', 0.4, 'escape'), g('Міст і розворот', 'half-guard', 'top', 0.25, 'sweep')];
  if (role === 'top' && fam === 'guard') return [g('Базовий прохід гарду', 'side-control', 'top', 0.45, 'guard-pass'), g('Тиск і відкриття', 'open-guard', 'top', 0.6)];
  if (role === 'bottom' && fam === 'guard') return [g('Базовий свіп', 'half-guard', 'top', 0.45, 'sweep'), g('Закрити гард', 'closed-guard', 'bottom', 0.6)];
  const adv = { 'side-control': ['mount', 'Перейти в маунт'], mount: ['back-control', 'Взяти спину'], 'knee-on-belly': ['mount', 'Перейти в маунт'], turtle: ['back-control', 'Взяти спину'], 'front-headlock': ['turtle', 'Зламати в черепаху'], sprawl: ['front-headlock', 'Хедлок'] }[pos];
  return [adv ? g(adv[1], adv[0], 'top', 0.5) : g('Посилити контроль', pos, role, 0.8), g('Базове добивання', 'tap', 'top', 0.3, 'choke')];
}

function pickDiverse(list, n) {
  const by = new Map();
  for (const t of shuffle(list)) (by.get(t.category) || by.set(t.category, []).get(t.category)).push(t);
  const groups = shuffle([...by.values()]), out = [];
  for (let i = 0; out.length < n && groups.some((g) => g[i]); i++) for (const g of groups) if (g[i] && out.length < n) out.push(g[i]);
  return out;
}

function chance(m, lvl) {
  let p = m.generic ? m.p : 0.92 - 0.11 * (m.difficulty || 3);
  p += lvl.mod * (m.generic ? 1 : 1);
  if (m.to === 'tap' && !m.generic) p -= 0.06;
  const s = m.generic ? 'new' : store.getProgress(m.id).status;
  p += s === 'mastered' ? 0.08 : s === 'learned' ? 0.04 : 0;
  return Math.min(0.95, Math.max(0.1, p));
}
function points(m, prevPos, newPos) {
  let p = CAT_PTS[m.category] || 0;
  const b = POS_PTS[newPos];
  if (b && (POS_GRP[newPos] || newPos) !== (POS_GRP[prevPos] || prevPos)) p += b;
  return newPos === 'tap' ? 0 : p;
}

export async function mount(el, { query = {} } = {}) {
  loadCSS('css/pages/roll.css');
  const rec = () => store.get('roll') || {};
  let lvl = LEVELS.find((l) => l.id === rec().level) || LEVELS[1];
  let coach = !!rec().coach, lines = rec().lines !== false;
  const timers = new Set();
  let alive = true, tick = 0, S = null, opts = [], anim = 0, view = 0;
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (alive) fn(); }, ms); timers.add(t); return t; };

  // ---- DOM ----
  const scoreMe = h('b', '0'), scoreOpp = h('b', '0'), turnEl = h('b'), timeEl = h('b', '00:00'), chainEl = h('b', '0');
  const stateEl = h('div.roll-state'), flash = h('div.roll-flash', { 'aria-hidden': 'true' }), cap = h('div.roll-cap');
  const live = h('div.sr-only', { 'aria-live': 'polite' });
  const vp = h('div.viewport.roll-vp', flash, cap, stateEl);
  const optsEl = h('div.roll-opts', { role: 'group', 'aria-label': 'Доступні ходи' });
  const logEl = h('ol.roll-log');
  const resultEl = h('div.roll-result', { hidden: true });
  const mapHost = h('div.roll-mapbox');
  const mapCard = h('section.card.roll-card', h('h3', icon('map', { size: 16 }), ' Лінії гри'), mapHost);
  const lvlChips = h('div.roll-chips', LEVELS.map((l) => h('button.chip', { type: 'button', 'aria-pressed': String(l === lvl), onclick: () => setLevel(l) }, l.uk)));
  const coachBtn = h('button.chip', { type: 'button', 'aria-pressed': String(coach), onclick: () => { coach = !coach; coachBtn.setAttribute('aria-pressed', String(coach)); save(); renderOpts(); } }, icon('brain', { size: 14 }), 'Тренер');
  const linesBtn = h('button.chip', { type: 'button', 'aria-pressed': String(lines), onclick: () => { lines = !lines; linesBtn.setAttribute('aria-pressed', String(lines)); mapCard.hidden = !lines; save(); } }, icon('map', { size: 14 }), 'Лінії');
  const viewBtn = h('button.btn.icon.small.roll-viewbtn', { type: 'button', title: 'Змінити ракурс', 'aria-label': 'Змінити ракурс', onclick: () => { const v = ['iso', 'front', 'top', 'back'][++view % 4]; player.setView(v); } }, icon('rotate', { size: 16 }));
  const replayBtn = h('button.btn.icon.small.roll-viewbtn.r2', { type: 'button', title: 'Повторити анімацію', 'aria-label': 'Повторити анімацію', onclick: () => { if (player.tech?.id !== '__scene') { player.restart(); player.play(); } } }, icon('play', { size: 16 }));
  vp.append(viewBtn, replayBtn);
  const hud = h('div.roll-hud.card',
    h('div.roll-score.me', h('small', 'Ти'), scoreMe), h('div.roll-vs', 'очки'), h('div.roll-score.opp', h('small', 'Суперник'), scoreOpp),
    h('div.roll-meta', h('span', icon('swords', { size: 14 }), ' Хід ', turnEl, `/${MAX_TURNS}`), h('span', icon('timer', { size: 14 }), ' ', timeEl), h('span', icon('flame', { size: 14 }), ' Ланцюг ', chainEl)));
  const newBtn = h('button.btn.small', { type: 'button', onclick: () => start() }, icon('repeat', { size: 15 }), 'Новий ролл');
  const recEl = h('div.roll-rec.muted');
  el.append(h('div.page', h('div.roll',
    h('header.page-head', h('span.eyebrow', 'Гра'), h('h1', 'Симулятор ролла'), h('p', 'Ти — синій. Обирай техніку, дивись її в 3D, а суперник спробує законтрити. Очки як у БЖЖ; тап завершує ролл.')),
    h('div.roll-bar', h('span.muted', 'Суперник:'), lvlChips, h('div.spacer'), coachBtn, linesBtn, newBtn),
    h('div.roll-grid',
      h('div.roll-main', hud, vp, optsEl, resultEl),
      h('aside.roll-side', mapCard, h('section.card.roll-card', h('h3', icon('book', { size: 16 }), ' Ходи'), logEl), recEl)), live)));
  mapCard.hidden = !lines;

  // ---- 3D ----
  let stage = null, player = null;
  try {
    stage = new Stage(vp, { autoRotate: false });
    player = new Player(stage, { ghost: false });
    player.setOption('ghost', false); player.setSpeed(1.5);
  } catch (e) { console.error('[roll] stage', e); player = { load() {}, play() {}, restart() {}, setView() {}, on: () => () => {}, dispose() {}, setSpeed() {}, setOption() {}, pause() {}, goToStep() {} }; }
  const offStep = player.on?.('step', (i) => { const s = player.tech?.steps?.[i]; if (s && player.tech.id !== '__scene') cap.textContent = `${i + 1}/${player.stepCount}. ${s.title || ''}`; });
  let model = null, graph = null;
  try { model = buildModel({ techs: TECHNIQUES }); graph = new PositionGraph(mapHost, { mini: true, controls: false, flow: false, label: 'Міні-карта ліній ролла' }); graph.setModel(model); } catch (e) { console.error('[roll] map', e); }

  function save(extra = {}) { store.update('roll', (r) => ({ ...r, level: lvl.id, coach, lines, ...extra })); }
  function setLevel(l) {
    lvl = l; for (const b of lvlChips.children) b.setAttribute('aria-pressed', String(b.textContent === l.uk));
    save();
    if (S.turn === 0) { renderOpts(); } else toast(`Рівень «${l.uk}» — з наступного ролла`, { icon: 'info' });
  }

  function showScene(pos, role) {
    const k = `${pos}|${role}`;
    if (SCENES[k]) { try { player.load(sceneTech(k), { step: 0, view: 'iso' }); cap.textContent = ''; } catch (e) { console.error(e); } return true; }
    return false;
  }

  // ---- гра ----
  function start() {
    const qp = posById(query.pos) ? query.pos : 'standing';
    const qr = normRole(qp, ['top', 'bottom', 'standing'].includes(query.role) ? query.role : 'standing');
    clearInterval(tick); anim++;
    S = { pos: qp, role: qr, turn: 0, me: 0, opp: 0, chain: 0, best: 0, ok: 0, log: [], trail: [], used: [], over: false, t0: Date.now() };
    resultEl.hidden = true; logEl.replaceChildren(); flash.className = 'roll-flash';
    tick = setInterval(() => { timeEl.textContent = fmtTime((Date.now() - S.t0) / 1000); }, 1000);
    if (!showScene(S.pos, S.role)) { try { player.load(sceneTech('standing|standing'), { step: 0 }); } catch { /* */ } }
    paint(); buildOpts(); renderOpts();
    announce(`Ролл почався. ${posName(S.pos)}, ти ${roleTxt(S.role)}.`);
  }

  function buildOpts() {
    const real = techsFromIn(TECHNIQUES, S.pos, S.role);
    let list = pickDiverse(real, 4);
    if (list.length < 3) list = list.concat(generic(S.pos, S.role).slice(0, 3 - list.length));
    opts = list.map((t) => ({ t, p: chance(t, lvl), tapMove: t.to === 'tap', to: t.to, toRole: t.generic ? normRole(t.to, t.toRole) : toRoleOf(t) }));
    for (const o of opts) o.pts = points(o.t, S.pos, o.to) || 0;
    opts.push({ defend: true, t: { id: 'defend', name: { uk: 'Захист / відновити постуру', en: 'Defend / Recover' }, category: 'escape', difficulty: 1 }, p: 0, pts: 0 });
    const ev = (o) => (o.defend ? 0.15 : o.p * ((o.tapMove ? 12 : o.pts) + 0.5) - (1 - o.p) * (isBad(S.pos, S.role) ? 1 : 0.4));
    const best = opts.filter((o) => !o.defend).sort((a, b) => ev(b) - ev(a))[0];
    if (best) best.best = true;
    if (isBad(S.pos, S.role) && !real.length) opts[opts.length - 1].best = true;
  }

  function renderOpts() {
    optsEl.replaceChildren();
    if (S.over) return;
    opts.forEach((o, i) => {
      const t = o.t, c = catById(t.category);
      const pct = o.defend ? Math.round(defendChance() * 100) : Math.round(o.p * 100);
      optsEl.append(h('button.roll-opt', { type: 'button', class: [o.defend ? 'defend' : '', coach && o.best ? 'best' : ''].join(' '), style: `--c:${o.defend ? 'var(--muted)' : catColor(t.category)}`, onclick: () => choose(i) },
        h('span.roll-opt-top', h('span.kbd', i + 1), o.defend ? icon('shield', { size: 16 }) : h('span.badge.cat', c?.uk || (t.generic ? 'Базова дія' : '')), coach && o.best ? h('span.badge.good', 'Порада') : null,
          !o.defend && (o.tapMove) ? h('span.badge.bad', 'Тап') : o.pts ? h('span.badge.accent', `+${o.pts}`) : null),
        h('b', techName(t)), t.name?.en ? h('small', t.name.en) : null,
        h('span.roll-opt-to', o.defend ? 'Тримати позицію або вибратися' : `→ ${posName(o.to)} · ${roleTxt(o.toRole)}`),
        coach ? h('span.roll-chance', h('span.meter', { style: `--v:${pct / 100}` }, h('i')), `${pct}%`) : h('span.dots-diff', [1, 2, 3, 4, 5].map((k) => h('i', { class: k <= (t.difficulty || 1) ? 'on' : '' })))));
    });
  }

  const defendChance = () => (isBad(S.pos, S.role) ? Math.min(0.9, Math.max(0.15, 0.5 + lvl.mod * 0.8 - (SUB_RISK[S.pos] || 0) * 0.15)) : 0.85);

  function choose(i) {
    if (S.over || !opts[i]) return;
    const o = opts[i], from = { pos: S.pos, role: S.role };
    S.turn++;
    let entry;
    if (o.defend) entry = doDefend(from);
    else entry = doMove(o, from);
    S.log.push(entry);
    S.trail.push({ from: from.pos, to: S.pos, kind: entry.kind === 'ok' ? 'me' : entry.kind === 'fail' ? 'opp' : 'stay', n: S.turn });
    if (entry.xpOk) S.ok++;
    S.best = Math.max(S.best, S.chain);
    if (!S.over && S.turn >= MAX_TURNS) finish(S.me > S.opp ? 'points-win' : S.me < S.opp ? 'points-loss' : 'draw');
    paint(); addLog(entry);
    if (!S.over) { buildOpts(); renderOpts(); }
  }

  function playTech(t, success) {
    if (t.generic || !player.load) return;
    try {
      player.load(t, { step: 0, mirror: !!store.setting('mirror') });
      player.setSpeed(1.6);
      if (!success && t.steps.length > 2) {
        const stop = Math.max(1, Math.floor(t.steps.length * 0.6)), id = ++anim;
        const off = player.on('time', ({ t: tm }) => { if (anim === id && tm >= player.timeline[stop].arrive) { off(); player.pause(); } });
      }
      player.play();
    } catch (e) { console.error('[roll] play', e); }
  }

  function doMove(o, from) {
    const t = o.t, ok = Math.random() < o.p;
    const e = { n: S.turn, name: techName(t), tech: t.generic ? null : t.id, from: from.pos };
    S.used.push(t);
    playTech(t, ok);
    if (ok) {
      S.pos = o.to; S.role = o.toRole; S.chain++; e.kind = 'ok'; e.xpOk = true;
      e.pts = o.pts; S.me += o.pts; e.text = `${e.name} вдався → ${posName(S.pos)}${o.pts ? ` (+${o.pts})` : ''}`;
      if (o.to === 'tap') { S.over = true; e.text = `${e.name} — ТАП! Суперник здається.`; flashMsg('ТАП!', 'win'); finish('tap-win'); return e; }
      flashMsg(o.pts ? `+${o.pts}` : 'Вдалося', 'ok');
      if (S.chain === 3 || S.chain === 5) toast(`Ланцюг ×${S.chain}!`, { icon: 'flame', tone: 'gold' });
      later(() => { if (!S.over || true) showSceneIfStatic(); }, 0);
      return e;
    }
    S.chain = 0; e.kind = 'fail';
    const risk = isBad(from.pos, from.role) ? (SUB_RISK[from.pos] || 0.3) * lvl.sub : 0;
    const c = t.generic ? null : (t.counters || []).map((id) => TECHNIQUES.find((x) => x.id === id)).filter(Boolean);
    const ct = c?.length ? c[Math.floor(Math.random() * c.length)] : null;
    if (ct?.to === 'tap' || Math.random() < risk) { S.over = true; e.text = `${e.name} не вийшов — ${ct ? 'суперник: ' + techName(ct) + ' і ' : ''}тебе затапили.`; flashMsg('Тебе затапили', 'bad'); finish('tap-loss'); return e; }
    if (ct) {
      const np = ct.to, nr = normRole(np, COMPLEMENT[toRoleOf(ct)]);
      const pts = points(ct, from.pos, np); S.pos = np; S.role = nr; S.opp += pts;
      e.pts = -pts; e.text = `${e.name} не вдався. Контра: ${techName(ct)} → ${posName(np)}${pts ? ` (суперник +${pts})` : ''}`;
    } else {
      const r = Math.random();
      let pts = 0, txt = 'Суперник відбив атаку';
      if (t.category === 'takedown') { S.pos = 'standing'; S.role = 'standing'; txt = 'Суперник відбив спролом — знову стійка'; }
      else if (from.role === 'top' && r < 0.3 && t.category !== 'escape') { S.pos = 'half-guard'; S.role = 'bottom'; pts = 2; txt = 'Суперник виконав свіп'; }
      else if (from.role === 'bottom' && r < 0.3 && posById(from.pos)?.family === 'guard') { S.pos = 'side-control'; S.role = 'bottom'; pts = 3; txt = 'Суперник пройшов твій гард'; }
      else if (isBad(from.pos, from.role) && r < 0.3 && UPGRADE[from.pos]) { S.pos = UPGRADE[from.pos][0]; pts = UPGRADE[from.pos][1]; txt = 'Суперник посилив контроль'; }
      S.opp += pts; e.pts = -pts; e.text = `${e.name} не вдався. ${txt}${pts ? ` (суперник +${pts})` : ''}.`;
    }
    flashMsg('Контра!', 'bad');
    later(showSceneIfStatic, 1400);
    return e;
  }

  function showSceneIfStatic() { if (!S) return; if (!player.playing && (player.tech?.id === '__scene' || true)) { /* лишаємо кадр техніки */ } }

  function doDefend(from) {
    const e = { n: S.turn, name: 'Захист / відновлення', kind: 'defend', from: from.pos };
    S.chain = 0;
    const bad = isBad(from.pos, from.role);
    if (Math.random() < defendChance()) {
      if (bad) { const to = ESCAPE_TO[from.pos] || ['open-guard', 'bottom']; S.pos = to[0]; S.role = normRole(to[0], to[1]); e.text = `Ти вибрався → ${posName(S.pos)}.`; flashMsg('Вибрався', 'ok'); showScene(S.pos, S.role); }
      else { e.text = 'Ти переграв позицію — без змін.'; flashMsg('Пауза', 'ok'); }
    } else {
      const sub = Math.random() < (SUB_RISK[from.pos] || 0) * lvl.sub * 0.6;
      if (sub) { S.over = true; e.text = 'Захист не спрацював — тебе затапили.'; flashMsg('Тебе затапили', 'bad'); finish('tap-loss'); return e; }
      const up = UPGRADE[from.pos];
      if (bad && up && Math.random() < 0.35) { S.pos = up[0]; S.opp += up[1]; e.pts = -up[1]; e.text = `Суперник посилив контроль → ${posName(S.pos)}${up[1] ? ` (+${up[1]})` : ''}.`; }
      else e.text = 'Суперник тримає позицію.';
      flashMsg('Не вийшло', 'bad');
    }
    return e;
  }

  function finish(kind) {
    S.over = true; clearInterval(tick); S.best = Math.max(S.best, S.chain);
    const win = kind === 'tap-win' || kind === 'points-win';
    const head = { 'tap-win': 'Перемога тапом!', 'points-win': 'Перемога за очками', 'points-loss': 'Поразка за очками', draw: 'Нічия', 'tap-loss': 'Тебе затапили' }[kind];
    let xp = 5 + S.ok * 3 + (kind === 'tap-win' ? 40 : kind === 'points-win' ? 25 : kind === 'draw' ? 10 : 0) + (S.best >= 3 ? S.best * 3 : 0);
    const lvBefore = store.level();
    try {
      store.update('roll', (r) => ({ ...r, wins: (r.wins || 0) + (win ? 1 : 0), rolls: (r.rolls || 0) + 1, bestChain: Math.max(r.bestChain || 0, S.best), taps: (r.taps || 0) + (kind === 'tap-win' ? 1 : 0), level: lvl.id, coach, lines }));
      store.addXP(xp, 'Симулятор ролла'); store.touchStreak();
    } catch (e) { console.error(e); }
    bus.emit('roll:end', { kind, me: S.me, opp: S.opp, best: S.best });
    toast(`+${xp} XP · ${head}`, { icon: win ? 'trophy' : 'info', tone: win ? 'gold' : '' });
    if (store.level() > lvBefore) toast(`Новий рівень: ${store.level()}!`, { icon: 'sparkles', tone: 'gold' });
    const used = [...new Map(S.used.filter((t) => !t.generic).map((t) => [t.id, t])).values()];
    const text = `Grapple360 · Ролл проти «${lvl.uk}»: ${head}. Очки ${S.me}:${S.opp}, ланцюг ×${S.best}, ${S.turn} ${plural(S.turn, 'хід', 'ходи', 'ходів')}. ${location.origin}${location.pathname}#/roll`;
    resultEl.hidden = false;
    resultEl.className = 'roll-result card ' + (win ? 'win' : kind === 'draw' ? 'draw' : 'loss');
    resultEl.replaceChildren(
      h('h2', head), h('div.roll-rstats', h('span', h('b', `${S.me}:${S.opp}`), 'очки'), h('span', h('b', S.turn), 'ходів'), h('span', h('b', `×${S.best}`), 'ланцюг'), h('span', h('b', `+${xp}`), 'XP')),
      used.length ? h('div.roll-used', h('small.muted', 'Твої прийоми:'), used.map((t) => h('a.chip', { href: `#/technique/${t.id}` }, techName(t)))) : null,
      h('div.row', h('button.btn.primary', { type: 'button', onclick: () => start() }, icon('repeat', { size: 16 }), 'Новий ролл'),
        h('button.btn', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(text); toast('Результат скопійовано', { icon: 'copy' }); } catch { toast(text, { ms: 5000 }); } } }, icon('share', { size: 16 }), 'Поділитися'),
        h('a.btn.ghost', { href: '#/positions' }, 'Карта позицій')));
    optsEl.replaceChildren();
    announce(head);
  }

  function flashMsg(msg, kind) { flash.textContent = msg; flash.className = 'roll-flash'; void flash.offsetWidth; flash.className = `roll-flash show ${kind}`; announce(msg); }
  function announce(t) { live.textContent = t; }
  function addLog(e) {
    logEl.prepend(h('li.roll-log-i', { class: e.kind || '' }, h('span.n', e.n), h('span', e.text)));
    cap.dataset.pos = S.pos;
  }
  function paint() {
    scoreMe.textContent = S.me; scoreOpp.textContent = S.opp; turnEl.textContent = Math.min(S.turn + (S.over ? 0 : 1), MAX_TURNS); chainEl.textContent = S.chain;
    stateEl.replaceChildren(h('span.badge', S.role === 'top' ? 'Ти зверху' : S.role === 'bottom' ? 'Ти знизу' : 'Ви у стійці'), h('b', posName(S.pos)));
    graph?.setTrail(S.trail, S.pos);
    const r = rec(); recEl.textContent = `Перемог: ${r.wins || 0} з ${r.rolls || 0} · найкращий ланцюг ×${r.bestChain || 0}`;
  }

  const onKey = (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) return;
    if (/^[1-5]$/.test(ev.key)) choose(+ev.key - 1);
    else if (ev.key.toLowerCase() === 'n' && S.over) start();
  };
  window.addEventListener('keydown', onKey);
  start();

  return () => {
    alive = false; clearInterval(tick); timers.forEach(clearTimeout); timers.clear(); anim++;
    window.removeEventListener('keydown', onKey);
    try { offStep?.(); } catch { /* */ }
    try { graph?.destroy(); } catch { /* */ }
    try { player.dispose(); } catch { /* */ }
    try { stage?.dispose(); } catch { /* */ }
  };
}
