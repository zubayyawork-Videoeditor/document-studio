/**
 * document-editor.js — the two-column workspace shared by quotations and invoices.
 * Left: the form. Right: the live A4 preview, redrawn shortly after every change.
 * Drafts save automatically. Sent quotations and issued invoices are locked:
 * quotations are reopened, invoices are revised with a reason.
 */
import { html, raw, mount, debounce, esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { textField, textArea, selectField, segmented, badge } from '../ui/fields.js';
import { toast, confirmDialog, modal } from '../ui/feedback.js';
import { createCombobox } from '../ui/combobox.js';
import { mountLineItems } from '../ui/line-items.js';
import { setLeaveGuard, replacePath, navigate } from '../router.js';
import { listClients, getClient, clientSnapshot } from '../clients-data.js';
import { listServices } from '../services-data.js';
import { logAudit } from '../database.js';
import { getPaymentMethods } from '../settings-data.js';
import {
  newQuotation, getDocument, saveDocument, renderContext, markQuotationSent, setQuotationDecision,
  reopenQuotation, duplicateDocument, convertToInvoice, deleteDraft, lastTerms,
  newInvoice, issueInvoice, markInvoiceSent, reviseInvoice, cancelInvoice, invoiceIssueProblems, lastInvoiceTerms,
} from '../documents-data.js';
import { paymentsForInvoice } from '../payments-data.js';
import { mountPaymentPanel } from './payment-panel.js';
import { documentTotals, toMinor, fromMinor } from '../calculations.js';
import { formatMoney, formatDate, setLastLanguage, timeAgo } from '../localization.js';
import { CURRENCIES } from '../defaults.js';
import { quotationStatus, invoiceStatus, STATUS_LABEL, STATUS_TONE } from '../status.js';
import { renderPages } from '../templates/index.js';
import { showScaled } from '../templates/template-engine.js';
import { openExportDialog } from '../exports/export-dialog.js';
import { openClientForm } from './clients.js';
import { openServiceForm } from './services.js';
import { methodSummary } from './settings/payment-methods.js';

const AUTOSAVE_MS = 1200;
const PREVIEW_MS = 250;

/** A draft is worth saving once it has a client, a title or a priced/named item. */
function hasContent(doc) {
  return !!(doc.clientId || doc.projectTitle?.trim() || (doc.items || []).some((i) => i.name?.trim() || i.unitPrice));
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  keys.slice(0, -1).forEach((k) => { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
  o[keys[keys.length - 1]] = value;
}

/* What differs between the document types. */
const TYPES = {
  quotation: {
    label: 'Quotation', route: 'quotations', plural: 'Quotations',
    create: newQuotation,
    termsFor: (lang) => lastTerms(lang),
    dateField: { name: 'validUntil', label: 'Valid until', error: 'The validity date is before the issue date.' },
    projectFields: [['overview', 'Project overview', 3], ['scope', 'Project scope', 3], ['deliverables', 'Deliverables', 3]],
    termFields: [['project.timeline', 'Project timeline', 2], ['project.milestones', 'Milestones', 2], ['terms.paymentTerms', 'Payment terms', 2], ['terms.advancePayment', 'Advance payment', 2],
      ['terms.deliveryTimeline', 'Delivery timeline', 2], ['terms.revisionPolicy', 'Revision policy', 2], ['terms.terms', 'Terms & conditions', 3, 'span-2'], ['terms.notes', 'Notes', 2, 'span-2']],
    termsTitle: 'Timeline &amp; terms',
    status: (doc) => quotationStatus(doc),
  },
  invoice: {
    label: 'Invoice', route: 'invoices', plural: 'Invoices',
    create: newInvoice,
    termsFor: (lang) => lastInvoiceTerms(lang),
    dateField: { name: 'dueDate', label: 'Due date', error: 'The due date is before the issue date.' },
    projectFields: [['overview', 'Project summary (optional)', 2]],
    termFields: [['terms.paymentTerms', 'Payment terms', 2, 'span-2'], ['terms.terms', 'Terms & conditions', 3, 'span-2'], ['terms.notes', 'Notes', 2, 'span-2']],
    termsTitle: 'Terms &amp; notes',
    status: (doc, payments) => invoiceStatus(doc, payments),
  },
};

function measureHost() {
  let h = document.getElementById('doc-live-measure');
  if (!h) { h = document.createElement('div'); h.id = 'doc-live-measure'; h.className = 'doc-measure'; document.body.appendChild(h); }
  return h;
}

export async function renderEditor(view, params, type = 'quotation') {
  const cfg = TYPES[type];
  const lower = cfg.label.toLowerCase();
  let doc;
  const isNew = params.id === 'new';
  if (isNew) {
    doc = await cfg.create({ clientId: params.query?.client || null });
  } else {
    doc = await getDocument(params.id);
    if (!doc || doc.type !== type) {
      mount(view, html`<div class="alert alert-error">${icon('alert')} This ${lower} was not found. It may have been deleted.</div>
        <p style="margin-top:16px"><a class="btn" href="#/${cfg.route}">Back to ${cfg.plural.toLowerCase()}</a></p>`);
      return;
    }
  }

  const [clients, services, allMethods] = await Promise.all([listClients({ includeArchived: true }), listServices({ includeArchived: true }), getPaymentMethods()]);
  // Drafts always show the client's current details.
  if (doc.status === 'draft' && doc.clientId) {
    const c = clients.find((x) => x.id === doc.clientId) || await getClient(doc.clientId);
    if (c) doc.client = clientSnapshot(c);
    // Started from a client: use the client's preferred document language.
    if (c && isNew && c.preferredLanguage && c.preferredLanguage !== doc.language) {
      doc.language = c.preferredLanguage;
      doc.terms = await cfg.termsFor(doc.language);
    }
  }

  const readOnly = doc.status !== 'draft';
  let saved = !isNew;           // stored in the database at least once
  let dirty = false;            // changes not yet stored
  let saving = null;            // promise of the save in progress
  let lastSavedAt = doc.updatedAt;
  const methods = allMethods.filter((m) => m.enabled || (doc.paymentMethodIds || []).includes(m.id));

  const payments = type === 'invoice' && !isNew ? (await paymentsForInvoice(doc.id)).filter((p) => !p.reversed) : [];
  const st = cfg.status(doc, payments);
  const title = doc.number ? doc.number : `New ${lower}`;
  const lastRevision = [...(doc.history || [])].reverse().find((h) => h.action === 'revised');

  let lockNote = '';
  if (readOnly && type === 'quotation') {
    lockNote = st === 'converted'
      ? html`This quotation was converted to invoice <strong>${doc.convertedInvoiceNumber || ''}</strong>. It is locked so the record stays accurate.`
      : html`This quotation is <strong>${STATUS_LABEL[st].toLowerCase()}</strong>, so it is locked and shows the details frozen when it was sent. Choose <strong>Reopen as draft</strong> to make changes.`;
  } else if (readOnly && type === 'invoice') {
    lockNote = st === 'cancelled'
      ? html`This invoice was cancelled${doc.cancelReason ? html`: <em>${doc.cancelReason}</em>` : ''}. It stays in your history and its number is not reused.`
      : html`This invoice is issued, so its details are locked. Record payments below. To change the invoice itself, choose <strong>Revise</strong> and give a reason.`;
  }

  mount(view, html`
    <div class="editor-page">
      <div class="page-head editor-head">
        <div>
          <a class="back-link" href="#/${cfg.route}">${icon('chevronLeft')} ${cfg.plural}</a>
          <h1 class="row" style="gap:10px;align-items:center"><span id="q-title">${title}</span> ${badge(STATUS_LABEL[st], STATUS_TONE[st])}</h1>
          <p class="save-state" id="save-state" role="status" aria-live="polite"></p>
        </div>
        <div class="page-actions" id="q-actions"></div>
      </div>

      ${readOnly ? html`<div class="alert ${st === 'converted' || st === 'paid' ? 'alert-success' : ''}" style="margin-bottom:16px">${icon(st === 'converted' || st === 'paid' ? 'checkCircle' : 'lock')}<div>${lockNote}</div></div>` : ''}
      ${!readOnly && type === 'invoice' && lastRevision ? html`<div class="alert alert-warning" style="margin-bottom:16px">${icon('edit')}<div>Revision ${doc.revision || 1} of ${doc.number}: <em>${lastRevision.note}</em>. Make your changes, then choose <strong>Re-issue invoice</strong>. Payments already recorded stay linked.</div></div>` : ''}
      ${type === 'invoice' && doc.quotationNumber ? html`<p class="small muted" style="margin:-8px 0 14px">Created from quotation <a href="#/quotations/${doc.quotationId}">${doc.quotationNumber}</a>.</p>` : ''}

      ${type === 'invoice' && (doc.issuedAt || doc.status !== 'draft') && !isNew ? html`<div id="pay-panel" style="margin-bottom:20px"></div>` : ''}
      <div class="editor-switch" role="tablist" aria-label="Editor view">
        <button type="button" role="tab" class="active" aria-selected="true" data-view="form">${icon('edit')} Form</button>
        <button type="button" role="tab" aria-selected="false" data-view="preview">${icon('file')} Preview</button>
      </div>

      <div class="editor" id="editor">
        <form class="editor-form" id="q-form" novalidate autocomplete="off">
          <fieldset ${readOnly ? raw('disabled') : ''} class="editor-fieldset">
          <section class="card card-pad form-section">
            <h3>Client &amp; language</h3>
            <div class="form-grid">
              <div class="field span-2"><label>Client<span class="req" aria-hidden="true">*</span></label><div id="client-picker"></div>
                <div class="hint" id="client-summary"></div><div class="error-text" role="alert" id="client-error"></div></div>
              ${segmented({ name: 'language', label: 'Document language', value: doc.language, options: { en: 'English', bn: 'বাংলা' } })}
              ${selectField({ name: 'currency', label: 'Currency', value: doc.currency, options: Object.entries(CURRENCIES).map(([k, c]) => ({ value: k, label: `${k} (${c.symbol}) ${c.name}` })) })}
              <div class="span-2 ${doc.language === 'bn' ? '' : 'hidden'}" id="bn-numerals-wrap">
                ${segmented({ name: 'bnNumerals', label: 'Numerals in the Bangla document', value: doc.bnNumerals || 'bn', options: { bn: 'বাংলা (১২৩)', en: 'English (123)' } })}
              </div>
            </div>
          </section>

          <section class="card card-pad form-section">
            <h3>${cfg.label} details</h3>
            <div class="form-grid">
              <div class="field"><label>${cfg.label} number</label><div class="input input-static" id="q-number">${doc.number || 'Assigned when first saved'}</div></div>
              ${textField({ name: 'projectTitle', label: 'Project title', value: doc.projectTitle, placeholder: 'e.g. Brand launch video package' })}
              ${textField({ name: 'issueDate', label: 'Issue date', type: 'date', value: doc.issueDate, required: true })}
              ${textField({ name: cfg.dateField.name, label: cfg.dateField.label, type: 'date', value: doc[cfg.dateField.name], required: true })}
            </div>
          </section>

          <section class="card card-pad form-section">
            <h3>Project</h3>
            <p class="section-desc">Optional. Empty sections are left out of the document. Start a line with “- ” for a bullet point.</p>
            <div class="form-grid">
              ${cfg.projectFields.map(([k, label, rows]) => textArea({ name: `project.${k}`, label, value: doc.project?.[k], rows, cls: 'span-2' }))}
            </div>
          </section>

          <section class="card card-pad form-section">
            <h3>Services &amp; pricing</h3>
            <p class="section-desc">Pick from your service library or type a custom item. Changing a line here never changes the library.</p>
            <div id="line-items"></div>
          </section>

          <section class="card card-pad form-section">
            <h3>Discount, VAT &amp; total</h3>
            <div class="form-grid">
              <div class="field"><label for="q-disc">Discount on the whole ${lower}</label><div class="input-group">
                <input class="input" id="q-disc" name="discount.value" type="number" min="0" step="any" inputmode="decimal" placeholder="0"
                  value="${doc.discount?.value ? (doc.discount.type === 'fixed' ? fromMinor(doc.discount.value) : doc.discount.value) : ''}">
                <select class="input li-dtype" name="discount.type" aria-label="Discount type">
                  <option value="percent" ${doc.discount?.type !== 'fixed' ? raw('selected') : ''}>%</option>
                  <option value="fixed" ${doc.discount?.type === 'fixed' ? raw('selected') : ''}>Fixed</option></select>
              </div><div class="error-text" role="alert"></div></div>
              <div class="field"><span class="field-label">VAT / tax</span>
                <label class="switch"><input type="checkbox" name="tax.enabled" ${doc.tax?.enabled ? raw('checked') : ''}><span class="track"></span><span>Add VAT or tax</span></label></div>
              <div class="field tax-field ${doc.tax?.enabled ? '' : 'hidden'}"><label for="q-taxrate">Rate</label><div class="input-group">
                <input class="input" id="q-taxrate" name="tax.rate" type="number" min="0" max="100" step="any" inputmode="decimal" value="${doc.tax?.rate ?? 15}"><span class="addon">%</span></div></div>
              ${textField({ name: 'tax.label', label: 'Label on the document', value: doc.tax?.label, placeholder: 'VAT', cls: 'tax-field' + (doc.tax?.enabled ? '' : ' hidden') })}
            </div>
            <div class="totals-box" id="totals-box"></div>
          </section>

          <section class="card card-pad form-section">
            <h3>${raw(cfg.termsTitle)}</h3>
            <p class="section-desc">New ${lower}s start with the terms from your last ${lower} in the same language.</p>
            <div class="form-grid">
              ${cfg.termFields.map(([name, label, rows, cls]) => textArea({ name, label, value: name.split('.').reduce((o, k) => (o ? o[k] : ''), doc), rows, cls }))}
            </div>
          </section>

          <section class="card card-pad form-section">
            <h3>Payment methods shown</h3>
            ${methods.length ? html`<div class="pm-checks">${methods.map((m) => html`<label class="check pm-check">
                <input type="checkbox" name="pm" value="${m.id}" ${(doc.paymentMethodIds || []).includes(m.id) ? raw('checked') : ''}>
                <span><strong>${m.label || m.type}</strong><span class="small muted"> ${methodSummary(m)}</span></span></label>`)}</div>`
              : html`<p class="muted">No payment methods yet. <a href="#/settings/payments">Add them in Settings</a>.</p>`}
          </section>
          </fieldset>
        </form>

        <aside class="editor-preview" aria-label="Live document preview">
          <div class="preview-sticky">
            <div class="preview-head"><span><strong>Live preview</strong> <span class="muted" id="pv-info"></span></span>
              <button type="button" class="btn btn-sm btn-soft" data-act="export">${icon('download')} PDF / JPG</button></div>
            <div class="doc-preview" id="live-preview"><div class="muted small">Preparing preview…</div></div>
          </div>
        </aside>
      </div>
    </div>`);

  const form = view.querySelector('#q-form');
  const editorEl = view.querySelector('#editor');
  const pv = view.querySelector('#live-preview');
  const saveState = view.querySelector('#save-state');

  /* ---------- Save state ---------- */
  function showSaveState() {
    if (readOnly) { saveState.textContent = `Last changed ${timeAgo(doc.updatedAt)}`; return; }
    if (saving) saveState.innerHTML = `${icon('refresh').value} Saving…`;
    else if (dirty && !hasContent(doc)) saveState.textContent = 'Not saved yet. Add a client or an item and it saves automatically.';
    else if (dirty) saveState.textContent = 'Unsaved changes…';
    else if (saved) saveState.innerHTML = `${icon('check').value} Draft saved ${esc(timeAgo(lastSavedAt))}`;
    else saveState.textContent = 'Not saved yet. Add a client or an item and it saves automatically.';
  }

  async function save({ force = false, quiet = true } = {}) {
    if (readOnly) return true;
    if (saving) await saving;
    if (!dirty && saved && !force) return true;
    if (!force && !hasContent(doc)) return false;
    saving = (async () => {
      const first = !doc.number;
      await saveDocument(doc);
      if (first) {
        await logAudit(`${type}.create`, { label: `${cfg.label} ${doc.number} created${doc.client?.name ? ' for ' + doc.client.name : ''}`, ref: doc.id });
        view.querySelector('#q-number').textContent = doc.number;
        view.querySelector('#q-title').textContent = doc.number;
        replacePath(`/${cfg.route}/${doc.id}`);
      }
      saved = true; dirty = false; lastSavedAt = doc.updatedAt;
    })();
    try { await saving; if (!quiet) toast(`Draft ${doc.number} saved.`); return true; }
    catch (e) { console.error(e); toast('Could not save: ' + e.message, 'error'); return false; }
    finally { saving = null; showSaveState(); }
  }
  const autoSave = debounce(() => save(), AUTOSAVE_MS);

  /* ---------- Live preview ---------- */
  let drawSeq = 0;
  async function drawPreview() {
    const seq = ++drawSeq;
    const ctx = await renderContext(doc);
    if (seq !== drawSeq) return;
    const pages = await renderPages(doc, ctx, measureHost());
    if (seq !== drawSeq || !pv.isConnected) return;
    const width = Math.max(260, Math.min(pv.clientWidth - 32, 720));
    showScaled(pv, pages, width);
    view.querySelector('#pv-info').textContent = `· ${pages.length} page${pages.length > 1 ? 's' : ''} · A4`;
  }
  // On phones the preview is hidden behind the Preview tab: skip the A4 redraw until it is shown (the tab redraws it).
  const schedulePreview = debounce(() => { if (pv.offsetParent !== null) drawPreview(); }, PREVIEW_MS);

  /* ---------- Totals in the form ---------- */
  function drawTotals() {
    const tt = documentTotals(doc);
    const m = (v) => esc(formatMoney(v, { currency: doc.currency }));
    view.querySelector('#totals-box').innerHTML = `
      <div><span>Subtotal</span><span class="num">${m(tt.subtotal)}</span></div>
      ${tt.lineDiscounts ? `<div><span>Line discounts</span><span class="num">− ${m(tt.lineDiscounts)}</span></div>` : ''}
      ${tt.docDiscount ? `<div><span>${cfg.label} discount${doc.discount?.type === 'percent' ? ` (${esc(doc.discount.value)}%)` : ''}</span><span class="num">− ${m(tt.docDiscount)}</span></div>` : ''}
      ${tt.taxRate ? `<div><span>${esc(doc.tax.label || 'VAT')} (${esc(tt.taxRate)}%)</span><span class="num">${m(tt.tax)}</span></div>` : ''}
      <div class="grand"><span>Grand total</span><span class="num">${m(tt.total)}</span></div>`;
  }

  function changed() {
    if (readOnly) return;
    dirty = true;
    drawTotals();
    schedulePreview();
    showSaveState();
    autoSave();
  }

  /* ---------- Client picker ---------- */
  const clientItems = () => clients.filter((c) => !c.archived || c.id === doc.clientId).map((c) => ({
    value: c.id, label: c.name, sub: [c.contactPerson, c.phone, c.id].filter(Boolean).join(' · '),
    search: `${c.name} ${c.contactPerson} ${c.email} ${c.phone} ${c.id}`,
  }));
  const drawClientSummary = () => {
    const c = doc.client;
    view.querySelector('#client-summary').textContent = c ? [c.contactPerson, c.email, c.phone, c.address].filter(Boolean).join(' · ') : '';
  };
  async function chooseClient(c) {
    doc.clientId = c.id;
    doc.client = clientSnapshot(c);
    view.querySelector('#client-error').textContent = '';
    drawClientSummary();
    // New quotation: follow the client's preferred language if nothing was typed yet.
    if (!saved && c.preferredLanguage && c.preferredLanguage !== doc.language && !(doc.items || []).some((i) => i.name)) {
      const r = form.querySelector(`input[name=language][value=${c.preferredLanguage}]`);
      if (r) { r.checked = true; setLanguage(c.preferredLanguage); }
    }
    changed();
  }
  if (!readOnly) {
    const picker = createCombobox(view.querySelector('#client-picker'), {
      items: clientItems(),
      value: doc.clientId,
      placeholder: 'Search clients by name, phone or ID…',
      onSelect: (sel) => { const c = clients.find((x) => x.id === sel.value); if (c) chooseClient(c); },
      action: {
        label: 'Add new client',
        onClick: async (typed) => {
          const c = await openClientForm(null, typed ? { name: typed } : {});
          if (!c) return;
          if (!clients.find((x) => x.id === c.id)) clients.push(c);
          picker.setItems(clientItems());
          picker.setValue(c.id);
          chooseClient(c);
        },
      },
    });
  } else {
    view.querySelector('#client-picker').innerHTML = `<div class="input input-static">${esc(doc.client?.name || '—')}</div>`;
  }
  drawClientSummary();

  /* ---------- Line items ---------- */
  const lineItems = mountLineItems(view.querySelector('#line-items'), {
    items: doc.items,
    services,
    readOnly,
    getLang: () => doc.language,
    getCurrency: () => doc.currency,
    onChange: (items) => { doc.items = items; changed(); },
    onAddService: () => openServiceForm(null),
  });

  // Terms that were filled in automatically follow the language; typed terms stay.
  let autoTerms = isNew ? JSON.stringify(doc.terms) : null;
  async function setLanguage(lang) {
    const old = doc.language;
    if (old === lang) return;
    doc.language = lang;
    setLastLanguage(lang);
    view.querySelector('#bn-numerals-wrap').classList.toggle('hidden', lang !== 'bn');
    lineItems.relabel(old, lang);
    if (autoTerms && JSON.stringify(doc.terms) === autoTerms) {
      doc.terms = await cfg.termsFor(lang);
      autoTerms = JSON.stringify(doc.terms);
      Object.entries(doc.terms).forEach(([k, v]) => { const f = form.querySelector(`[name="terms.${k}"]`); if (f) f.value = v || ''; });
      changed();
    }
  }

  /* ---------- Form fields ---------- */
  function readField(el) {
    const name = el.name;
    if (!name) return;
    if (name === 'language') { if (el.checked) setLanguage(el.value); }
    else if (name === 'pm') doc.paymentMethodIds = [...form.querySelectorAll('input[name=pm]:checked')].map((x) => x.value);
    else if (name === 'tax.enabled') {
      doc.tax = { ...(doc.tax || {}), enabled: el.checked };
      view.querySelectorAll('.tax-field').forEach((f) => f.classList.toggle('hidden', !el.checked));
    } else if (name === 'tax.rate') doc.tax = { ...(doc.tax || {}), rate: Math.min(Math.max(Number(el.value) || 0, 0), 100) };
    else if (name === 'discount.value' || name === 'discount.type') {
      const type = form.querySelector('[name="discount.type"]').value;
      const v = form.querySelector('[name="discount.value"]').value;
      doc.discount = { type, value: !v || Number(v) <= 0 ? 0 : type === 'fixed' ? toMinor(v) : Math.min(Number(v), 100) };
    } else if (name === 'bnNumerals') { if (el.checked) doc.bnNumerals = el.value; }
    else if (name === 'currency') { doc.currency = el.value; lineItems.refreshTotals(); }
    else if (name === 'issueDate' || name === cfg.dateField.name) {
      setPath(doc, name, el.value);
      const dn = cfg.dateField.name;
      const err = form.querySelector(`[name=${dn}]`).closest('.field').querySelector('.error-text');
      err.textContent = doc[dn] && doc.issueDate && doc[dn] < doc.issueDate ? cfg.dateField.error : '';
    } else if (name.includes('.') || name === 'projectTitle') setPath(doc, name, el.value);
    else return;
    changed();
  }
  form.addEventListener('input', (e) => { if (!e.target.closest('#line-items') && !e.target.closest('#client-picker')) readField(e.target); });
  form.addEventListener('change', (e) => {
    const t = e.target;
    if (t.closest('#line-items') || t.closest('#client-picker')) return;
    if (t.type === 'radio' || t.type === 'checkbox' || t.tagName === 'SELECT') readField(t);
  });
  form.addEventListener('submit', (e) => e.preventDefault());

  /* ---------- Actions ---------- */
  function validateForSending() {
    const problems = [];
    if (!doc.client?.name) { problems.push('Choose a client.'); view.querySelector('#client-error').textContent = 'Choose or add a client before sending.'; }
    const items = (doc.items || []).filter((i) => i.name?.trim());
    if (!items.length) problems.push('Add at least one service with a name.');
    if (items.some((i) => !i.unitPrice)) problems.push('Every service needs a unit price.');
    if (documentTotals(doc).total <= 0) problems.push('The total must be more than zero.');
    if (doc[cfg.dateField.name] < doc.issueDate) problems.push(cfg.dateField.error);
    return problems;
  }
  const notReady = (problems, what = 'Not ready to send yet') => modal({ title: what, body: html`<ul style="margin:0;padding-left:18px">${problems.map((p) => html`<li>${p}</li>`)}</ul>`, actions: [{ label: 'OK', value: true, kind: 'primary' }] });
  const reload = () => navigate(`/${cfg.route}/${doc.id}`);
  const askReason = async (title, message, confirmLabel, danger = false) => {
    let reason = null;
    await modal({
      title,
      body: html`<div class="stack" style="gap:12px"><p style="margin:0">${message}</p>
        <div class="field"><label for="reason-in">Reason<span class="req" aria-hidden="true">*</span></label><textarea class="input" id="reason-in" rows="2"></textarea><div class="error-text" role="alert"></div></div></div>`,
      actions: [{ label: 'Cancel', value: null }, { label: confirmLabel, value: 'ok', kind: danger ? 'danger' : 'primary' }],
      onAction: (v, m) => {
        if (v !== 'ok') return true;
        const val = m.querySelector('#reason-in').value.trim();
        if (!val) { m.querySelector('.error-text').textContent = 'Please give a reason. It is kept in the history.'; return false; }
        reason = val; return true;
      },
    });
    return reason;
  };

  const ACTIONS = {
    async save() { if (!hasContent(doc)) { toast('Add a client or at least one item first.', 'warning'); return; } dirty = true; await save({ force: true, quiet: false }); },
    async export() {
      if (!readOnly) {
        if (!hasContent(doc)) { toast('Add a client or at least one item before exporting.', 'warning'); return; }
        if (!(await save({ force: true }))) return;
      }
      await openExportDialog(doc);
    },
    async duplicate() {
      await save();
      const copy = await duplicateDocument(doc);
      toast(`Copy created as ${copy.number}.`);
      navigate(`/${cfg.route}/${copy.id}`);
    },
    async sent() {
      if (type === 'invoice') {
        const ok = await confirmDialog({ title: 'Mark as sent?', message: 'Use this once you have sent the invoice to the client. The status changes from Unpaid to Sent.', confirmLabel: 'Mark as sent' });
        if (!ok) return;
        await markInvoiceSent(doc);
        toast(`${doc.number} marked as sent.`);
        reload(); return;
      }
      const problems = validateForSending();
      if (problems.length) {
        await modal({ title: 'Not ready to send yet', body: html`<ul style="margin:0;padding-left:18px">${problems.map((p) => html`<li>${p}</li>`)}</ul>`, actions: [{ label: 'OK', value: true, kind: 'primary' }] });
        return;
      }
      const ok = await confirmDialog({ title: 'Mark as sent?', message: 'The quotation will be locked and its client, prices, design and payment details frozen, so it always matches what you sent. You can reopen it later if you need to change it.', confirmLabel: 'Mark as sent' });
      if (!ok) return;
      dirty = false; await save({ force: true });
      await markQuotationSent(doc);
      toast(`${doc.number} marked as sent.`);
      reload();
    },
    async approve() {
      const ok = await confirmDialog({ title: 'Mark as approved?', message: 'Use this when the client accepts the quotation. You can then convert it to an invoice.', confirmLabel: 'Approve' });
      if (!ok) return;
      await setQuotationDecision(doc, 'approved');
      toast(`${doc.number} approved.`);
      reload();
    },
    async reject() {
      const ok = await confirmDialog({ title: 'Mark as rejected?', message: 'The quotation stays in your history as rejected.', confirmLabel: 'Reject', danger: true });
      if (!ok) return;
      await setQuotationDecision(doc, 'rejected');
      toast(`${doc.number} marked as rejected.`);
      reload();
    },
    async reopen() {
      const ok = await confirmDialog({ title: 'Reopen as draft?', message: 'The quotation becomes editable again and keeps its number. Send it again when you are done.', confirmLabel: 'Reopen' });
      if (!ok) return;
      await reopenQuotation(doc);
      toast(`${doc.number} is a draft again.`);
      reload();
    },
    async convert() {
      const ok = await confirmDialog({ title: 'Convert to invoice?', message: 'A draft invoice is created with the same client, services, quantities, prices, discounts and VAT. The quotation is marked Converted and linked to it.', confirmLabel: 'Create invoice' });
      if (!ok) return;
      const inv = await convertToInvoice(doc);
      toast(`Invoice ${inv.number} created from ${doc.number}.`);
      navigate(`/invoices/${inv.id}`);
    },
    async openInvoice() { navigate(`/invoices/${doc.convertedInvoiceId}`); },
    async issue() {
      if (!hasContent(doc)) { toast('Add a client and at least one item first.', 'warning'); return; }
      dirty = true;
      if (!(await save({ force: true }))) return;
      const problems = await invoiceIssueProblems(doc);
      if (problems.length) { if (!doc.client?.name) view.querySelector('#client-error').textContent = 'Choose or add a client.'; await notReady(problems, 'Not ready to issue yet'); return; }
      const again = !!doc.issuedAt;
      const ok = await confirmDialog({ title: again ? 'Re-issue invoice?' : 'Issue invoice?', message: again ? 'The revised invoice is locked again with the same number. Payments already recorded stay linked to it.' : 'The invoice is locked and its client, prices, design and payment details are frozen. You can then record payments against it. To change it later, use Revise.', confirmLabel: again ? 'Re-issue' : 'Issue invoice' });
      if (!ok) return;
      await issueInvoice(doc);
      toast(`${doc.number} ${again ? 're-issued' : 'issued'}.`);
      reload();
    },
    async revise() {
      const reason = await askReason('Revise invoice?', `${doc.number} opens for editing with the same number. The reason is kept in its history. Recorded payments and receipts stay as they are.`, 'Revise');
      if (!reason) return;
      await reviseInvoice(doc, reason);
      toast(`${doc.number} is open for revision.`);
      reload();
    },
    async cancel() {
      if (payments.length) { await notReady(['This invoice has payments. Reverse them first (with a reason), then cancel the invoice.'], 'Cannot cancel yet'); return; }
      const reason = await askReason('Cancel invoice?', `${doc.number} stays in your history marked Cancelled, and its number is not reused.`, 'Cancel invoice', true);
      if (!reason) return;
      await cancelInvoice(doc, reason);
      toast(`${doc.number} cancelled.`);
      reload();
    },
    async pay() { if (panel) panel.recordPayment(); },
    async delete() {
      const ok = await confirmDialog({ title: 'Delete this draft?', message: doc.number ? `${doc.number} will be deleted. Its number is not reused, so your numbering stays traceable.` : 'This unsaved draft will be discarded.', confirmLabel: 'Delete draft', danger: true });
      if (!ok) return;
      dirty = false;
      if (saved) await deleteDraft(doc);
      toast('Draft deleted.');
      navigate(`/${cfg.route}`);
    },
  };

  function drawActions() {
    const b = (act, label, ic, kind = '') => `<button type="button" class="btn ${kind}" data-act="${act}">${ic ? icon(ic).value : ''}<span>${label}</span></button>`;
    let out = '';
    if (type === 'quotation') {
      if (doc.status === 'draft') {
        out = b('delete', 'Delete', 'trash', 'btn-ghost') + b('duplicate', 'Duplicate', null, 'btn-ghost hide-sm') + b('save', 'Save draft', 'check') + b('export', 'Preview &amp; export', 'download') + b('sent', 'Mark as sent', 'arrowRight', 'btn-primary');
      } else {
        if (['sent', 'expired'].includes(st)) out += b('reject', 'Reject', 'x', 'btn-ghost') + b('approve', 'Approve', 'checkCircle', 'btn-soft');
        if (st !== 'converted') out += b('reopen', 'Reopen as draft', 'edit', 'btn-ghost');
        out += b('duplicate', 'Duplicate', null, 'btn-ghost') + b('export', 'Export PDF / JPG', 'download', st === 'approved' ? '' : 'btn-primary');
        if (st === 'approved') out += b('convert', 'Convert to invoice', 'invoice', 'btn-primary');
        if (st === 'converted' && doc.convertedInvoiceId) out += b('openInvoice', 'Open invoice', 'invoice', 'btn-primary');
      }
    } else if (doc.status === 'draft') {
      out = (doc.issuedAt ? '' : b('delete', 'Delete', 'trash', 'btn-ghost')) + b('duplicate', 'Duplicate', null, 'btn-ghost hide-sm') + b('save', 'Save draft', 'check') + b('export', 'Preview &amp; export', 'download') + b('issue', doc.issuedAt ? 'Re-issue invoice' : 'Issue invoice', 'checkCircle', 'btn-primary');
    } else if (doc.status === 'cancelled') {
      out = b('duplicate', 'Duplicate', null, 'btn-ghost') + b('export', 'Export PDF / JPG', 'download', 'btn-primary');
    } else {
      if (!payments.length) out += b('cancel', 'Cancel', 'x', 'btn-ghost');
      out += b('revise', 'Revise', 'edit', 'btn-ghost') + b('duplicate', 'Duplicate', null, 'btn-ghost hide-sm');
      if (doc.status === 'unpaid') out += b('sent', 'Mark as sent', 'arrowRight', 'btn-soft');
      out += b('export', 'Export PDF / JPG', 'download', st === 'paid' ? 'btn-primary' : '');
      if (st !== 'paid') out += b('pay', 'Record payment', 'wallet', 'btn-primary');
    }
    view.querySelector('#q-actions').innerHTML = out;
  }

  let panel = null;
  if (view.querySelector('#pay-panel')) {
    panel = await mountPaymentPanel(view.querySelector('#pay-panel'), doc, { onChange: () => reload() });
  }

  let busy = false;
  view.addEventListener('click', async (e) => {
    const sw = e.target.closest('[data-view]');
    if (sw) {
      const showPv = sw.dataset.view === 'preview';
      editorEl.classList.toggle('show-preview', showPv);
      view.querySelectorAll('.editor-switch [data-view]').forEach((x) => { const a = x === sw; x.classList.toggle('active', a); x.setAttribute('aria-selected', String(a)); });
      if (showPv) drawPreview();
      return;
    }
    const a = e.target.closest('[data-act]');
    if (!a || !ACTIONS[a.dataset.act] || busy || !view.contains(a) || a.closest('#line-items') || a.closest('.combo')) return;
    busy = true;
    try { await ACTIONS[a.dataset.act](); } catch (err) { console.error(err); toast(err.message, 'error'); } finally { busy = false; }
  });

  // Ctrl/Cmd+S saves the draft.
  const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!readOnly) ACTIONS.save(); } };
  document.addEventListener('keydown', onKey);
  const onUnload = (e) => { if (dirty && hasContent(doc)) { save(); e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onUnload);
  const ro = new ResizeObserver(debounce(() => { if (pv.clientWidth) drawPreview(); }, 200));
  ro.observe(pv);

  // Leaving the page stores pending changes first; nothing is ever lost.
  setLeaveGuard(async () => {
    if (!readOnly && dirty && hasContent(doc)) await save();
    return true;
  });

  drawActions();
  drawTotals();
  showSaveState();
  await drawPreview();
  const tick = setInterval(showSaveState, 30000);

  return () => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onUnload);
    ro.disconnect();
    clearInterval(tick);
    drawSeq++;
  };
}

export const _test = { hasContent, formatDate };
export const renderInvoiceEditor = (view, params) => renderEditor(view, params, 'invoice');
