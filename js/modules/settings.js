/**
 * settings.js — Settings page host with tabs. Each tab lives in its own file
 * under modules/settings/ and exports render(container, ctx).
 */
import { html, mount, raw } from '../ui/dom.js';
import { setLeaveGuard } from '../router.js';
import { confirmDialog } from '../ui/feedback.js';

import * as profile from './settings/profile.js';
import * as payments from './settings/payment-methods.js';
import * as design from './settings/design.js';
import * as language from './settings/language.js';
import * as numbering from './settings/numbering.js';

const TABS = [
  { id: 'profile', label: 'Business Profile', icon: 'user', mod: profile },
  { id: 'payments', label: 'Payment Settings', icon: 'wallet', mod: payments },
  { id: 'design', label: 'Design & Branding', icon: 'palette', mod: design },
  { id: 'language', label: 'Language & Documents', icon: 'language', mod: language },
  { id: 'numbering', label: 'Numbering', icon: 'hash', mod: numbering },
];

export async function render(view, params) {
  const tab = TABS.find((t) => t.id === params.tab) || TABS[0];
  mount(view, html`
    <div class="page-head"><div><h1>Settings</h1><p>These values fill new documents automatically. Issued documents keep the values they were issued with.</p></div></div>
    <nav class="tabs" aria-label="Settings sections">
      ${TABS.map((t) => html`<a href="#/settings/${t.id}" class="${t.id === tab.id ? 'active' : ''}" ${t.id === tab.id ? raw('aria-current="page"') : ''}>${t.label}</a>`)}
    </nav>
    <div id="settings-tab"></div>`);

  // Unsaved-changes tracking shared by all tabs.
  const ctx = {
    dirty: false,
    markDirty() { ctx.dirty = true; },
    markClean() { ctx.dirty = false; },
  };
  setLeaveGuard(async () => {
    if (!ctx.dirty) return true;
    return confirmDialog({ title: 'Leave without saving?', message: 'You have unsaved changes on this page. If you leave now they will be lost.', confirmLabel: 'Leave without saving', danger: true, cancelLabel: 'Stay on page' });
  });
  const beforeUnload = (e) => { if (ctx.dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);

  const cleanup = await tab.mod.render(view.querySelector('#settings-tab'), ctx);
  return () => {
    window.removeEventListener('beforeunload', beforeUnload);
    if (typeof cleanup === 'function') cleanup();
  };
}

