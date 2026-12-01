// СТОРІНКА-ЗАГЛУШКА «Словник». Замінюється повною реалізацією.
import { h } from '../core/dom.js';

export async function mount(el) {
  el.append(h('div.page', h('div.page-head', h('span.eyebrow', 'Grapple360'), h('h1', 'Словник'), h('p', 'Ця сторінка ще в розробці.'))));
}
