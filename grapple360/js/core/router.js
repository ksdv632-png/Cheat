// Мінімальний hash-роутер: #/technique/armbar?step=2
function compile(path) {
  const keys = [];
  const re = new RegExp('^' + path.replace(/\/:(\w+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }) + '/?$');
  return { re, keys };
}

export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path || '/', query: Object.fromEntries(new URLSearchParams(qs)) };
}

export function navigate(path, { replace = false } = {}) {
  const target = '#' + path;
  if (replace) history.replaceState(null, '', target), window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}

/** Оновити query-параметри без нового запису в історії (для "поділитися"). */
export function setQuery(params, { replace = true } = {}) {
  const { path, query } = parseHash();
  const q = new URLSearchParams({ ...query, ...params });
  for (const [k, v] of [...q]) if (v === '' || v == null) q.delete(k);
  const s = '#' + path + (q.toString() ? '?' + q : '');
  if (replace) history.replaceState(null, '', s); else location.hash = s;
}

export function createRouter(routes, onRoute) {
  const compiled = routes.map((r) => ({ ...r, ...compile(r.path) }));
  const resolve = () => {
    const { path, query } = parseHash();
    for (const r of compiled) {
      const m = r.re.exec(path);
      if (m) {
        const params = {};
        r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        return onRoute({ route: r, params, query, path });
      }
    }
    return onRoute({ route: null, params: {}, query, path });
  };
  window.addEventListener('hashchange', resolve);
  return { start: resolve, resolve };
}
