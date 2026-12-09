/**
 * invoice-template.js — the Invoice document.
 * Order: header → billed to & details → project → services table → totals
 * (with amount paid and balance due once issued) → payment history →
 * payment terms → terms → notes → payment instructions → signature.
 */
import { esc } from '../ui/dom.js';
import { t, digits } from '../localization.js';
import { documentTotals, paidAmount } from '../calculations.js';
import { invoiceStatus } from '../status.js';
import { toParagraphs } from './template-engine.js';
import { itemsTable, totalsRows } from './quotation-template.js';
import {
  pageSetup, docTitle, makeHeader, makeFooter, partiesBlock, money, date, totalsBlock,
  paymentMethodsBlock, signatureBlock, fmtOpts,
} from './common.js';

const TAGGED = ['draft', 'paid', 'partiallyPaid', 'overdue', 'cancelled'];

export function buildInvoice(doc, ctx) {
  const lang = doc.language;
  const o = fmtOpts(doc, ctx);
  const cfg = ctx.template;
  const sec = cfg.sections || {};
  const totals = documentTotals(doc);
  const payments = (ctx.payments || []).filter((p) => !p.reversed).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const paid = paidAmount(payments);
  const st = invoiceStatus(doc, payments);
  const title = docTitle('invoice', doc, ctx);
  const statusTag = TAGGED.includes(st) ? t(st, lang) : '';
  const blocks = [];

  blocks.push({
    kind: 'html',
    html: partiesBlock({
      doc, ctx,
      partyLabel: t('billedTo', lang),
      meta: [
        [t('invoiceNo', lang), digits(doc.number || '—', o)],
        [t('issueDate', lang), date(doc.issueDate, doc, ctx)],
        [t('dueDate', lang), date(doc.dueDate, doc, ctx)],
        [t('relatedQuotation', lang), doc.quotationNumber ? digits(doc.quotationNumber, o) : ''],
      ],
    }),
  });
  if (doc.projectTitle) {
    blocks.push({ kind: 'html', html: `<div class="doc-project"><div class="doc-label">${esc(t('project', lang))}</div><div class="doc-project-title wrap">${esc(doc.projectTitle)}</div></div>` });
  }
  const textSection = (key, text, enabled) => {
    if (enabled === false) return;
    const paragraphs = toParagraphs(text);
    if (paragraphs.length) blocks.push({ kind: 'text', title: t(key, lang), paragraphs, contWord: t('continued', lang) });
  };
  textSection('projectOverview', doc.project?.overview, true);

  blocks.push(itemsTable(doc, ctx));
  const rows = [...totalsRows(doc, ctx, totals), [t('grandTotal', lang), totals.total, 'grand']];
  if (doc.status !== 'draft' && doc.status !== 'cancelled' && paid > 0) {
    rows.push([t('amountPaid', lang), -paid, 'muted sep']);
    rows.push([t('balanceDue', lang), totals.total - paid, 'due']);
  }
  blocks.push({ kind: 'html', html: totalsBlock(rows, doc, ctx) });

  if (sec.paymentHistory !== false && payments.length) {
    blocks.push({
      kind: 'table',
      title: t('paymentHistory', lang),
      tableClass: `doc-table doc-pay-history style-${cfg.tableStyle || 'lined'}`,
      head: `<tr><th>${esc(t('date', lang))}</th><th>${esc(t('paymentMethod', lang))}</th><th>${esc(t('transactionId', lang))}</th><th class="c-total">${esc(t('amount', lang))}</th></tr>`,
      rows: payments.map((p) => `<tr><td class="nowrap">${esc(date(p.date, doc, ctx))}</td><td>${esc(p.methodLabel || '')}</td><td class="wrap">${esc(p.transactionId || '—')}</td><td class="c-total num">${esc(money(p.amount, doc, ctx))}</td></tr>`),
      contLabel: `${t('continued', lang)} →`,
      contWord: t('continued', lang),
    });
  }

  const tm = doc.terms || {};
  textSection('paymentTerms', tm.paymentTerms, sec.paymentTerms);
  textSection('terms', tm.terms, sec.terms);
  textSection('notes', tm.notes, sec.notes);
  if (doc.status === 'cancelled' && doc.cancelReason) textSection('cancelled', doc.cancelReason, true);

  if (sec.paymentInstructions !== false && st !== 'paid' && st !== 'cancelled') {
    const pm = paymentMethodsBlock(ctx.paymentMethods, doc);
    if (pm) blocks.push({ kind: 'html', html: pm });
  }
  const sig = signatureBlock(doc, ctx);
  if (sig) blocks.push({ kind: 'html', html: sig, keepWithPrev: true });

  return {
    ...pageSetup(doc, ctx),
    header: makeHeader({ doc, ctx, title, number: doc.number || (lang === 'bn' ? 'খসড়া' : 'DRAFT'), statusTag }),
    footer: makeFooter({ doc, ctx }),
    blocks,
  };
}
