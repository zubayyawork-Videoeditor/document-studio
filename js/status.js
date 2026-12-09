/**
 * status.js — status rules for quotations and invoices.
 *
 * Only manual states are stored (draft, sent, approved, rejected, converted,
 * cancelled). Time- and payment-based states (expired, overdue, partially
 * paid, paid) are always calculated from dates and payment records, so they
 * can never fall out of step with the data.
 */

import { documentTotals, paidAmount } from './calculations.js';
import { todayISO } from './localization.js';

export const QUOTATION_STATUSES = ['draft', 'sent', 'approved', 'rejected', 'expired', 'converted'];
export const INVOICE_STATUSES = ['draft', 'unpaid', 'sent', 'partiallyPaid', 'paid', 'overdue', 'cancelled'];

export const STATUS_LABEL = {
  draft: 'Draft', sent: 'Sent', approved: 'Approved', rejected: 'Rejected', expired: 'Expired',
  converted: 'Converted', unpaid: 'Unpaid', partiallyPaid: 'Partially Paid', paid: 'Paid', overdue: 'Overdue',
  cancelled: 'Cancelled', issued: 'Issued', void: 'Void',
};

export const STATUS_TONE = {
  draft: '', sent: 'info', approved: 'success', rejected: 'error', expired: 'warning',
  converted: 'primary', unpaid: 'warning', partiallyPaid: 'warning', paid: 'success', overdue: 'error',
  cancelled: '', issued: 'info', void: 'error',
};

export function quotationStatus(q, today = todayISO()) {
  const s = q.status || 'draft';
  if (s === 'sent' && q.validUntil && q.validUntil < today) return 'expired';
  return s;
}

/**
 * payments: the payment records linked to this invoice (reversed ones are ignored).
 * Stored: draft, unpaid (issued, not yet sent), sent, cancelled.
 * Calculated: paid, overdue, partiallyPaid — always from the payment records.
 */
export function invoiceStatus(inv, payments = [], today = todayISO()) {
  const s = inv.status || 'draft';
  if (s === 'draft' || s === 'cancelled') return s;
  const total = documentTotals(inv).total;
  const paid = paidAmount(payments);
  if (total > 0 && paid >= total) return 'paid';
  if (inv.dueDate && inv.dueDate < today) return 'overdue';
  if (paid > 0) return 'partiallyPaid';
  return s === 'sent' ? 'sent' : 'unpaid';
}

/** Invoice financial summary used by the dashboard, invoice view and receipts. */
export function invoiceSummary(inv, payments = []) {
  const total = documentTotals(inv).total;
  const paid = paidAmount(payments);
  return { total, paid, outstanding: total - paid, status: invoiceStatus(inv, payments) };
}
