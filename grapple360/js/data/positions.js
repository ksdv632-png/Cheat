// Канонічний список позицій. `from` / `to` у техніках посилаються на ці id.
// family: stand | guard | top | back | scramble | leg | finish
export const POSITIONS = [
  { id: 'standing', family: 'stand', name: { uk: 'Стійка', en: 'Standing' }, desc: 'Обидва на ногах, дистанція для захоплень і тейкдаунів.' },
  { id: 'clinch', family: 'stand', name: { uk: 'Клінч', en: 'Clinch' }, desc: 'Тісний контакт у стійці: захоплення голови, рук чи корпусу.' },

  { id: 'closed-guard', family: 'guard', name: { uk: 'Закритий гард', en: 'Closed Guard' }, desc: 'Ноги знизу замкнені навколо корпусу суперника.' },
  { id: 'open-guard', family: 'guard', name: { uk: 'Відкритий гард', en: 'Open Guard' }, desc: 'Нижній тримає дистанцію стопами, колінами й захопленнями.' },
  { id: 'butterfly-guard', family: 'guard', name: { uk: 'Гард «метелик»', en: 'Butterfly Guard' }, desc: 'Нижній сидить, обидві стопи зсередини стегон суперника.' },
  { id: 'half-guard', family: 'guard', name: { uk: 'Напівгард', en: 'Half Guard' }, desc: 'Нижній утримує одну ногу суперника між своїми ногами.' },
  { id: 'de-la-riva', family: 'guard', name: { uk: 'Де Ла Рива', en: 'De La Riva Guard' }, desc: 'Гачок зовні ноги суперника, захоплення щиколотки.' },
  { id: 'spider-guard', family: 'guard', name: { uk: 'Павучий гард', en: 'Spider Guard' }, desc: 'Стопи на біцепсах, контроль рукавів.' },
  { id: 'x-guard', family: 'guard', name: { uk: 'X-гард', en: 'X-Guard' }, desc: 'Нижній під суперником, що стоїть, контролює ногу в X-формі.' },
  { id: 'single-leg-x', family: 'guard', name: { uk: 'Single Leg X', en: 'Single Leg X' }, desc: 'Нога суперника затиснута між ногами, нижній сидить збоку.' },

  { id: 'side-control', family: 'top', name: { uk: 'Бічний контроль', en: 'Side Control' }, desc: 'Верхній лежить впоперек корпусу суперника, що лежить на спині.' },
  { id: 'mount', family: 'top', name: { uk: 'Маунт', en: 'Mount' }, desc: 'Верхній сидить на грудях/животі суперника.' },
  { id: 'high-mount', family: 'top', name: { uk: 'Високий маунт', en: 'High Mount' }, desc: 'Маунт, зсунутий до пахв суперника.' },
  { id: 'knee-on-belly', family: 'top', name: { uk: 'Коліно на животі', en: 'Knee on Belly' }, desc: 'Верхній тисне коліном на живіт, друга нога відставлена.' },
  { id: 'north-south', family: 'top', name: { uk: 'Північ–Південь', en: 'North-South' }, desc: 'Верхній лежить головою до ніг суперника.' },
  { id: 'scarf-hold', family: 'top', name: { uk: 'Кеса-гатаме', en: 'Scarf Hold' }, desc: 'Верхній зверху збоку, голова суперника затиснута під пахвою.' },

  { id: 'back-control', family: 'back', name: { uk: 'Контроль спини', en: 'Back Control' }, desc: 'Верхній позаду суперника, гачки та «пояс безпеки».' },
  { id: 'turtle', family: 'scramble', name: { uk: 'Черепаха', en: 'Turtle' }, desc: 'Суперник на четвереньках, закрившись.' },
  { id: 'front-headlock', family: 'scramble', name: { uk: 'Фронтальний хедлок', en: 'Front Headlock' }, desc: 'Спереду контролюємо голову й руку суперника.' },
  { id: 'sprawl', family: 'scramble', name: { uk: 'Спрол', en: 'Sprawl' }, desc: 'Відкинуті ноги назад проти пострілу в ноги.' },
  { id: 'ashi-garami', family: 'leg', name: { uk: 'Аші-гарамі', en: 'Ashi Garami' }, desc: 'Заплутування ніг для больових на ноги.' },

  { id: 'tap', family: 'finish', name: { uk: 'Здача (тап)', en: 'Submission' }, desc: 'Прийом завершено — суперник здається.' },
];

export const POSITION_IDS = POSITIONS.map((p) => p.id);
export const posById = (id) => POSITIONS.find((p) => p.id === id);
