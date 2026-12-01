// Головна: hero з живою 3D-вітриною, лічильники, «Техніка дня», продовжити, категорії, шлях новачка, фічі, CTA.
import { h, icon, loadCSS, plural, shuffle, toast } from '../core/dom.js';
import { store } from '../core/store.js';
import { navigate } from '../core/router.js';
import { TECHNIQUES, CATEGORIES, POSITIONS, techById, techniqueOfDay } from '../data/index.js';
import { createCardScope, CAT_ICON } from '../ui/tech-card.js';
import { createShowcase } from '../ui/showcase.js';

const REDUCED = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function ago(ts) {
  if (!ts) return '';
  const d = Math.floor((Date.now() - ts) / 864e5);
  if (d <= 0) return 'сьогодні';
  if (d === 1) return 'вчора';
  return `${d} ${plural(d, 'день', 'дні', 'днів')} тому`;
}

function countUp(el, n) {
  if (REDUCED() || n < 2) { el.textContent = String(n); return () => {}; }
  let raf = 0;
  const t0 = performance.now(), dur = 900;
  const step = (t) => {
    const k = Math.min((t - t0) / dur, 1);
    el.textContent = String(Math.round(n * (1 - Math.pow(1 - k, 3))));
    if (k < 1) raf = requestAnimationFrame(step);
  };
  el.textContent = '0';
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

const FEATURES = [
  { icon: 'orbit', title: 'Огляд на 360°', text: 'Крути кожну техніку мишею чи пальцем, наближай і змінюй ракурс: збоку, зверху, знизу чи навіть очима бійця.', link: ['#/techniques', 'До каталогу'] },
  { icon: 'ghost', title: 'Крок за кроком + привиди', text: 'Повільний показ по кроках, «привид» наступної пози й підсвічені захоплення пояснюють, що саме робити й навіщо.', link: ['#/positions', 'Карта позицій'] },
  { icon: 'timer', title: 'Тренуйся: таймер, квіз, симулятор', text: 'Раундовий таймер, квізи на повторення й симулятор ролла з ланцюжками технік перетворюють перегляд на практику.', link: ['#/train', 'До тренувань'] },
];

export async function mount(el) {
  loadCSS('css/pages/home.css');
  const scope = createCardScope();
  const stops = [];
  let showcase = null, gone = false;

  const root = h('div.page.hm');

  // ---------- hero ----------
  const view = h('div.viewport.hm-view', { 'aria-label': 'Інтерактивна 3D-вітрина технік', role: 'img' });
  const caption = h('div.hm-cap');
  const counter = h('span.hm-count');
  const pauseBtn = h('button.btn.icon.small.hm-ctl', { type: 'button', 'aria-label': 'Пауза', title: 'Пауза / продовжити' }, icon('pause', { size: 16 }));
  const prevBtn = h('button.btn.icon.small.hm-ctl', { type: 'button', 'aria-label': 'Попередня техніка', title: 'Попередня' }, icon('chevronLeft', { size: 16 }));
  const nextBtn = h('button.btn.icon.small.hm-ctl', { type: 'button', 'aria-label': 'Наступна техніка', title: 'Наступна' }, icon('chevronRight', { size: 16 }));
  const ctrl = h('div.hm-ctrl', { hidden: true }, prevBtn, pauseBtn, nextBtn, counter);
  const stageBox = h('div.hm-stage', view, caption, ctrl,
    h('span.hm-hint', icon('orbit', { size: 15 }), 'Крути сцену'));

  root.append(h('section.hm-hero',
    h('div.hm-copy',
      h('span.eyebrow', 'Енциклопедія греплінгу · БЖЖ · дзюдо · боротьба'),
      h('h1.hm-title', 'Дивись прийоми з усіх боків на ', h('span.grad', '360°')),
      h('p.hm-lead', 'Інтерактивні 3D-манекени показують кожну техніку покроково. Крути їх у будь-який бік, вмикай привидів наступних поз і тренуйся прямо в браузері: без реєстрації й навіть офлайн.'),
      h('div.hm-cta',
        h('a.btn.primary.big', { href: '#/techniques' }, icon('grid', { size: 20 }), 'Дивитись техніки'),
        h('a.btn.big', { href: '#/roll' }, icon('dice', { size: 20 }), 'Спробувати симулятор'),
      ),
      h('ul.hm-points',
        ['Без кімоно й з кімоно', 'Українською, з міжнародними термінами', 'Тап — не поразка, а навчання'].map((t) => h('li', icon('check', { size: 15 }), t))),
    ),
    stageBox,
  ));

  // ---------- лічильники ----------
  const totalSteps = TECHNIQUES.reduce((a, t) => a + (t.steps?.length || 0), 0);
  const statDefs = [
    [TECHNIQUES.length, 'технік', 'book'], [totalSteps, 'кроків у 3D', 'play'], [CATEGORIES.length, 'категорій', 'grid'], [POSITIONS.length, 'позицій', 'map'],
  ];
  const stats = h('section.hm-stats', { 'aria-label': 'Статистика' }, statDefs.map(([n, label, ic]) => {
    const num = h('b.hm-num', String(n));
    stops.push(countUp(num, n));
    return h('div.hm-stat', icon(ic, { size: 22 }), h('div', num, h('span', label)));
  }));
  root.append(stats);

  // ---------- техніка дня + продовжити ----------
  const tod = techniqueOfDay();
  const progress = store.get('progress') || {};
  const recent = Object.entries(progress)
    .filter(([id, p]) => techById(id) && (p.views > 0 || p.status !== 'new'))
    .sort((a, b) => (b[1].last || 0) - (a[1].last || 0)).slice(0, 4);
  const streak = store.get('streak')?.count || 0;

  const randomGo = () => {
    if (!TECHNIQUES.length) { toast('У каталозі ще немає технік'); return; }
    navigate('/technique/' + encodeURIComponent(TECHNIQUES[Math.floor(Math.random() * TECHNIQUES.length)].id));
  };

  const todayCol = h('div.hm-today',
    h('div.hm-sec-head', h('div', h('span.eyebrow', 'Щодня нова'), h('h2', 'Техніка дня')),
      h('span.muted', new Date().toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' }))),
    tod ? scope.card(tod, { layout: 'feature' })
      : h('div.empty', 'Техніки ще додаються. Зазирни трохи пізніше.'),
  );
  const contCol = h('aside.hm-cont.panel', { 'aria-label': 'Продовжити' },
    h('div.hm-cont-head', h('h3', 'Продовжити'),
      streak ? h('span.badge.accent', icon('flame', { size: 13 }), `Серія ${streak} ${plural(streak, 'день', 'дні', 'днів')}`) : null),
    recent.length
      ? h('div.hm-cont-list', recent.map(([id, p]) => scope.mini(techById(id), { note: ago(p.last) })))
      : h('div.hm-cont-empty', icon('trendUp', { size: 28 }), h('p', 'Тут з\'являться техніки, які ти переглядав. Почни з техніки дня або обери випадкову.'),
        h('button.btn.small', { type: 'button', onclick: randomGo }, icon('dice', { size: 16 }), 'Випадкова техніка')),
    h('a.hm-cont-foot', { href: '#/progress' }, h('span', `Рівень ${store.level()} · ${store.xp} XP`), h('span.row', 'Мій прогрес', icon('arrowRight', { size: 14 }))),
  );
  root.append(h('section.hm-sec.hm-two', todayCol, contCol));

  // ---------- категорії ----------
  const catTiles = CATEGORIES.map((c) => {
    const list = TECHNIQUES.filter((t) => t.category === c.id);
    const rep = list.slice().sort((a, b) => (a.difficulty || 0) - (b.difficulty || 0))[Math.floor(list.length / 2)];
    const bg = h('div.hm-cat-bg', { 'aria-hidden': 'true' });
    if (rep) scope.thumb(bg, rep, { step: rep.thumb });
    return h('a.hm-cat' + (list.length ? '' : '.soon'), { href: `#/techniques?cat=${c.id}`, style: `--c:${c.color}` },
      bg,
      h('span.hm-cat-icon', icon(CAT_ICON[c.id] || 'logo', { size: 22 })),
      h('div.hm-cat-text', h('strong', c.uk), h('span', c.en)),
      h('span.hm-cat-n', list.length ? `${list.length} ${plural(list.length, 'техніка', 'техніки', 'технік')}` : 'скоро'),
    );
  });
  root.append(h('section.hm-sec',
    h('div.hm-sec-head', h('div', h('span.eyebrow', 'Каталог'), h('h2', 'Обери напрям')), h('a.hm-more', { href: '#/techniques' }, 'Усі техніки', icon('arrowRight', { size: 16 }))),
    h('div.hm-cats', catTiles)));

  // ---------- шлях новачка ----------
  const catIdx = (id) => CATEGORIES.findIndex((c) => c.id === id);
  let path = TECHNIQUES.filter((t) => t.belt === 'white' && (t.difficulty || 1) <= 2);
  if (path.length < 3) path = TECHNIQUES.slice().sort((a, b) => (a.difficulty || 1) - (b.difficulty || 1));
  path = path.sort((a, b) => (a.difficulty || 1) - (b.difficulty || 1) || catIdx(a.category) - catIdx(b.category)).slice(0, 6);
  if (path.length) {
    root.append(h('section.hm-sec',
      h('div.hm-sec-head', h('div', h('span.eyebrow', 'З нуля'), h('h2', 'Шлях новачка'), h('p.hm-sub', 'Найпростіші техніки білого поясу: проходь їх по порядку, і основи будуть у тебе в кишені.')),
        h('a.hm-more', { href: '#/techniques?belt=white&diff=1,2' }, 'Усі для новачків', icon('arrowRight', { size: 16 }))),
      h('ol.hm-path', path.map((t, i) => h('li', scope.card(t, { index: i + 1 }))))));
  }

  // ---------- фічі ----------
  root.append(h('section.hm-sec',
    h('div.hm-sec-head', h('div', h('span.eyebrow', 'Можливості'), h('h2', 'Не просто відео, а 3D, яке слухається'))),
    h('div.hm-feats', FEATURES.map((f) => h('article.hm-feat.panel',
      h('span.hm-feat-icon', icon(f.icon, { size: 26 })),
      h('h3', f.title), h('p', f.text),
      h('a.hm-more', { href: f.link[0] }, f.link[1], icon('arrowRight', { size: 15 })))))));

  // ---------- фінальний CTA ----------
  root.append(h('section.hm-final',
    h('div', h('h2', 'Готовий до першого ролла?'), h('p', 'Обери техніку, подивись її з усіх боків і повтори на татамі. Двох хвилин на день досить, щоб рухатись уперед.')),
    h('div.hm-cta',
      h('a.btn.primary.big', { href: '#/techniques' }, icon('grid', { size: 20 }), 'Дивитись техніки'),
      h('button.btn.big', { type: 'button', onclick: randomGo }, icon('dice', { size: 20 }), 'Випадкова техніка'),
      h('a.btn.big.ghost', { href: '#/quiz' }, icon('brain', { size: 20 }), 'Пройти квіз'),
    )));

  el.append(root);

  // ---------- 3D-вітрина (у фоні, не блокує показ сторінки) ----------
  const fallback = (msg) => {
    view.replaceChildren(h('div.hm-fallback', icon('orbit', { size: 84 }), h('strong', '3D-вітрина'), h('span', msg),
      TECHNIQUES.length ? h('a.btn.small', { href: '#/techniques' }, 'До каталогу') : null));
    caption.replaceChildren();
    ctrl.hidden = true;
  };
  if (!TECHNIQUES.length) fallback('Техніки ще додаються. Зазирни трохи пізніше.');
  else {
    const picks = shuffle(TECHNIQUES.filter((t) => t.steps?.length)).slice(0, 14);
    createShowcase(view, picks, {
      caption,
      onChange: (t, i, n) => { counter.textContent = `${i + 1} / ${n}`; },
    }).then((sc) => {
      if (gone) { sc.destroy(); return; }
      showcase = sc;
      if (sc.count > 1) {
        ctrl.hidden = false;
        prevBtn.onclick = () => sc.prev();
        nextBtn.onclick = () => sc.next();
        pauseBtn.onclick = () => {
          const p = sc.togglePause();
          pauseBtn.replaceChildren(icon(p ? 'play' : 'pause', { size: 16 }));
          pauseBtn.setAttribute('aria-label', p ? 'Продовжити' : 'Пауза');
        };
      }
    }).catch((e) => {
      if (gone) return;
      console.warn('[home] вітрину не запущено:', e?.message || e);
      fallback('Для живої вітрини потрібен WebGL. Решта сайту працює як звичайно.');
    });
  }

  return () => {
    gone = true;
    stops.forEach((f) => f?.());
    showcase?.destroy();
    showcase = null;
    scope.destroy();
  };
}
