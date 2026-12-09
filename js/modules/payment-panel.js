/**
 * payment-panel.js — balance and payment history shown on an issued invoice.
 * Record payments, open or create receipts, and reverse a wrong payment.
 */
import { html, mount } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { badge } from '../ui/fields.js';
import { toast, modal } from '../ui/feedback.js';
import { paymentsForInvoice, byPaymentOrder, reversePayment, createReceipt } from '../payments-data.js';
import { documentTotals, paidAmount } from '../calculations.js';
import { formatMoney, formatDate } from '../localization.js';
import { invoiceStatus, STATUS_LABEL, STATUS_TONE } from '../status.js';
import { openPaymentDialog } from './payment-dialog.js';
import { navigate } from '../router.js';

export async function askReversal(p, currency) {
  let reason = null;
  await modal({
    title: `Reverse payment ${p.id}?`,
    body: html`<div class="stack" style="gap:12px">
      <p style="margin:0">${formatMoney(p.amount, { currency })} on ${formatDate(p.date)}${p.transactionId ? ` (${p.transactionId})` : ''} will no longer count towards the invoice. The record stays in the history, marked reversed${p.receiptId ? ', and its receipt is marked void' : ''}.</p>
      <p class="small muted" style="margin:0">To correct a payment, reverse it and record the right one.</p>
      <div class="field"><label for="rev-reason">Reason<span class="req" aria-hidden="true">*</span></label><textarea class="input" id="rev-reason" rows="2" placeholder="e.g. Wrong amount entered"></textarea><div class="error-text" role="alert"></div></div></div>`,
    actions: [{ label: 'Cancel', value: null }, { label: 'Reverse payment', value: 'ok', kind: 'danger' }],
    onAction: (v, m) => {
      if (v !== 'ok') return true;
      const r = m.querySelector('#rev-reason').value.trim();
      if (!r) { m.querySelector('.error-text').textContent = 'Please give a reason. It is kept in the history.'; return false; }
      reason = r; return true;
    },
  });
  return reason;
}

export async function mountPaymentPanel(container, invoice, { onChange }) {
  const all = (await paymentsForInvoice(invoice.id)).sort(byPaymentOrder);
  const active = all.filter((p) => !p.reversed);
  const total = documentTotals(invoice).total;
  const paid = paidAmount(active);
  const st = invoiceStatus(invoice, active);
  const m = (v) => formatMoney(v, { currency: invoice.currency });
  const canPay = invoice.status !== 'cancelled' && total - paid > 0;

  mount(container, html`<section class="card card-pad pay-panel">
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
      <h3 style="margin:0">Payments ${badge(STATUS_LABEL[st], STATUS_TONE[st])}</h3>
      ${canPay ? html`<button type="button" class="btn btn-primary btn-sm" data-pp="record">${icon('plus')} Record payment</button>` : ''}
    </div>
    <div class="pay-due" style="margin-top:14px">
      <div><span class="small muted">Invoice total</span><strong class="num">${m(total)}</strong></div>
      <div><span class="small muted">Paid</span><strong class="num">${m(paid)}</strong></div>
      <div><span class="small muted">Outstanding balance</span><strong class="num" style="color:${total - paid > 0 ? 'var(--c-primary)' : 'var(--c-success)'}">${m(total - paid)}</strong></div>
    </div>
    ${total > 0 ? html`<div class="pay-bar" role="img" aria-label="${Math.round((paid / total) * 100)}% paid"><span style="width:${Math.min(100, (paid / total) * 100)}%"></span></div>` : ''}
    ${all.length ? html`<div class="table-wrap" style="margin-top:14px"><table class="table stack-sm pay-table">
      <thead><tr><th>Date</th><th>Payment</th><th class="hide-sm">Transaction ID</th><th class="right">Amount</th><th>Receipt</th><th></th></tr></thead>
      <tbody>${all.map((p) => html`<tr class="${p.reversed ? 'reversed' : ''}">
        <td class="nowrap">${formatDate(p.date)}</td>
        <td><strong>${p.id}</strong><div class="small muted">${p.methodLabel}${p.reversed ? html` · reversed: ${p.reversedReason}` : ''}</div></td>
        <td class="hide-sm wrap">${p.transactionId || '—'}</td>
        <td class="right nowrap num">${m(p.amount)}</td>
        <td class="nowrap">${p.receiptId ? html`<a class="btn btn-sm btn-ghost" href="#/receipts/${p.receiptId}">View receipt</a>`
          : p.reversed ? html`<span class="muted">—</span>` : html`<button type="button" class="btn btn-sm btn-soft" data-pp="receipt" data-id="${p.id}">Create receipt</button>`}</td>
        <td class="right">${p.reversed ? badge('Reversed', 'error') : html`<button type="button" class="btn btn-sm btn-ghost" data-pp="reverse" data-id="${p.id}" title="Reverse this payment">Reverse</button>`}</td>
      </tr>`)}</tbody></table></div>`
      : html`<p class="muted" style="margin:14px 0 0">No payments recorded yet.</p>`}
  </section>`);

  const api = {
    async recordPayment() {
      const r = await openPaymentDialog(invoice);
      if (r) onChange();
    },
  };

  container.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pp]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      if (b.dataset.pp === 'record') await api.recordPayment();
      if (b.dataset.pp === 'receipt') {
        const rc = await createReceipt(b.dataset.id);
        toast(`Receipt ${rc.number} created.`);
        navigate(`/receipts/${rc.id}`);
      }
      if (b.dataset.pp === 'reverse') {
        const p = all.find((x) => x.id === b.dataset.id);
        const reason = await askReversal(p, invoice.currency);
        if (reason) { await reversePayment(p.id, reason); toast(`Payment ${p.id} reversed.`); onChange(); }
      }
    } catch (err) { toast(err.message, 'error'); } finally { b.disabled = false; }
  });

  return api;
}
