/**
 * quotations.js — the quotation list and the route into the editor.
 * Routes: #/quotations, #/quotations/new(?client=CL-001), #/quotations/:id
 */
import { html, mount, on, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { badge, emptyState, searchBox } from '../ui/fields.js';
import { toast } from '../ui/feedback.js';
import { listDocuments, duplicateDocument } from '../documents-data.js';
import { documentTotals } from '../calculations.js';
import { formatMoney, formatDate } from '../localization.js';
import { quotationStatus, QUOTATION_STATUSES, STATUS_LABEL, STATUS_TONE } from '../status.js';
import { renderEditor } from './quotation-editor.js';
import { navigate } from '../router.js';

async function renderList(view) {
  let q = '';
  let status = '';
  mount(view, html`
    <div class="page-head">
      <div><h1>Quotations</h1><p>Create, send and track quotations in English or বাংলা.</p></div>
      <div class="page-actions"><a class="btn btn-primary" href="#/quotations/new">${icon('plus')} New quotation</a></div>
    </div>
    <div class="status-chips" id="q-chips" role="tablist" aria-label="Filter by status"></div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 280px;max-width:440px">${searchBox({ placeholder: 'Search by number, client or project' })}</div>
      </div>
      <div id="q-list"></div>
    </section>`);

  const all = (await listDocuments('quotation')).filter((d) => !d.archived)
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const rowsData = all.map((d) => ({ d, st: quotationStatus(d), total: documentTotals(d).total }));

  const drawChips = () => {
    const counts = Object.fromEntries(QUOTATION_STATUSES.map((s) => [s, rowsData.filter((r) => r.st === s).length]));
    view.querySelector('#q-chips').innerHTML = [['', `All (${rowsData.length})`], ...QUOTATION_STATUSES.filter((s) => counts[s]).map((s) => [s, `${STATUS_LABEL[s]} (${counts[s]})`])]
      .map(([v, l]) => `<button type="button" role="tab" class="chip ${v === status ? 'active' : ''}" aria-selected="${v === status}" data-status="${v}">${l}</button>`).join('');
  };

  const listEl = view.querySelector('#q-list');
  const draw = () => {
    drawChips();
    if (!all.length) {
      mount(listEl, emptyState({ iconName: 'quotation', title: 'No quotations yet', text: 'Create your first quotation. It saves automatically while you type.', action: html`<a class="btn btn-primary" href="#/quotations/new">${icon('plus')} New quotation</a>` }));
      return;
    }
    const s = q.trim().toLowerCase();
    const rows = rowsData.filter((r) => (!status || r.st === status)
      && (!s || [r.d.number, r.d.client?.name, r.d.projectTitle, r.d.clientId].join(' ').toLowerCase().includes(s)));
    mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
      <thead><tr><th>Number</th><th>Client &amp; project</th><th class="hide-sm">Issued</th><th class="hide-sm">Valid until</th><th class="right">Total</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.map(({ d, st, total }) => html`<tr>
        <td class="nowrap"><a href="#/quotations/${d.id}"><strong>${d.number || 'Draft'}</strong></a><div class="small muted">${d.language === 'bn' ? 'বাংলা' : 'English'}</div></td>
        <td><div class="wrap">${d.client?.name || html`<span class="muted">No client yet</span>`}</div><div class="small muted wrap">${d.projectTitle || ''}</div></td>
        <td class="hide-sm nowrap">${formatDate(d.issueDate)}</td>
        <td class="hide-sm nowrap">${formatDate(d.validUntil)}</td>
        <td class="right nowrap num">${formatMoney(total, { currency: d.currency })}</td>
        <td>${badge(STATUS_LABEL[st], STATUS_TONE[st])}</td>
        <td class="right nowrap">
          <a class="btn btn-sm btn-ghost" href="#/quotations/${d.id}">${d.status === 'draft' ? 'Edit' : 'Open'}</a>
          <button type="button" class="btn btn-sm btn-ghost hide-sm" data-dup="${d.id}" title="Duplicate as a new draft">Duplicate</button>
        </td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body muted">No quotations match.</div>`);
  };
  draw();

  on(view, 'input', 'input[name=q]', debounce((e) => { q = e.target.value; draw(); }, 150));
  on(view, 'click', '[data-status]', (e, el) => { status = el.dataset.status; draw(); });
  on(view, 'click', '[data-dup]', async (e, el) => {
    const d = all.find((x) => x.id === el.dataset.dup);
    const copy = await duplicateDocument(d);
    toast(`Copy created as ${copy.number}.`);
    navigate(`/quotations/${copy.id}`);
  });
}

export async function render(view, params) {
  if (params.id) return renderEditor(view, params);
  return renderList(view);
}
