// Unit tests for money, numbering format and Bangla formatting. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { toMinor, fromMinor, lineTotals, documentTotals, discountAmount, outstanding } from '../js/calculations.js';
import { formatMoney, formatDate, toBanglaDigits, addDaysISO } from '../js/localization.js';
import { formatNumber, sanitizePrefix } from '../js/numbering.js';
import { invoiceStatus, quotationStatus } from '../js/status.js';
import { validateBackup } from '../js/backup.js';

test('money parsing avoids float drift', () => {
  assert.equal(toMinor('12,500.50'), 1250050);
  assert.equal(toMinor('১২৫০০'), 1250000);
  assert.equal(toMinor(0.1 + 0.2), 30);
  assert.equal(fromMinor(1250050), '12500.50');
});

test('line and document totals with discounts and VAT', () => {
  assert.deepEqual(lineTotals({ quantity: 3, unitPrice: 333333 }), { gross: 999999, discount: 0, total: 999999 });
  assert.equal(lineTotals({ quantity: 1.5, unitPrice: 200000, discount: { type: 'percent', value: 10 } }).total, 270000);
  const t = documentTotals({
    items: [{ quantity: 8, unitPrice: 300000 }, { quantity: 2, unitPrice: 650000 }],
    discount: { type: 'percent', value: 10 }, tax: { enabled: true, rate: 5 },
  });
  assert.equal(t.subtotal, 3700000); assert.equal(t.docDiscount, 370000); assert.equal(t.tax, 166500); assert.equal(t.total, 3496500);
  assert.equal(documentTotals({ items: [{ quantity: 1, unitPrice: 100000 }], tax: { enabled: false, rate: 15 } }).total, 100000);
  assert.equal(discountAmount(5000, { type: 'fixed', value: 9000 }), 5000, 'discount never exceeds base');
});

test('outstanding ignores reversed payments', () => {
  assert.equal(outstanding(3330000, [{ amount: 2500000 }, { amount: 830000, reversed: true }]), 830000);
});

test('Bangla formatting', () => {
  assert.equal(formatMoney(1250000, { currency: 'BDT' }), '৳ 12,500.00');
  assert.equal(formatMoney(12345678900, { currency: 'BDT' }), '৳ 12,34,56,789.00');
  assert.equal(formatMoney(1250000, { currency: 'BDT', lang: 'bn' }), '৳ ১২,৫০০.০০');
  assert.equal(formatMoney(1250000, { currency: 'BDT', lang: 'bn', bnNumerals: 'en' }), '৳ 12,500.00');
  assert.equal(formatMoney(123456789, { currency: 'USD' }), '$ 1,234,567.89');
  assert.equal(formatDate('2026-12-09', { lang: 'bn' }), '০৯ ডিসেম্বর ২০২৬');
  assert.equal(formatDate('2026-12-09'), '09 Dec 2026');
  assert.equal(toBanglaDigits('INV-2026-001'), 'INV-২০২৬-০০১');
  assert.equal(addDaysISO('2026-12-30', 5), '2027-01-04');
});

test('number formats', () => {
  const d = new Date(2026, 11, 9);
  assert.equal(formatNumber({ prefix: 'QT', format: '{PREFIX}-{YYYY}-{SEQ}', digits: 3 }, 1, d), 'QT-2026-001');
  assert.equal(formatNumber({ prefix: 'inv', format: '{PREFIX}/{YY}{MM}/{SEQ}', digits: 4 }, 12, d), 'INV/2612/0012');
  assert.equal(sanitizePrefix('r c-1'), 'RC1');
});

test('status rules', () => {
  const inv = { status: 'sent', dueDate: '2026-12-01', items: [{ quantity: 1, unitPrice: 100000 }] };
  assert.equal(invoiceStatus(inv, [], '2026-11-30'), 'sent');
  assert.equal(invoiceStatus(inv, [{ amount: 50000 }], '2026-11-30'), 'partiallyPaid');
  assert.equal(invoiceStatus(inv, [{ amount: 50000 }], '2026-12-09'), 'overdue');
  assert.equal(invoiceStatus(inv, [{ amount: 100000 }], '2026-12-09'), 'paid');
  assert.equal(invoiceStatus({ ...inv, status: 'draft' }, [], '2026-12-09'), 'draft');
  assert.equal(quotationStatus({ status: 'sent', validUntil: '2026-12-01' }, '2026-12-09'), 'expired');
});

test('backup validation rejects broken links and duplicates', () => {
  const good = { format: 'zubayya-bds-backup', schemaVersion: 1, data: { settings: [], clients: [], services: [], documents: [{ id: 'd1', type: 'invoice', number: 'INV-2026-001', items: [] }], payments: [{ id: 'P1', invoiceId: 'd1', amount: 100, date: '2026-12-01' }], counters: [], audit: [] } };
  assert.equal(validateBackup(structuredClone(good)).ok, true);
  const bad = structuredClone(good); bad.data.payments[0].invoiceId = 'missing';
  assert.equal(validateBackup(bad).ok, false);
  const dup = structuredClone(good); dup.data.documents.push({ id: 'd2', type: 'invoice', number: 'INV-2026-001', items: [] });
  assert.equal(validateBackup(dup).ok, false);
  assert.equal(validateBackup({ format: 'other' }).ok, false);
  assert.equal(validateBackup({ ...structuredClone(good), schemaVersion: 99 }).ok, false);
  const signed = structuredClone(good); signed.checksum = backupChecksum(signed.data);
  assert.equal(validateBackup(structuredClone(signed)).ok, true, 'untouched signed backup passes');
  signed.data.payments[0].amount = 999;
  assert.equal(validateBackup(signed).ok, false, 'edited signed backup is refused');
});

import { backupChecksum, compareData, planMerge } from '../js/backup-compare.js';
import { buildIndex, filterRows, trailFor } from '../js/modules/history.js';

test('backup check value detects a changed file', () => {
  const data = { documents: [{ id: 'd1', number: 'QT-2026-001', type: 'quotation', items: [] }] };
  const sum = backupChecksum(data);
  assert.equal(backupChecksum(JSON.parse(JSON.stringify(data))), sum, 'same content after save and load');
  data.documents[0].number = 'QT-2026-002';
  assert.notEqual(backupChecksum(data), sum);
});

test('merge never changes existing records and keeps numbers unique', () => {
  const current = {
    clients: [{ id: 'CL-001', name: 'Bright Leaf' }], services: [], settings: [{ key: 'profile', value: { fullName: 'A' } }],
    documents: [{ id: 'd1', type: 'quotation', number: 'QT-2026-001', items: [] }],
    payments: [], counters: [{ key: 'num:quotation:2026', value: 1 }],
  };
  const backup = {
    clients: [{ id: 'CL-001', name: 'Bright Leaf Changed' }, { id: 'CL-002', name: 'bright leaf' }], services: [],
    settings: [{ key: 'profile', value: { fullName: 'B' } }, { key: 'setup', value: { completed: true } }, { key: 'lastBackupAt', value: 'x' }],
    documents: [
      { id: 'd1', type: 'quotation', number: 'QT-2026-001', items: [{ quantity: 1, unitPrice: 5 }] },
      { id: 'd9', type: 'quotation', number: 'QT-2026-001', items: [] },
      { id: 'd2', type: 'invoice', number: 'INV-2026-001', items: [] },
      { id: 'r1', type: 'receipt', number: 'RC-2026-001', paymentId: 'PAY-0001', invoiceId: 'd2' },
    ],
    payments: [{ id: 'PAY-0001', invoiceId: 'd2', amount: 100, date: '2026-12-01', receiptId: 'r1' }, { id: 'PAY-0002', invoiceId: 'dX', amount: 5, date: '2026-12-01' }],
    counters: [{ key: 'num:quotation:2026', value: 3 }, { key: 'num:invoice:2026', value: 1 }],
  };
  const cmp = compareData(backup, current);
  assert.equal(cmp.identical, false);
  assert.equal(cmp.stores.clients.different, 1);
  assert.ok(cmp.conflicts.some((c) => c.includes('QT-2026-001')));
  const plan = planMerge(backup, current);
  assert.deepEqual(plan.add.clients.map((c) => c.id), ['CL-002']);
  assert.deepEqual(plan.add.settings.map((c) => c.key), ['setup'], 'existing settings are kept; the last-backup date is not merged');
  assert.deepEqual(plan.add.documents.map((d) => d.id), ['d2', 'r1'], 'changed d1 and duplicate number d9 are skipped');
  assert.deepEqual(plan.add.payments.map((p) => p.id), ['PAY-0001'], 'payment without its invoice is skipped');
  assert.ok(plan.warnings.some((w) => w.includes('CL-002')), 'look-alike client reported');
  assert.equal(plan.counters.find((c) => c.key === 'num:quotation:2026').value, 3, 'counter keeps the higher value');
  assert.ok(compareData(current, current).identical, 'same data is recognised as identical');
});

test('history filters, sorting and trail', () => {
  const docs = [
    { id: 'q1', type: 'quotation', number: 'QT-2026-001', status: 'converted', issueDate: '2026-11-01', clientId: 'C1', client: { name: 'Alpha' }, items: [{ quantity: 1, unitPrice: 10000 }], currency: 'BDT' },
    { id: 'i1', type: 'invoice', number: 'INV-2026-001', status: 'sent', quotationId: 'q1', issueDate: '2026-11-05', dueDate: '2099-01-01', clientId: 'C1', client: { name: 'Alpha' }, items: [{ quantity: 1, unitPrice: 10000 }], currency: 'BDT' },
    { id: 'r1', type: 'receipt', number: 'RC-2026-001', status: 'issued', invoiceId: 'i1', paymentId: 'P1', amount: 4000, issueDate: '2026-11-07', clientId: 'C1', client: { name: 'Alpha' }, currency: 'BDT' },
    { id: 'q2', type: 'quotation', number: 'QT-2026-002', status: 'draft', issueDate: '2026-12-01', clientId: 'C2', client: { name: 'বাংলা ক্লায়েন্ট' }, items: [{ quantity: 2, unitPrice: 50000 }], currency: 'BDT' },
  ];
  const pays = [{ id: 'P1', invoiceId: 'i1', amount: 4000, date: '2026-11-07', transactionId: 'TRX-9', receiptId: 'r1' }];
  const idx = buildIndex(docs, pays);
  const f = (o) => filterRows(idx.rows, { q: '', type: '', status: '', client: '', from: '', to: '', min: '', max: '', currency: '', sort: 'dateDesc', ...o }).map((r) => r.id);
  assert.deepEqual(f({}), ['q2', 'r1', 'i1', 'q1']);
  assert.deepEqual(f({ status: 'partiallyPaid' }), ['i1']);
  assert.deepEqual(f({ q: 'trx-9' }), ['i1'], 'transaction ID finds the invoice');
  assert.deepEqual(f({ client: 'C2' }), ['q2']);
  assert.deepEqual(f({ from: '2026-11-02', to: '2026-11-30' }), ['r1', 'i1']);
  assert.deepEqual(f({ min: '500', sort: 'amountDesc' }), ['q2']);
  assert.deepEqual(f({ sort: 'numberAsc', type: 'quotation' }), ['q1', 'q2']);
  const t = trailFor('r1', idx);
  assert.equal(t.quotation.id, 'q1');
  assert.equal(t.invoices[0].row.id, 'i1');
  assert.equal(t.invoices[0].receipts[0].id, 'r1');
});
