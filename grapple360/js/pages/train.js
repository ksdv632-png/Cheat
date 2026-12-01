// Сторінка «Тренування»: таймер, дрилі, розминка, журнал. Вкладки живуть, поки відкрита сторінка (таймер не зупиняється при перемиканні).
import { h, icon, loadCSS } from '../core/dom.js';
import { setQuery } from '../core/router.js';
import { soundToggle } from '../ui/game-sound.js';
import { createTimerTab } from '../ui/train/timer.js';
import { createDrillsTab } from '../ui/train/drills.js';
import { createWarmupTab } from '../ui/train/warmup.js';
import { createJournalTab } from '../ui/train/journal.js';

const TABS = [
  { id: 'timer', label: 'Таймер', icon: 'timer', make: createTimerTab },
  { id: 'drills', label: 'Дрилі', icon: 'repeat', make: createDrillsTab },
  { id: 'warmup', label: 'Розминка', icon: 'sun', make: createWarmupTab },
  { id: 'journal', label: 'Журнал', icon: 'calendar', make: createJournalTab },
];

export async function mount(el, { query = {} } = {}) {
  loadCSS('css/pages/ui-game.css');
  loadCSS('css/pages/train.css');
  const root = h('div.page.train');
  const inst = {}, panels = {}, btns = {};
  let current = null;

  const api = {
    openJournal(prefill) { show('journal'); inst.journal?.prefill?.(prefill); },
    switchTab: (id) => show(id),
  };

  const tablist = h('div.tabs.tr-tabs', { role: 'tablist', 'aria-label': 'Розділи тренування' },
    TABS.map((t) => {
      const b = h('button', { type: 'button', role: 'tab', id: `tab-${t.id}`, 'aria-controls': `panel-${t.id}`, 'aria-selected': 'false', tabindex: '-1', onclick: () => show(t.id) },
        icon(t.icon, { size: 17 }), h('span', t.label));
      btns[t.id] = b; return b;
    }));
  tablist.addEventListener('keydown', (e) => {
    const i = TABS.findIndex((t) => t.id === current);
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (n == null) return;
    e.preventDefault(); show(TABS[(n + TABS.length) % TABS.length].id); btns[current].focus();
  });

  const body = h('div.tr-body');
  for (const t of TABS) {
    panels[t.id] = h('div.tr-panel', { role: 'tabpanel', id: `panel-${t.id}`, 'aria-labelledby': `tab-${t.id}`, hidden: true });
    body.append(panels[t.id]);
  }

  root.append(
    h('div.page-head.tr-head',
      h('div', h('span.eyebrow', 'Татамі'), h('h1', 'Тренування'), h('p', 'Раундовий таймер із гонгом, генератор дрилів, покрокова розминка та журнал тренувань.')),
      soundToggle()),
    tablist, body);
  el.append(root);

  function show(id) {
    if (!panels[id]) id = 'timer';
    if (!inst[id]) {
      try {
        const t = TABS.find((x) => x.id === id);
        inst[id] = t.make(api);
        panels[id].append(inst[id].el);
      } catch (e) { console.error('[train]', id, e); panels[id].append(h('div.empty', 'Не вдалося завантажити розділ.')); inst[id] = { el: panels[id] }; }
    }
    current = id;
    for (const t of TABS) {
      const on = t.id === id;
      panels[t.id].hidden = !on;
      btns[t.id].setAttribute('aria-selected', String(on));
      btns[t.id].tabIndex = on ? 0 : -1;
    }
    try { setQuery({ tab: id === 'timer' ? '' : id }); } catch { /* ignore */ }
  }

  // Space — пауза/продовження (таймер або розминка)
  const onKey = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code !== 'Space' && e.key !== ' ') return;
    const tab = inst[current];
    if (current === 'timer' || current === 'warmup') tab?.handleKey?.(e);
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKey);

  show(TABS.some((t) => t.id === query.tab) ? query.tab : 'timer');

  return () => {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKey);
    for (const k of Object.keys(inst)) { try { inst[k].destroy?.(); } catch (e) { console.error(e); } }
  };
}
