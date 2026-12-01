// Панель кроків: велика картка активного кроку + список кроків (клік = перехід).
// Також — режим «Тренування пам’яті» (текст прихований, користувач згадує й оцінює себе).
import { h, icon } from '../core/dom.js';

export function buildSteps(ctrl) {
  const { tech } = ctrl;
  const n = tech.steps.length;
  const now = h('section.tp-now', { 'aria-live': 'polite', 'aria-label': 'Поточний крок' });
  const items = tech.steps.map((st, i) => {
    const num = h('span.tp-step-n', String(i + 1));
    const title = h('b.tp-step-t', st.title);
    const body = h('span.tp-step-b', title, st.key ? h('span.tp-key.sm', st.key) : null);
    const btn = h('button.tp-step', { type: 'button', onclick: () => ctrl.goToStep(i), 'aria-label': `Крок ${i + 1}: ${st.title}` }, num, body);
    return { li: h('li', btn), btn, title, st, i };
  });
  const list = h('ol.tp-steps', items.map((x) => x.li));

  let sig = '';
  const keyPlate = (text) => h('div.tp-key.lg', h('span.tp-key-l', icon('target', { size: 16 }), 'Ключ'), h('span.tp-key-t', text));

  function renderNow(s) {
    const i = s.active, st = tech.steps[i], m = ctrl.mem;
    if (m.on && m.finished) {
      const pct = m.score / n;
      now.replaceChildren(
        h('div.tp-now-top', h('span.tp-now-num', 'Тренування пам’яті'), h('button.btn.small.ghost', { type: 'button', onclick: () => ctrl.setMemory(false) }, icon('x', { size: 16 }), 'Вийти')),
        h('h2.tp-now-title', `Згадано ${m.score} з ${n}`),
        h('p.tp-now-text', pct === 1 ? 'Бездоганно! Ти пам’ятаєш усі кроки — час відточувати техніку на килимі.' : pct >= 0.8 ? 'Дуже добре! Лишилось підтягнути пару деталей.' : 'Непогано для початку. Передивись кроки, які забулись, і спробуй ще раз.'),
        h('div.tp-now-actions', h('button.btn.primary', { type: 'button', onclick: () => ctrl.memRestart() }, icon('rotate', { size: 18 }), 'Ще раз'), h('button.btn', { type: 'button', onclick: () => ctrl.setMemory(false) }, 'До кроків')),
      );
      return;
    }
    if (m.on) {
      const shown = m.revealed.has(i);
      const top = h('div.tp-now-top',
        h('span.tp-now-num', h('b', `Крок ${i + 1}`), ` / ${n}`, h('span.tp-mem-tag', 'Пам’ять')),
        h('button.btn.small.ghost', { type: 'button', onclick: () => ctrl.setMemory(false), title: 'Вийти з тренування' }, icon('x', { size: 16 }), 'Вийти'),
      );
      if (!shown) {
        now.replaceChildren(top,
          h('h2.tp-now-title', 'Що тут відбувається?'),
          h('p.tp-now-text.muted', 'Придивись до пози 3D-моделі й згадай: що ти робиш на цьому кроці та яка ключова деталь?'),
          h('div.tp-blur', h('i'), h('i'), h('i')),
          h('div.tp-now-actions', h('button.btn.primary', { type: 'button', onclick: () => ctrl.memReveal() }, icon('eye', { size: 18 }), 'Показати відповідь')),
        );
      } else {
        now.replaceChildren(top,
          h('h2.tp-now-title', st.title),
          h('p.tp-now-text', st.text),
          st.key ? keyPlate(st.key) : null,
          h('div.tp-now-actions',
            h('button.btn.primary', { type: 'button', onclick: () => ctrl.memAnswer(true) }, icon('check', { size: 18 }), 'Згадав'),
            h('button.btn', { type: 'button', onclick: () => ctrl.memAnswer(false) }, icon('x', { size: 18 }), 'Забув'),
          ),
        );
      }
      return;
    }
    now.replaceChildren(
      h('div.tp-now-top',
        h('span.tp-now-num', h('b', `Крок ${i + 1}`), ` / ${n}`),
        h('button.btn.small.ghost.tp-listen', { type: 'button', title: 'Прослухати цей крок', 'aria-label': 'Прослухати цей крок', onclick: () => ctrl.speakStep(ctrl.state.active, { force: true }) }, icon('volume', { size: 16 }), 'Прослухати'),
      ),
      h('h2.tp-now-title', st.title),
      h('p.tp-now-text', st.text),
      st.key ? keyPlate(st.key) : null,
    );
  }

  function sync(s) {
    const m = ctrl.mem;
    const k = [s.active, m.on, m.finished, m.revealed.has(s.active), m.results.join(), m.score].join('|');
    if (k !== sig) { sig = k; renderNow(s); }
    items.forEach((x) => {
      const isActive = x.i === s.active;
      x.btn.classList.toggle('active', isActive);
      x.btn.classList.toggle('done', x.i < s.active);
      if (isActive) x.btn.setAttribute('aria-current', 'step'); else x.btn.removeAttribute('aria-current');
      const hidden = m.on && !m.revealed.has(x.i);
      x.btn.classList.toggle('masked', hidden);
      x.title.textContent = hidden ? 'Крок прихований' : x.st.title;
      x.btn.classList.toggle('ok', m.on && m.results[x.i] === true);
      x.btn.classList.toggle('miss', m.on && m.results[x.i] === false);
    });
  }
  let lastActive = -1;
  const scrollToActive = (s) => {
    if (s.active === lastActive) return;
    lastActive = s.active;
    const it = items[s.active]?.li;
    if (!it || list.scrollHeight <= list.clientHeight + 2) return;
    list.scrollTo({ top: it.offsetTop - list.clientHeight / 2 + it.offsetHeight / 2, behavior: 'smooth' });
  };
  const off = ctrl.on((s) => { sync(s); scrollToActive(s); });
  sync(ctrl.state);
  return { now, list, sync, destroy: off };
}

/** Текстовий режим (без WebGL): усі кроки підряд. */
export function buildTextSteps(tech) {
  return h('ol.tp-text-steps', tech.steps.map((st, i) => h('li.tp-text-step',
    h('span.tp-step-n', String(i + 1)),
    h('div', h('h3', st.title), h('p', st.text), st.key ? h('div.tp-key.lg', h('span.tp-key-l', icon('target', { size: 16 }), 'Ключ'), h('span.tp-key-t', st.key)) : null),
  )));
}
