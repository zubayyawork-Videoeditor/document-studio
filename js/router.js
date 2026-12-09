/**
 * router.js — hash-based routing (#/invoices, #/settings/profile …).
 * Works when the app is opened from a file, needs no server, and keeps the
 * browser Back button working.
 *
 * A route module exports `render(container, params)` and may return a cleanup
 * function. A module can also export `canLeave()` returning false (or a
 * Promise of false) to block navigation, e.g. for unsaved changes.
 */

const routes = [];
let current = { cleanup: null, guard: null };
let onNavigate = () => {};
let lastHash = '';

/** pattern like '/settings/:tab?' */
export function addRoute(pattern, loader, meta = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern
    .replace(/\/:(\w+)\?/g, (_, k) => { keys.push(k); return '(?:/([^/]+))?'; })
    .replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ pattern, re, keys, loader, meta });
}

export function setNavigateHandler(fn) { onNavigate = fn; }

/** Lets the active page register an unsaved-changes guard. */
export function setLeaveGuard(fn) { current.guard = fn; }

export function navigate(path) {
  const target = '#' + (path.startsWith('/') ? path : '/' + path);
  if (location.hash === target) handle();
  else location.hash = target;
}

/** Changes the address without reloading the page (e.g. new → saved id). */
export function replacePath(path) {
  history.replaceState(null, '', '#' + path);
  lastHash = location.hash;
}

export function currentPath() { return (location.hash || '#/').slice(1) || '/'; }

async function handle() {
  const [path, qs] = currentPath().split('?');
  if (current.guard && lastHash && lastHash !== location.hash) {
    const ok = await current.guard();
    if (!ok) { history.replaceState(null, '', lastHash); return; }
  }
  let match = null;
  for (const r of routes) {
    const m = r.re.exec(path);
    if (m) { match = { route: r, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1] ? decodeURIComponent(m[i + 1]) : undefined])) }; break; }
  }
  if (!match) { navigate('/dashboard'); return; }
  match.params.query = Object.fromEntries(new URLSearchParams(qs || ''));
  lastHash = location.hash;
  if (typeof current.cleanup === 'function') { try { current.cleanup(); } catch (e) { console.error(e); } }
  current = { cleanup: null, guard: null };
  // A fresh container per page, so listeners a page added never leak into the next one.
  const old = document.getElementById('view');
  const container = old.cloneNode(false);
  old.replaceWith(container);
  onNavigate(match.route.meta, path);
  try {
    container.innerHTML = '<div class="boot">Loading…</div>';
    const cleanup = await match.route.loader(container, match.params);
    current.cleanup = cleanup;
  } catch (err) {
    console.error(err);
    container.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'alert alert-error';
    box.textContent = 'This page could not be loaded: ' + (err && err.message ? err.message : String(err));
    container.appendChild(box);
  }
  container.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

export function startRouter() {
  window.addEventListener('hashchange', handle);
  if (!location.hash || location.hash === '#' || location.hash === '#/') history.replaceState(null, '', '#/dashboard');
  handle();
}
