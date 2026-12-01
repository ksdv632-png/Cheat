// Screen Wake Lock: екран не гасне під час тренування. Безпечно ігнорує відмову/відсутність API.
export function createWake(isActive = () => true) {
  let lock = null;
  async function acquire() {
    try {
      if (!('wakeLock' in navigator) || lock) return;
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener?.('release', () => { lock = null; });
    } catch { lock = null; }
  }
  function release() { try { lock?.release?.(); } catch { /* ignore */ } lock = null; }
  const onVis = () => { if (document.visibilityState === 'visible' && isActive()) acquire(); };
  document.addEventListener('visibilitychange', onVis);
  return { acquire, release, destroy() { release(); document.removeEventListener('visibilitychange', onVis); } };
}
