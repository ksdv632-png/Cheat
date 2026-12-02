/* gameplay.js — «99 ночей у лісі»: логіка гри (NF.state, NF.game).
   Власник NF.state. Майже без 3D: лише прості меші частоколу/пасток (за наявності THREE/NF.world).
   Весь видимий гравцю текст — українською. Баланс налаштовується через NF.game.tune (див. TUNE нижче). */
(function () {
'use strict';
const NF = window.NF = window.NF || {};

/* ===================================================================== */
/*  Допоміжне                                                            */
/* ===================================================================== */
const rnd = Math.random;
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const SAVE_KEY = 'nf_save_v1';

function V3(x, y, z) {
  if (typeof THREE !== 'undefined' && THREE.Vector3) return new THREE.Vector3(x || 0, y || 0, z || 0);
  return { x: x || 0, y: y || 0, z: z || 0,
    clone() { return V3(this.x, this.y, this.z); },
    distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); },
    copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; },
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
}
const toast = (m) => NF.emit('ui:toast', m);
const sfx = (name, pos, vol) => { const d = { name }; if (pos) d.pos = pos; if (vol != null) d.vol = vol; NF.emit('sfx', d); };
const posOf = (o) => (o && (o.pos || (typeof o.x === 'number' ? o : null))) || null;
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function heightAt(x, z) { try { return (NF.world && NF.world.heightAt) ? NF.world.heightAt(x, z) || 0 : 0; } catch (e) { return 0; } }
function playerPos() { return (NF.core && NF.core.player && NF.core.player.pos) || null; }
function campPos() { const c = NF.world && NF.world.campPos; return c ? c : V3(0, 0, 0); }
function worldHalf() { return ((NF.world && NF.world.size) || NF.cfg.worldSize || 400) / 2; }

/* ===================================================================== */
/*  ТЮНІНГ БАЛАНСУ (змінюється наживо через NF.game.tune)                */
/* ===================================================================== */
const TUNE = {
  // фази (частки dayLen / nightLen)
  dayFrac: 0.82,        // день від dayLen (решта — сутінки)
  nightFrac: 0.90,      // ніч від nightLen (решта — світанок)
  // виживання (одиниць/с)
  hungerRate: 0.15,     // голод (100 → 0 за ~660 с без їжі)
  hungerDmg: 0.55,      // шкода здоров'ю при голоді 0
  coldDmg: 0.8,         // шкода при теплі 0
  fearDmg: 0.5,         // шкода при страху >= fearDmgAt
  fearDmgAt: 95,
  warmthNightDrop: 0.42, warmthDuskDrop: 0.12, warmthFireGain: 2.2, warmthDayGain: 0.8, warmthDawnDrop: 0.15,
  fearDark: 1.5,        // ріст страху в темряві поза вогнем
  fearFireDrop: 3.0, fearDayDrop: 2.5, fearMonster: 1.6, fearKid: 0.8,
  regen: 0.25, regenFire: 0.35,
  staminaRegen: 20, sprintCost: 14,
  // складність (на кожну ніч понад першу)
  hungerPerNight: 0.004, coldPerNight: 0.005, fuelPerNight: 0.0067,
  // паливо
  fuelPerWood: 25, fuelPerCoal: 60,
  fuelMul: { day: 0.45, dusk: 0.8, night: 1.0, dawn: 0.7 },
  // монстри
  spawnRMin: 45, spawnRMax: 70,
  caps: { low: 6, medium: 10, high: 14 },
  // сон
  threatBase: 14, threatPerNight: 2.55, bossThreatMul: 1.35, sleepDmgScale: 54,
  sleepMinHunger: 40,
  // бій
  critChance: 0.1,
  autoEquip: true,
  autosaveEvery: 30
};

/* ===================================================================== */
/*  Дані: предмети, зброя, багаття, діти                                 */
/* ===================================================================== */
const ITEMS = {
  wood:        { name: 'Дрова', icon: '🪵', desc: 'Паливо для багаття та основа майже всіх виробів.', kind: 'mat' },
  stone:       { name: 'Камінь', icon: '🪨', desc: 'Міцний камінь для знарядь і покращення багаття.', kind: 'mat' },
  fiber:       { name: 'Волокно', icon: '🌿', desc: 'Міцне рослинне волокно: мотузки, пов\'язки, пастки.', kind: 'mat' },
  berry:       { name: 'Ягоди', icon: '🫐', desc: 'Дрібна їжа. Трохи втамовує голод.', kind: 'food' },
  mushroom:    { name: 'Гриби', icon: '🍄', desc: 'Ситні, але інколи неїстівні. Краще варити в супі.', kind: 'food' },
  meat:        { name: 'Сире м\'ясо', icon: '🥩', desc: 'Краще засмажити на багатті. Сирим — ризиковано.', kind: 'food' },
  cooked_meat: { name: 'Смажене м\'ясо', icon: '🍖', desc: 'Ситна їжа: багато голоду і трохи здоров\'я.', kind: 'food' },
  soup:        { name: 'Грибний суп', icon: '🍲', desc: 'Гарячий суп: їжа, тепло, спокій і здоров\'я.', kind: 'food' },
  scrap:       { name: 'Металобрухт', icon: '⚙️', desc: 'Уламки заліза з покинутих таборів. Для пасток і найкращого вогню.', kind: 'mat' },
  coal:        { name: 'Вугілля', icon: '⚫', desc: 'Горить довго й жарко: 60 одиниць палива.', kind: 'mat' },
  ore:         { name: 'Залізна руда', icon: '🔩', desc: 'Руда для загартування зброї біля вогню.', kind: 'mat' },
  cloth:       { name: 'Тканина', icon: '🧵', desc: 'Рідкісна тканина: аптечки, плащ, ліжко.', kind: 'mat' },
  bandage:     { name: 'Пов\'язка', icon: '🩹', desc: 'Відновлює 20 здоров\'я.', kind: 'heal' },
  medkit:      { name: 'Аптечка', icon: '🧰', desc: 'Відновлює 60 здоров\'я і гріє.', kind: 'heal' },
  torch:       { name: 'Смолоскип', icon: '🔥', desc: 'Горить обмежений час; світить, гріє, лякає тварин.', kind: 'tool' },
  axe:         { name: 'Сокира', icon: '🪓', desc: 'Швидко валить дерева. Непогана зброя.', kind: 'tool' },
  pickaxe:     { name: 'Кирка', icon: '⛏️', desc: 'Добуває камінь, руду й вугілля.', kind: 'tool' },
  spear:       { name: 'Спис', icon: '🔱', desc: 'Довгий дострел, пробиває двох ворогів.', kind: 'tool' },
  club:        { name: 'Кийок', icon: '🏏', desc: 'Важкий кийок: дешевий і надійний.', kind: 'tool' },
  cloak:       { name: 'Теплий плащ', icon: '🧥', desc: 'Пасивно: удвічі менше мерзнеш, трохи менша шкода.', kind: 'gear' },
  trap:        { name: 'Пастка', icon: '🪤', desc: 'Ставиться на землю (використати). Б\'є ворога, що підійшов.', kind: 'trap' }
};
const TOOL_IDS = ['club', 'axe', 'spear', 'pickaxe', 'torch'];
const UNIQUE_IDS = ['club', 'axe', 'spear', 'pickaxe', 'cloak'];
const SLOT_ORDER = ['club', 'axe', 'spear', 'pickaxe', 'torch', 'cooked_meat', 'soup', 'berry', 'bandage', 'medkit', 'trap', 'meat', 'mushroom'];
const ITEM_CAP = 99;

// Зброя/інструменти. n* — частка maxHp вузла, що знімається за удар (не залежить від масштабу hp у світі)
const WEAP = {
  fists:   { dmg: 6,  cd: 0.42, reach: 2.0, cone: 0.45, sta: 5,  dur: 0,  targets: 1, node: { tree: 0.10, rock: 0.15, ore: 0 } },
  club:    { dmg: 14, cd: 0.55, reach: 2.4, cone: 0.40, sta: 7,  dur: 70, targets: 2, node: { tree: 0.18, rock: 0.15, ore: 0 } },
  axe:     { dmg: 17, cd: 0.68, reach: 2.4, cone: 0.45, sta: 9,  dur: 80, targets: 1, node: { tree: 0.34, rock: 0.12, ore: 0 } },
  spear:   { dmg: 21, cd: 0.60, reach: 3.5, cone: 0.72, sta: 8,  dur: 55, targets: 2, node: { tree: 0.12, rock: 0.10, ore: 0 } },
  pickaxe: { dmg: 12, cd: 0.70, reach: 2.4, cone: 0.45, sta: 9,  dur: 75, targets: 1, node: { tree: 0.12, rock: 0.38, ore: 0.30 } },
  torch:   { dmg: 7,  cd: 0.50, reach: 2.2, cone: 0.45, sta: 5,  dur: 0,  targets: 1, node: { tree: 0.06, rock: 0.05, ore: 0 } }
};
const TORCH_TIME = 110;       // секунд горіння одного смолоскипа
const SPEAR_IRON_MUL = 1.55;  // залізний наконечник

const FIRE_R    = [9, 12, 15, 19, 24];
const FIRE_MAX  = [160, 220, 300, 400, 520];
const FIRE_BURN = [0.40, 0.52, 0.68, 0.88, 1.12];
const FIRE_COST = {                  // ключ — цільовий рівень
  2: { wood: 10, stone: 4 },
  3: { wood: 16, stone: 12 },
  4: { stone: 20, coal: 8, wood: 12 },
  5: { coal: 15, scrap: 8, stone: 20 }
};

const KID_DEF = [
  { name: 'Тарас',   role: 'Збирач',   text: 'Тарас збиратиме для табору дрова.' },
  { name: 'Марійка', role: 'Збирачка', text: 'Марійка збиратиме ягоди та гриби.' },
  { name: 'Назар',   role: 'Палій',    text: 'Назар підкидатиме паливо у багаття.' },
  { name: 'Соломія', role: 'Лікарка',  text: 'Соломія лікуватиме вас біля табору.' },
  { name: 'Яринка',  role: 'Кухарка',  text: 'Яринка смажитиме м\'ясо й заспокоюватиме всіх.' }
];

const MAX_WALLS = 16;
const MAX_TRAPS = 8;
const WALL_R = 12.5;
const WALL_ORDER = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15];

const MILESTONES = {
  10: { title: 'Перший Рогатий', text: 'Ніч 10. З глибини лісу долинає ревіння: Рогатий вийшов по вашу душу.' },
  25: { title: 'Криваво-червоний місяць', text: 'Ніч 25. Місяць налився кров\'ю. Вовки шаленіють, зграї удвічі більші.' },
  50: { title: 'Безмісячна ніч', text: 'Ніч 50. Місяць зник. Тіні вже не ховаються, їх вдвічі більше.' },
  75: { title: 'Хор Порожніх', text: 'Ніч 75. Порожні співають мертвий хор. Тримай вогонь!' },
  99: { title: 'Володар лісу', text: 'Ніч 99. Остання. Володар лісу прокинувся. Дотягни до світанку!' }
};

/* ===================================================================== */
/*  Стан                                                                 */
/* ===================================================================== */
const S = NF.state = NF.state || {};
let inited = false;
let plan = [], queue = [], spawnTimer = 0, dawnClearT = -1;
let atkCd = 0, atkRecent = 0, saveTimer = 0, lastFireLevel = -1, labelTimer = 0, uiTimer = 0;
let wallMeshes = [], trapMeshes = [], myInteractables = [];
let lastHeldWeapon = 'fists';
let toastGate = {};
let sharedGeo = null;

function freshState() {
  const cp = campPos();
  const fp = V3(cp.x, heightAt(cp.x, cp.z), cp.z);
  return {
    night: 1, phase: 'day', tod: 0.25, time: 0,
    hp: 100, maxHp: 100, hunger: 100, warmth: 100, fear: 0, stamina: 100,
    inv: { wood: 3, fiber: 2, berry: 3 },
    held: 'fists',
    slots: [null, null, null, null, null],
    fire: { pos: fp, level: 1, fuel: FIRE_MAX[0], maxFuel: FIRE_MAX[0], radius: FIRE_R[0], maxRadius: FIRE_R[0], burning: true },
    kids: KID_DEF.map((k, i) => ({ rescued: false, atCamp: false, name: k.name, role: k.role, pos: null, home: null, t: 0, timer: 0 })),
    paused: false, over: false, won: false,
    dur: {}, tier: {}, walls: 0, hasBed: false, torchT: 0, traps: [],
    stats: { kills: 0, nodes: 0, crafted: 0, nightsSlept: 0, damageTaken: 0, bosses: 0, playTime: 0, eaten: 0 },
    deathCause: null, milestone: null, sleeping: false
  };
}
function resetState() {
  const f = freshState();
  Object.keys(S).forEach(k => { delete S[k]; });
  Object.assign(S, f);
}

/* ===================================================================== */
/*  Інвентар                                                             */
/* ===================================================================== */
const count = (id) => (S.inv && S.inv[id]) | 0;
function hasForSlot(id) { return count(id) > 0 || (id === 'torch' && S.torchT > 0); }

function syncSlots() {
  for (let i = 0; i < 5; i++) { const id = S.slots[i]; if (id && !hasForSlot(id)) S.slots[i] = null; }
  for (const id of SLOT_ORDER) {
    if (!hasForSlot(id) || S.slots.indexOf(id) >= 0) continue;
    const e = S.slots.indexOf(null);
    if (e < 0) break;
    S.slots[e] = id;
  }
  if (S.held !== 'fists' && !hasForSlot(S.held) && !(S.held === 'torch' && S.torchT > 0)) S.held = 'fists';
}

function addItem(id, n, quiet) {
  n = n == null ? 1 : n;
  if (!ITEMS[id] || !(n > 0)) return 0;
  n = Math.floor(n);
  const cur = count(id);
  const cap = UNIQUE_IDS.indexOf(id) >= 0 ? 1 : ITEM_CAP;
  const can = Math.min(n, cap - cur);
  if (can <= 0) { if (!quiet) toast('Немає місця: ' + ITEMS[id].name); return 0; }
  S.inv[id] = cur + can;
  if (WEAP[id] && WEAP[id].dur && cur === 0) S.dur[id] = WEAP[id].dur;
  syncSlots();
  if (!quiet) sfx('pickup', null, 0.6);
  NF.emit('inventory:change', { id, n: can });
  return can;
}
function removeItem(id, n) {
  n = n == null ? 1 : n;
  if (!(n > 0) || count(id) < n) return false;
  S.inv[id] -= n;
  if (S.inv[id] <= 0) delete S.inv[id];
  syncSlots();
  NF.emit('inventory:change', { id, n: -n });
  return true;
}
function itemName(id) { return ITEMS[id] ? ITEMS[id].name : id; }
function costText(cost) { return Object.keys(cost).map(k => itemName(k) + ' ×' + cost[k]).join(', '); }

/* ===================================================================== */
/*  Багаття                                                              */
/* ===================================================================== */
function phaseMul() { return TUNE.fuelMul[S.phase] != null ? TUNE.fuelMul[S.phase] : 1; }
function burnRate(phase) {
  const mul = TUNE.fuelMul[phase || S.phase];
  return FIRE_BURN[S.fire.level - 1] * mul * (1 + (S.night - 1) * TUNE.fuelPerNight);
}
function applyFireLevel() {
  const f = S.fire, L = clamp(f.level, 1, 5);
  f.level = L; f.maxFuel = FIRE_MAX[L - 1]; f.maxRadius = FIRE_R[L - 1];
  f.fuel = clamp(f.fuel, 0, f.maxFuel);
  refreshFire();
  try {
    if (NF.core && NF.core.fire && typeof NF.core.fire.setLevel === 'function' && lastFireLevel !== L) NF.core.fire.setLevel(L);
  } catch (e) {}
  lastFireLevel = L;
}
function refreshFire() {
  const f = S.fire;
  const frac = f.maxFuel > 0 ? f.fuel / f.maxFuel : 0;
  f.fuelFrac = frac;
  f.radius = f.burning ? f.maxRadius * (0.65 + 0.35 * clamp(frac * 5, 0, 1)) : 0;
}
function setBurning(b) {
  const f = S.fire;
  if (f.burning === b) return;
  f.burning = b;
  refreshFire();
  NF.emit('fire:change', { burning: b, level: f.level, fuel: f.fuel });
}
function fuelValue(id) { return id === 'coal' ? TUNE.fuelPerCoal : id === 'wood' ? TUNE.fuelPerWood : 0; }
function addFuel(id, n) {
  n = n == null ? 1 : n;
  id = id || 'wood';
  const v = fuelValue(id);
  if (!v) { toast('Це не горить.'); return false; }
  const f = S.fire;
  let used = 0;
  for (let i = 0; i < n; i++) {
    if (count(id) < 1) break;
    if (f.fuel >= f.maxFuel - 1) break;
    if (!removeItem(id, 1)) break;
    f.fuel = Math.min(f.maxFuel, f.fuel + v);
    used++;
  }
  if (!used) {
    if (count(id) < 1) toast('Немає палива: ' + itemName(id) + '.');
    else toast('Багаття вже повне.');
    return false;
  }
  const wasOut = !f.burning;
  if (f.fuel > 0 && wasOut) { setBurning(true); toast('Багаття знову розгорілося!'); }
  refreshFire();
  sfx('fire_add', f.pos);
  return true;
}
function feedFire() {
  const f = S.fire;
  let added = 0;
  for (let i = 0; i < 4; i++) {
    const room = f.maxFuel - f.fuel;
    let id = null;
    if (count('wood') > 0 && room >= 5) id = 'wood';          // вугілля берегти для апгрейдів: палимо лише коли немає дров
    else if (count('coal') > 0 && room >= TUNE.fuelPerCoal * 0.7) id = 'coal';
    if (!id) break;
    if (addFuel(id, 1)) added++; else break;
  }
  if (!added) {
    if (count('wood') + count('coal') === 0) toast('Немає палива. Назбирай дрова (ЛКМ по дереву).');
    else toast('Багаття вже повне.');
  }
  return added > 0;
}
function upgradeFireNow() {
  const f = S.fire;
  f.level = Math.min(5, f.level + 1);
  f.fuel = Math.min(FIRE_MAX[f.level - 1], f.fuel + FIRE_MAX[f.level - 1] * 0.2);
  applyFireLevel();
  if (f.fuel > 0 && !f.burning) setBurning(true);
  sfx('fire_up', f.pos);
  toast('Багаття покращено до рівня ' + f.level + '! Радіус світла: ' + f.maxRadius + ' м.');
  NF.emit('fire:change', { burning: f.burning, level: f.level, fuel: f.fuel });
}
function nearFire(extra) {
  const p = playerPos();
  if (!p) return true; // без рушія (тести) вважаємо, що поруч
  return d2(p, S.fire.pos) <= (Math.max(S.fire.maxRadius * 0.45, 5) + (extra || 0));
}

/* ===================================================================== */
/*  Рецепти                                                              */
/* ===================================================================== */
const RECIPES = [
  { id: 'axe', name: 'Сокира', icon: '🪓', desc: 'Швидко валить дерева, добра й у бою.', cost: { wood: 3, stone: 2, fiber: 2 }, out: { axe: 1 } },
  { id: 'pickaxe', name: 'Кирка', icon: '⛏️', desc: 'Добуває камінь, руду та вугілля.', cost: { wood: 3, stone: 4, fiber: 2 }, out: { pickaxe: 1 } },
  { id: 'spear', name: 'Спис', icon: '🔱', desc: 'Довгий дострел, пробиває двох ворогів.', cost: { wood: 4, stone: 2, fiber: 3 }, out: { spear: 1 } },
  { id: 'club', name: 'Кийок', icon: '🏏', desc: 'Дешева важка зброя, б\'є двох ворогів.', cost: { wood: 5 }, out: { club: 1 } },
  { id: 'torch', name: 'Смолоскип', icon: '🔥', desc: 'Горить ~' + TORCH_TIME + ' с: світло, тепло, менше страху.', cost: { wood: 1, fiber: 2 }, out: { torch: 1 } },
  { id: 'bandage', name: 'Пов\'язка', icon: '🩹', desc: 'Відновлює 20 здоров\'я.', cost: { fiber: 4 }, out: { bandage: 1 } },
  { id: 'medkit', name: 'Аптечка', icon: '🧰', desc: 'Відновлює 60 здоров\'я і зігріває.', cost: { bandage: 2, cloth: 2, mushroom: 1 }, out: { medkit: 1 } },
  { id: 'cooked_meat', name: 'Смажене м\'ясо', icon: '🍖', desc: 'Засмаж сире м\'ясо на багатті.', cost: { meat: 1 }, needsFire: true, out: { cooked_meat: 1 } },
  { id: 'soup', name: 'Грибний суп', icon: '🍲', desc: 'Їжа, тепло, спокій. Вариться біля вогню.', cost: { mushroom: 2, berry: 2 }, needsFire: true, out: { soup: 1 } },
  { id: 'fire_up', icon: '🔥', needsFire: true, effect: 'fire_up',
    get name() { return S.fire && S.fire.level < 5 ? 'Покращити багаття до рівня ' + (S.fire.level + 1) : 'Багаття на максимумі'; },
    get desc() { return S.fire && S.fire.level < 5 ? 'Більший радіус світла (' + FIRE_R[S.fire.level] + ' м), більше палива, безпечніший сон.' : 'Рівень 5: радіус ' + FIRE_R[4] + ' м.'; },
    get cost() { return S.fire && S.fire.level < 5 ? FIRE_COST[S.fire.level + 1] : {}; } },
  { id: 'palisade', name: 'Частокіл', icon: '🛡️', desc: 'Секція огорожі навколо табору: менша шкода й міцніша оборона (до ' + MAX_WALLS + ').', cost: { wood: 8, fiber: 2 }, effect: 'palisade' },
  { id: 'trap', name: 'Пастка', icon: '🪤', desc: 'Ставиться на землю; б\'є ворога, що ступив на неї.', cost: { wood: 3, fiber: 3, scrap: 1 }, out: { trap: 1 } },
  { id: 'bed', name: 'Ліжко в наметі', icon: '🛏️', desc: 'Спальне місце: сон лікує краще й безпечніший.', cost: { cloth: 4, fiber: 4, wood: 4 }, effect: 'bed' },
  { id: 'cloak', name: 'Теплий плащ', icon: '🧥', desc: 'Вдвічі повільніше мерзнеш, менше шкоди.', cost: { cloth: 3, fiber: 3 }, out: { cloak: 1 } },
  { id: 'iron_tip', name: 'Залізний наконечник', icon: '🗡️', desc: 'Загартовує спис біля вогню: +55% шкоди, нова міцність.', cost: { ore: 3, wood: 1, fiber: 2 }, needsFire: true, effect: 'iron_tip' }
];
const RMAP = {};
RECIPES.forEach(r => { RMAP[r.id] = r; });

function recipeBlock(id) {          // додаткові умови понад вартість
  if (id === 'fire_up' && S.fire.level >= 5) return 'Багаття вже максимального рівня.';
  if (id === 'palisade' && S.walls >= MAX_WALLS) return 'Табір уже повністю обгороджено.';
  if (id === 'bed' && S.hasBed) return 'Ліжко вже є.';
  if (id === 'iron_tip') { if (count('spear') < 1) return 'Потрібен спис.'; if (S.tier.spear) return 'Спис уже загартовано.'; }
  const r = RMAP[id];
  if (r && r.out) for (const k of Object.keys(r.out)) if (UNIQUE_IDS.indexOf(k) >= 0 && count(k) > 0) return 'У вас уже є: ' + itemName(k) + '.';
  return null;
}
function craftReason(id) {
  const r = RMAP[id];
  if (!r) return 'Невідомий рецепт.';
  if (S.over) return 'Гру завершено.';
  const b = recipeBlock(id);
  if (b) return b;
  const cost = r.cost || {};
  const miss = [];
  for (const k of Object.keys(cost)) if (count(k) < cost[k]) miss.push(itemName(k) + ' ×' + (cost[k] - count(k)));
  if (miss.length) return 'Не вистачає: ' + miss.join(', ') + '.';
  if (r.needsFire) {
    if (!S.fire.burning) return 'Потрібне палаюче багаття.';
    if (!nearFire(2)) return 'Підійдіть ближче до багаття.';
  }
  return null;
}
const canCraft = (id) => craftReason(id) === null;

function craft(id) {
  const why = craftReason(id);
  if (why) { toast(why); sfx('ui_click'); return false; }
  const r = RMAP[id];
  const cost = r.cost || {};
  for (const k of Object.keys(cost)) removeItem(k, cost[k]);
  if (r.out) {
    for (const k of Object.keys(r.out)) {
      addItem(k, r.out[k], true);
      if (TOOL_IDS.indexOf(k) >= 0 && k !== 'torch' && S.held === 'fists') equip(k);
    }
  }
  switch (r.effect) {
    case 'fire_up': upgradeFireNow(); break;
    case 'palisade': S.walls++; buildWall(S.walls - 1); break;
    case 'bed': S.hasBed = true; break;
    case 'iron_tip': S.tier.spear = 1; S.dur.spear = WEAP.spear.dur; break;
  }
  S.stats.crafted++;
  sfx('craft');
  if (r.effect !== 'fire_up') toast('Створено: ' + (r.name) + '.');
  NF.emit('inventory:change', { id, n: 0, craft: true });
  return true;
}

/* ===================================================================== */
/*  Використання предметів / слоти                                       */
/* ===================================================================== */
function equip(id) {
  if (id !== 'fists' && !hasForSlot(id)) return false;
  if (S.held && S.held !== 'torch' && S.held !== 'fists') lastHeldWeapon = S.held;
  S.held = id;
  NF.emit('equip', id);
  return true;
}
function heal(n) { S.hp = Math.min(S.maxHp, S.hp + n); }
function eat(id) {
  const hunger = { berry: 8, mushroom: 10, meat: 14, cooked_meat: 40, soup: 50 }[id];
  if (S.hunger >= 99.5) { toast('Ви ситі.'); return false; }
  if (!removeItem(id, 1)) return false;
  S.hunger = Math.min(100, S.hunger + hunger);
  S.stats.eaten++;
  sfx('eat');
  if (id === 'cooked_meat') { heal(6); S.warmth = Math.min(100, S.warmth + 5); toast('Ситна страва: +' + hunger + ' ситості.'); }
  else if (id === 'soup') { heal(10); S.warmth = Math.min(100, S.warmth + 25); S.fear = Math.max(0, S.fear - 12); toast('Гарячий суп зігріває зсередини.'); }
  else if (id === 'mushroom' && rnd() < 0.15) { S.hp = Math.max(1, S.hp - 8); toast('Гриб виявився неїстівним! Нудить... (-8 здоров\'я)'); sfx('hurt'); }
  else if (id === 'meat' && rnd() < 0.25) { S.hp = Math.max(1, S.hp - 6); toast('Сире м\'ясо розладнало шлунок (-6 здоров\'я).'); sfx('hurt'); }
  else toast('Ви поїли.');
  return true;
}
function placeTrap() {
  if (S.traps.length >= MAX_TRAPS) { toast('Забагато пасток (макс. ' + MAX_TRAPS + ').'); return false; }
  const p = playerPos();
  let x = 0, z = 6;
  if (p) {
    const fc = (NF.core.player.facing) || { x: 0, z: 1 };
    x = p.x + fc.x * 2; z = p.z + fc.z * 2;
  }
  if (!removeItem('trap', 1)) return false;
  S.traps.push({ x, z });
  makeTrapMesh(x, z);
  sfx('door');
  toast('Пастку встановлено.');
  return true;
}
function useItem(id) {
  if (!id || S.over) return false;
  const it = ITEMS[id];
  if (!it) return false;
  if (id === 'torch') {
    if (S.held === 'torch') { S.held = lastHeldWeapon && hasForSlot(lastHeldWeapon) ? lastHeldWeapon : 'fists'; NF.emit('equip', S.held); return true; }
    if (S.torchT <= 0) {
      if (!removeItem('torch', 1)) return false;
      S.torchT = TORCH_TIME;
      sfx('fire_add', playerPos());
    }
    equip('torch');
    return true;
  }
  if (TOOL_IDS.indexOf(id) >= 0) {
    if (S.held === id) { S.held = 'fists'; NF.emit('equip', 'fists'); return true; }
    return equip(id);
  }
  if (it.kind === 'food') return eat(id);
  if (id === 'bandage') { if (S.hp >= S.maxHp - 0.5) { toast('Здоров\'я повне.'); return false; } removeItem(id, 1); heal(20); sfx('heal'); toast('Пов\'язка: +20 здоров\'я.'); return true; }
  if (id === 'medkit') { if (S.hp >= S.maxHp - 0.5 && S.warmth > 95) { toast('Аптечка зараз не потрібна.'); return false; } removeItem(id, 1); heal(60); S.warmth = Math.min(100, S.warmth + 20); S.fear = Math.max(0, S.fear - 20); sfx('heal'); toast('Аптечка: +60 здоров\'я.'); return true; }
  if (id === 'trap') return placeTrap();
  return false;
}
function use(i) {
  if (typeof i === 'string') return useItem(i);     // UI може передавати id предмета
  i = i | 0;
  if (i < 0 || i > 4) return false;
  return useItem(S.slots[i]);
}
function setSlot(i, id) {
  if (i < 0 || i > 4) return false;
  if (id && !hasForSlot(id)) return false;
  const j = S.slots.indexOf(id);
  if (id && j >= 0) S.slots[j] = S.slots[i];
  S.slots[i] = id || null;
  return true;
}

/* ===================================================================== */
/*  Видобуток / бій                                                      */
/* ===================================================================== */
function weaponDmgMul() { return (1 - Math.max(0, S.fear - 60) / 200); }
function heldStats() { return WEAP[S.held] || WEAP.fists; }
function bestWeaponPower() {
  let p = 0;
  if (count('club')) p = Math.max(p, 8);
  if (count('axe')) p = Math.max(p, 10);
  if (count('spear')) p = Math.max(p, S.tier.spear ? 24 : 14);
  return p;
}
function breakCheck(id) {
  const w = WEAP[id];
  if (!w || !w.dur || !count(id)) return;
  S.dur[id] = (S.dur[id] != null ? S.dur[id] : w.dur) - 1;
  if (S.dur[id] <= 0) {
    removeItem(id, 1);
    delete S.dur[id];
    if (id === 'spear') delete S.tier.spear;
    if (S.held === id) { S.held = 'fists'; NF.emit('equip', 'fists'); }
    toast(itemName(id) + ' зламалася!');
    sfx('hit');
  }
}
const NODE_TOOL = { tree: 'axe', log: 'axe', rock: 'pickaxe', ore: 'pickaxe' };
function nodeTable(type) { return type === 'log' ? 'tree' : type; }

function nodeDrops(node, toolId) {
  const t = node.type;
  const d = {};
  const add = (k, n) => { if (n > 0) d[k] = (d[k] || 0) + n; };
  if (node.loot && typeof node.loot === 'object') {
    for (const k of Object.keys(node.loot)) if (typeof node.loot[k] === 'number' && ITEMS[k]) add(k, node.loot[k]);
  } else if (typeof node.loot === 'string' && ITEMS[node.loot]) add(node.loot, 1);
  else switch (t) {
    case 'tree': add('wood', toolId === 'axe' ? ri(4, 6) : ri(2, 3)); if (rnd() < 0.3) add('fiber', 1); break;
    case 'log': add('wood', toolId === 'axe' ? ri(5, 7) : ri(3, 4)); break;
    case 'rock': add('stone', toolId === 'pickaxe' ? ri(3, 4) : ri(2, 3)); if (rnd() < 0.08) add('ore', 1); break;
    case 'ore': add('ore', ri(1, 2)); if (rnd() < 0.7) add('coal', ri(1, 2)); if (rnd() < 0.3) add('scrap', 1); break;
    case 'bush': add('fiber', ri(2, 3)); if (rnd() < 0.2) add('berry', 1); break;
    case 'berry': add('berry', ri(3, 4)); if (rnd() < 0.3) add('fiber', 1); break;
    case 'mushroom': add('mushroom', ri(1, 2)); break;
    case 'animal': case 'deer': case 'rabbit': add('meat', ri(2, 3)); break;
    default: add('fiber', 1);
  }
  if (t === 'tree' && node.loot && typeof node.loot === 'object' && toolId === 'axe' && d.wood) d.wood += 1;
  return d;
}

// Один удар по вузлу. Повертає {destroyed,drops} або null (не можна).
function hitNode(node, quiet) {
  if (!node || node.alive === false) return null;
  const t = node.type;
  // автовибір інструмента
  let toolId = S.held;
  const need = NODE_TOOL[t];
  if (TUNE.autoEquip && need && count(need) > 0 && S.held !== need) { equip(need); toolId = need; }
  const w = WEAP[toolId] || WEAP.fists;
  const tb = nodeTable(t);
  let frac;
  if (t === 'bush' || t === 'berry' || t === 'mushroom' || t === 'animal' || t === 'deer' || t === 'rabbit') frac = 1;
  else frac = w.node[tb];
  if (frac == null) frac = 0.1;
  if (frac <= 0) {
    if (t === 'ore') toast('Руду добуває лише кирка. Зроби її з дерева, каменю й волокна.');
    return { destroyed: false, blocked: true };
  }
  const maxHp = node.maxHp || node.hp || 30;
  const dmg = frac >= 1 ? maxHp * 2 + 1 : Math.max(1, maxHp * frac * (0.95 + rnd() * 0.1));
  let destroyed = false;
  try { destroyed = !!(NF.world && NF.world.damageNode ? NF.world.damageNode(node, dmg) : ((node.hp -= dmg) <= 0 && (node.alive = false, true))); } catch (e) { destroyed = false; }
  const kind = (tb === 'tree') ? 'chop' : (tb === 'rock' || tb === 'ore') ? 'mine' : 'pickup';
  sfx(kind === 'chop' ? 'chop' : kind === 'mine' ? 'mine' : 'pickup', node.pos);
  if (WEAP[toolId] && WEAP[toolId].dur && (tb === 'tree' || tb === 'rock' || tb === 'ore')) breakCheck(toolId);
  if (!destroyed) return { destroyed: false, kind };
  const drops = nodeDrops(node, toolId);
  const got = {};
  for (const k of Object.keys(drops)) { const n = addItem(k, drops[k], true); if (n) got[k] = n; }
  S.stats.nodes++;
  if (!quiet) {
    const txt = Object.keys(got).map(k => ITEMS[k].icon + ' ' + ITEMS[k].name + ' ×' + got[k]).join('  ');
    if (txt) toast('+ ' + txt);
    sfx('pickup', node.pos, 0.7);
  }
  NF.emit('harvest', { type: t, items: got, node });
  return { destroyed: true, drops: got, kind };
}
function harvest(node) {
  if (!node) {
    const f = findNodeInCone(2.8);
    node = f && f.node;
    if (!node) return null;
  }
  const r = hitNode(node);
  return r && r.destroyed ? r.drops : null;
}

function facingDir() {
  const f = NF.core && NF.core.player && NF.core.player.facing;
  if (f && (f.x || f.z)) { const l = Math.hypot(f.x, f.z) || 1; return { x: f.x / l, z: f.z / l }; }
  return { x: 0, z: 1 };
}
function findNodeInCone(reach, cone) {
  const p = playerPos();
  if (!p || !NF.world || !NF.world.nodes) return null;
  const fd = facingDir();
  cone = cone == null ? 0.4 : cone;
  let best = null, bd = 1e9;
  const nodes = NF.world.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n || n.alive === false || !n.pos) continue;
    const dx = n.pos.x - p.x, dz = n.pos.z - p.z;
    const rr = reach + (n.radius || 0.6);
    if (Math.abs(dx) > rr || Math.abs(dz) > rr) continue;
    const dist = Math.hypot(dx, dz);
    if (dist > rr) continue;
    if (dist > 1.4 + (n.radius || 0.6)) { const cs = (dx * fd.x + dz * fd.z) / (dist || 1); if (cs < cone) continue; }
    if (dist < bd) { bd = dist; best = n; }
  }
  return best ? { node: best, dist: bd } : null;
}
function monstersAliveList() {
  const l = NF.monsters && NF.monsters.list;
  if (!l) return [];
  const out = [];
  for (let i = 0; i < l.length; i++) if (l[i] && l[i].alive !== false && l[i].pos) out.push(l[i]);
  return out;
}

function attack() {
  if (S.over || S.paused) return false;
  if (atkCd > 0) return false;
  const p = playerPos();
  let w = heldStats();
  const fd = facingDir();
  // цілі: монстри в конусі
  const hits = [];
  if (p) {
    for (const m of monstersAliveList()) {
      const dx = m.pos.x - p.x, dz = m.pos.z - p.z, dist = Math.hypot(dx, dz);
      if (dist > w.reach + 0.9) continue;
      const cs = dist < 1.2 ? 1 : (dx * fd.x + dz * fd.z) / (dist || 1);
      if (cs < w.cone) continue;
      hits.push({ m, dist, dx, dz });
    }
    hits.sort((a, b) => a.dist - b.dist);
  }
  let nodeTarget = null;
  if (!hits.length) nodeTarget = findNodeInCone(w.reach + 0.4);
  // автоперемикання на потрібний інструмент ДО витрати витривалості
  if (!hits.length && nodeTarget && TUNE.autoEquip) {
    const need = NODE_TOOL[nodeTarget.node.type];
    if (need && count(need) > 0 && S.held !== need) { equip(need); w = heldStats(); }
  }
  const sta = w.sta;
  if (S.stamina < sta * 0.4) { if (!toastGate.sta || toastGate.sta < S.stats.playTime - 3) { toast('Бракує сил — відсапайтесь.'); toastGate.sta = S.stats.playTime; } return false; }
  const staMul = S.stamina >= sta ? 1 : 0.6;
  S.stamina = Math.max(0, S.stamina - sta);
  atkCd = w.cd; atkRecent = 0.6;
  const kind = hits.length ? 'attack' : (nodeTarget ? ((nodeTable(nodeTarget.node.type) === 'tree') ? 'chop' : (nodeTarget.node.type === 'rock' || nodeTarget.node.type === 'ore') ? 'mine' : 'gather') : 'attack');
  NF.emit('swing', { held: S.held, kind });
  sfx('swing', p);
  if (hits.length) {
    const n = Math.min(w.targets, hits.length);
    let base = w.dmg * (S.held === 'spear' && S.tier.spear ? SPEAR_IRON_MUL : 1);
    for (let i = 0; i < n; i++) {
      const h = hits[i];
      let dmg = base * weaponDmgMul() * staMul * (0.9 + rnd() * 0.2);
      if (rnd() < TUNE.critChance) dmg *= 1.6;
      const l = Math.hypot(h.dx, h.dz) || 1;
      const dir = V3(h.dx / l, 0, h.dz / l);
      try { if (NF.monsters && NF.monsters.damage) NF.monsters.damage(h.m, dmg, dir); } catch (e) {}
      NF.emit('hit', { target: 'monster', type: h.m.type, dmg, pos: h.m.pos });
      sfx('hit', h.m.pos);
    }
    breakCheck(S.held);
    return true;
  }
  if (nodeTarget) {
    const r = hitNode(nodeTarget.node);
    if (r) NF.emit('hit', { target: 'node', type: nodeTarget.node.type, destroyed: !!r.destroyed, pos: nodeTarget.node.pos });
    return true;
  }
  return true; // промах
}

/* ===================================================================== */
/*  Оборона й сон                                                        */
/* ===================================================================== */
function kidsAtCamp() { return S.kids.filter(k => k.rescued && k.atCamp).length; }
function threatFor(n) {
  let t = TUNE.threatBase + TUNE.threatPerNight * n;
  if (n % 10 === 0) t *= TUNE.bossThreatMul;
  return t;
}
function defense() {
  const parts = {
    fire: [24, 38, 54, 74, 100][S.fire.level - 1],
    walls: S.walls * 3.2,
    kids: kidsAtCamp() * 7,
    weapon: bestWeaponPower(),
    traps: Math.min(S.traps.length, 8) * 3
  };
  const power = parts.fire + parts.walls + parts.kids + parts.weapon + parts.traps;
  const threat = threatFor(S.night);
  return { power, parts, threat, ratio: threat / Math.max(1, power) };
}
function sleepFireLevelReq(n) { return Math.min(5, 1 + Math.floor(n / 20)); }
function remainingNight() {
  if (S.phase === 'night') return Math.max(0, phaseDur('night') - S.time);
  if (S.phase === 'dusk') return Math.max(0, phaseDur('dusk') - S.time) + phaseDur('night');
  return 0;
}
function canSleep() {
  if (S.over) return { ok: false, msg: 'Гру завершено.' };
  if (S.phase !== 'night' && S.phase !== 'dusk') return { ok: false, msg: 'Спати можна лише ввечері або вночі.' };
  if (S.night >= NF.cfg.maxNights) return { ok: false, msg: 'Остання ніч: Володар лісу не дасть заснути. Дотягни до світанку!' };
  const f = S.fire, p = playerPos();
  if (p && d2(p, f.pos) > 16) return { ok: false, msg: 'Спати можна лише в таборі.' };
  if (!f.burning) return { ok: false, msg: 'Багаття не горить: без вогню спати смертельно небезпечно.' };
  const need = sleepFireLevelReq(S.night);
  if (f.level < need) return { ok: false, msg: 'Для сну на ніч ' + S.night + ' потрібне багаття рівня ' + need + '+ (зараз ' + f.level + ').' };
  const rem = remainingNight();
  const fuelNeed = burnRate('night') * rem * (S.phase === 'dusk' ? 1 : 1) + 8;
  if (f.fuel < fuelNeed) return { ok: false, msg: 'Паливо не витримає до ранку: потрібно ще ~' + Math.ceil((fuelNeed - f.fuel) / TUNE.fuelPerWood) + ' дров.' };
  if (S.hunger < TUNE.sleepMinHunger) return { ok: false, msg: 'Ви надто голодні, щоб заснути. Поїжте.' };
  for (const m of monstersAliveList()) {
    if (d2(m.pos, f.pos) < Math.max(26, f.maxRadius + 6)) return { ok: false, msg: 'Поруч вороги — не до сну!' };
  }
  return { ok: true, msg: '' };
}
function sleep() {
  const c = canSleep();
  if (!c.ok) { toast(c.msg); sfx('ui_click'); return false; }
  const rem = remainingNight();
  const n = S.night, f = S.fire;
  if (S.phase === 'dusk') { S.phase = 'night'; S.time = 0; announceNight(); }
  const D = defense();
  const r = D.ratio;
  const lines = [];
  // паливо
  let fuelUsed = burnRate('night') * rem * (r > 0.9 ? 1.15 : 1);
  f.fuel = Math.max(0, f.fuel - fuelUsed);
  // шкода
  let dmg = r > 0.55 ? (r - 0.55) * TUNE.sleepDmgScale * (0.55 + rnd()) : 0;
  if (S.hasBed) dmg *= 0.85;
  if (count('cloak')) dmg *= 0.92;
  let healAmt = (r < 0.6 ? 28 : r < 0.9 ? 12 : 0) * (S.hasBed ? 1.4 : 0.8);
  // голод
  const hungerCost = TUNE.hungerRate * rem * 0.55 * (1 + (n - 1) * TUNE.hungerPerNight);
  S.hunger = Math.max(0, S.hunger - hungerCost);
  S.warmth = Math.min(100, Math.max(S.warmth, 55) + (S.hasBed ? 35 : 20));
  S.fear = Math.max(0, S.fear - 60);
  S.sleeping = true;
  NF.emit('sleep', { night: n, phase: 'start', ratio: r, remaining: rem });
  let newHp = S.hp + healAmt - dmg;
  if (r > 0.9) {
    lines.push('Вовки кружляли довкола табору.');
    // втрата їжі
    if (r > 1.0 && rnd() < 0.6) {
      const foods = ['cooked_meat', 'meat', 'berry', 'mushroom', 'soup'].filter(id => count(id) > 0);
      if (foods.length) { const id = foods[ri(0, foods.length - 1)]; const k = Math.min(count(id), ri(1, 2)); removeItem(id, k); lines.push('Хтось поцупив ' + itemName(id) + ' ×' + k + '.'); }
    }
    if (r > 1.2 && rnd() < 0.5) { const lose = Math.min(f.fuel, 15 + n * 0.3); f.fuel -= lose; lines.push('Частину палива розкидано.'); }
  }
  // випадкова подія уві сні
  if (rnd() < 0.3) {
    const roll = rnd();
    if (roll < 0.35) { const k = ri(1, 2); addItem('cloth', k, true); lines.push('Уві сні Тінь залишила біля намету клапоть тканини (+' + k + ').'); }
    else if (roll < 0.6) { addItem('coal', 2, true); lines.push('Прокинулись від тріску: у попелі знайшли вугілля (+2).'); }
    else if (roll < 0.8) { S.fear = Math.min(100, S.fear + 25); lines.push('Вам наснився білий олень. Прокинулись у холодному поту.'); }
    else { addItem('berry', 3, true); lines.push('Вранці біля намету лежать ягоди — хтось лишив дарунок (+3).'); }
  }
  if (newHp <= 0) {
    if (r >= 1.7) {
      S.hp = 0; S.sleeping = false;
      die('Вас розірвали уві сні: оборона табору не витримала ночі ' + n + '.');
      return true;
    }
    newHp = 4;
    lines.push('Ледве вціліли!');
  }
  S.hp = clamp(newHp, 1, S.maxHp);
  if (dmg > 1) lines.push('Нічний напад: -' + Math.round(dmg) + ' здоров\'я.');
  if (healAmt > 1) lines.push('Сон лікує: +' + Math.round(healAmt) + '.');
  if (f.fuel <= 0) setBurning(false);
  refreshFire();
  S.stats.nightsSlept++;
  S.stats.damageTaken += dmg;
  try { if (NF.monsters && NF.monsters.clear) NF.monsters.clear(); } catch (e) {}
  plan = []; queue = [];
  S.sleeping = false;
  toast('Ви проспали ніч ' + n + '. Оборона ' + Math.round(D.power) + ' проти загрози ' + Math.round(D.threat) + '. ' + lines.join(' '));
  NF.emit('sleep', { night: n, phase: 'end', ratio: r, damage: dmg, lines });
  sfx('door');
  beginDawn(true);
  return true;
}

/* ===================================================================== */
/*  Цикл дня/ночі                                                        */
/* ===================================================================== */
function phaseDur(ph) {
  const dl = NF.cfg.dayLen, nl = NF.cfg.nightLen;
  switch (ph) {
    case 'day': return dl * TUNE.dayFrac;
    case 'dusk': return dl * (1 - TUNE.dayFrac);
    case 'night': return nl * TUNE.nightFrac;
    default: return nl * (1 - TUNE.nightFrac);
  }
}
// tod: 0=північ, 0.25=схід, 0.5=південь, 0.75=захід
function computeTod() {
  const f = clamp(S.time / phaseDur(S.phase), 0, 1);
  let t;
  switch (S.phase) {
    case 'day':  t = 0.25 + f * 0.45; break;     // 0.25 → 0.70
    case 'dusk': t = 0.70 + f * 0.10; break;     // 0.70 → 0.80
    case 'night': t = 0.80 + f * 0.40; break;    // 0.80 → 1.20
    default: t = 1.20 + f * 0.05; break;   // 0.20 → 0.25
  }
  return t % 1;
}
function darkness() { return S.phase === 'night' ? 1 : S.phase === 'dusk' ? 0.4 : S.phase === 'dawn' ? 0.3 : 0; }
function isBossNight(n) { return n % 10 === 0 && n <= 90; }

function announceNight() {
  const n = S.night;
  NF.emit('night:start', n);
  sfx('night_bell');
  const ms = MILESTONES[n];
  if (ms) {
    S.milestone = { night: n, title: ms.title, text: ms.text };
    toast(ms.text);
    NF.emit('milestone', { night: n, title: ms.title, text: ms.text });
  } else if (isBossNight(n)) {
    toast('Ніч ' + n + '. Рогатий повернувся: сильніший і лютіший!');
  } else if (n === 1) {
    toast('Настала ніч. Тримайтеся біля багаття та підкидайте дрова!');
  } else {
    toast('Ніч ' + n + ' з ' + NF.cfg.maxNights + '.');
  }
}
function startNight() {
  S.phase = 'night'; S.time = 0;
  announceNight();
  planNight(S.night);
  spawnTimer = 1;
  S.fear = Math.min(100, S.fear + 3);
}
function planNight(n) {
  plan = []; queue = [];
  const dur = phaseDur('night');
  const final = n >= NF.cfg.maxNights;
  const W = Math.min(9, 2 + Math.floor(n / 9)) + (final ? 2 : 0);
  let wolfMul = 1, shadeMul = 1, hollowMul = 1;
  if (n === 25) wolfMul = 1.5;
  if (n === 50) shadeMul = 2;
  if (n === 75) hollowMul = 2;
  const bossWave = (isBossNight(n) || final) ? Math.floor(W / 2) : -1;
  for (let k = 0; k < W; k++) {
    const t = 5 + (dur - 28) * (k / W) + rnd() * 3;
    const groups = [];
    const wolves = Math.round(clamp(2 + Math.floor(n / 6) + (rnd() < 0.4 ? 1 : 0), 2, 9) * wolfMul);
    groups.push({ type: 'wolf', count: wolves });
    if (n >= 5 && rnd() < clamp(0.35 + n * 0.01, 0, 0.9)) {
      groups.push({ type: 'shade', count: Math.max(1, Math.round(clamp(1 + Math.floor((n - 5) / 20), 1, 4) * shadeMul)) });
    }
    if (n >= 12 && rnd() < clamp(0.25 + n * 0.004, 0, 0.8)) {
      groups.push({ type: 'hollow', count: Math.max(1, Math.round(clamp(1 + Math.floor((n - 12) / 30), 1, 3) * hollowMul)) });
    }
    if (k === bossWave) groups.push({ type: 'stag', count: 1, boss: true });
    if (final && k === 1) groups.push({ type: 'stag', count: 1, boss: true, final: true });
    plan.push({ t, groups, idx: k });
  }
  // нові вороги гарантовано з'являються в ніч свого дебюту
  const has = (ty) => plan.some(w => w.groups.some(g => g.type === ty));
  if (n === 5 && !has('shade')) plan[plan.length - 1].groups.push({ type: 'shade', count: 1 });
  if (n === 12 && !has('hollow')) plan[plan.length - 1].groups.push({ type: 'hollow', count: 1 });
  plan.sort((a, b) => a.t - b.t);
}
function enqueueWave(w) {
  const ang = rnd() * Math.PI * 2;
  let first = true;
  for (const g of w.groups) {
    const a = g.type === 'wolf' ? ang : rnd() * Math.PI * 2;
    for (let i = 0; i < g.count; i++) queue.push({ type: g.type, ang: a + (rnd() - 0.5) * 0.5, r: TUNE.spawnRMin + rnd() * (TUNE.spawnRMax - TUNE.spawnRMin), boss: !!g.boss, final: !!g.final });
    if (g.type === 'wolf' && first) { sfx('wolf_howl'); first = false; }
    if (g.type === 'shade') sfx('shade_whisper');
  }
  if (w.idx === 0 && S.night > 1 && S.night % 10 !== 0) toast('З лісу чути виття…');
}
function monsterCap() { return TUNE.caps[NF.cfg.quality] || TUNE.caps.medium; }
function spawnOne(q) {
  if (!NF.monsters || !NF.monsters.spawn) return null;
  const c = S.fire.pos;
  const half = worldHalf() - 8;
  const x = clamp(c.x + Math.cos(q.ang) * q.r, -half, half);
  const z = clamp(c.z + Math.sin(q.ang) * q.r, -half, half);
  const pos = V3(x, heightAt(x, z), z);
  let m = null;
  try { m = NF.monsters.spawn(q.type, pos); } catch (e) { m = null; }
  if (m) {
    m.fromWave = true;
    if (q.boss) {
      m.boss = true;
      if (q.final) { m.hp = (m.hp || 100) * 2.2; m.maxHp = m.hp; m.dmg = (m.dmg || 20) * 1.4; m.final = true; }
      sfx('roar');
      toast(q.final ? 'Володар лісу прокинувся! Він іде до вашого багаття!' : 'Рогатий виходить із темряви!');
      NF.emit('boss', { type: q.type, final: !!q.final, night: S.night });
    }
  }
  return m;
}
function updateWaves(dt) {
  if (S.phase !== 'night') return;
  while (plan.length && plan[0].t <= S.time) enqueueWave(plan.shift());
  spawnTimer -= dt;
  if (queue.length && spawnTimer <= 0) {
    // боси ігнорують ліміт; особливі монстри мають запас +2 над лімітом (щоб вовки не витісняли Тіней і Порожніх)
    const cap = monsterCap();
    const alive = monstersAliveList().length;
    let idx = queue.findIndex(q => q.boss);
    if (idx < 0) idx = queue.findIndex(q => q.type !== 'wolf' && alive < cap + 2);
    if (idx < 0) idx = queue.findIndex(q => q.type === 'wolf' && alive < cap);
    if (idx < 0) { spawnTimer = 1.0; return; }
    const q = queue.splice(idx, 1)[0];
    spawnOne(q);
    spawnTimer = 0.5 + rnd() * 0.8;
  }
}

function beginDawn(slept) {
  S.phase = 'dawn'; S.time = 0;
  plan = []; queue = [];
  const n = S.night;
  S.stats.nightsSurvived = n;
  NF.emit('night:end', n);
  sfx('dawn');
  if (n >= NF.cfg.maxNights) { win(); return; }
  dawnClearT = slept ? 0 : 5;
  if (slept) { try { if (NF.monsters && NF.monsters.clear) NF.monsters.clear(); } catch (e) {} }
  // віхи: нагороди
  const ms = MILESTONES[n];
  if (ms) {
    S.maxHp += 10; heal(S.maxHp);
    addItem('medkit', 1, true); addItem('coal', 4, true); addItem('scrap', 3, true);
    toast('Віха «' + ms.title + '» пройдена! Макс. здоров\'я +10, знайдено запаси.');
  } else if (isBossNight(n)) {
    addItem('scrap', 2, true); addItem('coal', 3, true);
    toast('Світанок. Рогатий відступив. Вціліли — і знайшли здобич.');
  } else {
    toast('Світанок. Ніч ' + n + ' пережито.');
  }
  S.hp = Math.min(S.maxHp, S.hp + 5);
  save();
}
function endDawn() {
  S.night++;
  S.phase = 'day'; S.time = 0;
  const n = S.night;
  if (isBossNight(n + 0) || MILESTONES[n]) toast('Цієї ночі буде особливо важко. Підготуй оборону!');
}
function win() {
  if (S.over) return;
  S.over = true; S.won = true; S.phase = 'dawn';
  S.hp = Math.max(1, S.hp);
  try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  sfx('win');
  NF.emit('win');
}
function die(reason) {
  if (S.over) return;
  S.hp = 0; S.over = true; S.won = false;
  S.deathCause = reason;
  sfx('lose');
  NF.emit('gameover', { reason, night: S.night });
}

/* ===================================================================== */
/*  Діти                                                                 */
/* ===================================================================== */
function kidHome(i) {
  const c = S.fire.pos;
  const a = (i / 5) * Math.PI * 2 + 0.6;
  return V3(c.x + Math.cos(a) * 4.2, heightAt(c.x + Math.cos(a) * 4.2, c.z + Math.sin(a) * 4.2), c.z + Math.sin(a) * 4.2);
}
function rescueKid(i) {
  i = i | 0;
  const k = S.kids[i];
  if (!k || k.rescued || S.over) return false;
  k.rescued = true; k.atCamp = false;
  const sp = NF.world && NF.world.kidSpots && posOf(NF.world.kidSpots[i]);
  k.pos = sp ? V3(sp.x, sp.y || 0, sp.z) : kidHome(i).clone();
  k.home = kidHome(i);
  sfx('kid_saved');
  NF.emit('kid:rescued', i);
  toast('Ви врятували ' + k.name + '! ' + KID_DEF[i].text + ' Він піде до табору.');
  const total = S.kids.filter(x => x.rescued).length;
  if (total === 5) {
    S.maxHp += 15; heal(15);
    toast('Усіх дітей врятовано! Табір став родиною: макс. здоров\'я +15.');
  }
  return true;
}
function updateKids(dt) {
  const fireP = S.fire.pos;
  const day = S.phase !== 'night';
  for (let i = 0; i < 5; i++) {
    const k = S.kids[i];
    if (!k.rescued) continue;
    if (!k.atCamp) {
      if (!k.pos) k.pos = (k.home || kidHome(i)).clone();
      const h = k.home || (k.home = kidHome(i));
      const dx = h.x - k.pos.x, dz = h.z - k.pos.z, dist = Math.hypot(dx, dz);
      if (dist < 1.2) { k.atCamp = true; k.pos.x = h.x; k.pos.z = h.z; k.pos.y = h.y; NF.emit('kid:arrived', i); toast(k.name + ' дістався табору і береться допомагати.'); }
      else {
        const sp = 3.2 * dt;
        k.pos.x += dx / dist * Math.min(sp, dist); k.pos.z += dz / dist * Math.min(sp, dist);
        k.pos.y = heightAt(k.pos.x, k.pos.z);
      }
      continue;
    }
    k.timer += dt;
    switch (i) {
      case 0: if (day && k.timer >= 40) { k.timer = 0; addItem('wood', 2, true); toast(k.name + ' приніс дрова (+2).'); } break;
      case 1: if (day && k.timer >= 42) { k.timer = 0; addItem('berry', 2, true); if (rnd() < 0.4) addItem('mushroom', 1, true); toast(k.name + ' назбирала ягід.'); } break;
      case 2: if (k.timer >= 20) { k.timer = 0; const f = S.fire; if (f.fuel < f.maxFuel * 0.55 && f.fuel > 0 ) { f.fuel = Math.min(f.maxFuel, f.fuel + 10); refreshFire(); } } break;
      case 3: break; // лікування — в updateSurvival
      case 4: if (k.timer >= 45) { k.timer = 0; if (count('meat') > 0) { removeItem('meat', 1); addItem('cooked_meat', 1, true); toast(k.name + ' засмажила м\'ясо.'); } } break;
    }
    if (!S.fire.burning && S.phase === 'night' && rnd() < dt * 0.1) sfx('kid_cry', k.pos);
  }
}

/* ===================================================================== */
/*  Частокіл і пастки (прості меші)                                      */
/* ===================================================================== */
function geo() {
  if (sharedGeo || typeof THREE === 'undefined') return sharedGeo;
  try {
    sharedGeo = {
      stake: new THREE.CylinderGeometry(0.16, 0.2, 2.2, 6),
      tip: new THREE.ConeGeometry(0.17, 0.5, 6),
      matW: new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.95 }),
      matT: new THREE.MeshStandardMaterial({ color: 0x8a6538, roughness: 0.9 }),
      spike: new THREE.ConeGeometry(0.12, 0.5, 5),
      matI: new THREE.MeshStandardMaterial({ color: 0x555a60, roughness: 0.5, metalness: 0.6 }),
      plate: new THREE.CylinderGeometry(0.7, 0.7, 0.08, 10)
    };
  } catch (e) { sharedGeo = null; }
  return sharedGeo;
}
function addWorldObject(m) {
  try { if (NF.world && NF.world.addObject) NF.world.addObject(m); else if (NF.core && NF.core.scene) NF.core.scene.add(m); } catch (e) {}
}
function buildWall(idx) {
  const g = geo(); if (!g) return;
  try {
    const slot = WALL_ORDER[idx % 16];
    const ang = slot / 16 * Math.PI * 2 + 0.2;
    const c = S.fire.pos;
    const cx = c.x + Math.cos(ang) * WALL_R, cz = c.z + Math.sin(ang) * WALL_R;
    const grp = new THREE.Group();
    for (let i = -2; i <= 2; i++) {
      const s = new THREE.Mesh(g.stake, g.matW);
      const tx = -Math.sin(ang) * i * 0.9, tz = Math.cos(ang) * i * 0.9;
      s.position.set(tx, 1.0 + (Math.abs(i) === 1 ? 0.1 : 0), tz);
      const tip = new THREE.Mesh(g.tip, g.matT);
      tip.position.set(tx, 2.35 + (Math.abs(i) === 1 ? 0.1 : 0), tz);
      grp.add(s); grp.add(tip);
    }
    grp.position.set(cx, heightAt(cx, cz) - 0.1, cz);
    addWorldObject(grp);
    wallMeshes.push(grp);
  } catch (e) {}
}
function makeTrapMesh(x, z) {
  const g = geo(); if (!g) { trapMeshes.push(null); return; }
  try {
    const grp = new THREE.Group();
    const plate = new THREE.Mesh(g.plate, g.matW); plate.position.y = 0.04; grp.add(plate);
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Mesh(g.spike, g.matI);
      const a = i / 6 * Math.PI * 2;
      sp.position.set(Math.cos(a) * 0.4, 0.28, Math.sin(a) * 0.4);
      sp.rotation.z = Math.cos(a) * 0.35; sp.rotation.x = -Math.sin(a) * 0.35;
      grp.add(sp);
    }
    grp.position.set(x, heightAt(x, z), z);
    addWorldObject(grp);
    trapMeshes.push(grp);
  } catch (e) { trapMeshes.push(null); }
}
function clearBuilt() {
  const rm = (m) => { if (!m) return; try { if (NF.world && NF.world.removeObject) NF.world.removeObject(m); else if (m.parent) m.parent.remove(m); } catch (e) {} };
  wallMeshes.forEach(rm); trapMeshes.forEach(rm);
  wallMeshes = []; trapMeshes = [];
}
function updateTraps() {
  if (!S.traps.length) return;
  const ms = monstersAliveList();
  if (!ms.length) return;
  for (let i = S.traps.length - 1; i >= 0; i--) {
    const t = S.traps[i];
    for (const m of ms) {
      if (m.alive === false) continue;
      if (Math.hypot(m.pos.x - t.x, m.pos.z - t.z) < 1.6) {
        const dmg = 45 + S.night * 0.8;
        try { if (NF.monsters && NF.monsters.damage) NF.monsters.damage(m, dmg, V3(0, 0, 0)); } catch (e) {}
        sfx('hit', m.pos);
        toast('Пастка спрацювала!');
        const mesh = trapMeshes[i];
        try { if (mesh) { if (NF.world && NF.world.removeObject) NF.world.removeObject(mesh); else if (mesh.parent) mesh.parent.remove(mesh); } } catch (e) {}
        S.traps.splice(i, 1); trapMeshes.splice(i, 1);
        break;
      }
    }
  }
}

/* ===================================================================== */
/*  Виживання                                                            */
/* ===================================================================== */
function killCause(from) {
  return ({ wolf: 'Вовки розірвали вас.', shade: 'Тінь забрала вас у темряву.', hollow: 'Порожній розчавив вас.', stag: 'Рогатий розтоптав вас.' })[from] || 'Ліс забрав вас.';
}
function onHitPlayer(ev) {
  if (!ev || S.over || S.sleeping) return;
  let dmg = +ev.dmg || 0;
  if (!(dmg > 0)) return;
  const p = playerPos();
  if (p && d2(p, S.fire.pos) < WALL_R + 2) dmg *= 1 - Math.min(0.35, S.walls * 0.022);
  if (count('cloak')) dmg *= 0.92;
  S.hp -= dmg;
  S.stats.damageTaken += dmg;
  S.fear = Math.min(100, S.fear + 5);
  S.deathCause = killCause(ev.from);
  sfx('hurt', p || null);
  if (S.hp <= 0) die(killCause(ev.from));
}
function onKill(ev) {
  if (!ev || S.over) return;
  S.stats.kills++;
  sfx('kill', ev.pos);
  const t = ev.type;
  const give = (id, a, b, p) => { if (rnd() < (p == null ? 1 : p)) addItem(id, ri(a, b), true); };
  const before = JSON.stringify(S.inv);
  switch (t) {
    case 'wolf': give('meat', 1, 2, 0.65); give('fiber', 1, 2, 0.3); break;
    case 'shade': give('cloth', 1, 2, 0.6); give('scrap', 0, 2, 0.4); break;
    case 'hollow': give('coal', 1, 3, 0.8); give('scrap', 1, 3, 0.6); give('meat', 1, 2, 0.4); break;
    case 'stag':
      give('medkit', 1, 1); give('coal', 4, 7); give('scrap', 3, 6); give('meat', 3, 5); give('cloth', 2, 3);
      S.stats.bosses++;
      S.fear = Math.max(0, S.fear - 30);
      toast('Рогатого переможено! Здобич додано до запасів.');
      break;
    default: give('meat', 1, 1, 0.3);
  }
  if (before !== JSON.stringify(S.inv)) sfx('pickup', null, 0.5);
}

function updateSurvival(dt) {
  const f = S.fire;
  const p = playerPos();
  const night = S.night;
  const dk = darkness();
  const pf = p ? d2(p, f.pos) : 0;
  const inFire = f.burning && pf <= f.radius;
  const torch = S.held === 'torch' && S.torchT > 0;
  const kidsN = kidsAtCamp();
  const nearCamp = p ? pf < 35 : true;

  // голод
  S.hunger = Math.max(0, S.hunger - TUNE.hungerRate * (1 + (night - 1) * TUNE.hungerPerNight) * dt * (S.sleeping ? 0.55 : 1));
  // тепло
  if (inFire) S.warmth = Math.min(100, S.warmth + TUNE.warmthFireGain * dt);
  else if (S.phase === 'day') S.warmth = Math.min(100, S.warmth + TUNE.warmthDayGain * dt);
  else {
    let drop = S.phase === 'night' ? TUNE.warmthNightDrop : S.phase === 'dusk' ? TUNE.warmthDuskDrop : TUNE.warmthDawnDrop;
    drop *= 1 + (night - 1) * TUNE.coldPerNight;
    if (torch) drop *= 0.4;
    if (count('cloak')) drop *= 0.5;
    S.warmth = Math.max(0, S.warmth - drop * dt);
  }
  // страх
  let mFear = 0;
  if (p) { for (const m of monstersAliveList()) { if (d2(m.pos, p) < 14) mFear += TUNE.fearMonster; } mFear = Math.min(mFear, 4.5); }
  let dF = 0;
  if (inFire) dF -= TUNE.fearFireDrop + kidsN * TUNE.fearKid;
  else if (dk > 0) dF += dk * TUNE.fearDark * (torch ? 0.35 : 1) * (night === 50 ? 1.4 : 1);
  else dF -= TUNE.fearDayDrop;
  if (dk > 0 && !inFire && nearCamp && kidsN) dF -= kidsN * 0.3;
  if (dk > 0 || mFear) dF += mFear;
  if (S.phase === 'dawn' && !inFire) dF -= 0.8;
  S.fear = clamp(S.fear + dF * dt, 0, 100);

  // витривалість
  const sprinting = !!(NF.core && NF.core.player && NF.core.player.sprinting);
  if (sprinting && S.stamina > 0) S.stamina = Math.max(0, S.stamina - TUNE.sprintCost * dt);
  else if (atkRecent <= 0) {
    let rg = TUNE.staminaRegen * (S.fear > 70 ? 0.7 : 1) * (S.hunger < 20 ? 0.5 : 1);
    S.stamina = Math.min(100, S.stamina + rg * dt);
  }
  S.exhausted = S.stamina < 4;
  if (S.exhausted && NF.input && NF.input.sprint) NF.input.sprint = false;
  if (atkRecent > 0) atkRecent -= dt;

  // шкода / лікування
  let loss = 0;
  if (S.hunger <= 0) { loss += TUNE.hungerDmg; S.deathCause = 'Вас повалив голод.'; }
  if (S.warmth <= 0) { loss += TUNE.coldDmg; S.deathCause = 'Ви замерзли в лісі.'; }
  if (S.fear >= TUNE.fearDmgAt) { loss += TUNE.fearDmg; S.deathCause = 'Серце не витримало жаху.'; }
  if (loss > 0) { S.hp -= loss * dt; S.stats.damageTaken += loss * dt; }
  else if (S.hunger > 40 && S.warmth > 40 && S.fear < 80 && S.hp < S.maxHp) {
    let rg = TUNE.regen;
    if (inFire) rg += TUNE.regenFire;
    if (S.kids[3].rescued && S.kids[3].atCamp && nearCamp && S.hp < S.maxHp) rg += 0.8;
    S.hp = Math.min(S.maxHp, S.hp + rg * dt);
  }
  if (S.hp <= 0) die(S.deathCause || 'Ви не пережили цю ніч.');
}

function updateFire(dt) {
  const f = S.fire;
  if (f.burning) {
    f.fuel -= burnRate() * dt;
    if (f.fuel <= 0) {
      f.fuel = 0;
      setBurning(false);
      toast('Багаття згасло! Негайно підкиньте дрова!');
      sfx('fire_up', f.pos, 0.4);
      NF.emit('fire:out');
    } else if (f.fuel < f.maxFuel * 0.2 && !toastGate.low) {
      toastGate.low = 1; toast('Паливо у багатті на межі!');
    } else if (f.fuel > f.maxFuel * 0.3) toastGate.low = 0;
  }
  refreshFire();
}
function updateTorch(dt) {
  if (S.held !== 'torch') return;
  S.torchT -= dt;
  if (S.torchT <= 0) {
    S.torchT = 0;
    S.held = lastHeldWeapon && hasForSlot(lastHeldWeapon) ? lastHeldWeapon : 'fists';
    toast('Смолоскип догорів.');
    NF.emit('equip', S.held);
    syncSlots();
  }
}

/* ===================================================================== */
/*  Інтерактивні об'єкти                                                 */
/* ===================================================================== */
function regInteractable(obj) {
  if (!NF.core || typeof NF.core.addInteractable !== 'function') return;
  obj._nfGame = true;
  let ret = null;
  try { ret = NF.core.addInteractable(obj); } catch (e) {}
  myInteractables.push(obj);
  if (ret && ret !== obj && typeof ret === 'object') { ret._nfGame = true; myInteractables.push(ret); }
}
function removeMyInteractables() {
  const list = NF.core && NF.core.interactables;
  if (Array.isArray(list)) for (let i = list.length - 1; i >= 0; i--) if (list[i] && list[i]._nfGame) list.splice(i, 1);
  myInteractables = [];
}
function setupInteractables() {
  removeMyInteractables();
  if (!NF.core || typeof NF.core.addInteractable !== 'function') return;
  const fp = S.fire.pos;
  const mk = (dx, dz) => V3(fp.x + dx, fp.y, fp.z + dz);
  regInteractable({ _k: 'feed', pos: mk(0, 0), radius: 2.6, label: 'Підкинути паливо', action: () => { feedFire(); }, enabled: () => !S.over });
  regInteractable({ _k: 'cook', pos: mk(1.4, 1.0), radius: 1.6, label: 'Приготувати м\'ясо', action: () => { craft('cooked_meat'); }, enabled: () => !S.over && count('meat') > 0 && S.fire.burning });
  regInteractable({ _k: 'up', pos: mk(-1.4, 1.0), radius: 1.6, label: 'Покращити багаття', action: () => { craft('fire_up'); }, enabled: () => !S.over && S.fire.level < 5 });
  const tp = (NF.world && NF.world.tentPos) ? posOf(NF.world.tentPos) : null;
  const cp = campPos();
  const tentPos = tp ? V3(tp.x, tp.y || 0, tp.z) : V3(cp.x - 5.6, heightAt(cp.x - 5.6, cp.z - 2.6), cp.z - 2.6);   // намет core: (-7.2,-3.2), двері до вогню
  regInteractable({ _k: 'tent', pos: tentPos, radius: 3.8, label: 'Спати в наметі', action: () => { sleep(); }, enabled: () => !S.over });
  // табори обшукує інтерактив core (викликає NF.game.lootCamp(i, c))
}
function refreshLabels() {
  const f = S.fire;
  for (const it of myInteractables) {
    if (!it) continue;
    if (it._k === 'feed') it.label = 'Підкинути паливо (' + count('wood') + ' 🪵' + (count('coal') ? ', ' + count('coal') + ' ⚫' : '') + ') — ' + Math.round(f.fuel) + '/' + f.maxFuel;
    else if (it._k === 'up') it.label = f.level < 5 ? 'Покращити багаття до рівня ' + (f.level + 1) + ' (' + costText(FIRE_COST[f.level + 1]) + ')' : 'Багаття: максимум';
    else if (it._k === 'tent') {
      const c = canSleep();
      it.label = (S.phase === 'night' || S.phase === 'dusk') ? (c.ok ? 'Спати до ранку' : 'Спати (недоступно)') : 'Намет (спати можна ввечері)';
    }
  }
}
function lootCamp(i, camp) {
  const c = camp || (NF.world && NF.world.camps && NF.world.camps[i]);
  if (!c || c.looted || S.over) return false;
  c.looted = true;
  const got = {};
  const add = (id, a, b, p) => { if (rnd() < (p == null ? 1 : p)) { const n = ri(a, b); if (n > 0) got[id] = (got[id] || 0) + addItem(id, n, true); } };
  const kind = c.kind || '';
  add('scrap', 2, 4); add('cloth', 1, 3, 0.8);
  if (/hunt|мисл/i.test(kind)) { add('meat', 1, 3); add('trap', 1, 1, 0.5); add('spear', 1, 1, 0.2); }
  else if (/med|лік|хірург/i.test(kind)) { add('bandage', 1, 3); add('medkit', 1, 1, 0.5); }
  else if (/scout|розв|мандр/i.test(kind)) { add('torch', 1, 2); add('berry', 2, 4); add('coal', 1, 3, 0.5); }
  else { add('bandage', 0, 2); add('meat', 0, 2, 0.6); add('coal', 0, 3, 0.5); add('medkit', 1, 1, 0.2); }
  sfx('pickup');
  const txt = Object.keys(got).filter(k => got[k] > 0).map(k => ITEMS[k].icon + ' ' + ITEMS[k].name + ' ×' + got[k]).join('  ');
  toast('Покинутий табір обшукано: ' + (txt || 'порожньо') + '.');
  NF.emit('camp:looted', { i, items: got });
  return true;
}

/* ===================================================================== */
/*  Збереження                                                           */
/* ===================================================================== */
function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
function save() {
  try {
    if (S.over) return false;
    const nodes = [];
    const wn = NF.world && NF.world.nodes;
    if (wn) for (let i = 0; i < wn.length; i++) { const n = wn[i]; if (n && n.alive === false && n.pos) nodes.push([i, Math.round(n.pos.x), Math.round(n.pos.z)]); }
    const camps = [];
    const wc = NF.world && NF.world.camps;
    if (wc) for (let i = 0; i < wc.length; i++) if (wc[i] && wc[i].looted) camps.push(i);
    const d = {
      v: 1, t: Date.now(),
      night: S.night, phase: S.phase, time: S.time, hp: S.hp, maxHp: S.maxHp, hunger: S.hunger, warmth: S.warmth, fear: S.fear, stamina: S.stamina,
      inv: S.inv, held: S.held, slots: S.slots,
      fire: { level: S.fire.level, fuel: S.fire.fuel, burning: S.fire.burning },
      kids: S.kids.map(k => ({ rescued: k.rescued, atCamp: k.atCamp })),
      dur: S.dur, tier: S.tier, walls: S.walls, hasBed: S.hasBed, torchT: S.torchT,
      traps: S.traps, stats: S.stats, milestone: S.milestone,
      nodes, camps
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(d));
    NF.emit('game:saved', d.t);
    return true;
  } catch (e) { return false; }
}
function load() {
  let d;
  try { d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { d = null; }
  if (!d || d.v !== 1) return false;
  try {
    clearBuilt();
    resetState();
    const num = (v, def) => (typeof v === 'number' && isFinite(v)) ? v : def;
    S.night = clamp(num(d.night, 1) | 0, 1, NF.cfg.maxNights);
    S.phase = ['day', 'dusk', 'night', 'dawn'].indexOf(d.phase) >= 0 ? d.phase : 'day';
    S.time = Math.max(0, num(d.time, 0));
    S.maxHp = num(d.maxHp, 100); S.hp = clamp(num(d.hp, S.maxHp), 1, S.maxHp);
    S.hunger = clamp(num(d.hunger, 100), 0, 100); S.warmth = clamp(num(d.warmth, 100), 0, 100);
    S.fear = clamp(num(d.fear, 0), 0, 100); S.stamina = clamp(num(d.stamina, 100), 0, 100);
    S.inv = {};
    Object.keys(d.inv || {}).forEach(k => { if (ITEMS[k] && d.inv[k] > 0) S.inv[k] = Math.min(ITEM_CAP, d.inv[k] | 0); });
    S.slots = Array.isArray(d.slots) ? d.slots.slice(0, 5).concat([null, null, null, null, null]).slice(0, 5).map(x => (x && ITEMS[x]) ? x : null) : S.slots;
    S.held = d.held || 'fists';
    S.dur = d.dur || {}; S.tier = d.tier || {}; S.walls = clamp(d.walls | 0, 0, MAX_WALLS); S.hasBed = !!d.hasBed; S.torchT = Math.max(0, num(d.torchT, 0));
    S.stats = Object.assign(S.stats, d.stats || {});
    S.milestone = d.milestone || null;
    const f = d.fire || {};
    S.fire.level = clamp(f.level | 0 || 1, 1, 5);
    S.fire.maxFuel = FIRE_MAX[S.fire.level - 1];
    S.fire.fuel = clamp(num(f.fuel, S.fire.maxFuel), 0, S.fire.maxFuel);
    S.fire.burning = !!f.burning && S.fire.fuel > 0;
    lastFireLevel = -1;
    applyFireLevel();
    (d.kids || []).forEach((k, i) => {
      if (!S.kids[i] || !k || !k.rescued) return;
      S.kids[i].rescued = true; S.kids[i].atCamp = !!k.atCamp;
      S.kids[i].home = kidHome(i);
      S.kids[i].pos = S.kids[i].atCamp ? S.kids[i].home.clone() : (function () { const sp = NF.world && NF.world.kidSpots && posOf(NF.world.kidSpots[i]); return sp ? V3(sp.x, sp.y || 0, sp.z) : kidHome(i).clone(); })();
    });
    if (S.held !== 'fists' && !hasForSlot(S.held)) S.held = 'fists';
    // меші
    for (let i = 0; i < S.walls; i++) buildWall(i);
    S.traps = (d.traps || []).filter(t => t && isFinite(t.x) && isFinite(t.z)).slice(0, MAX_TRAPS);
    S.traps.forEach(t => makeTrapMesh(t.x, t.z));
    // світ: знищені вузли, обшукані табори
    const wn = NF.world && NF.world.nodes;
    if (wn && Array.isArray(d.nodes)) d.nodes.forEach(r => {
      const n = wn[r[0]];
      if (n && n.alive !== false && n.pos && Math.abs(Math.round(n.pos.x) - r[1]) <= 1 && Math.abs(Math.round(n.pos.z) - r[2]) <= 1) {
        try { NF.world.damageNode(n, (n.maxHp || n.hp || 100) * 100); } catch (e) {}
      }
    });
    const wc = NF.world && NF.world.camps;
    if (wc && Array.isArray(d.camps)) d.camps.forEach(i => { if (wc[i]) wc[i].looted = true; });
    syncSlots();
    S.tod = computeTod();
    if (S.phase === 'night') { planNight(S.night); plan = plan.filter(w => w.t >= S.time); }
    kidsToWorld();
    return true;
  } catch (e) { try { console.error('NF.game.load', e); } catch (_) {} return false; }
}
function kidsToWorld() {
  S.kids.forEach((k, i) => { if (k.rescued) NF.emit('kid:rescued', i); });
}
function reset() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  clearBuilt();
  resetState();
  plan = []; queue = []; lastFireLevel = -1;
  applyFireLevel();
  syncSlots();
}

/* ===================================================================== */
/*  Мета (підказка гравцю)                                               */
/* ===================================================================== */
function recommendedFireLevel(n) { return clamp(1 + Math.floor(n / 15), 1, 5); }
function getObjective() {
  if (S.over) return S.won ? 'Ви пережили 99 ночей! Ліс відпустив вас.' : 'Гру завершено.';
  const f = S.fire, n = S.night, max = NF.cfg.maxNights;
  if (!f.burning) return f.fuel > 0 || count('wood') > 0 || count('coal') > 0 ? 'Розпали багаття: підкинь дрова (E біля вогню)!' : 'Багаття згасло! Терміново знайди дрова (ЛКМ по дереву).';
  if (S.phase === 'night') {
    if (n >= max) return 'Фінальна ніч! Протримайся до світанку і здолай Володаря лісу.';
    if (f.fuel < f.maxFuel * 0.25) return 'Паливо на межі! Підкинь дрова в багаття (E).';
    if (isBossNight(n)) return 'Рогатий у лісі! Тримайся біля вогню або проспи ніч, якщо оборона міцна.';
    if (canSleep().ok) return 'Ніч ' + n + ': можна лягти спати в наметі (E) або чекати біля вогню.';
    return 'Переживи ніч ' + n + ' з ' + max + ': тримайся в колі світла й підкидай паливо.';
  }
  if (S.phase === 'dusk') return 'Вечоріє: повертайся до табору, підкинь дрова і підготуйся до ночі ' + n + '.';
  if (count('axe') < 1) return 'Назбирай дрова, каміння й волокно та зроби сокиру у меню крафту.';
  if (f.fuel < f.maxFuel * 0.5) return 'Назбирай дрова для багаття (паливо ' + Math.round(f.fuel / f.maxFuel * 100) + '%).';
  if (count('club') + count('spear') < 1) return 'Зроби зброю (кийок або спис) до настання ночі.';
  if (S.hunger < 40) return 'Ти голодний: знайди ягоди, гриби або засмаж м\'ясо на багатті.';
  if (count('pickaxe') < 1) return 'Зроби кирку, щоб добувати камінь, руду та вугілля.';
  const left = S.kids.filter(k => !k.rescued).length;
  if (left > 0) return 'Знайди загублених дітей: врятовано ' + (5 - left) + ' з 5.';
  if (f.level < recommendedFireLevel(n) && f.level < 5) return 'Покращ багаття до рівня ' + (f.level + 1) + ' (' + costText(FIRE_COST[f.level + 1]) + ').';
  if (S.walls < Math.min(MAX_WALLS, Math.floor(n / 6) + 2)) return 'Зведи частокіл навколо табору (' + S.walls + '/' + MAX_WALLS + ').';
  if (isBossNight(n)) return 'Сьогодні вночі прийде Рогатий: підсиль оборону!';
  if (MILESTONES[n]) return 'Особлива ніч: «' + MILESTONES[n].title + '». Підготуйся!';
  if (f.fuel < f.maxFuel * 0.85) return 'Заповни багаття паливом перед ніччю.';
  return 'Підготуйся до ночі ' + n + ' з ' + max + '.';
}

/* ===================================================================== */
/*  Головний цикл                                                        */
/* ===================================================================== */
function handleInput() {
  const inp = NF.input;
  if (!inp || !inp.pressed) return;
  const pr = inp.pressed;
  for (let k = 1; k <= 5; k++) {
    if (pr['slot' + k]) { pr['slot' + k] = false; use(k - 1); }
  }
  const wantAtk = pr.attack || (inp.held && inp.held.attack);
  if (wantAtk) { if (attack() || pr.attack) pr.attack = false; }
}
function step(dt) {
  S.time += dt;
  S.stats.playTime += dt;
  if (atkCd > 0) atkCd -= dt;
  // фази
  let guard = 0;
  while (S.time >= phaseDur(S.phase) && !S.over && guard++ < 4) {
    const d = phaseDur(S.phase);
    S.time -= d;
    if (S.phase === 'day') { S.phase = 'dusk'; toast('Вечоріє…'); }
    else if (S.phase === 'dusk') startNight();
    else if (S.phase === 'night') beginDawn(false);
    else endDawn();
  }
  if (S.over) return;
  S.tod = computeTod();
  updateFire(dt);
  updateTorch(dt);
  updateSurvival(dt);
  if (S.over) return;
  updateWaves(dt);
  updateKids(dt);
  updateTraps();
  if (dawnClearT >= 0) { dawnClearT -= dt; if (dawnClearT < 0) { try { if (NF.monsters && NF.monsters.clear) NF.monsters.clear(); } catch (e) {} } }
  saveTimer += dt;
  if (saveTimer >= TUNE.autosaveEvery) { saveTimer = 0; save(); }
}
function update(dt) {
  if (!inited || S.paused || S.over) { if (NF.core && NF.core.player) syncCore(); return; }
  if (!(dt > 0)) return;
  handleInput();
  let rest = Math.min(dt, 30);
  while (rest > 0 && !S.over) { const h = Math.min(rest, 0.1); step(h); rest -= h; }
  labelTimer += dt;
  if (labelTimer > 0.25) { labelTimer = 0; refreshLabels(); }
  syncCore();
}
function syncCore() {
  try {
    const c = NF.core;
    if (!c) return;
    if (typeof c.setTimeOfDay === 'function') c.setTimeOfDay(S.tod);
    if (c.player) c.player.torchLit = S.held === 'torch' && S.torchT > 0;
  } catch (e) {}
}

function init(newGame) {
  const wantLoad = newGame === false || newGame === 0;
  clearBuilt();
  resetState();
  plan = []; queue = []; lastFireLevel = -1; atkCd = 0; saveTimer = 0; dawnClearT = -1; toastGate = {};
  lastHeldWeapon = 'fists';
  applyFireLevel();
  let loaded = false;
  if (wantLoad) loaded = load();
  syncSlots();
  inited = true;
  S.paused = false; S.started = true;
  setupInteractables();
  applyFireLevel();
  if (!loaded) {
    toast('Ви опинилися в лісі. Вночі приходять вовки. ЛКМ — рубати, збирати й битися; E — взаємодія; створюйте речі в меню крафту.');
  } else toast('Гру завантажено. Ніч ' + S.night + ', ' + ({ day: 'день', dusk: 'сутінки', night: 'ніч', dawn: 'світанок' })[S.phase] + '.');
  NF.emit('inventory:change', { init: true });
  refreshLabels();
  return loaded;
}

/* ===================================================================== */
/*  Події й експорт                                                      */
/* ===================================================================== */
NF.on('hit:player', onHitPlayer);
NF.on('kill', onKill);
NF.on('pause', (b) => { S.paused = !!b; });

NF.game = {
  init, update, rescueKid, harvest, attack, use, craft, canCraft, craftReason,
  recipes: RECIPES, items: ITEMS, addItem, removeItem, count, addFuel, sleep, canSleep,
  save, load, hasSave, reset, getObjective,
  // додатково
  useItem, setSlot, equip, feedFire, lootCamp, defense, threatFor,
  kidInfo: KID_DEF, tune: TUNE, weapons: WEAP,
  fireInfo: { radius: FIRE_R, maxFuel: FIRE_MAX, burn: FIRE_BURN, cost: FIRE_COST },
  milestones: MILESTONES,
  phaseDur
};
})();
