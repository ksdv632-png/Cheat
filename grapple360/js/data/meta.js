// Довідники: категорії, пояси, ролі. Використовуються і даними, і інтерфейсом, і валідатором.

export const CATEGORIES = [
  { id: 'takedown', uk: 'Тейкдауни та кидки', en: 'Takedowns & Throws', color: '#f59e0b' },
  { id: 'guard-pass', uk: 'Проходи та відкриття гарду', en: 'Guard Passing', color: '#3b82f6' },
  { id: 'sweep', uk: 'Свіпи та гард знизу', en: 'Sweeps & Guard', color: '#8b5cf6' },
  { id: 'transition', uk: 'Просування позиції', en: 'Transitions', color: '#14b8a6' },
  { id: 'choke', uk: 'Удушення', en: 'Chokes', color: '#ef4444' },
  { id: 'joint-lock', uk: 'Больові прийоми', en: 'Joint Locks', color: '#ec4899' },
  { id: 'escape', uk: 'Виходи з поганих позицій', en: 'Escapes', color: '#22c55e' },
];

export const BELTS = [
  { id: 'white', uk: 'Білий', color: '#f1f1f1' },
  { id: 'blue', uk: 'Синій', color: '#2f6df6' },
  { id: 'purple', uk: 'Фіолетовий', color: '#8b5cf6' },
  { id: 'brown', uk: 'Коричневий', color: '#8a5a33' },
  { id: 'black', uk: 'Чорний', color: '#1b1b1f' },
];

export const ROLES = { top: 'Зверху', bottom: 'Знизу', standing: 'У стійці' };
export const GI_MODES = { both: 'Gi / No-Gi', gi: 'Gi', nogi: 'No-Gi' };

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);
export const BELT_IDS = BELTS.map((b) => b.id);
export const catById = (id) => CATEGORIES.find((c) => c.id === id);
export const beltById = (id) => BELTS.find((b) => b.id === id);
