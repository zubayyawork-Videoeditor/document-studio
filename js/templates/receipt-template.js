/**
 * receipt-template.js — the Payment Receipt document. Everything it shows
 * comes from the frozen receipt record, so it never changes after issue.
 */
import { esc } from '../ui/dom.js';
import { t, digits } from '../localization.js';
import { toParagraphs } from './template-engine.js';
import {
  pageSetup, docTitle, makeHeader, makeFooter, partiesBlock, money, date, totalsBlock, signatureBlock, fmtOpts,
} from './common.js';

export function buildReceipt(doc, ctx) {
  const lang = doc.language;
  const o = fmtOpts(doc, ctx);
  const sec = ctx.template.sections || {};
  const f = doc.figures || ctx.figures || {};
  const isVoid = doc.status === 'void';
  const full = f.remaining <= 0;
  const title = docTitle('receipt', doc, ctx);
  const p = doc.payment || {};
  const blocks = [];

  blocks.push({
    kind: 'html',
    html: partiesBlock({
      doc, ctx,
      partyLabel: t('receivedFrom', lang),
      meta: [
        [t('receiptNo', lang), digits(doc.number, o)],
        [t('receiptDate', lang), date(doc.issueDate, doc, ctx)],
        [t('relatedInvoice', lang), digits(doc.invoiceNumber || '', o)],
        [t('relatedQuotation', lang), doc.quotationNumber ? digits(doc.quotationNumber, o) : ''],
      ],
    }),
  });

  blocks.push({
    kind: 'html',
    html: `<div class="doc-amount-box ${isVoid ? 'void' : ''}">
      <div><div class="doc-label">${esc(t('amountReceived', lang))}</div>
        <div class="doc-amount">${esc(money(doc.amount, doc, ctx))}</div></div>
      <div class="doc-amount-status">${esc(isVoid ? t('void', lang) : t(full ? 'fullPaymentReceived' : 'partialPaymentReceived', lang))}</div>
    </div>`,
  });

  if (doc.projectTitle) {
    blocks.push({ kind: 'html', html: `<div class="doc-project"><div class="doc-label">${esc(t('project', lang))}</div><div class="doc-project-title wrap">${esc(doc.projectTitle)}</div></div>` });
  }

  const detail = [
    [t('paymentDate', lang), date(p.date, doc, ctx)],
    [t('paymentMethod', lang), p.method],
    [t('transactionId', lang), p.transactionId],
    [t('reference', lang), p.reference],
  ].filter(([, v]) => v);
  const detailHtml = `<div class="doc-section"><div class="doc-section-title">${esc(t('paymentDetails', lang))}</div>
    <table class="doc-meta doc-kv"><tbody>${detail.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="wrap">${esc(v)}</td></tr>`).join('')}</tbody></table></div>`;

  const summary = sec.paymentBreakdown === false ? '' : `<div class="doc-section"><div class="doc-section-title">${esc(t('paymentSummary', lang))}</div>${totalsBlock([
    [t('invoiceTotal', lang), f.invoiceTotal, ''],
    [t('previouslyPaid', lang), f.previous, 'muted'],
    [t('currentPayment', lang), f.current, ''],
    [t('cumulativePaid', lang), f.cumulative, 'sep'],
    [t('remainingBalance', lang), f.remaining, 'grand'],
  ], doc, ctx).replace('doc-totals-wrap', 'doc-totals-wrap left')}</div>`;
  blocks.push({ kind: 'html', html: `<div class="doc-receipt-grid">${detailHtml}${summary}</div>` });

  blocks.push({ kind: 'html', html: `<p class="doc-confirm">${esc(isVoid ? t('voidNote', lang) : t('confirmationNote', lang))}${isVoid && doc.voidReason ? ` (${esc(doc.voidReason)})` : ''}</p>` });

  if (sec.notes !== false) {
    const paragraphs = toParagraphs(doc.notes);
    if (paragraphs.length) blocks.push({ kind: 'text', title: t('notes', lang), paragraphs, contWord: t('continued', lang) });
  }
  const sig = signatureBlock(doc, ctx);
  if (sig) blocks.push({ kind: 'html', html: sig, keepWithPrev: true });

  return {
    ...pageSetup(doc, ctx),
    header: makeHeader({ doc, ctx, title, number: doc.number, statusTag: isVoid ? t('void', lang) : '' }),
    footer: makeFooter({ doc, ctx }),
    blocks,
  };
}
