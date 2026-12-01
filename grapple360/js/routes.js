// Таблиця сторінок. Кожна сторінка — модуль js/pages/<page>.js з `export async function mount(el, ctx)`,
// що (необов'язково) повертає функцію очищення.
export const ROUTES = [
  { path: '/', page: 'home', title: 'Головна' },
  { path: '/techniques', page: 'library', title: 'Техніки', nav: true, icon: 'grid' },
  { path: '/technique/:id', page: 'technique', title: 'Техніка' },
  { path: '/positions', page: 'positions', title: 'Карта позицій', nav: true, icon: 'map' },
  { path: '/roll', page: 'roll', title: 'Симулятор ролла', nav: true, icon: 'dice' },
  { path: '/train', page: 'train', title: 'Тренування', nav: true, icon: 'timer' },
  { path: '/quiz', page: 'quiz', title: 'Квіз', nav: true, icon: 'brain' },
  { path: '/progress', page: 'progress', title: 'Прогрес', nav: true, icon: 'trophy' },
  { path: '/glossary', page: 'glossary', title: 'Словник', nav: true, icon: 'book' },
];
