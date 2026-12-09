/**
 * payments-data.js — payments and receipts.
 *
 * Every payment is its own record. Payments are never deleted: a wrong one is
 * reversed with a reason, which keeps the history traceable. Outstanding
 * balances and invoice statuses are always calculated from these records.
 *
 * A receipt is a frozen document made from one payment: it stores the invoice
 * total, earlier payments, this payment, total paid and remaining balance as
 * they were at that moment.
 */
import { getAll, get, getAllByIndex, transaction, req, logAudit, notifyChange } from './database.js';
import { documentTotals, paidAmount } from './calculations.js';
import { takeNextNumber } from './numbering.js';
import { newId, liveContext } from './documents-data.js';
import { getPaymentMethods } from './settings-data.js';
import { todayISO } from './localization.js';
import { TEMPLATE_VERSION } from './defaults.js';

export const getPayment = (id) => get('payments', id);
export const paymentsForInvoice = (invoiceId) => getAllByIndex('payments', 'invoiceId', invoiceId);

/** Oldest first: by payment date, then by the moment it was recorded. */
export const byPaymentOrder = (a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || '').localeCompare(b.createdAt || '');

export async function listPayments() {
  return (await getAll('payments')).sort((a, b) => -byPaymentOrder(a, b));
}

const normTxn = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');

/**
 * Checks a payment before it is saved.
 * Returns { errors: [...], warnings: [...] }. Errors block saving; warnings ask first.
 */
export async function checkPayment(invoice, data) {
  const errors = [];
  const warnings = [];
  const pays = await paymentsForInvoice(invoice.id);
  const active = pays.filter((p) => !p.reversed);
  const total = documentTotals(invoice).total;
  const due = total - paidAmount(active);
  if (invoice.status === 'draft') errors.push('Issue the invoice before recording payments.');
  if (invoice.status === 'cancelled') errors.push('This invoice is cancelled.');
  if (!(data.amount > 0)) errors.push('Enter an amount greater than zero.');
  else if (data.amount > due) errors.push(due > 0 ? `The amount is more than the balance due.` : 'This invoice is already fully paid.');
  if (!data.date) errors.push('Enter the payment date.');
  else if (data.date > todayISO()) errors.push('The payment date cannot be in the future.');
  if (!data.methodId) errors.push('Choose how the payment was made.');
  const txn = normTxn(data.transactionId);
  if (txn) {
    const all = await getAll('payments');
    const same = all.find((p) => !p.reversed && normTxn(p.transactionId) === txn);
    if (same) errors.push(`Transaction ID ${data.transactionId.trim()} is already recorded as ${same.id} (${same.date}). The same payment cannot be recorded twice.`);
  }
  const twin = active.find((p) => p.amount === data.amount && p.date === data.date && p.methodId === data.methodId);
  if (twin) warnings.push(`A payment of the same amount, date and method is already recorded (${twin.id}). Is this a second, separate payment?`);
  return { errors, warnings, due, total };
}

/**
 * Records a payment. All checks are repeated inside one database transaction,
 * so a double click or two open windows can never pay the same balance twice.
 */
export async function recordPayment(invoiceId, data) {
  const methods = await getPaymentMethods();
  const method = methods.find((m) => m.id === data.methodId);
  const payment = await transaction(['documents', 'payments', 'counters'], 'readwrite', async (tx) => {
    const inv = await req(tx.objectStore('documents').get(invoiceId));
    if (!inv || inv.type !== 'invoice') throw new Error('Invoice not found.');
    if (inv.status === 'draft' || inv.status === 'cancelled') throw new Error('Payments can only be recorded on issued invoices.');
    const store = tx.objectStore('payments');
    const all = await req(store.getAll());
    const active = all.filter((p) => p.invoiceId === invoiceId && !p.reversed);
    const due = documentTotals(inv).total - paidAmount(active);
    const amount = Math.round(Number(data.amount));
    if (!(amount > 0) || amount > due) throw new Error('The amount is more than the balance due.');
    const txn = normTxn(data.transactionId);
    if (txn && all.some((p) => !p.reversed && normTxn(p.transactionId) === txn)) throw new Error('This transaction ID is already recorded.');
    const counters = tx.objectStore('counters');
    const row = (await req(counters.get('id:PAY'))) || { key: 'id:PAY', value: 0 };
    let id;
    do { row.value += 1; id = `PAY-${String(row.value).padStart(4, '0')}`; } while (all.some((p) => p.id === id));
    await req(counters.put(row));
    const p = {
      id, invoiceId, invoiceNumber: inv.number, clientId: inv.clientId, currency: inv.currency,
      date: data.date, amount,
      methodId: data.methodId, methodLabel: method ? (method.type === 'custom' && method.methodName ? method.methodName : method.label) : (data.methodLabel || ''),
      transactionId: String(data.transactionId || '').trim(), reference: String(data.reference || '').trim(), notes: String(data.notes || '').trim(),
      reversed: false, receiptId: null, createdAt: new Date().toISOString(),
    };
    await req(store.add(p));
    return p;
  });
  await logAudit('payment.record', { label: `Payment ${payment.id} recorded for ${payment.invoiceNumber}`, ref: payment.invoiceId });
  notifyChange('payments', payment.id);
  return payment;
}

/** Reverses a payment (correction). The record stays, marked reversed with the reason; its receipt becomes void. */
export async function reversePayment(paymentId, reason) {
  if (!reason || !reason.trim()) throw new Error('Give a reason for the reversal.');
  const p = await transaction(['payments', 'documents'], 'readwrite', async (tx) => {
    const store = tx.objectStore('payments');
    const pay = await req(store.get(paymentId));
    if (!pay) throw new Error('Payment not found.');
    if (pay.reversed) throw new Error('This payment is already reversed.');
    pay.reversed = true;
    pay.reversedAt = new Date().toISOString();
    pay.reversedReason = reason.trim();
    await req(store.put(pay));
    if (pay.receiptId) {
      const docs = tx.objectStore('documents');
      const rc = await req(docs.get(pay.receiptId));
      if (rc) {
        rc.status = 'void';
        rc.voidReason = reason.trim();
        rc.voidedAt = pay.reversedAt;
        rc.history = [...(rc.history || []), { at: pay.reversedAt, action: 'void', note: reason.trim() }];
        rc.updatedAt = pay.reversedAt;
        await req(docs.put(rc));
      }
    }
    return pay;
  });
  await logAudit('payment.reverse', { label: `Payment ${p.id} on ${p.invoiceNumber} reversed: ${p.reversedReason}`, ref: p.invoiceId });
  notifyChange('payments', p.id);
  return p;
}

/** Figures for a receipt: earlier payments, this one, total so far, what remains. */
export function receiptFigures(invoice, payments, payment) {
  const total = documentTotals(invoice).total;
  const active = payments.filter((p) => !p.reversed && p.id !== payment.id).sort(byPaymentOrder);
  const earlier = active.filter((p) => byPaymentOrder(p, payment) < 0);
  const previous = paidAmount(earlier);
  const cumulative = previous + payment.amount;
  return { invoiceTotal: total, previous, current: payment.amount, cumulative, remaining: total - cumulative, earlierCount: earlier.length };
}

/**
 * Creates the receipt for a payment. One receipt per payment: asking again
 * returns the existing receipt instead of making a second one.
 */
export async function createReceipt(paymentId, { language = null } = {}) {
  const pay = await getPayment(paymentId);
  if (!pay) throw new Error('Payment not found.');
  if (pay.reversed) throw new Error('This payment was reversed, so no receipt can be made for it.');
  if (pay.receiptId) { const existing = await get('documents', pay.receiptId); if (existing) return existing; }
  const invoice = await get('documents', pay.invoiceId);
  if (!invoice) throw new Error('The invoice for this payment was not found.');
  const payments = await paymentsForInvoice(invoice.id);
  const fig = receiptFigures(invoice, payments, pay);
  const lang = language || invoice.language;
  const methods = await getPaymentMethods();
  const ctx = await liveContext({ type: 'receipt', paymentMethodIds: [] });
  const number = await takeNextNumber('receipt', new Date(pay.date + 'T12:00:00'));
  const client = invoice.snapshot?.client || invoice.client || null;
  const receipt = {
    id: newId(), type: 'receipt', number, status: 'issued',
    language: lang, bnNumerals: invoice.bnNumerals, currency: invoice.currency,
    issueDate: todayISO(), paymentDate: pay.date,
    paymentId: pay.id, invoiceId: invoice.id, invoiceNumber: invoice.number, quotationNumber: invoice.quotationNumber || null,
    clientId: invoice.clientId, client: client ? { ...client } : null, projectTitle: invoice.projectTitle || '',
    amount: pay.amount,
    payment: { id: pay.id, date: pay.date, method: pay.methodLabel, methodType: methods.find((m) => m.id === pay.methodId)?.type || '', transactionId: pay.transactionId, reference: pay.reference },
    figures: fig,
    notes: '',
    snapshot: { ...ctx, templateVersion: TEMPLATE_VERSION, client: client ? { ...client } : null, figures: fig, frozenAt: new Date().toISOString() },
    history: [{ at: new Date().toISOString(), action: 'issued', note: pay.id }],
    archived: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  const saved = await transaction(['payments', 'documents'], 'readwrite', async (tx) => {
    const ps = tx.objectStore('payments');
    const fresh = await req(ps.get(pay.id));
    if (fresh.receiptId) return req(tx.objectStore('documents').get(fresh.receiptId));
    if (fresh.reversed) throw new Error('This payment was reversed, so no receipt can be made for it.');
    await req(tx.objectStore('documents').add(receipt));
    fresh.receiptId = receipt.id;
    await req(ps.put(fresh));
    return receipt;
  });
  if (saved.id === receipt.id) await logAudit('receipt.create', { label: `Receipt ${number} created for ${pay.id} (${invoice.number})`, ref: receipt.id });
  notifyChange('documents', saved.id);
  return saved;
}

/** Changes the note printed on a receipt (the only editable part). */
export async function saveReceiptNote(receipt, notes) {
  receipt.notes = String(notes || '');
  receipt.updatedAt = new Date().toISOString();
  await transaction(['documents'], 'readwrite', (tx) => req(tx.objectStore('documents').put(receipt)));
  notifyChange('documents', receipt.id);
  return receipt;
}
