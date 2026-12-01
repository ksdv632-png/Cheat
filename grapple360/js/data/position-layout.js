// Розкладка карти позицій: координати вузлів і кластерів у «віртуальному» полотні width × height.
// Дані позицій (js/data/positions.js) знають лише family; тут — де саме вузол стоїть на карті.
// Якщо в positions.js з'явиться позиція без запису в `nodes` — графи розкладуть її автоматично в ряд «Інше».

/** Кольори й назви сімейств позицій (family) — для вузлів, кластерів і легенди. */
export const FAMILIES = {
  stand: { uk: 'Стійка', color: '#f4b942' },
  scramble: { uk: 'Скрамбл', color: '#2dd4bf' },
  guard: { uk: 'Гард', color: '#a78bfa' },
  top: { uk: 'Верхній контроль', color: '#60a5fa' },
  back: { uk: 'Спина', color: '#fb7185' },
  leg: { uk: 'Ноги', color: '#e879f9' },
  finish: { uk: 'Фініш', color: '#34d399' },
};

/** Порядок кластерів (легенда, мобільний список, порядок фокусу з клавіатури). */
export const FAMILY_ORDER = ['stand', 'scramble', 'guard', 'top', 'back', 'leg', 'finish'];

export const LAYOUT = {
  width: 1260,
  height: 800,
  // Підписи кластерів беруться з FAMILIES[family].uk
  clusters: [
    { family: 'stand', x: 20, y: 255, w: 150, h: 250 },
    { family: 'scramble', x: 200, y: 50, w: 520, h: 140 },
    { family: 'guard', x: 200, y: 255, w: 520, h: 360 },
    { family: 'finish', x: 740, y: 50, w: 140, h: 140 },
    { family: 'back', x: 900, y: 50, w: 340, h: 140 },
    { family: 'top', x: 880, y: 255, w: 360, h: 360 },
    { family: 'leg', x: 700, y: 650, w: 190, h: 120 },
  ],
  nodes: {
    standing: { x: 95, y: 335 },
    clinch: { x: 95, y: 445 },

    sprawl: { x: 280, y: 130 },
    'front-headlock': { x: 460, y: 130 },
    turtle: { x: 640, y: 130 },

    'spider-guard': { x: 285, y: 335 },
    'de-la-riva': { x: 460, y: 335 },
    'x-guard': { x: 635, y: 335 },
    'closed-guard': { x: 285, y: 445 },
    'open-guard': { x: 460, y: 445 },
    'single-leg-x': { x: 635, y: 445 },
    'half-guard': { x: 285, y: 555 },
    'butterfly-guard': { x: 460, y: 555 },

    tap: { x: 810, y: 130 },
    'back-control': { x: 1070, y: 130 },

    'side-control': { x: 970, y: 335 },
    'scarf-hold': { x: 1145, y: 335 },
    'knee-on-belly': { x: 970, y: 445 },
    mount: { x: 1145, y: 445 },
    'north-south': { x: 970, y: 555 },
    'high-mount': { x: 1145, y: 555 },

    'ashi-garami': { x: 795, y: 715 },
  },
};
