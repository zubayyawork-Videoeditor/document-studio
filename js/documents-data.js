/**
 * documents-data.js — quotations, invoices and receipts: creation, saving,
 * numbering, status changes, snapshots, duplication and conversion.
 */
import { getAll, get, put, transaction, req, logAudit, notifyChange, getAllByIndex } from './database.js';
import { takeNextNumber } from './numbering.js';
import { documentTotals } from './calculations.js';
import { todayISO, addDaysISO, getLastLanguage } from './localization.js';
import { getProfile, getPreferences, getTemplates, getPaymentMethods, completeTemplate } from './settings-data.js';
import { TEMPLATE_VERSION } from './defaults.js';

export const newId = () => 'doc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const newItemId = () => 'it_' + Math.random().toString(36).slice(2, 9);

export function emptyItem() {
  return { id: newItemId(), serviceId: null, name: '', description: '', quantity: 1, unit: '', unitPrice: 0, discount: null };
}

const EMPTY_TERMS = { paymentTerms: '', advancePayment: '', deliveryTimeline: '', revisionPolicy: '', terms: '', notes: '' };

/** Terms of the most recent quotation written in `lang` (empty if none). */
export async function lastTerms(lang, exceptId = null) {
  const all = (await getAll('documents')).filter((d) => d.type === 'quotation' && d.id !== exceptId && d.language === lang)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return { ...EMPTY_TERMS, ...(all[0]?.terms || {}) };
}

/** A new quotation filled with defaults; the terms are copied from the most recent quotation in the same language. */
export async function newQuotation({ clientId = null } = {}) {
  const prefs = await getPreferences();
  const lang = getLastLanguage(prefs.defaultLanguage);
  const today = todayISO();
  const terms = await lastTerms(lang);
  const methods = (await getPaymentMethods()).filter((m) => m.enabled);
  return {
    id: newId(),
    type: 'quotation',
    number: null,
    status: 'draft',
    language: lang,
    bnNumerals: prefs.bnNumerals,
    currency: prefs.defaultCurrency,
    issueDate: today,
    validUntil: addDaysISO(today, prefs.quotationValidityDays),
    projectTitle: '',
    clientId,
    client: null,
    project: { overview: '', scope: '', deliverables: '', timeline: '', milestones: '' },
    items: [emptyItem()],
    discount: { type: 'percent', value: 0 },
    tax: { enabled: false, rate: 15, label: '' },
    terms,
    paymentMethodIds: methods.length ? [methods[0].id] : [],
    history: [],
    snapshot: null,
    archived: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export const getDocument = (id) => get('documents', id);

export async function listDocuments(type = null) {
  const all = await getAll('documents');
  return all.filter((d) => !type || d.type === type);
}

/**
 * Saves a document. The first save reserves its number (never reused).
 * Retries with a new number if another document already holds it.
 */
export async function saveDocument(doc, { audit = null } = {}) {
  doc.updatedAt = new Date().toISOString();
  for (let attempt = 0; attempt < 5; attempt++) {
    if (!doc.number) doc.number = await takeNextNumber(doc.type);
    try {
      await put('documents', doc);
      if (audit) await logAudit(audit.action, { label: audit.label, ref: doc.id });
      notifyChange('documents', doc.id);
      return doc;
    } catch (e) {
      if (e && e.name === 'ConstraintError' && attempt < 4) { doc.number = null; continue; }
      throw e;
    }
  }
  return doc;
}

/** Live settings a draft is rendered with. */
export async function liveContext(doc) {
  const [profile, templates, methods, prefs] = await Promise.all([getProfile(), getTemplates(), getPaymentMethods(), getPreferences()]);
  return {
    profile,
    template: templates[doc.type],
    paymentMethods: methods.filter((m) => (doc.paymentMethodIds || []).includes(m.id)),
    prefs: { dateFormat: prefs.dateFormat, bnTitles: prefs.bnTitles },
  };
}

/** Context for rendering: the frozen snapshot if issued, otherwise live settings. */
export async function renderContext(doc) {
  const ctx = doc.snapshot ? { ...doc.snapshot } : await liveContext(doc);
  // A frozen template from an older version gets the new options at their neutral defaults.
  if (doc.snapshot) ctx.template = completeTemplate(doc.type, ctx.template);
  // Invoices always show the payments recorded so far (receipts are frozen instead).
  if (doc.type === 'invoice') ctx.payments = (await getAllByIndex('payments', 'invoiceId', doc.id)).filter((p) => !p.reversed);
  return ctx;
}

/** Freezes everything the document depends on. */
export async function buildSnapshot(doc) {
  const ctx = await liveContext(doc);
  return {
    ...ctx,
    templateVersion: TEMPLATE_VERSION,
    client: doc.client ? { ...doc.client } : null,
    language: doc.language,
    currency: doc.currency,
    totals: documentTotals(doc),
    frozenAt: new Date().toISOString(),
  };
}

function addHistory(doc, action, note = '') {
  doc.history = [...(doc.history || []), { at: new Date().toISOString(), action, from: doc.status, note }];
}

/* ---------- Quotation status changes ---------- */

export async function markQuotationSent(doc) {
  addHistory(doc, 'sent');
  doc.status = 'sent';
  doc.sentAt = new Date().toISOString();
  doc.snapshot = await buildSnapshot(doc);
  return saveDocument(doc, { audit: { action: 'quotation.sent', label: `Quotation ${doc.number || ''} marked as sent`.replace('  ', ' ') } });
}

export async function setQuotationDecision(doc, decision) {
  if (!['approved', 'rejected'].includes(decision)) throw new Error('Unknown decision');
  addHistory(doc, decision);
  if (!doc.snapshot) doc.snapshot = await buildSnapshot(doc);
  doc.status = decision;
  doc[decision + 'At'] = new Date().toISOString();
  return saveDocument(doc, { audit: { action: 'quotation.' + decision, label: `Quotation ${doc.number} ${decision}` } });
}

/** Returns a sent/approved/rejected quotation to draft for editing. Number is kept. */
export async function reopenQuotation(doc, reason = '') {
  addHistory(doc, 'reopened', reason);
  doc.status = 'draft';
  doc.snapshot = null;
  return saveDocument(doc, { audit: { action: 'quotation.reopen', label: `Quotation ${doc.number} reopened for editing` } });
}

/** A fresh draft copy with today's dates and a new number on first save. */
export async function duplicateDocument(doc) {
  const prefs = await getPreferences();
  const today = todayISO();
  const copy = JSON.parse(JSON.stringify(doc));
  Object.assign(copy, {
    id: newId(), number: null, status: 'draft', snapshot: null, history: [], archived: false,
    issueDate: today, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    sentAt: undefined, approvedAt: undefined, rejectedAt: undefined, convertedInvoiceId: undefined, convertedInvoiceNumber: undefined,
    issuedAt: undefined, cancelledAt: undefined, cancelReason: undefined, revision: 0, duplicatedFrom: doc.number,
  });
  if (copy.type === 'quotation') copy.validUntil = addDaysISO(today, prefs.quotationValidityDays);
  if (copy.type === 'invoice') { copy.dueDate = addDaysISO(today, prefs.invoiceDueDays); copy.quotationId = null; copy.quotationNumber = null; }
  copy.items = copy.items.map((i) => ({ ...i, id: newItemId() }));
  return saveDocument(copy, { audit: { action: 'document.duplicate', label: `${doc.number} duplicated` } });
}

/**
 * Converts an approved quotation into a draft invoice. Services, quantities,
 * prices, discounts and tax are copied exactly; the quotation is marked
 * Converted and linked to the invoice.
 */
export async function convertToInvoice(q) {
  if (q.type !== 'quotation') throw new Error('Only quotations can be converted.');
  if (q.status !== 'approved') throw new Error('Approve the quotation before converting it.');
  const prefs = await getPreferences();
  const today = todayISO();
  const methods = (await getPaymentMethods()).filter((m) => m.enabled);
  const inv = {
    id: newId(),
    type: 'invoice',
    number: await takeNextNumber('invoice'),
    status: 'draft',
    language: q.language,
    bnNumerals: q.bnNumerals,
    currency: q.currency,
    issueDate: today,
    dueDate: addDaysISO(today, prefs.invoiceDueDays),
    quotationId: q.id,
    quotationNumber: q.number,
    projectTitle: q.projectTitle,
    clientId: q.clientId,
    client: q.client ? { ...q.client } : null,
    items: JSON.parse(JSON.stringify(q.items)).map((i) => ({ ...i, id: newItemId() })),
    discount: q.discount ? { ...q.discount } : null,
    tax: q.tax ? { ...q.tax } : { enabled: false, rate: 0 },
    terms: { paymentTerms: q.terms?.paymentTerms || '', terms: q.terms?.terms || '', notes: q.terms?.notes || '' },
    paymentMethodIds: q.paymentMethodIds?.length ? [...q.paymentMethodIds] : methods.map((m) => m.id),
    history: [{ at: new Date().toISOString(), action: 'created-from-quotation', note: q.number }],
    snapshot: null,
    archived: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  addHistory(q, 'converted', inv.number);
  q.status = 'converted';
  q.convertedInvoiceId = inv.id;
  q.convertedInvoiceNumber = inv.number;
  q.convertedAt = new Date().toISOString();
  q.updatedAt = new Date().toISOString();
  await transaction(['documents'], 'readwrite', async (tx) => {
    const store = tx.objectStore('documents');
    await req(store.add(inv));
    await req(store.put(q));
  });
  await logAudit('quotation.convert', { label: `Invoice ${inv.number} created from quotation ${q.number}`, ref: inv.id });
  notifyChange('documents', inv.id);
  return inv;
}

export async function setArchived(doc, archived) {
  doc.archived = archived;
  return saveDocument(doc, { audit: { action: 'document.archive', label: `${doc.number} ${archived ? 'archived' : 'restored'}` } });
}

/** Deletes a draft that was never issued. Its number stays used. */
export async function deleteDraft(doc) {
  if (doc.status !== 'draft') throw new Error('Only drafts can be deleted.');
  if (doc.issuedAt) throw new Error('This invoice was issued before, so it is kept. Cancel it instead.');
  if (doc.type === 'invoice' && (await getAllByIndex('payments', 'invoiceId', doc.id)).length) throw new Error('This invoice has payments, so it cannot be deleted.');
  await transaction(['documents'], 'readwrite', (tx) => req(tx.objectStore('documents').delete(doc.id)));
  await logAudit('document.delete', { label: `Draft ${doc.number || ''} deleted (number not reused)` });
  notifyChange('documents', doc.id);
}

/* ---------- Invoices ---------- */

const EMPTY_INV_TERMS = { paymentTerms: '', terms: '', notes: '' };

async function lastInvoiceTerms(lang) {
  const all = (await getAll('documents')).filter((d) => d.type === 'invoice' && d.language === lang)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const t = all[0]?.terms || {};
  return { paymentTerms: t.paymentTerms || '', terms: t.terms || '', notes: t.notes || '' };
}
export { lastInvoiceTerms };

export async function newInvoice({ clientId = null } = {}) {
  const prefs = await getPreferences();
  const lang = getLastLanguage(prefs.defaultLanguage);
  const today = todayISO();
  const methods = (await getPaymentMethods()).filter((m) => m.enabled);
  return {
    id: newId(), type: 'invoice', number: null, status: 'draft', revision: 0,
    language: lang, bnNumerals: prefs.bnNumerals, currency: prefs.defaultCurrency,
    issueDate: today, dueDate: addDaysISO(today, prefs.invoiceDueDays),
    quotationId: null, quotationNumber: null, projectTitle: '', clientId, client: null,
    project: { overview: '' },
    items: [emptyItem()],
    discount: { type: 'percent', value: 0 },
    tax: { enabled: false, rate: 15, label: '' },
    terms: { ...EMPTY_INV_TERMS, ...(await lastInvoiceTerms(lang)) },
    paymentMethodIds: methods.map((m) => m.id),
    history: [], snapshot: null, archived: false,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
}

/** Problems that stop an invoice from being issued (empty list = ready). */
export async function invoiceIssueProblems(doc) {
  const problems = [];
  if (!doc.client?.name) problems.push('Choose a client.');
  const items = (doc.items || []).filter((i) => i.name?.trim());
  if (!items.length) problems.push('Add at least one service with a name.');
  if (items.some((i) => !i.unitPrice)) problems.push('Every service needs a unit price.');
  const total = documentTotals(doc).total;
  if (total <= 0) problems.push('The total must be more than zero.');
  if (doc.dueDate && doc.issueDate && doc.dueDate < doc.issueDate) problems.push('The due date is before the issue date.');
  const paid = (await getAllByIndex('payments', 'invoiceId', doc.id)).filter((p) => !p.reversed).reduce((a, p) => a + p.amount, 0);
  if (paid > total) problems.push('Payments already recorded are more than the new total. Reverse a payment first, or keep the total at least equal to what was paid.');
  return problems;
}

/** Locks the invoice and freezes its details. Status becomes Unpaid (or Sent if it was sent before a revision). */
export async function issueInvoice(doc) {
  const problems = await invoiceIssueProblems(doc);
  if (problems.length) throw new Error(problems.join(' '));
  const again = !!doc.issuedAt;
  addHistory(doc, again ? 'reissued' : 'issued');
  doc.status = doc.sentAt ? 'sent' : 'unpaid';
  doc.issuedAt = doc.issuedAt || new Date().toISOString();
  doc.snapshot = await buildSnapshot(doc);
  return saveDocument(doc, { audit: { action: 'invoice.issue', label: `Invoice ${doc.number} ${again ? 're-issued (revision ' + (doc.revision || 1) + ')' : 'issued'}` } });
}

export async function markInvoiceSent(doc) {
  if (doc.status === 'draft' || doc.status === 'cancelled') throw new Error('Issue the invoice first.');
  addHistory(doc, 'sent');
  doc.status = 'sent';
  doc.sentAt = new Date().toISOString();
  return saveDocument(doc, { audit: { action: 'invoice.sent', label: `Invoice ${doc.number} marked as sent` } });
}

/** Opens an issued invoice for changes. The reason is kept in its history; number and payments stay. */
export async function reviseInvoice(doc, reason) {
  if (!reason || !reason.trim()) throw new Error('Give a reason for the revision.');
  if (doc.status === 'draft' || doc.status === 'cancelled') throw new Error('Only issued invoices can be revised.');
  addHistory(doc, 'revised', reason.trim());
  doc.revision = (doc.revision || 0) + 1;
  doc.status = 'draft';
  doc.snapshot = null;
  return saveDocument(doc, { audit: { action: 'invoice.revise', label: `Invoice ${doc.number} opened for revision: ${reason.trim()}` } });
}

export async function cancelInvoice(doc, reason) {
  if (!reason || !reason.trim()) throw new Error('Give a reason for cancelling.');
  const active = (await getAllByIndex('payments', 'invoiceId', doc.id)).filter((p) => !p.reversed);
  if (active.length) throw new Error('This invoice has payments. Reverse them first, then cancel the invoice.');
  addHistory(doc, 'cancelled', reason.trim());
  if (!doc.snapshot && doc.number) doc.snapshot = await buildSnapshot(doc);
  doc.status = 'cancelled';
  doc.cancelledAt = new Date().toISOString();
  doc.cancelReason = reason.trim();
  return saveDocument(doc, { audit: { action: 'invoice.cancel', label: `Invoice ${doc.number} cancelled: ${reason.trim()}` } });
}
