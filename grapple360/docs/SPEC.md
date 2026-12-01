# Grapple360 — специфікація для розробників

Сайт-енциклопедія греплінгу (BJJ / дзюдо / боротьба) із 3D-манекенами, яких можна крутити на 360°.
**Мова інтерфейсу й текстів — українська.** Міжнародні терміни (guard, armbar, sweep…) лишаються англійською в дужках/підзаголовках.
Стек: чистий HTML/CSS/ES-модулі, **без збірки, без фреймворків, без CDN** (three.js уже лежить у `js/vendor/three`). Усе працює статично та офлайн.

## 1. Структура й володіння файлами

```
index.html            оболонка (лідер)            css/tokens.css base.css components.css  (лідер — дизайн-система)
js/main.js            бут, роутер (лідер)          js/routes.js  таблиця сторінок (НЕ редагувати)
js/core/              events dom store router (лідер) — API нижче. Дрібні виправлення дозволені, про них напиши у звіті.
js/engine/            3D-рушій (лідер): solver, figure, stage, player, thumbs, validate, mirror, poses
js/data/              meta.js positions.js index.js (лідер) · techniques/*.js (автори контенту)
js/pages/<page>.js    кожна сторінка — окремий власник (див. нижче)
css/pages/<page>.css  стилі сторінки (власник сторінки)
tools/                shots.mjs validate.mjs smoke.mjs serve.mjs preview.html
```
Правила: чіпай **лише свої файли**. Не запускай `git add/commit/push` — комітить лідер. Жодних нових залежностей/CDN/шрифтів із мережі.
Нові спільні утиліти клади у **свої** файли (наприклад `js/ui/<твоє>.js`), а не в `core/`.

## 2. Система координат і тіло

three.js: **Y — вгору**, камера "front" дивиться з +Z у -Z (X — праворуч на екрані). Підлога y = 0 (татамі).
Боєць **A** (синій, підпис «Ти») — той, хто виконує техніку. **B** (червоний, «Суперник») — партнер.
Локальна система тіла: **+X = ліва сторона бійця, −X = права, +Y = у бік голови (вздовж хребта), +Z = "вперед" (куди дивиться обличчя/груди)**.

Розміри (м): таз→поперек 0.22, поперек→шия 0.30, шия→центр голови 0.19; плечі ±0.19, стегна ±0.10;
плече→лікоть 0.30, лікоть→кисть 0.31 (**дотяжність руки від плеча 0.61**); стегно 0.44, гомілка 0.42 (**дотяжність ноги від стегна 0.86**); стопа 0.17.
Стоячи: pelvis.y ≈ 0.93; лежачи на спині pelvis.y ≈ 0.13; на колінах pelvis.y ≈ 0.40–0.45.

## 3. Формат пози

Поза одного бійця — об'єкт. **Усі поля необов'язкові, крім `pelvis` у першому кроці**; відсутнє наслідується з попереднього кроку.

```js
{
  pelvis: [x, y, z],        // світова позиція центру таза
  rot:    [yaw, pitch, roll],   // орієнтація таза, градуси
  chest:  [yaw, pitch, roll],   // грудна клітка ВІДНОСНО таза: скрут, нахил вперед(+)/назад(-), бічний нахил
  head:   [yaw, pitch, roll],   // голова ВІДНОСНО грудей
  handL, handR, footL, footR: ЦІЛЬ,   // куди йде кисть / щиколотка (IK)
  elbowL, elbowR, kneeL, kneeR: НАПРЯМ,   // куди "дивиться" лікоть/коліно
  toeL, toeR: НАПРЯМ|null,      // напрямок носка (необов'язково)
}
```
**rot / chest / head = [yaw, pitch, roll]**:
- `yaw` — поворот навколо Y: 0 → обличчям у +Z; **90 → у +X; −90 → у −X; 180 → у −Z**.
- `pitch` — нахил вперед: 0 стоїть, **+90 лежить на животі**, **−90 лежить на спині**, −100 = на спині з нахилом головою вниз.
- `roll` — нахил убік (+ = до правого боку бійця).
- Порядок: спочатку roll, потім pitch, потім yaw (Euler YXZ).
- Лежачи на спині головою в −X: `rot: [90, −90, 0]`. На спині головою в +X: `[−90, −90, 0]`. На животі головою в −Z: `[180, 90, 0]`.
  На колінах/стоячи обличчям у −X: `[−90, 0, 0]`; нахил уперед на 20°: `[−90, 20, 0]`.

**ЦІЛЬ кінцівки** (4 види):
1. `[x,y,z]` — світова точка.
2. `{ local: [x,y,z] }` — вектор **від плеча/стегна** у системі тіла (для рук — система грудей, для ніг — таза). Кінцівка рухається разом із тулубом. Руки звисають: `{local:[0.08,-0.54,0.05]}`; нога пряма вздовж тіла: `{local:[0,-0.85,0]}` (довжину можна завищувати — нога просто випрямиться).
3. `'B.handL'` — **прив'язка до суглоба іншого (або свого) бійця** — для захоплень. Суглоби: `pelvis waist chest neck head shoulderL/R elbowL/R handL/R hipL/R kneeL/R ankleL/R toeL/R` (псевдоніми: `wristL`=handL, `footL`=ankleL, `belly`=waist).
4. `{ at: 'B.neck', off: [dx,dy,dz], space: 'world'|'body' }` — суглоб + зміщення (`world` за замовч.; `body` — у системі координат тіла того бійця: для голови/грудей/рук — груди, для таза/ніг — таз). **Кисть, поставлена точно в центр суглоба, ховається в тулубі — давай зміщення до поверхні (≈0.08–0.14).**

**НАПРЯМ** ліктя/коліна: рядок із слів через `-` : `out in fwd back up down` (у системі тіла, `out` — убік від осі тіла), напр. `'out-up'`, або `[x,y,z]` у системі тіла. За замовчуванням: лікоть вниз-назад-назовні, коліно вперед. Коліна лежачого на животі згинаються «назад» (`'back'`), на спині — «вперед» (`'fwd'` = угору у світі).
`toeL/toeR` задає напрямок носка в системі таза (`'down'`, `'back'`, `'fwd'`…); без нього стопа ⟂ гомілці в бік коліна. Для стоячої/лежачої на спині стопи «плоско на підлозі» зазвичай треба `toe: 'down'` (лежачи на спині) або нічого (стоячи).

**Дотяжність.** Ціль далі за 0.61 (рука) / 0.86 (нога) від плеча/стегна — кінцівка просто випрямляється й не дістає (валідатор це покаже). Перевір геометрію: відстань між плечем бійця й точкою захоплення < 0.6.
Прив'язки двох бійців можуть бути взаємними (A хапає B.handL, B хапає A.neck) — рушій розв'язує ітеративно, але уникай замкнених кілець.

**Шаблони** (`import { closedGuard, mount, sideControl, standingPair, clinchPair, stance, shift, v, swap } from '../../engine/poses.js'`):
`closedGuard({bottom:'A'|'B'})`, `mount({top})`, `sideControl({top})`, `standingPair()`, `clinchPair()`, `stance(x,z,yaw)`. Вони повертають `{A,B}`; кроки пишуть як **шаблон + дельти** (див. `js/data/techniques/examples.js`).
Наземні позиції розташовано вздовж осі X (голова нижнього в −X), тож камера "front" бачить профіль. Створюй власні шаблони у своєму файлі за потреби.

## 4. Формат техніки (`js/data/techniques/<файл>.js` → `export default [ ... ]`)

```js
{
  id: 'knee-slice-pass',                 // kebab-case, унікальний у всьому проєкті
  name: { uk: 'Прохід коліном', en: 'Knee Slice Pass' },
  category: 'guard-pass',                // takedown | guard-pass | sweep | transition | choke | joint-lock | escape
  difficulty: 2,                         // 1..5
  belt: 'white',                         // white|blue|purple|brown|black — з якого поясу доречна
  gi: 'both',                            // both | gi | nogi
  role: 'top',                           // top | bottom | standing — роль бійця A на початку
  from: 'half-guard',                    // id позиції (js/data/positions.js) — звідки починається
  to: 'side-control',                    // id позиції, куди приводить; для завершення прийому: 'tap'
  toRole: 'top',                         // роль A після прийому (за замовч. = role; для свіпів/тейкдаунів 'top')
  summary: '1–2 речення: що це і навіщо',
  tags: ['база', 'тиск'],
  radar: { power: 3, flexibility: 2, speed: 3, risk: 1, technicality: 3 },  // 0..5 (необов'язково)
  thumb: 3,                              // індекс кроку для мініатюри (за замовч. останній)
  view: 'iso',                           // стартовий ракурс: iso|front|back|left|right|top|low (необов'язково)
  tips: ['...', '...'],                  // ≥2 поради
  mistakes: ['...', '...'],              // ≥2 типові помилки
  counters: ['id-техніки'], leadsTo: ['id-техніки'],   // зв'язки (необов'язково; id мають існувати в проєкті)
  steps: [ /* 5–8 кроків */ {
    title: 'Короткий заголовок',
    text: 'Що робити і чому (2–3 речення, звертання на «ти»).',
    key: 'Ключова деталь одним рядком',   // необов'язково
    dur: 1.2,                            // секунди переходу ДО цього кроку (крок 1 — 0). За замовч. 1.2
    hold: 0.9,                           // секунди паузи після прибуття
    ease: 'smooth',                      // smooth | linear | in | out | snap
    pose: { A: {…}, B: {…} },            // дельти до попереднього кроку; крок 1 — повні пози обох
    highlights: ['A.handR', { joint: 'B.elbowL', kind: 'target' }],  // підсвітка: kind grip(жовтий)|target(червоний)|force(зелений) або color
    arrows: [{ from: 'A.hipL', to: { at: 'A.hipL', off: [0,0,0.3] }, kind: 'force', label: '' }],  // напрям зусилля
  }],
}
```
Позиції/ролі описують ситуацію, а не людину: `from: 'closed-guard', role: 'bottom'` — A у гарді знизу; `role: 'top'` — A зверху в чужому гарді.

**Якість контенту (мінімум):** 5–8 кроків; кожен текст пояснює *що і чому*; пози візуально правдоподібні (див. §6); техніка розпізнається; небезпечні (heel hook, шия, коліно) — застереження в `tips` («тільки під наглядом, відпускай на першому тапі»). Не дублюй techniques з інших файлів (особливо `examples.js`).

## 5. API рушія (`js/engine/index.js`)

```js
import { Stage, Player, renderThumb, validateTechnique } from '../engine/index.js';
const stage = new Stage(containerEl, { autoRotate: false });   // canvas додається в елемент; сам стежить за розміром і зупиняється поза екраном
const player = new Player(stage);
player.load(tech, { mirror: false, step: 0 });
player.play(); player.pause(); player.toggle(); player.next(); player.prev(); player.restart();
player.goToStep(i); player.setTime(sec); player.setSpeed(0.5); player.setLoop(true);
player.setMode('auto'|'step');                 // 'step' — зупинка після кожного кроку
player.setView('front'|'back'|'left'|'right'|'top'|'iso'|'low'|'povA'|'povB');   // povA/povB — від першої особи
player.setMirror(true);                        // дзеркало для лівшів
player.setOption('ghost', 'next'|'prev'|false) // привид наступного/попереднього кроку
player.setOption('xray'|'labels'|'arrows'|'highlights'|'follow', bool);
player.setTrails(['A.handR','B.ankleL']);     // траєкторії суглобів; setTrails([]) — прибрати
player.on('step'|'time'|'play'|'pause'|'end'|'load'|'view'|'option'|'speed'|'mode', fn)  // 'step' → індекс; 'time' → {t,duration,step}
player.time, player.duration, player.active, player.stepCount, player.playing, player.tech, player.timeline  // timeline[i] = {start, arrive, end}
player.dispose(); stage.dispose();             // ОБОВ'ЯЗКОВО у cleanup сторінки (інакше витік WebGL-контекстів)
const url = await renderThumb(tech, { step, view:'iso', w:480, h:300, mirror:false });   // dataURL JPEG, спільний offscreen-рендерер, черга; кешується
```
Одночасно на сторінці має бути **не більше 2–3 живих `Stage`** (ліміт WebGL-контекстів); для сіток карток використовуй `renderThumb`.
`Stage` використовує `OrbitControls` (обертання на 360° мишею/пальцем, колесо — зум). Є також `stage.scene`, `stage.camera`, `stage.addFrameListener(fn(dt, time))`.
Менш поширене: `solveScene`, `compileTechnique`, `mirrorTechnique`, `validateAll`, `poses`.

## 6. Робочий цикл автора технік (ОБОВ'ЯЗКОВО візуально перевіряти!)

```bash
cd /home/user/Cheat/grapple360
node tools/validate.mjs <твій-файл>.js              # схема + геометрія (недосяжні кінцівки, провал під підлогу, перетини тіл); код 1 при error
node tools/shots.mjs --file <твій-файл>.js --tech <id> --cams front,iso,top --w 420 --h 270
#   → друкує звіт валідатора й шлях до PNG-«контактного листа» (кроки × ракурси). ВІДКРИЙ PNG інструментом Read і дивись очима.
node tools/shots.mjs --file <файл>.js --tech <id> --cams front,left,back --steps 0,3 --w 420 --h 270   # інші ракурси / окремі кроки
node tools/shots.mjs --file <файл>.js --tech <id> --mirror                                              # перевірка дзеркала
```
Що має бути на скріншотах: боєць A (синій) і B (червоний) **не вростають один в одного** глибше ~7 см (крім захоплень); ніхто не під підлогою; руки/ноги **дійсно тримають** те, що описано в тексті (hand-ціль — на поверхні тіла партнера); кожен крок відрізняється від попереднього й ілюструє текст; фінальна поза — впізнаваний прийом.
Типові виправлення: `WARN … не дотягується` → зменш відстань (посунь тіло/ціль) або зміни ціль; `провалюється під підлогу` → підніми pelvis / виправ `kneeX`-напрям / додай `toeX`; перетин тіл → зсунь таз або ціль.
Ітеруй: поза → shots → дивись → виправ. Мінімум 2–3 ітерації на техніку, особливо для наземних позицій. Дивись **кілька ракурсів** (front, iso, top) — з одного кута поза може виглядати правильною, а з іншого ні.

## 7. API ядра для сторінок

```js
import { h, icon, $, $$, loadCSS, toast, plural, fmtTime, debounce, norm, shuffle, seeded, clamp, todayKey } from '../core/dom.js';
h('div.card#id', { class:'x', onclick, dataset:{}, style:{}, 'aria-label':'…' }, 'текст', childEl, [масив]);   // віддає HTMLElement
icon('play', { size: 20 })    // іконки: play pause skipBack skipForward rotate orbit mirror eye ghost scan star starFill check checkCircle search timer trophy flame book grid map dice brain user share volume volumeOff cog camera repeat gauge info chevronRight/Left/Down x menu sun moon filter shield zap swords target trendUp calendar bookmark download copy arrowRight sparkles hand logo
loadCSS('css/pages/<твоя-сторінка>.css');   // підвантажити стилі сторінки (шлях від кореня проєкту)
import { store } from '../core/store.js';    // localStorage-стан: isFavorite/toggleFavorite, getProgress/setStatus('new|learning|learned|mastered')/recordView(id),
                                             // addXP(n, why), xp, level(), belt(), beltProgress(), touchStreak(), unlock(achId), get/set/update(key), setting/setSetting
import { bus } from '../core/events.js';     // bus.on('xp'|'achievement'|'route'|'store:<key>', fn); bus.emit(...)
import { navigate, setQuery } from '../core/router.js';   // navigate('/technique/id'); setQuery({step:2}) — оновити ?query без нового запису в історії
import { TECHNIQUES, POSITIONS, CATEGORIES, BELTS, techById, searchTechniques, techsFrom, techsTo, relatedTo, techniqueOfDay, posById, catById, beltById } from '../data/index.js';
```
Сторінка = `js/pages/<page>.js`: `export async function mount(el, { params, query }) { …; return () => cleanup(); }`. Додавай у `el` кореневий `<div class="page">`; широкі розкладки — `class="page page-wide"`.
Посилання між сторінками — hash: `#/techniques`, `#/technique/<id>?step=2`, `#/positions`, `#/roll`, `#/train`, `#/quiz`, `#/progress`, `#/glossary`.
Додаткові модулі, які main.js підхоплює автоматично, якщо існують: `js/ui/palette.js` (`export function initPalette()` — слухає `window` подію `g360:palette`), `js/core/achievements.js` (`initAchievements()`), `js/core/voice.js` (`initVoice()`).

## 8. Дизайн-система

Темна тема за замовчуванням (+ світла через `[data-theme=light]`); **завжди користуйся токенами** (`var(--accent)`, `--surface`, `--text`, `--muted`, `--radius`…). Готові класи: `.btn(.primary|.ghost|.small|.icon)`, `.chip`, `.card(.hover)`, `.panel`, `.badge(.accent|.good|.bad|.cat)`, `.input`, `.tabs`, `.meter`, `.kbd`, `.grid.cols-auto`, `.row`, `.muted`, `.empty`, `.viewport` (контейнер для Stage), `.eyebrow`, `.page-head`.
Естетика: спортивна, «dojo-tech» — темно-синій фон, помаранчевий акцент, чіткі заголовки, дихаючі відступи, м'які тіні, мікро-анімації (поважай `prefers-reduced-motion`).
Адаптивність: працює від 360 px; жодного горизонтального скролу; тач-цілі ≥ 40 px. Доступність: семантичні теги, `aria-*`, фокус-стани, контраст, керування з клавіатури. Тексти українською.

## 9. Перевірка сторінок

```bash
node tools/smoke.mjs /твій-маршрут --shot --prefix=твоє_ім'я_   # помилки консолі/HTTP + скріншот у /tmp/grapple360-shots/
node tools/smoke.mjs /твій-маршрут --shot --mobile --prefix=…   # вузький екран (390 px)
```
Відкрий скріншот інструментом Read і оціни вигляд. Для складніших сценаріїв (кліки, перевірка станів) пиши власні короткі Playwright-скрипти у `/tmp/…` (див. `tools/smoke.mjs` як шаблон: `createRequire(import.meta.url)('playwright')`, chromium із прапорами `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --use-gl=angle --no-sandbox`, свій статичний сервер `serve()` з `tools/serve.mjs`).
Обмеж CPU: не запускай більше одного браузера одночасно; у скріншотах технік не бери зайвих кроків/ракурсів.

## 10. Звіт

Наприкінці дай **стислий звіт (≤ 200 слів)**: створені файли, реалізовані фічі, відомі проблеми, що зачепив поза своїми файлами.
