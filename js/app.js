/**
 * app.js — application entry point.
 * Builds the shell (sidebar, top bar), registers routes, runs the first-run
 * wizard when needed, and keeps the storage indicator up to date.
 */
import { openDB, storageStatus, onChange, getSetting } from './database.js';
import { addRoute, startRouter, setNavigateHandler, navigate } from './router.js';
import { html, mount, $, on } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { toast } from './ui/feedback.js';
import { getProfile, isSetupComplete } from './settings-data.js';
import { APP_VERSION } from './defaults.js';

import * as dashboard from './modules/dashboard.js';
import * as settings from './modules/settings.js';
import * as wizard from './modules/setup-wizard.js';
import * as backup from './modules/backup-page.js';
import * as history from './modules/history.js';
import * as clients from './modules/clients.js';
import * as services from './modules/services.js';
import * as quotations from './modules/quotations.js';
import * as invoices from './modules/invoices.js';
import * as payments from './modules/payments.js';
import { seedSampleData } from './preview/sample-data.js';
import { clearAllStores } from './backup.js';

const NAV = [
  { group: 'Workspace' },
  { path: '/dashboard', label: 'Overview', icon: 'dashboard' },
  { path: '/quotations', label: 'Quotations', icon: 'quotation' },
  { path: '/invoices', label: 'Invoices', icon: 'invoice' },
  { path: '/payments', label: 'Payments & Receipts', icon: 'payment' },
  { group: 'Library' },
  { path: '/clients', label: 'Clients', icon: 'clients' },
  { path: '/services', label: 'Services', icon: 'services' },
  { path: '/history', label: 'Document History', icon: 'history' },
  { group: 'System' },
  { path: '/settings', label: 'Settings', icon: 'settings' },
  { path: '/backup', label: 'Backup & Restore', icon: 'backup' },
];

const LS_SIDEBAR = 'bds.sidebarCollapsed';

function shell() {
  const collapsed = localStorage.getItem(LS_SIDEBAR) === '1';
  return html`
  <div class="app ${collapsed ? 'sidebar-collapsed' : ''}" id="app">
    <aside class="sidebar" aria-label="Main navigation">
      <div class="brand">
        <div class="brand-mark" id="brand-mark">ZN</div>
        <div class="brand-text">
          <div class="brand-name" id="brand-name">Zubayya Nowsin</div>
          <div class="brand-sub">Business Document Studio</div>
        </div>
      </div>
      <nav class="nav">
        ${NAV.map((n) => n.group
          ? html`<div class="nav-label">${n.group}</div>`
          : html`<a href="#${n.path}" data-path="${n.path}" title="${n.label}">${icon(n.icon)}<span>${n.label}</span></a>`)}
      </nav>
      <div class="sidebar-foot">
        <div class="storage-status" id="storage-status" title="Where your data is saved">
          <span class="storage-dot"></span><span class="storage-text">Checking storage…</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm collapse-btn" id="collapse-btn" style="width:100%;justify-content:flex-start" aria-label="Collapse sidebar">
          ${icon('sidebar')}<span class="storage-text">Collapse sidebar</span>
        </button>
      </div>
    </aside>
    <div class="nav-scrim" id="nav-scrim"></div>
    <div class="main">
      <header class="topbar">
        <button type="button" class="btn btn-ghost btn-icon menu-btn" id="menu-btn" aria-label="Open navigation">${icon('menu')}</button>
        <div class="topbar-title" id="topbar-title">Overview</div>
        <div class="topbar-spacer"></div>
        <span class="badge badge-warning hidden" id="offline-badge">${icon('wifiOff')} Offline — everything still works</span>
        <a class="btn btn-primary btn-sm" href="#/quotations/new">${icon('plus')}<span class="hide-sm">New quotation</span></a>
      </header>
      <main class="content" id="view" tabindex="-1"></main>
    </div>
  </div>`;
}

function registerRoutes() {
  addRoute('/dashboard', dashboard.render, { path: '/dashboard', title: 'Overview' });
  addRoute('/settings/:tab?', settings.render, { path: '/settings', title: 'Settings' });
  addRoute('/backup', backup.render, { path: '/backup', title: 'Backup & Restore' });
  addRoute('/quotations/:id?', quotations.render, { path: '/quotations', title: 'Quotations' });
  addRoute('/invoices/:id?', invoices.render, { path: '/invoices', title: 'Invoices' });
  addRoute('/payments/:id?', payments.render, { path: '/payments', title: 'Payments & Receipts' });
  addRoute('/receipts/:id', payments.renderReceipt, { path: '/payments', title: 'Payment receipt' });
  addRoute('/clients/:id?', clients.render, { path: '/clients', title: 'Clients' });
  addRoute('/services/:id?', services.render, { path: '/services', title: 'Services' });
  addRoute('/history/:id?', history.render, { path: '/history', title: 'Document History' });
}

async function refreshBrand() {
  const p = await getProfile();
  const name = p.brandName || p.fullName || 'Business Document Studio';
  $('#brand-name').textContent = name;
  const mark = $('#brand-mark');
  if (p.logo) mount(mark, html`<img src="${p.logo}" alt="">`);
  else mark.textContent = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'BD';
  document.title = `${name} — Business Document Studio`;
}

function formatBytes(n) {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function refreshStorage() {
  const el = $('#storage-status');
  if (!el) return;
  const s = await storageStatus();
  const last = await getSetting('lastBackupAt', null);
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
  const dot = el.querySelector('.storage-dot');
  dot.className = 'storage-dot' + (days === null || days > 7 ? ' warn' : '');
  const parts = [`Saved on this device${s.usage != null ? ' · ' + formatBytes(s.usage) : ''}`];
  parts.push(last ? `Last backup ${days === 0 ? 'today' : days + ' d ago'}` : 'No backup yet');
  el.querySelector('.storage-text').innerHTML = parts.map((x) => `<div>${x}</div>`).join('');
  el.title = `Data is stored in this browser's IndexedDB${s.persisted ? ' (persistent storage granted)' : ''}. Make regular backups from Backup & Restore.`;
}

function bindShell() {
  const app = $('#app');
  $('#collapse-btn').addEventListener('click', () => {
    app.classList.toggle('sidebar-collapsed');
    localStorage.setItem(LS_SIDEBAR, app.classList.contains('sidebar-collapsed') ? '1' : '0');
  });
  $('#menu-btn').addEventListener('click', () => app.classList.add('nav-open'));
  $('#nav-scrim').addEventListener('click', () => app.classList.remove('nav-open'));
  on(app, 'click', '.nav a', () => app.classList.remove('nav-open'));

  const setOnline = () => $('#offline-badge').classList.toggle('hidden', navigator.onLine);
  window.addEventListener('online', setOnline);
  window.addEventListener('offline', setOnline);
  setOnline();

  setNavigateHandler((meta) => {
    $('#topbar-title').textContent = meta.title || '';
    document.querySelectorAll('.nav a').forEach((a) => {
      const active = a.dataset.path === meta.path;
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  });

  onChange((store, key) => {
    if (store === 'settings' && key === 'profile') refreshBrand();
    refreshStorage();
  });
}

function registerServiceWorker() {
  // Service workers only run on http(s) pages; a double-clicked file works offline anyway.
  if (!/^https?:$/.test(location.protocol) || window.BDS_PREVIEW) return;
  const link = document.createElement('link');
  link.rel = 'manifest'; link.href = 'manifest.webmanifest';
  document.head.appendChild(link);
  if ('serviceWorker' in navigator && !window.BDS_PREVIEW) {
    navigator.serviceWorker.register('service-worker.js').catch((e) => console.warn('Offline cache not registered:', e.message));
  }
}

function previewBanner() {
  const bar = document.createElement('div');
  bar.className = 'preview-bar';
  bar.innerHTML = `<span><strong>Preview copy</strong> with fictional sample data. ${window.BDS_MEMORY_ONLY ? 'Changes last until you reload (this preview frame blocks browser storage).' : 'Changes are kept in this browser only.'}</span>
    <span class="row" style="gap:8px">
      <button type="button" class="btn btn-sm" data-pv="reset">Reload sample data</button>
      <button type="button" class="btn btn-sm" data-pv="fresh">Start empty with setup wizard</button>
    </span>`;
  document.querySelector('.main').prepend(bar);
  bar.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pv]');
    if (!b) return;
    if (b.dataset.pv === 'reset') { sessionStorage.removeItem('bds.freshStart'); await seedSampleData(); }
    else { sessionStorage.setItem('bds.freshStart', '1'); await clearAllStores(); }
    location.hash = '#/dashboard';
    location.reload();
  });
}

async function boot() {
  const root = document.getElementById('root');
  try {
    await openDB();
  } catch (err) {
    mount(root, html`<div class="fullpage"><div class="card card-pad" style="max-width:520px">
      <h2>Storage is not available</h2>
      <p class="muted" style="margin-top:8px">${err.message}</p>
      <p class="muted">Open the app in Google Chrome or Microsoft Edge, and make sure the browser is not in private or guest mode.</p>
    </div></div>`);
    return;
  }

  // Installable app + offline cache when served from a web address (e.g. GitHub Pages), before the setup wizard
  registerServiceWorker();

  // Online preview copy only: start with sample data unless the viewer chose a fresh start.
  if (window.BDS_PREVIEW && !(await isSetupComplete()) && sessionStorage.getItem('bds.freshStart') !== '1') {
    await seedSampleData();
  }

  if (!(await isSetupComplete())) {
    await wizard.run(root);
  }

  mount(root, shell());
  if (window.BDS_PREVIEW) previewBanner();
  registerRoutes();
  bindShell();
  await refreshBrand();
  refreshStorage();
  startRouter();
  window.BDS_VERSION = APP_VERSION;
}

window.addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
  toast('Something went wrong: ' + (e.reason && e.reason.message ? e.reason.message : 'unknown error'), 'error');
});

export { navigate };
boot();
