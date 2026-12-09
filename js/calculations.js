/**
 * calculations.js — all money arithmetic.
 *
 * Amounts are stored and calculated as integers in minor units
 * (paisa for BDT, cents for USD) so decimals never drift.
 * 12,500.50 BDT is stored as 1250050.
 */

/** Converts a user-entered amount ("12,500.5", "১২৫০০") to minor units. */
export function toMinor(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Math.round(value * 100);
  const cleaned = String(value)
    .replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d))
    .replace(/[^0-9.\-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Minor units to a plain decimal string for input fields: 1250050 -> "12500.50". */
export function fromMinor(minor) {
  const n = Math.round(Number(minor) || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Parses a quantity (may be fractional, e.g. 1.5 hours). */
export function toQty(value) {
  const n = parseFloat(String(value ?? '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Discount on a base amount.
 * discount = { type: 'percent' | 'fixed', value } where value is a percentage
 * number for 'percent' or minor units for 'fixed'. Never exceeds the base.
 */
export function discountAmount(base, discount) {
  if (!discount || !discount.value) return 0;
  let d = 0;
  if (discount.type === 'percent') {
    const pct = Math.min(Math.max(Number(discount.value) || 0, 0), 100);
    d = Math.round((base * pct) / 100);
  } else {
    d = Math.max(Math.round(Number(discount.value) || 0), 0);
  }
  return Math.min(d, Math.max(base, 0));
}

/** One line item: quantity × unit price, minus its own discount. */
export function lineTotals(item) {
  const qty = toQty(item.quantity);
  const gross = Math.round(qty * (Number(item.unitPrice) || 0));
  const disc = discountAmount(gross, item.discount);
  return { gross, discount: disc, total: gross - disc };
}

/**
 * Totals for a document.
 * doc.items: [{ quantity, unitPrice (minor), discount? }]
 * doc.discount: document-level discount applied after line discounts
 * doc.tax: { enabled, rate (percent), label }
 */
export function documentTotals(doc) {
  const items = doc.items || [];
  let subtotal = 0;
  let lineDiscounts = 0;
  for (const it of items) {
    const lt = lineTotals(it);
    subtotal += lt.gross;
    lineDiscounts += lt.discount;
  }
  const afterLines = subtotal - lineDiscounts;
  const docDiscount = discountAmount(afterLines, doc.discount);
  const taxable = afterLines - docDiscount;
  const taxRate = doc.tax && doc.tax.enabled ? Math.max(Number(doc.tax.rate) || 0, 0) : 0;
  const tax = Math.round((taxable * taxRate) / 100);
  const total = taxable + tax;
  return {
    subtotal,
    lineDiscounts,
    docDiscount,
    discountTotal: lineDiscounts + docDiscount,
    taxable,
    taxRate,
    tax,
    total,
  };
}

/** Sum of payments that count (reversed payments are excluded). */
export function paidAmount(payments) {
  return (payments || [])
    .filter((p) => !p.reversed)
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
}

/** Outstanding Balance = Total Invoice Amount − Total Received Payments. */
export function outstanding(invoiceTotal, payments) {
  return invoiceTotal - paidAmount(payments);
}
