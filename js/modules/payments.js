/**
 * payments.js — Payments & Receipts page and the receipt view.
 * Routes: #/payments, #/payments/new(?invoice=ID), #/payments/receipt (receipts tab),
 *         #/receipts/:id
 */
import { html, mount, on, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { badge, emptyState, searchBox, segmented, textArea } from '../ui/fields.js';
import { toast, modal } from '../ui/feedback.js';
import { getAll, get } from '../database.js';
import { listPayments, createReceipt, saveReceiptNote, reversePayment } from '../payments-data.js';
import { invoiceSummary, STATUS_LABEL, STATUS_TONE } from '../status.js';
import { formatMoney, formatDate } from '../localization.js';
import { renderPages } from '../templates/index.js';
import { showScaled } from '../templates/template-engine.js';
import { renderContext } from '../documents-data.js';
import { openExportDialog } from '../exports/export-dialog.js';
import { openPaymentDialog } from './payment-dialog.js';
import { askReversal } from './payment-panel.js';
import { navigate } from '../router.js';

/** Lets the user choose an open invoice, then opens the payment dialog. */
async function recordForAnyInvoice(preselectId = null) {
  const [docs, payments] = await Promise.all([getAll('documents'), getAll('payments')]);
  const open = docs.filter((d) => d.type === 'invoice' && !['draft', 'cancelled'].includes(d.status))
    .map((d) => ({ d, s: invoiceSummary(d, payments.filter((p) => p.invoiceId === d.id)) }))
    .filter((r) => r.s.outstanding > 0)
    .sort((a, b) => (a.d.dueDate || '').localeCompare(b.d.dueDate || ''));
  let inv = preselectId ? docs.find((d) => d.id === preselectId) : null;
  if (!inv) {
    if (!open.length) { toast('No issued invoice has a balance due. Issue an invoice first.', 'warning'); return null; }
    let picked = null;
    await modal({
      title: 'Record payment',
      body: html`<div class="field"><label for="pick-inv">Which invoice was paid?</label>
        <select class="input" id="pick-inv">${open.map((r) => html`<option value="${r.d.id}">${r.d.number} · ${r.d.client?.name || ''} · due ${formatMoney(r.s.outstanding, { currency: r.d.currency })}</option>`)}</select></div>`,
      actions: [{ label: 'Cancel', value: null }, { label: 'Continue', value: 'go', kind: 'primary' }],
      onAction: (v, m) => { if (v === 'go') picked = m.querySelector('#pick-inv').value; return true; },
    });
    if (!picked) return null;
    inv = docs.find((d) => d.id === picked);
  }
  return openPaymentDialog(inv);
}

async function renderPage(view, params) {
  let tab = params.id === 'receipt' || params.query?.tab === 'receipts' ? 'receipts' : 'payments';
  let q = '';
  mount(view, html`
    <div class="page-head">
      <div><h1>Payments &amp; Receipts</h1><p>Every payment is kept as its own record. Receipts are made from payments.</p></div>
      <div class="page-actions"><button type="button" class="btn btn-primary" data-act="record">${icon('plus')} Record payment</button></div>
    </div>
    <div class="tabs" role="tablist">
      <a href="#/payments" role="tab" data-tab="payments">Payments</a>
      <a href="#/payments?tab=receipts" role="tab" data-tab="receipts">Receipts</a>
    </div>
    <div id="pending-receipts"></div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 280px;max-width:440px">${searchBox({ placeholder: 'Search by number, client, invoice or transaction ID' })}</div>
      </div>
      <div id="pay-list"></div>
    </section>`);

  const [payments, docs] = await Promise.all([listPayments(), getAll('documents')]);
  const docById = new Map(docs.map((d) => [d.id, d]));
  const receipts = docs.filter((d) => d.type === 'receipt').sort((a, b) => (b.number || '').localeCompare(a.number || ''));
  const listEl = view.querySelector('#pay-list');
  const money = (v, c) => formatMoney(v, { currency: c });

  const draw = () => {
    view.querySelectorAll('[data-tab]').forEach((a) => { const on_ = a.dataset.tab === tab; a.classList.toggle('active', on_); a.setAttribute('aria-selected', String(on_)); });
    const s = q.trim().toLowerCase();
    const pending = payments.filter((p) => !p.reversed && !p.receiptId);
    const pend = view.querySelector('#pending-receipts');
    pend.innerHTML = '';
    if (tab === 'receipts' && pending.length) {
      mount(pend, html`<div class="alert" style="margin-bottom:16px">${icon('receipt')}<div style="flex:1">
        <strong>${pending.length} payment${pending.length > 1 ? 's have' : ' has'} no receipt yet.</strong>
        <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">${pending.map((p) => html`<button type="button" class="btn btn-sm" data-receipt="${p.id}">Create receipt for ${p.id} · ${money(p.amount, p.currency || docById.get(p.invoiceId)?.currency)}</button>`)}</div></div></div>`);
    }
    if (tab === 'payments') {
      if (!payments.length) { mount(listEl, emptyState({ iconName: 'payment', title: 'No payments yet', text: 'Record a payment against an issued invoice. Partial payments and instalments are fine.' })); return; }
      const rows = payments.filter((p) => !s || [p.id, p.invoiceNumber, p.transactionId, p.methodLabel, docById.get(p.invoiceId)?.client?.name].join(' ').toLowerCase().includes(s));
      mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
        <thead><tr><th>Date</th><th>Payment</th><th>Invoice &amp; client</th><th class="hide-sm">Transaction ID</th><th class="right">Amount</th><th>Receipt</th><th></th></tr></thead>
        <tbody>${rows.map((p) => { const inv = docById.get(p.invoiceId); const rc = p.receiptId && docById.get(p.receiptId); return html`<tr class="${p.reversed ? 'reversed' : ''}">
          <td class="nowrap">${formatDate(p.date)}</td>
          <td class="nowrap"><strong>${p.id}</strong><div class="small muted">${p.methodLabel}</div></td>
          <td><a href="#/invoices/${p.invoiceId}">${p.invoiceNumber || inv?.number || ''}</a><div class="small muted wrap">${inv?.client?.name || ''}</div></td>
          <td class="hide-sm wrap">${p.transactionId || '—'}</td>
          <td class="right nowrap num">${money(p.amount, p.currency || inv?.currency)}</td>
          <td class="nowrap">${rc ? html`<a href="#/receipts/${rc.id}">${rc.number}</a>` : p.reversed ? '—' : html`<button type="button" class="btn btn-sm btn-soft" data-receipt="${p.id}">Create</button>`}</td>
          <td class="right">${p.reversed ? html`<span title="${p.reversedReason}">${badge('Reversed', 'error')}</span>` : html`<button type="button" class="btn btn-sm btn-ghost" data-reverse="${p.id}">Reverse</button>`}</td>
        </tr>`; })}</tbody></table></div>` : html`<div class="card-body muted">No payments match.</div>`);
    } else {
      if (!receipts.length) { mount(listEl, emptyState({ iconName: 'receipt', title: 'No receipts yet', text: 'A receipt is created when you record a payment, or later from the payment list.' })); return; }
      const rows = receipts.filter((r) => !s || [r.number, r.invoiceNumber, r.client?.name, r.payment?.transactionId].join(' ').toLowerCase().includes(s));
      mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
        <thead><tr><th>Receipt</th><th>Client</th><th class="hide-sm">Invoice</th><th class="hide-sm">Paid on</th><th class="right">Amount</th><th class="right hide-sm">Remaining</th><th>Status</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr>
          <td class="nowrap"><a href="#/receipts/${r.id}"><strong>${r.number}</strong></a><div class="small muted">${r.language === 'bn' ? 'বাংলা' : 'English'}</div></td>
          <td class="wrap">${r.client?.name || ''}</td>
          <td class="hide-sm nowrap"><a href="#/invoices/${r.invoiceId}">${r.invoiceNumber}</a></td>
          <td class="hide-sm nowrap">${formatDate(r.paymentDate)}</td>
          <td class="right nowrap num">${money(r.amount, r.currency)}</td>
          <td class="right nowrap num hide-sm">${money(r.figures?.remaining || 0, r.currency)}</td>
          <td>${r.status === 'void' ? badge('Void', 'error') : badge(r.figures?.remaining > 0 ? 'Partial payment' : 'Paid in full', r.figures?.remaining > 0 ? 'warning' : 'success')}</td>
        </tr>`)}</tbody></table></div>` : html`<div class="card-body muted">No receipts match.</div>`);
    }
  };
  draw();

  on(view, 'click', '[data-tab]', (e, a) => { e.preventDefault(); tab = a.dataset.tab; history.replaceState(null, '', a.getAttribute('href')); draw(); });
  on(view, 'input', 'input[name=q]', debounce((e) => { q = e.target.value; draw(); }, 150));
  on(view, 'click', '[data-act=record]', async () => { if (await recordForAnyInvoice()) navigate('/payments'); });
  on(view, 'click', '[data-receipt]', async (e, b) => {
    b.disabled = true;
    try { const rc = await createReceipt(b.dataset.receipt); toast(`Receipt ${rc.number} created.`); navigate(`/receipts/${rc.id}`); }
    catch (err) { toast(err.message, 'error'); b.disabled = false; }
  });
  on(view, 'click', '[data-reverse]', async (e, b) => {
    const p = payments.find((x) => x.id === b.dataset.reverse);
    const reason = await askReversal(p, p.currency || docById.get(p.invoiceId)?.currency);
    if (!reason) return;
    try { await reversePayment(p.id, reason); toast(`Payment ${p.id} reversed.`); navigate('/payments'); } catch (err) { toast(err.message, 'error'); }
  });

  if (params.id === 'new') {
    const r = await recordForAnyInvoice(params.query?.invoice || null);
    if (r) navigate(r.receipt ? `/receipts/${r.receipt.id}` : '/payments');
  }
}

function measureHost() {
  let h = document.getElementById('doc-live-measure');
  if (!h) { h = document.createElement('div'); h.id = 'doc-live-measure'; h.className = 'doc-measure'; document.body.appendChild(h); }
  return h;
}

/** A receipt: frozen figures, A4 preview, export. Only the language and the printed note can change. */
export async function renderReceipt(view, params) {
  const rc = await get('documents', params.id);
  if (!rc || rc.type !== 'receipt') { mount(view, html`<div class="alert alert-error">${icon('alert')} Receipt not found.</div>`); return; }
  const f = rc.figures || {};
  const m = (v) => formatMoney(v, { currency: rc.currency });
  const isVoid = rc.status === 'void';
  mount(view, html`<div class="editor-page">
    <div class="page-head editor-head"><div>
      <a class="back-link" href="#/payments?tab=receipts">${icon('chevronLeft')} Payments &amp; Receipts</a>
      <h1 class="row" style="gap:10px;align-items:center">${rc.number} ${isVoid ? badge('Void', 'error') : badge(f.remaining > 0 ? 'Partial payment' : 'Paid in full', f.remaining > 0 ? 'warning' : 'success')}</h1>
      <p class="muted" style="margin:4px 0 0">${rc.client?.name || ''} · ${m(rc.amount)} for <a href="#/invoices/${rc.invoiceId}">${rc.invoiceNumber}</a></p></div>
      <div class="page-actions"><a class="btn btn-ghost" href="#/invoices/${rc.invoiceId}">${icon('invoice')} Open invoice</a>
        <button type="button" class="btn btn-primary" data-act="export">${icon('download')} Export PDF / JPG</button></div>
    </div>
    ${isVoid ? html`<div class="alert alert-error" style="margin-bottom:16px">${icon('alert')}<div>This receipt is void because payment ${rc.paymentId} was reversed${rc.voidReason ? html`: <em>${rc.voidReason}</em>` : ''}. It is kept for your records.</div></div>` : ''}
    <div class="editor-switch" role="tablist" aria-label="View">
      <button type="button" role="tab" class="active" aria-selected="true" data-view="form">${icon('edit')} Details</button>
      <button type="button" role="tab" aria-selected="false" data-view="preview">${icon('file')} Preview</button>
    </div>
    <div class="editor" id="editor">
      <div class="editor-form">
        <section class="card card-pad form-section">
          <h3>Payment</h3>
          <dl class="kv" style="margin-top:12px">
            <dt>Payment</dt><dd>${rc.paymentId} · ${formatDate(rc.payment?.date)}</dd>
            <dt>Method</dt><dd>${rc.payment?.method || '—'}</dd>
            <dt>Transaction ID</dt><dd>${rc.payment?.transactionId || '—'}</dd>
            <dt>Reference</dt><dd>${rc.payment?.reference || '—'}</dd>
          </dl>
        </section>
        <section class="card card-pad form-section">
          <h3>Balance at the time of this payment</h3>
          <div class="totals-box" style="max-width:none;margin-left:0">
            <div><span>Invoice total</span><span class="num">${m(f.invoiceTotal)}</span></div>
            <div><span>Previous payments${f.earlierCount ? ` (${f.earlierCount})` : ''}</span><span class="num">${m(f.previous)}</span></div>
            <div><span>This payment</span><span class="num">${m(f.current)}</span></div>
            <div><span>Total paid to date</span><span class="num">${m(f.cumulative)}</span></div>
            <div class="grand"><span>Remaining balance</span><span class="num">${m(f.remaining)}</span></div>
          </div>
          <p class="small muted" style="margin:10px 0 0">These figures are frozen when the receipt is made, so later payments never change this receipt.</p>
        </section>
        <section class="card card-pad form-section">
          <h3>On the document</h3>
          <form id="rc-form" class="form-grid" style="margin-top:12px">
            ${segmented({ name: 'language', label: 'Receipt language', value: rc.language, options: { en: 'English', bn: 'বাংলা' } })}
            <div></div>
            ${textArea({ name: 'notes', label: 'Note printed on the receipt (optional)', value: rc.notes, rows: 2, cls: 'span-2' })}
          </form>
          <p class="small muted" id="rc-saved" style="margin:8px 0 0" role="status" aria-live="polite"></p>
        </section>
      </div>
      <aside class="editor-preview" aria-label="Receipt preview"><div class="preview-sticky">
        <div class="preview-head"><span><strong>Preview</strong> <span class="muted" id="pv-info"></span></span></div>
        <div class="doc-preview" id="live-preview"><div class="muted small">Preparing preview…</div></div>
      </div></aside>
    </div></div>`);

  const pv = view.querySelector('#live-preview');
  let seq = 0;
  const draw = async () => {
    const n = ++seq;
    const ctx = await renderContext(rc);
    const pages = await renderPages(rc, ctx, measureHost());
    if (n !== seq || !pv.isConnected) return;
    showScaled(pv, pages, Math.max(260, Math.min(pv.clientWidth - 32, 720)));
    view.querySelector('#pv-info').textContent = `· ${pages.length} page${pages.length > 1 ? 's' : ''} · A4`;
  };
  const persist = debounce(async () => { await saveReceiptNote(rc, rc.notes); view.querySelector('#rc-saved').textContent = 'Saved.'; }, 700);
  const form = view.querySelector('#rc-form');
  form.addEventListener('change', (e) => { if (e.target.name === 'language') { rc.language = e.target.value; persist(); draw(); } });
  form.addEventListener('input', debounce((e) => { if (e.target.name === 'notes') { rc.notes = e.target.value; persist(); draw(); } }, 250));
  view.addEventListener('click', async (e) => {
    const sw = e.target.closest('[data-view]');
    if (sw) {
      view.querySelector('#editor').classList.toggle('show-preview', sw.dataset.view === 'preview');
      view.querySelectorAll('.editor-switch [data-view]').forEach((x) => { x.classList.toggle('active', x === sw); x.setAttribute('aria-selected', String(x === sw)); });
      draw(); return;
    }
    if (e.target.closest('[data-act=export]')) openExportDialog(rc);
  });
  const ro = new ResizeObserver(debounce(() => { if (pv.clientWidth) draw(); }, 200));
  ro.observe(pv);
  await draw();
  return () => { ro.disconnect(); seq++; };
}

export async function render(view, params) {
  return renderPage(view, params);
}

