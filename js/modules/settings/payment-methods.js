/**
 * Payment Settings tab — multiple payment methods, each enabled or disabled.
 * Details are only printed on a document when that method is selected for it.
 */
import { html, mount, formData, on } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { textField, textArea, selectField, segmented, badge, emptyState } from '../../ui/fields.js';
import { toast, modal, confirmDialog } from '../../ui/feedback.js';
import { rules, validateForm } from '../../validation.js';
import { getPaymentMethods, savePaymentMethods } from '../../settings-data.js';
import { PAYMENT_TYPES, PAYMENT_FIELDS, PAYMENT_FIELD_LABELS, newPaymentMethod } from '../../defaults.js';

export function methodSummary(m) {
  if (m.type === 'bank') return [m.bankName, m.branch, m.accountNumber && `A/C ${mask(m.accountNumber)}`].filter(Boolean).join(' · ');
  if (m.type === 'custom') return [m.methodName, m.accountNumber && mask(m.accountNumber)].filter(Boolean).join(' · ');
  return [m.mobileNumber && mask(m.mobileNumber), m.walletType].filter(Boolean).join(' · ');
}

function mask(s) {
  const str = String(s);
  return str.length > 4 ? '•••• ' + str.slice(-4) : str;
}

function fieldFor(key, m) {
  const label = PAYMENT_FIELD_LABELS[key];
  if (key === 'instructions') return textArea({ name: key, label, value: m[key], cls: 'span-2', rows: 3, hint: 'Shown under this method on documents, e.g. “Use the invoice number as reference.” Bangla text is fine.' });
  if (key === 'accountType') return selectField({ name: key, label, value: m[key], options: ['Savings', 'Current', 'Business', 'Other'].map((v) => ({ value: v, label: v })) });
  if (key === 'walletType') return segmented({ name: key, label, value: m[key], options: { Personal: 'Personal', Merchant: 'Merchant', Agent: 'Agent' } });
  return textField({ name: key, label, value: m[key], required: ['accountHolder', 'accountNumber', 'mobileNumber', 'bankName', 'methodName'].includes(key) });
}

function schemaFor(type) {
  const s = { label: [rules.required('Display name')] };
  const req = { bank: ['accountHolder', 'bankName', 'accountNumber'], custom: ['methodName'], bkash: ['mobileNumber'], nagad: ['mobileNumber'], rocket: ['mobileNumber'] }[type];
  req.forEach((k) => { s[k] = [rules.required(PAYMENT_FIELD_LABELS[k])]; });
  if (type !== 'bank' && type !== 'custom') s.mobileNumber.push(rules.phone());
  return s;
}

async function editMethod(method) {
  const m = { ...method };
  const body = html`<form id="pm-form" novalidate>
    <div class="form-grid">
      ${textField({ name: 'label', label: 'Display name', value: m.label, required: true, hint: 'How this method is titled on documents.' })}
      <div class="field"><span class="field-label">Type</span><div style="height:38px;display:flex;align-items:center">${badge(PAYMENT_TYPES[m.type].label, 'primary')}</div></div>
      ${PAYMENT_FIELDS[m.type].map((k) => fieldFor(k, m))}
    </div>
  </form>`;
  return modal({
    title: method._new ? `Add ${PAYMENT_TYPES[m.type].label}` : `Edit ${m.label}`,
    body, size: 'lg',
    actions: [{ label: 'Cancel', value: null }, { label: 'Save method', value: 'save', kind: 'primary' }],
    onAction: (v, el) => {
      if (v !== 'save') return true;
      const form = el.querySelector('#pm-form');
      if (!validateForm(form, schemaFor(m.type))) return false;
      Object.assign(m, Object.fromEntries(Object.entries(formData(form)).map(([k, val]) => [k, String(val).trim()])));
      return true;
    },
  }).then((v) => (v === 'save' ? (delete m._new, m) : null));
}

export async function render(el) {
  let list = await getPaymentMethods();

  const draw = () => mount(el, html`
    <div class="alert" style="margin-bottom:16px">${icon('lock')}<div>Payment details stay private. They are printed on a quotation or invoice only when you select that method for the document.</div></div>
    <section class="card">
      <div class="card-head"><h2>Payment methods</h2><button type="button" class="btn btn-primary btn-sm" data-act="add">${icon('plus')} Add method</button></div>
      ${list.length ? list.map((m, i) => html`
        <div class="list-item">
          <span class="method-icon">${m.type === 'bank' ? icon('bank') : PAYMENT_TYPES[m.type].short}</span>
          <div class="grow">
            <div class="title">${m.label} ${m.enabled ? '' : badge('Disabled')}</div>
            <div class="small muted">${PAYMENT_TYPES[m.type].label}${methodSummary(m) ? ' · ' + methodSummary(m) : ''}</div>
          </div>
          <label class="switch" title="${m.enabled ? 'Enabled' : 'Disabled'}"><input type="checkbox" data-act="toggle" data-i="${i}" ${m.enabled ? 'checked' : ''} aria-label="Enable ${m.label}"><span class="track"></span></label>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('chevronUp')}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="down" data-i="${i}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('chevronDown')}</button>
          <button type="button" class="btn btn-sm" data-act="edit" data-i="${i}">${icon('edit')} Edit</button>
          <button type="button" class="btn btn-sm btn-danger btn-icon" data-act="delete" data-i="${i}" aria-label="Delete ${m.label}">${icon('trash')}</button>
        </div>`) : emptyState({ iconName: 'wallet', title: 'No payment methods yet', text: 'Add your bank account, bKash, Nagad, Rocket or any other method. You choose which ones to show on each invoice.' })}
    </section>`);

  const persist = async (msg) => { await savePaymentMethods(list); draw(); if (msg) toast(msg); };
  draw();

  on(el, 'click', '[data-act]', async (e, btn) => {
    const act = btn.dataset.act;
    const i = Number(btn.dataset.i);
    if (act === 'add') {
      const type = await pickType();
      if (!type) return;
      const created = await editMethod({ ...newPaymentMethod(type), _new: true });
      if (created) { list.push(created); await persist(`${created.label} added.`); }
    } else if (act === 'edit') {
      const updated = await editMethod(list[i]);
      if (updated) { list[i] = updated; await persist('Payment method saved.'); }
    } else if (act === 'delete') {
      const ok = await confirmDialog({ title: 'Delete payment method?', message: `“${list[i].label}” will be removed from settings. Documents already issued keep the details they were issued with.`, confirmLabel: 'Delete', danger: true });
      if (ok) { list.splice(i, 1); await persist('Payment method deleted.'); }
    } else if (act === 'up' && i > 0) {
      [list[i - 1], list[i]] = [list[i], list[i - 1]]; await persist();
    } else if (act === 'down' && i < list.length - 1) {
      [list[i + 1], list[i]] = [list[i], list[i + 1]]; await persist();
    }
  });
  on(el, 'change', '[data-act=toggle]', async (e, input) => {
    const i = Number(input.dataset.i);
    list[i].enabled = input.checked;
    await persist(`${list[i].label} ${input.checked ? 'enabled' : 'disabled'}.`);
  });
}

/** Type picker returning the chosen type key. */
function pickType() {
  return new Promise((resolve) => {
    let chosen = null;
    modal({
      title: 'Add a payment method',
      body: html`<div class="stack" style="gap:8px">${Object.entries(PAYMENT_TYPES).map(([k, t]) => html`
        <button type="button" class="btn" style="justify-content:flex-start;height:52px;gap:12px" data-type="${k}">
          <span class="method-icon" style="width:34px;height:34px;font-size:11px">${k === 'bank' ? icon('bank') : t.short}</span>${t.label}
        </button>`)}</div>`,
      onOpen: (m) => m.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
        chosen = b.dataset.type;
        m.querySelector('[data-close]').click();
      })),
    }).then(() => resolve(chosen));
  });
}

