/**
 * Template registry: document type → template builder.
 * Invoice and receipt templates are added in their phases.
 */
import { buildQuotation } from './quotation-template.js';
import { buildInvoice } from './invoice-template.js';
import { buildReceipt } from './receipt-template.js';
import { paginate } from './template-engine.js';

const BUILDERS = { quotation: buildQuotation, invoice: buildInvoice, receipt: buildReceipt };

export function buildTemplate(doc, ctx) {
  const b = BUILDERS[doc.type];
  if (!b) throw new Error(`No template for ${doc.type} yet.`);
  return b(doc, ctx);
}

/** Renders a document's pages into `host` (attached, may be off-screen). */
export async function renderPages(doc, ctx, host) {
  return paginate(buildTemplate(doc, ctx), host);
}
