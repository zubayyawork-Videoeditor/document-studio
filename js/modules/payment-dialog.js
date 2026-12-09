/**
 * payment-dialog.js — "Record payment" dialog, used on the invoice page and the
 * Payments page. Checks the amount against the balance due, blocks a repeated
 * transaction ID, asks before saving a look-alike payment, and can create the
 * receipt straight away.
 */
import { html, raw, esc } from '../ui/dom.js';
import { modal, toast, confirmDialog } from '../ui/feedback.js';
import { getPaymentMethods } from '../settings-data.js';
import { checkPayment, recordPayment, createReceipt } from '../payments-data.js';
import { toMinor, fromMinor } from '../calculations.js';
import { formatMoney, todayISO } from '../localization.js';

/** Resolves { payment, receipt } or null if cancelled. */
export async function openPaymentDialog(invoice) {
  const methods = (await getPaymentMethods()).filter((m) => m.enabled || (invoice.paymentMethodIds || []).includes(m.id));
  const first = await checkPayment(invoice, { amount: 1, date: todayISO(), methodId: 'x' });
  const due = first.due;
  if (first.errors.some((e) => /Issue the invoice|cancelled/.test(e))) { toast(first.errors[0], 'error'); return null; }
  if (due <= 0) { toast('This invoice is already fully paid.', 'warning'); return null; }
  const m = (v) => formatMoney(v, { currency: invoice.currency });
  const preferred = methods.find((x) => (invoice.paymentMethodIds || []).includes(x.id)) || methods[0];
  let result = null;

  await modal({
    title: `Record payment for ${invoice.number}`,
    size: 'lg',
    body: html`<form id="pay-form" novalidate>
      <div class="pay-due">
        <div><span class="small muted">Invoice total</span><strong class="num">${m(first.total)}</strong></div>
        <div><span class="small muted">Already paid</span><strong class="num">${m(first.total - due)}</strong></div>
        <div><span class="small muted">Balance due</span><strong class="num" style="color:var(--c-primary)">${m(due)}</strong></div>
      </div>
      <div class="form-grid" style="margin-top:16px">
        <div class="field"><label for="pay-amount">Amount received<span class="req" aria-hidden="true">*</span></label>
          <div class="input-group"><input class="input" id="pay-amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" value="${fromMinor(due)}"><span class="addon">${invoice.currency}</span></div>
          <div class="row" style="gap:6px;margin-top:6px">
            <button type="button" class="chip" data-fill="${fromMinor(due)}">Full balance</button>
            <button type="button" class="chip" data-fill="${fromMinor(Math.round(due / 2))}">Half</button>
          </div></div>
        <div class="field"><label for="pay-date">Payment date<span class="req" aria-hidden="true">*</span></label><input class="input" id="pay-date" name="date" type="date" value="${todayISO()}" max="${todayISO()}"></div>
        <div class="field"><label for="pay-method">Payment method<span class="req" aria-hidden="true">*</span></label>
          <select class="input" id="pay-method" name="methodId">${methods.length
            ? methods.map((x) => html`<option value="${x.id}" ${preferred && x.id === preferred.id ? raw('selected') : ''}>${x.type === 'custom' && x.methodName ? x.methodName : x.label}</option>`)
            : html`<option value="">Add a payment method in Settings first</option>`}
            <option value="cash">Cash</option></select></div>
        <div class="field"><label for="pay-txn">Transaction ID</label><input class="input" id="pay-txn" name="transactionId" placeholder="e.g. bKash TrxID or bank reference" autocomplete="off"></div>
        <div class="field"><label for="pay-ref">Reference</label><input class="input" id="pay-ref" name="reference" value="${invoice.number}"></div>
        <div class="field"><label for="pay-notes">Private note</label><input class="input" id="pay-notes" name="notes" placeholder="Not printed"></div>
        <div class="field span-2"><label class="check"><input type="checkbox" name="receipt" checked><span>Create the payment receipt now</span></label>
          <div class="row" style="gap:8px;margin-top:8px" data-receipt-lang>
            <span class="small muted">Receipt language</span>
            <div class="segmented"><label><input type="radio" name="rlang" value="en" ${invoice.language !== 'bn' ? raw('checked') : ''}><span>English</span></label><label><input type="radio" name="rlang" value="bn" ${invoice.language === 'bn' ? raw('checked') : ''}><span>বাংলা</span></label></div>
          </div></div>
      </div>
      <div class="alert alert-error hidden" id="pay-errors" style="margin-top:12px"></div>
    </form>`,
    actions: [{ label: 'Cancel', value: null }, { label: 'Save payment', value: 'save', kind: 'primary' }],
    onOpen: (el) => {
      el.addEventListener('click', (e) => {
        const f = e.target.closest('[data-fill]');
        if (f) { el.querySelector('#pay-amount').value = f.dataset.fill; }
      });
      el.querySelector('[name=receipt]').addEventListener('change', (e) => { el.querySelector('[data-receipt-lang]').classList.toggle('hidden', !e.target.checked); });
    },
    onAction: async (v, el) => {
      if (v !== 'save') return true;
      const f = el.querySelector('#pay-form');
      const errBox = el.querySelector('#pay-errors');
      const methodId = f.methodId.value;
      const data = {
        amount: toMinor(f.amount.value),
        date: f.date.value,
        methodId,
        methodLabel: methodId === 'cash' ? 'Cash' : '',
        transactionId: f.transactionId.value,
        reference: f.reference.value,
        notes: f.notes.value,
      };
      const check = await checkPayment(invoice, data);
      if (check.errors.length) {
        errBox.innerHTML = check.errors.map((e) => `<div>${esc(e)}</div>`).join('');
        errBox.classList.remove('hidden');
        return false;
      }
      errBox.classList.add('hidden');
      if (check.warnings.length) {
        const go = await confirmDialog({ title: 'Possible duplicate payment', message: check.warnings.join(' '), confirmLabel: 'Yes, save it' });
        if (!go) return false;
      }
      try {
        const payment = await recordPayment(invoice.id, data);
        let receipt = null;
        if (f.receipt.checked) receipt = await createReceipt(payment.id, { language: f.rlang.value });
        result = { payment, receipt };
        toast(`Payment ${payment.id} of ${m(payment.amount)} recorded${receipt ? `. Receipt ${receipt.number} created` : ''}.`);
        return true;
      } catch (e) {
        errBox.textContent = e.message;
        errBox.classList.remove('hidden');
        return false;
      }
    },
  });
  return result;
}
