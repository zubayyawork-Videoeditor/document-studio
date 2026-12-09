/**
 * feedback.js — toasts, dialogs and confirmations.
 * Dialogs are keyboard friendly: Esc cancels, focus is trapped and restored.
 */
import { html, toNode } from './dom.js';
import { icon } from './icons.js';

/* ---------- Toasts ---------- */

let toastRoot;
export function toast(message, type = 'success', ms = 3500) {
  if (!toastRoot) {
    toastRoot = document.createElement('div');
    toastRoot.className = 'toasts';
    toastRoot.setAttribute('role', 'status');
    toastRoot.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastRoot);
  }
  const ic = { success: 'checkCircle', error: 'alert', warning: 'alert', info: 'info' }[type] || 'info';
  const el = toNode(html`<div class="toast toast-${type}">${icon(ic)}<div>${message}</div></div>`);
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? Math.max(ms, 6000) : ms);
}

/* ---------- Modal ---------- */

/**
 * Opens a modal. `body` is an html`` value or a DOM node.
 * `actions`: [{ label, value, kind: 'primary'|'danger'|'', autofocus }]
 * `onAction(value, modalEl)` may return false to keep the dialog open.
 * Resolves with the chosen value (or null when cancelled).
 */
export function modal({ title, body, actions = [], size = '', onAction, onOpen }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const backdrop = toNode(html`
      <div class="modal-backdrop" role="presentation">
        <div class="modal ${size ? 'modal-' + size : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <div class="modal-head">
            <h2 id="modal-title">${title}</h2>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Close">${icon('x')}</button>
          </div>
          <div class="modal-body"></div>
          ${actions.length ? html`<div class="modal-foot">${actions.map((a, i) => html`
            <button type="button" class="btn ${a.kind ? 'btn-' + a.kind : ''}" data-idx="${i}">${a.label}</button>`)}</div>` : ''}
        </div>
      </div>`);
    const bodyEl = backdrop.querySelector('.modal-body');
    if (body instanceof Node) bodyEl.appendChild(body);
    else bodyEl.appendChild(toNode(body));
    document.body.appendChild(backdrop);

    const close = (value) => {
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('hashchange', onRoute);
      backdrop.remove();
      if (prevFocus && prevFocus.focus) prevFocus.focus();
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
      if (e.key === 'Tab') {
        const f = Array.from(backdrop.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.disabled && x.offsetParent !== null);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    // Going to another page (Back button, link) closes the dialog.
    const onRoute = () => { if (backdrop.isConnected) close(null); };
    window.addEventListener('hashchange', onRoute);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(null); });
    backdrop.querySelector('[data-close]').addEventListener('click', () => close(null));
    backdrop.querySelectorAll('[data-idx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const a = actions[Number(btn.dataset.idx)];
        if (onAction) {
          btn.disabled = true;
          let keep;
          try { keep = await onAction(a.value, backdrop.querySelector('.modal')); }
          finally { btn.disabled = false; }
          if (keep === false) return;
        }
        close(a.value);
      });
    });
    const modalEl = backdrop.querySelector('.modal');
    if (onOpen) onOpen(modalEl);
    const auto = modalEl.querySelector('[autofocus]') || modalEl.querySelector('input, select, textarea') ||
      modalEl.querySelector(`[data-idx="${Math.max(actions.findIndex((a) => a.autofocus), 0)}"]`);
    if (auto) setTimeout(() => auto.focus(), 0);
  });
}

/** Confirmation dialog. Resolves true/false. */
export async function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false, cancelLabel = 'Cancel' }) {
  const v = await modal({
    title,
    body: html`<p style="margin:0">${message}</p>`,
    actions: [
      { label: cancelLabel, value: false },
      { label: confirmLabel, value: true, kind: danger ? 'danger-solid' : 'primary', autofocus: !danger },
    ],
  });
  return v === true;
}

/** Confirmation that requires typing a word, for destructive actions. */
export async function typedConfirm({ title, message, word = 'DELETE', confirmLabel = 'Delete' }) {
  const v = await modal({
    title,
    body: html`<p>${message}</p>
      <div class="field"><label for="typed-confirm">Type <strong>${word}</strong> to confirm</label>
      <input id="typed-confirm" class="input" autocomplete="off"></div>`,
    actions: [{ label: 'Cancel', value: false }, { label: confirmLabel, value: true, kind: 'danger-solid' }],
    onAction: (val, m) => {
      if (!val) return true;
      const ok = m.querySelector('#typed-confirm').value.trim() === word;
      if (!ok) { toast(`Type ${word} exactly to continue.`, 'warning'); return false; }
      return true;
    },
  });
  return v === true;
}
