/**
 * quotation-template.js — the Quotation document.
 * Order: header → client & details → project → scope sections →
 * services table → totals → terms → payment instructions → signature.
 */
import { esc } from '../ui/dom.js';
import { t, digits, formatNumber, unitLabel } from '../localization.js';
import { documentTotals, lineTotals } from '../calculations.js';
import { toParagraphs } from './template-engine.js';
import {
  pageSetup, docTitle, makeHeader, makeFooter, partiesBlock, money, date, totalsBlock,
  paymentMethodsBlock, signatureBlock, fmtOpts,
} from './common.js';

const STATUS_TAG = { draft: 'draft', rejected: 'rejected', expired: 'expired' };

export function itemsTable(doc, ctx, { contLabel } = {}) {
  const lang = doc.language;
  const o = fmtOpts(doc, ctx);
  const items = (doc.items || []).filter((i) => i.name || i.description || i.unitPrice);
  const hasDisc = items.some((i) => i.discount && Number(i.discount.value) > 0);
  const cols = ctx.template.columns || {};
  const showSl = cols.sl !== false, showUnit = cols.unit !== false;
  const head = `<tr>
    ${showSl ? `<th class="c-sl">${esc(t('sl', lang))}</th>` : ''}
    <th>${esc(t('service', lang))} / ${esc(t('description', lang))}</th>
    <th class="c-qty">${esc(t('quantity', lang))}</th>
    ${showUnit ? `<th class="c-unit">${esc(t('unit', lang))}</th>` : ''}
    <th class="c-price">${esc(t('unitPrice', lang))}</th>
    ${hasDisc ? `<th class="c-disc">${esc(t('discount', lang))}</th>` : ''}
    <th class="c-total">${esc(t('lineTotal', lang))}</th></tr>`;
  const rows = items.map((it, i) => {
    const lt = lineTotals(it);
    const disc = it.discount && Number(it.discount.value) > 0
      ? (it.discount.type === 'percent' ? `${digits(it.discount.value, o)}%` : money(lt.discount, doc, ctx)) : '';
    return `<tr>
      ${showSl ? `<td class="c-sl">${esc(digits(i + 1, o))}</td>` : ''}
      <td><div class="doc-item-name">${esc(it.name || '—')}</div>${it.description ? `<div class="doc-item-desc">${esc(it.description)}</div>` : ''}</td>
      <td class="c-qty num">${esc(formatNumber(it.quantity, o))}</td>
      ${showUnit ? `<td class="c-unit wrap">${esc(unitLabel(it.unit, lang))}</td>` : ''}
      <td class="c-price num">${esc(money(it.unitPrice, doc, ctx))}</td>
      ${hasDisc ? `<td class="c-disc num">${esc(disc)}</td>` : ''}
      <td class="c-total num">${esc(money(lt.total, doc, ctx))}</td></tr>`;
  });
  return {
    kind: 'table',
    tableClass: `doc-table style-${ctx.template.tableStyle || 'lined'}`,
    head, rows,
    contLabel: contLabel || `${t('continued', lang)} →`,
  };
}

export function totalsRows(doc, ctx, totals) {
  const lang = doc.language;
  const o = fmtOpts(doc, ctx);
  const d = doc.discount;
  const discLabel = d && d.type === 'percent' && Number(d.value) > 0 ? `${t('discount', lang)} (${digits(d.value, o)}%)` : t('discount', lang);
  return [
    [t('subtotal', lang), totals.subtotal, ''],
    totals.lineDiscounts ? [`${t('discount', lang)} (${lang === 'bn' ? 'আইটেম' : 'items'})`, -totals.lineDiscounts, 'muted'] : null,
    totals.docDiscount ? [discLabel, -totals.docDiscount, 'muted'] : null,
    totals.taxRate ? [`${doc.tax.label || t('tax', lang)} (${digits(totals.taxRate, o)}%)`, totals.tax, ''] : null,
  ];
}

export function buildQuotation(doc, ctx) {
  const lang = doc.language;
  const cfg = ctx.template;
  const sec = cfg.sections || {};
  const totals = documentTotals(doc);
  const title = docTitle('quotation', doc, ctx);
  const statusTag = STATUS_TAG[doc.status] ? t(STATUS_TAG[doc.status], lang) : '';
  const blocks = [];

  blocks.push({
    kind: 'html',
    html: partiesBlock({
      doc, ctx,
      partyLabel: t('preparedFor', lang),
      meta: [
        [t('quotationNo', lang), digits(doc.number || '—', fmtOpts(doc, ctx))],
        [t('issueDate', lang), date(doc.issueDate, doc, ctx)],
        [t('validUntil', lang), date(doc.validUntil, doc, ctx)],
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
  const p = doc.project || {};
  textSection('projectOverview', p.overview, sec.projectOverview);
  textSection('projectScope', p.scope, sec.projectScope);
  textSection('deliverables', p.deliverables, sec.deliverables);

  blocks.push(itemsTable(doc, ctx));
  blocks.push({
    kind: 'html',
    html: totalsBlock([...totalsRows(doc, ctx, totals), [t('grandTotal', lang), totals.total, 'grand']], doc, ctx),
  });

  textSection('timeline', p.timeline, sec.timeline);
  textSection('milestones', p.milestones, sec.milestones);
  const tm = doc.terms || {};
  textSection('paymentTerms', tm.paymentTerms, sec.paymentTerms);
  textSection('advancePayment', tm.advancePayment, sec.paymentTerms);
  textSection('deliveryTimeline', tm.deliveryTimeline, sec.timeline);
  textSection('revisionPolicy', tm.revisionPolicy, sec.revisionPolicy);
  textSection('terms', tm.terms, sec.terms);
  textSection('notes', tm.notes, sec.notes);

  if (sec.paymentInstructions !== false) {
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
