// Збирає всі техніки. Кожен файл підвантажується окремо, тож помилка в одному не ламає решту.
export const FILES = ['guard-pass', 'sweeps', 'chokes', 'joint-locks', 'escapes', 'takedowns', 'examples'];

export const TECHNIQUES = [];
export const LOAD_ERRORS = [];
for (const f of FILES) {
  try {
    const m = await import(`./${f}.js`);
    TECHNIQUES.push(...(m.default || []));
  } catch (e) {
    LOAD_ERRORS.push({ file: f, error: e.message });
    console.error(`[techniques] не вдалося завантажити ${f}.js:`, e);
  }
}
