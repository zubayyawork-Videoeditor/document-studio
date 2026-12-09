/**
 * invoices.js — the invoice list and the route into the invoice editor.
 * Routes: #/invoices, #/invoices/new(?client=CL-001), #/invoices/:id
 */
import { html, mount, on, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { badge, emptyState, searchBox } from '../ui/fields.js';
import { toast } from '../ui/feedback.js';
import { getAll } from '../database.js';
import { listDocuments, duplicateDocument } from '../documents-data.js';
import { formatMoney, formatDate } from '../localization.js';
import { invoiceSummary, INVOICE_STATUSES, STATUS_LABEL, STATUS_TONE } from '../status.js';
import { renderInvoiceEditor } from './document-editor.js';
import { navigate } from '../router.js';

async function renderList(view) {
  let q = '';
  let status = '';
  mount(view, html`
    <div class="page-head">
      <div><h1>Invoices</h1><p>Issue invoices, record payments and follow every balance.</p></div>
      <div class="page-actions">
        <a class="btn" href="#/quotations">${icon('quotation')} From a quotation</a>
        <a class="btn btn-primary" href="#/invoices/new">${icon('plus')} New invoice</a></div>
    </div>
    <div class="stats inv-stats" id="inv-stats"></div>
    <div class="status-chips" id="inv-chips" role="tablist" aria-label="Filter by status"></div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 280px;max-width:440px">${searchBox({ placeholder: 'Search by number, client or project' })}</div>
      </div>
      <div id="inv-list"></div>
    </section>`);

  const [docs, payments] = await Promise.all([listDocuments('invoice'), getAll('payments')]);
  const byInv = new Map();
  payments.forEach((p) => { if (!byInv.has(p.invoiceId)) byInv.set(p.invoiceId, []); byInv.get(p.invoiceId).push(p); });
  const all = docs.filter((d) => !d.archived).sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const rowsData = all.map((d) => ({ d, s: invoiceSummary(d, byInv.get(d.id) || []) }));

  const open = rowsData.filter((r) => !['draft', 'cancelled'].includes(r.s.status));
  const outBy = {};
  open.forEach((r) => { if (r.s.outstanding > 0) outBy[r.d.currency] = (outBy[r.d.currency] || 0) + r.s.outstanding; });
  const overdue = open.filter((r) => r.s.status === 'overdue').length;
  mount(view.querySelector('#inv-stats'), html`
    <div class="card stat"><div class="stat-label">Outstanding balance</div><div class="stat-value num">${Object.keys(outBy).length ? Object.entries(outBy).map(([c, v]) => formatMoney(v, { currency: c })).join(' · ') : formatMoney(0, { currency: 'BDT' })}</div></div>
    <div class="card stat"><div class="stat-label">Waiting for payment</div><div class="stat-value">${open.filter((r) => ['unpaid', 'sent', 'partiallyPaid', 'overdue'].includes(r.s.status)).length}</div></div>
    <div class="card stat"><div class="stat-label">Overdue</div><div class="stat-value" style="color:${overdue ? 'var(--c-error)' : 'inherit'}">${overdue}</div></div>
    <div class="card stat"><div class="stat-label">Paid</div><div class="stat-value">${open.filter((r) => r.s.status === 'paid').length}</div></div>`);

  const drawChips = () => {
    const counts = Object.fromEntries(INVOICE_STATUSES.map((s) => [s, rowsData.filter((r) => r.s.status === s).length]));
    view.querySelector('#inv-chips').innerHTML = [['', `All (${rowsData.length})`], ...INVOICE_STATUSES.filter((s) => counts[s]).map((s) => [s, `${STATUS_LABEL[s]} (${counts[s]})`])]
      .map(([v, l]) => `<button type="button" role="tab" class="chip ${v === status ? 'active' : ''}" aria-selected="${v === status}" data-status="${v}">${l}</button>`).join('');
  };

  const listEl = view.querySelector('#inv-list');
  const draw = () => {
    drawChips();
    if (!all.length) {
      mount(listEl, emptyState({ iconName: 'invoice', title: 'No invoices yet', text: 'Create an invoice, or convert an approved quotation into one.', action: html`<a class="btn btn-primary" href="#/invoices/new">${icon('plus')} New invoice</a>` }));
      return;
    }
    const s = q.trim().toLowerCase();
    const rows = rowsData.filter((r) => (!status || r.s.status === status)
      && (!s || [r.d.number, r.d.client?.name, r.d.projectTitle, r.d.quotationNumber].join(' ').toLowerCase().includes(s)));
    mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
      <thead><tr><th>Number</th><th>Client &amp; project</th><th class="hide-sm">Issued</th><th class="hide-sm">Due</th><th class="right">Total</th><th class="right">Balance</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.map(({ d, s: sum }) => html`<tr>
        <td class="nowrap"><a href="#/invoices/${d.id}"><strong>${d.number || 'Draft'}</strong></a><div class="small muted">${d.quotationNumber ? `from ${d.quotationNumber}` : (d.language === 'bn' ? 'বাংলা' : 'English')}</div></td>
        <td><div class="wrap">${d.client?.name || html`<span class="muted">No client yet</span>`}</div><div class="small muted wrap">${d.projectTitle || ''}</div></td>
        <td class="hide-sm nowrap">${formatDate(d.issueDate)}</td>
        <td class="hide-sm nowrap">${formatDate(d.dueDate)}</td>
        <td class="right nowrap num">${formatMoney(sum.total, { currency: d.currency })}</td>
        <td class="right nowrap num">${['draft', 'cancelled'].includes(sum.status) ? '—' : formatMoney(sum.outstanding, { currency: d.currency })}</td>
        <td>${badge(STATUS_LABEL[sum.status], STATUS_TONE[sum.status])}</td>
        <td class="right nowrap">
          <a class="btn btn-sm btn-ghost" href="#/invoices/${d.id}">${d.status === 'draft' ? 'Edit' : 'Open'}</a>
          <button type="button" class="btn btn-sm btn-ghost hide-sm" data-dup="${d.id}" title="Duplicate as a new draft">Duplicate</button>
        </td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body muted">No invoices match.</div>`);
  };
  draw();

  on(view, 'input', 'input[name=q]', debounce((e) => { q = e.target.value; draw(); }, 150));
  on(view, 'click', '[data-status]', (e, el) => { status = el.dataset.status; draw(); });
  on(view, 'click', '[data-dup]', async (e, el) => {
    const copy = await duplicateDocument(all.find((x) => x.id === el.dataset.dup));
    toast(`Copy created as ${copy.number}.`);
    navigate(`/invoices/${copy.id}`);
  });
}

export async function render(view, params) {
  if (params.id) return renderInvoiceEditor(view, params);
  return renderList(view);
}
