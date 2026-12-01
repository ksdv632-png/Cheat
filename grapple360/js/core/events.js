// Мікро-шина подій для всього застосунку
const map = new Map();
export const bus = {
  on(ev, fn) { (map.get(ev) || map.set(ev, new Set()).get(ev)).add(fn); return () => map.get(ev)?.delete(fn); },
  emit(ev, data) { map.get(ev)?.forEach((f) => { try { f(data); } catch (e) { console.error('[bus]', ev, e); } }); },
};
