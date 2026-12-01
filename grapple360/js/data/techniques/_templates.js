// Службовий файл: показує всі шаблони з engine/poses.js як "кроки" (не входить у каталог).
import { standingPair, clinchPair, closedGuard, mount, sideControl } from '../../engine/poses.js';

const step = (title, pair) => ({ title, text: 'Шаблон позиції для перевірки геометрії рушія.', pose: pair, hold: 0.5 });

export default [{
  id: 'templates-demo',
  name: { uk: 'Шаблони поз', en: 'Pose templates' },
  category: 'takedown', difficulty: 1, belt: 'white', role: 'standing', from: 'standing', to: 'standing',
  summary: 'Службова демонстрація шаблонів поз для перевірки рушія.',
  tips: ['a', 'b'], mistakes: ['a', 'b'],
  steps: [
    step('Стійка', standingPair()),
    step('Клінч', clinchPair()),
    step('Закритий гард (A знизу)', closedGuard()),
    step('Маунт (A зверху)', mount()),
    step('Бічний контроль (A зверху)', sideControl()),
  ],
}];
