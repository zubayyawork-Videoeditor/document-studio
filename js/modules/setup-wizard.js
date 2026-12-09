/**
 * setup-wizard.js — first-run setup. Shown once, before the app opens.
 * Every step can be changed later in Settings.
 */
import { html, mount, formData, raw } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { textField, textArea, segmented, selectField, switchField } from '../ui/fields.js';
import { toast } from '../ui/feedback.js';
import { rules, validateForm } from '../validation.js';
import { getProfile, saveProfile, getPreferences, savePreferences, getPaymentMethods, savePaymentMethods, markSetupComplete, getNumbering, saveNumbering } from '../settings-data.js';
import { newPaymentMethod, CURRENCIES, STARTER_SERVICES } from '../defaults.js';
import { put, nextId, requestPersistence, logAudit } from '../database.js';
import { sanitizePrefix } from '../numbering.js';
import { setLastLanguage } from '../localization.js';
import { PROFILE_SCHEMA } from './settings/profile.js';
import { restoreFromFile } from '../backup.js';

const STEPS = 4;

export function run(root) {
  return new Promise((resolve) => {
    let step = 0;
    const state = {};

    async function draw() {
      const profile = state.profile || await getProfile();
      const prefs = state.prefs || await getPreferences();
      const numbering = state.numbering || await getNumbering();
      state.profile = profile; state.prefs = prefs; state.numbering = numbering;

      const bars = html`<div class="wizard-steps" aria-hidden="true">${Array.from({ length: STEPS }, (_, i) => html`<div class="wizard-step ${i <= step ? 'done' : ''}"></div>`)}</div>`;
      let body;
      if (step === 0) {
        body = html`
          <div class="wizard-head"><div class="kicker">Step 1 of ${STEPS} · Welcome</div><h1>Set up your Business Document Studio</h1>
          <p class="muted" style="margin-top:6px">A few details now save typing on every quotation, invoice and receipt. Everything stays on this computer and can be changed later in Settings.</p></div>
          <form id="wiz-form" novalidate><div class="form-grid">
            ${textField({ name: 'fullName', label: 'Full name', value: profile.fullName, required: true })}
            ${textField({ name: 'brandName', label: 'Brand name', value: profile.brandName, required: true })}
            ${textField({ name: 'title', label: 'Professional title', value: profile.title, cls: 'span-2' })}
            ${textField({ name: 'email', label: 'Email', type: 'email', value: profile.email })}
            ${textField({ name: 'phone', label: 'Phone', type: 'tel', value: profile.phone })}
            ${textField({ name: 'whatsapp', label: 'WhatsApp', type: 'tel', value: profile.whatsapp })}
            ${textField({ name: 'website', label: 'Website', value: profile.website })}
            ${textArea({ name: 'address', label: 'Business address', value: profile.address, rows: 2, cls: 'span-2' })}
          </div></form>
          <p class="small muted" style="margin-top:16px">Moving from another computer? <button type="button" class="btn btn-ghost btn-sm" data-act="restore">${icon('upload')} Restore a backup instead</button></p>`;
      } else if (step === 1) {
        body = html`
          <div class="wizard-head"><div class="kicker">Step 2 of ${STEPS} · Payments</div><h1>Add a payment method</h1>
          <p class="muted" style="margin-top:6px">Optional. You can add bank, bKash, Nagad, Rocket and custom methods later in Payment Settings.</p></div>
          <form id="wiz-form" novalidate><div class="stack" style="gap:16px">
            ${segmented({ name: 'pmType', label: 'Method', value: state.pmType || 'skip', options: { skip: 'Skip for now', bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', bank: 'Bank Transfer' } })}
            <div class="form-grid" id="pm-fields"></div>
          </div></form>`;
      } else if (step === 2) {
        body = html`
          <div class="wizard-head"><div class="kicker">Step 3 of ${STEPS} · Documents</div><h1>Document preferences</h1>
          <p class="muted" style="margin-top:6px">Defaults for new documents. Every document still has its own language selector.</p></div>
          <form id="wiz-form" novalidate><div class="stack" style="gap:16px">
            ${segmented({ name: 'defaultLanguage', label: 'Default document language', value: prefs.defaultLanguage, options: { en: 'English', bn: 'বাংলা' } })}
            <div class="form-grid form-grid-3">
              ${selectField({ name: 'defaultCurrency', label: 'Currency', value: prefs.defaultCurrency, options: Object.entries(CURRENCIES).map(([k, c]) => ({ value: k, label: `${k} (${c.symbol})` })) })}
              ${textField({ name: 'qPrefix', label: 'Quotation prefix', value: numbering.quotation.prefix, hint: 'QT-2026-001' })}
              ${textField({ name: 'iPrefix', label: 'Invoice prefix', value: numbering.invoice.prefix, hint: 'INV-2026-001' })}
              ${textField({ name: 'rPrefix', label: 'Receipt prefix', value: numbering.receipt.prefix, hint: 'RC-2026-001' })}
            </div>
          </div></form>`;
      } else {
        body = html`
          <div class="wizard-head"><div class="kicker">Step 4 of ${STEPS} · Finish</div><h1>Almost ready</h1></div>
          <form id="wiz-form" novalidate><div class="stack" style="gap:16px">
            ${switchField({ name: 'starter', label: 'Add 8 starter services to my service library', checked: state.starter !== false, hint: 'Talking Head Video Editing, Motion Graphics, Social Media Content Design, Video Advertisement, Content Strategy, Social Media Management, UGC / Product Presentation, Multimedia Production. Bangla and English names included; set your own prices later.' })}
            <div class="alert">${icon('info')}<div>Your data is saved in this browser on this computer, not online. Make a backup regularly from <strong>Backup & Restore</strong> and keep the file in Google Drive or OneDrive.</div></div>
          </div></form>`;
      }

      mount(root, html`<div class="fullpage"><div class="card wizard">
        <div class="card-body">${bars}${body}</div>
        <div class="card-foot" style="justify-content:space-between">
          ${step > 0 ? html`<button type="button" class="btn" data-act="back">Back</button>` : html`<span></span>`}
          <button type="button" class="btn btn-primary" data-act="next">${step === STEPS - 1 ? 'Open my studio' : raw('Continue')} ${icon('arrowRight')}</button>
        </div>
      </div></div>`);

      const form = root.querySelector('#wiz-form');
      if (step === 1) bindPaymentStep(form);
      root.querySelector('[data-act=next]').addEventListener('click', next);
      form.addEventListener('submit', (e) => { e.preventDefault(); next(); });
      root.querySelector('[data-act=back]')?.addEventListener('click', () => { step--; draw(); });
      root.querySelector('[data-act=restore]')?.addEventListener('click', async () => {
        const ok = await restoreFromFile({ fromWizard: true });
        if (ok) { location.reload(); }
      });
      const first = form.querySelector('input:not([type=radio]), select');
      if (first) first.focus();
    }

    function bindPaymentStep(form) {
      const fieldsEl = form.querySelector('#pm-fields');
      const show = () => {
        const type = form.querySelector('input[name=pmType]:checked').value;
        state.pmType = type;
        if (type === 'skip') { fieldsEl.innerHTML = ''; return; }
        const d = state.pm || {};
        mount(fieldsEl, type === 'bank'
          ? html`${textField({ name: 'accountHolder', label: 'Account holder name', value: d.accountHolder || state.profile.fullName, required: true })}
                 ${textField({ name: 'bankName', label: 'Bank name', value: d.bankName, required: true })}
                 ${textField({ name: 'branch', label: 'Branch', value: d.branch })}
                 ${textField({ name: 'accountNumber', label: 'Account number', value: d.accountNumber, required: true })}
                 ${textField({ name: 'routingNumber', label: 'Routing number', value: d.routingNumber })}`
          : html`${textField({ name: 'mobileNumber', label: 'Mobile banking number', type: 'tel', value: d.mobileNumber, required: true })}
                 ${textField({ name: 'accountHolder', label: 'Account holder name', value: d.accountHolder || state.profile.fullName })}
                 ${segmented({ name: 'walletType', label: 'Account type', value: d.walletType || 'Personal', options: { Personal: 'Personal', Merchant: 'Merchant' } })}`);
      };
      form.querySelectorAll('input[name=pmType]').forEach((r) => r.addEventListener('change', show));
      show();
    }

    async function next() {
      const form = root.querySelector('#wiz-form');
      const d = formData(form);
      if (step === 0) {
        if (!validateForm(form, PROFILE_SCHEMA)) return;
        Object.assign(state.profile, Object.fromEntries(Object.entries(d).map(([k, v]) => [k, String(v).trim()])));
      } else if (step === 1) {
        if (d.pmType !== 'skip') {
          const schema = d.pmType === 'bank'
            ? { accountHolder: [rules.required('Account holder')], bankName: [rules.required('Bank name')], accountNumber: [rules.required('Account number')] }
            : { mobileNumber: [rules.required('Mobile number'), rules.phone()] };
          if (!validateForm(form, schema)) return;
          state.pm = { ...d };
        } else state.pm = null;
      } else if (step === 2) {
        const schema = { qPrefix: [rules.prefix()], iPrefix: [rules.prefix()], rPrefix: [rules.prefix()] };
        if (!validateForm(form, schema)) return;
        const pre = [d.qPrefix, d.iPrefix, d.rPrefix].map(sanitizePrefix);
        if (new Set(pre).size !== 3) { toast('Each document type needs a different prefix.', 'warning'); return; }
        state.prefs.defaultLanguage = d.defaultLanguage;
        state.prefs.defaultCurrency = d.defaultCurrency;
        state.numbering.quotation.prefix = pre[0];
        state.numbering.invoice.prefix = pre[1];
        state.numbering.receipt.prefix = pre[2];
      } else {
        state.starter = d.starter;
        await finish();
        return;
      }
      step++;
      draw();
    }

    async function finish() {
      await saveProfile(state.profile);
      await savePreferences(state.prefs);
      await saveNumbering(state.numbering);
      setLastLanguage(state.prefs.defaultLanguage);
      if (state.pm) {
        const m = { ...newPaymentMethod(state.pmType), ...state.pm };
        delete m.pmType;
        const list = await getPaymentMethods();
        list.push(m);
        await savePaymentMethods(list);
      }
      if (state.starter) {
        for (const s of STARTER_SERVICES) {
          const id = await nextId('SV');
          const now = new Date().toISOString();
          await put('services', {
            id, nameEn: s.nameEn, nameBn: s.nameBn, description: '', category: s.category,
            rate: 0, unit: s.unit, currency: state.prefs.defaultCurrency, notes: '', archived: false,
            createdAt: now, updatedAt: now,
          });
        }
      }
      await requestPersistence();
      await markSetupComplete();
      await logAudit('setup.complete', { label: 'Studio set up' });
      resolve();
    }

    draw();
  });
}
