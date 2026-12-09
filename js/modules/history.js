/**
 * history.js — Document History: every quotation, invoice and receipt in one
 * searchable list, with filters (type, status, client, date, amount), sorting,
 * grouping by client or month, and the "document trail" page that follows a
 * job from quotation to invoice, payments and receipts.
 *
 * Routes: #/history (filters live in the address, so Back keeps them)
 *         #/history/:id (trail of the document with that id)
 */
import { html, mount, on, debounce, raw } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { badge, emptyState, searchBox } from '../ui/fields.js';
import { getAll } from '../database.js';
import { documentTotals, toMinor, paidAmount } from '../calculations.js';
import { formatMoney, formatDate } from '../localization.js';
import { quotationStatus, invoiceStatus, STATUS_LABEL, STATUS_TONE } from '../status.js';
import { replacePath } from '../router.js';

export const TYPE_ROUTE = { quotation: 'quotations', invoice: 'invoices', receipt: 'receipts' };
const TYPE_LABEL = { quotation: 'Quotation', invoice: 'Invoice', receipt: 'Receipt' };
const TYPE_ICON = { quotation: 'quotation', invoice: 'invoice', receipt: 'receipt' };
const STATUS_BY_TYPE = {
  quotation: ['draft', 'sent', 'approved', 'rejected', 'expired', 'converted'],
  invoice: ['draft', 'unpaid', 'sent', 'partiallyPaid', 'paid', 'overdue', 'cancelled'],
  receipt: ['issued', 'void'],
};
const SORTS = {
  dateDesc: 'Date, newest first',
  dateAsc: 'Date, oldest first',
  updated: 'Last changed',
  numberAsc: 'Number, A to Z',
  numberDesc: 'Number, Z to A',
  amountDesc: 'Amount, highest first',
  amountAsc: 'Amount, lowest first',
  client: 'Client name, A to Z',
};
const GROUPS = { none: 'No grouping', client: 'Client', month: 'Month' };
const DEFAULTS = { q: '', type: '', status: '', client: '', from: '', to: '', min: '', max: '', currency: '', sort: 'dateDesc', group: 'none' };

/* ---------------- Data ---------------- */

/** Loads documents and payments and works out status, amount and links for each document. */
export async function loadHistory() {
  const [documents, payments, clients] = await Promise.all([getAll('documents'), getAll('payments'), getAll('clients')]);
  return buildIndex(documents, payments, clients);
}

/** Pure: builds the rows and relation maps. Exported for tests. */
export function buildIndex(documents, payments, clients = []) {
  const byId = new Map(documents.map((d) => [d.id, d]));
  const payByInvoice = new Map();
  for (const p of payments) {
    if (!payByInvoice.has(p.invoiceId)) payByInvoice.set(p.invoiceId, []);
    payByInvoice.get(p.invoiceId).push(p);
  }
  const invoicesByQuotation = new Map();
  const receiptsByInvoice = new Map();
  for (const d of documents) {
    if (d.type === 'invoice' && d.quotationId) {
      if (!invoicesByQuotation.has(d.quotationId)) invoicesByQuotation.set(d.quotationId, []);
      invoicesByQuotation.get(d.quotationId).push(d);
    }
    if (d.type === 'receipt' && d.invoiceId) {
      if (!receiptsByInvoice.has(d.invoiceId)) receiptsByInvoice.set(d.invoiceId, []);
      receiptsByInvoice.get(d.invoiceId).push(d);
    }
  }
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  const rows = documents.map((d) => {
    const pays = payByInvoice.get(d.id) || [];
    let status;
    if (d.type === 'quotation') status = quotationStatus(d);
    else if (d.type === 'invoice') status = invoiceStatus(d, pays);
    else status = d.status === 'void' ? 'void' : 'issued';
    const amount = d.type === 'receipt' ? (d.amount || 0) : documentTotals(d).total;
    const client = (d.snapshot?.client || d.client || {}).name || clientName.get(d.clientId) || '';
    const related = [];
    if (d.type === 'quotation') (invoicesByQuotation.get(d.id) || []).forEach((i) => related.push(i));
    if (d.type === 'invoice') {
      if (d.quotationId && byId.get(d.quotationId)) related.push(byId.get(d.quotationId));
      (receiptsByInvoice.get(d.id) || []).forEach((r) => related.push(r));
    }
    if (d.type === 'receipt' && d.invoiceId && byId.get(d.invoiceId)) related.push(byId.get(d.invoiceId));
    const searchText = [
      d.number, client, d.clientId, d.projectTitle, d.quotationNumber, d.invoiceNumber,
      ...(d.items || []).map((i) => i.name),
      d.payment?.transactionId, d.payment?.method, ...pays.map((p) => `${p.id} ${p.transactionId || ''} ${p.methodLabel || ''}`),
    ].filter(Boolean).join(' ').toLowerCase();
    return {
      d, id: d.id, type: d.type, number: d.number || '', status, amount, currency: d.currency || 'BDT', client, clientId: d.clientId || '',
      date: d.issueDate || (d.createdAt || '').slice(0, 10), updatedAt: d.updatedAt || d.createdAt || '',
      paid: d.type === 'invoice' ? paidAmount(pays) : null, related, searchText,
    };
  });
  return { rows, byId, payByInvoice, invoicesByQuotation, receiptsByInvoice, clients };
}

/** Pure: applies filters and sort. Exported for tests. */
export function filterRows(rows, f) {
  const q = (f.q || '').trim().toLowerCase();
  const words = q ? q.split(/\s+/) : [];
  const min = f.min !== '' && f.min != null ? toMinor(f.min) : null;
  const max = f.max !== '' && f.max != null ? toMinor(f.max) : null;
  const out = rows.filter((r) => (!f.type || r.type === f.type)
    && (!f.status || r.status === f.status)
    && (!f.client || r.clientId === f.client)
    && (!f.currency || r.currency === f.currency)
    && (!f.from || r.date >= f.from)
    && (!f.to || r.date <= f.to)
    && (min === null || r.amount >= min)
    && (max === null || r.amount <= max)
    && words.every((w) => r.searchText.includes(w)));
  const cmp = {
    dateDesc: (a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt),
    dateAsc: (a, b) => a.date.localeCompare(b.date) || a.updatedAt.localeCompare(b.updatedAt),
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    numberAsc: (a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }),
    numberDesc: (a, b) => b.number.localeCompare(a.number, 'en', { numeric: true }),
    amountDesc: (a, b) => b.amount - a.amount,
    amountAsc: (a, b) => a.amount - b.amount,
    client: (a, b) => a.client.localeCompare(b.client) || b.date.localeCompare(a.date),
  }[f.sort] || ((a, b) => b.date.localeCompare(a.date));
  return out.sort(cmp);
}

/** Sum of amounts by currency, e.g. { BDT: 123400, USD: 5000 }. */
function totalsByCurrency(rows) {
  const t = {};
  rows.forEach((r) => { if (r.status !== 'void' && r.status !== 'cancelled') t[r.currency] = (t[r.currency] || 0) + r.amount; });
  return t;
}
const moneyList = (t) => Object.entries(t).map(([c, v]) => formatMoney(v, { currency: c })).join(' + ') || '—';

/* ---------------- List page ---------------- */

const statusBadge = (st) => badge(STATUS_LABEL[st] || st, STATUS_TONE[st]);
const docLink = (d, label) => html`<a href="#/${TYPE_ROUTE[d.type]}/${d.id}">${label || d.number || 'Draft'}</a>`;

function relatedCell(r) {
  if (!r.related.length) return html`<span class="muted small">—</span>`;
  return html`<div class="hist-related">${r.related.slice(0, 4).map((x) => html`<span class="hist-rel">${icon(TYPE_ICON[x.type])}${docLink(x)}</span>`)}${r.related.length > 4 ? html`<span class="muted small">+${r.related.length - 4} more</span>` : ''}</div>`;
}

function rowHtml(r) {
  const d = r.d;
  return html`<tr data-row="${r.id}">
    <td class="nowrap hide-sm"><span class="hist-type t-${r.type}">${icon(TYPE_ICON[r.type])}${TYPE_LABEL[r.type]}</span></td>
    <td class="nowrap"><a href="#/${TYPE_ROUTE[r.type]}/${r.id}"><strong>${r.number || 'Draft'}</strong></a><div class="small muted show-sm">${TYPE_LABEL[r.type]} · ${formatDate(r.date)}</div></td>
    <td><div class="wrap">${r.client || html`<span class="muted">No client</span>`}</div><div class="small muted wrap">${d.projectTitle || ''}</div></td>
    <td class="hide-sm nowrap">${formatDate(r.date)}</td>
    <td class="right nowrap num">${formatMoney(r.amount, { currency: r.currency })}${r.paid ? html`<div class="small muted">paid ${formatMoney(r.paid, { currency: r.currency })}</div>` : ''}</td>
    <td>${statusBadge(r.status)}<div class="show-sm"><a class="small" href="#/history/${r.id}">Trail</a></div></td>
    <td class="hide-sm">${relatedCell(r)}</td>
    <td class="right nowrap hide-sm"><a class="btn btn-sm btn-ghost" href="#/history/${r.id}" title="Quotation, invoice, payments and receipts for this job">Trail</a></td>
  </tr>`;
}

function groupKey(r, group) {
  if (group === 'client') return r.client || 'No client';
  if (group === 'month') return r.date ? r.date.slice(0, 7) : 'No date';
  return '';
}
function groupLabel(key, group) {
  if (group !== 'month' || !/^\d{4}-\d{2}$/.test(key)) return key;
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
}

function readFilters(query) {
  const f = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (query && query[k] != null) f[k] = String(query[k]);
  if (!SORTS[f.sort]) f.sort = 'dateDesc';
  if (!GROUPS[f.group]) f.group = 'none';
  return f;
}
function filtersToQuery(f) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== '' && v !== DEFAULTS[k]) p.set(k, v);
  const s = p.toString();
  return s ? '?' + s : '';
}

async function renderList(view, params) {
  const idx = await loadHistory();
  const { rows } = idx;
  let f = readFilters(params.query);
  const clientOpts = [...new Map(rows.filter((r) => r.clientId).map((r) => [r.clientId, r.client])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const currencies = [...new Set(rows.map((r) => r.currency))].sort();

  const activeCount = () => ['type', 'status', 'client', 'from', 'to', 'min', 'max', 'currency'].filter((k) => f[k] !== '').length;
  const opt = (value, label, cur) => html`<option value="${value}" ${String(value) === String(cur) ? raw('selected') : ''}>${label}</option>`;
  const statusOptions = () => {
    const list = f.type ? STATUS_BY_TYPE[f.type] : [...new Set(Object.values(STATUS_BY_TYPE).flat())];
    return html`${opt('', 'Any status', f.status)}${list.map((s) => opt(s, STATUS_LABEL[s], f.status))}`;
  };

  mount(view, html`
    <div class="page-head">
      <div><h1>Document History</h1><p>Every quotation, invoice and receipt. Search, filter, and follow each job from quotation to receipt.</p></div>
    </div>
    <div class="status-chips" id="h-types" role="tablist" aria-label="Document type"></div>
    <section class="card">
      <form class="hist-filters" id="h-form" autocomplete="off" onsubmit="return false">
        <div class="hist-search">${searchBox({ placeholder: 'Search number, client, project, service or transaction ID', value: f.q })}</div>
        <details class="hist-more" ${activeCount() || window.innerWidth > 640 ? raw('open') : ''}>
        <summary>Filters and sorting<span class="hist-active" data-active></span></summary>
        <div class="hist-grid">
        <label class="field"><span class="field-label">Status</span><select class="input" name="status">${statusOptions()}</select></label>
        <label class="field"><span class="field-label">Client</span><select class="input" name="client">${opt('', 'All clients', f.client)}${clientOpts.map(([id, name]) => opt(id, name, f.client))}</select></label>
        <label class="field"><span class="field-label">From</span><input class="input" type="date" name="from" value="${f.from}"></label>
        <label class="field"><span class="field-label">To</span><input class="input" type="date" name="to" value="${f.to}"></label>
        <label class="field"><span class="field-label">Amount from</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" name="min" value="${f.min}" placeholder="0"></label>
        <label class="field"><span class="field-label">Amount up to</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" name="max" value="${f.max}" placeholder="Any"></label>
        ${currencies.length > 1 ? html`<label class="field"><span class="field-label">Currency</span><select class="input" name="currency">${opt('', 'Any', f.currency)}${currencies.map((c) => opt(c, c, f.currency))}</select></label>` : ''}
        <label class="field"><span class="field-label">Sort by</span><select class="input" name="sort">${Object.entries(SORTS).map(([k, l]) => opt(k, l, f.sort))}</select></label>
        <label class="field"><span class="field-label">Group by</span><select class="input" name="group">${Object.entries(GROUPS).map(([k, l]) => opt(k, l, f.group))}</select></label>
        <div class="hist-reset"><button type="button" class="btn btn-ghost btn-sm" data-act="clear">Clear filters</button></div>
        </div></details>
      </form>
      <div class="hist-summary small muted" id="h-summary" role="status" aria-live="polite"></div>
      <div id="h-list"></div>
    </section>`);

  const form = view.querySelector('#h-form');
  const listEl = view.querySelector('#h-list');
  const summaryEl = view.querySelector('#h-summary');

  const drawTypes = () => {
    const count = (t) => rows.filter((r) => !t || r.type === t).length;
    view.querySelector('#h-types').innerHTML = [['', 'All'], ['quotation', 'Quotations'], ['invoice', 'Invoices'], ['receipt', 'Receipts']]
      .map(([v, l]) => `<button type="button" role="tab" class="chip ${v === f.type ? 'active' : ''}" aria-selected="${v === f.type}" data-type="${v}">${l} (${count(v)})</button>`).join('');
  };

  const draw = () => {
    replacePath('/history' + filtersToQuery(f));
    drawTypes();
    const n = activeCount();
    view.querySelector('[data-active]').textContent = n ? ` · ${n} active` : '';
    if (!rows.length) {
      summaryEl.textContent = '';
      mount(listEl, emptyState({ iconName: 'history', title: 'No documents yet', text: 'Quotations, invoices and receipts appear here as soon as you create them.', action: html`<a class="btn btn-primary" href="#/quotations/new">${icon('plus')} New quotation</a>` }));
      return;
    }
    if (f.min !== '' && f.max !== '' && Number(f.min) > Number(f.max)) {
      summaryEl.textContent = '';
      mount(listEl, html`<div class="card-body"><div class="alert alert-warning">“Amount from” is larger than “Amount up to”, so nothing can match.</div></div>`);
      return;
    }
    if (f.from && f.to && f.from > f.to) {
      summaryEl.textContent = '';
      mount(listEl, html`<div class="card-body"><div class="alert alert-warning">The “From” date is after the “To” date, so nothing can match.</div></div>`);
      return;
    }
    const hits = filterRows(rows, f);
    summaryEl.textContent = `${hits.length} of ${rows.length} document${rows.length === 1 ? '' : 's'}` + (hits.length ? ` · total ${moneyList(totalsByCurrency(hits))} (cancelled and void not counted)` : '');
    if (!hits.length) {
      mount(listEl, html`<div class="card-body muted">No documents match these filters. <button type="button" class="btn btn-ghost btn-sm" data-act="clear">Clear filters</button></div>`);
      return;
    }
    const head = html`<thead><tr><th class="hide-sm">Type</th><th>Number</th><th>Client &amp; project</th><th class="hide-sm">Date</th><th class="right">Amount</th><th>Status</th><th class="hide-sm">Related</th><th class="hide-sm"></th></tr></thead>`;
    let body;
    if (f.group === 'none') body = html`<tbody>${hits.map(rowHtml)}</tbody>`;
    else {
      const groups = new Map();
      hits.forEach((r) => { const k = groupKey(r, f.group); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
      body = html`${[...groups.entries()].map(([k, list]) => html`<tbody class="hist-group">
        <tr class="hist-group-head"><th colspan="8"><span>${groupLabel(k, f.group)}</span><span class="small muted">${list.length} document${list.length === 1 ? '' : 's'} · ${moneyList(totalsByCurrency(list))}</span></th></tr>
        ${list.map(rowHtml)}</tbody>`)}`;
    }
    mount(listEl, html`<div class="table-wrap"><table class="table hist-table">${head}${body}</table></div>`);
  };
  draw();

  const readForm = () => {
    const d = new FormData(form);
    for (const k of ['status', 'client', 'from', 'to', 'min', 'max', 'currency', 'sort', 'group']) f[k] = d.has(k) ? String(d.get(k) || '') : f[k];
    f.q = String(d.get('q') || '');
  };
  on(view, 'input', 'input[name=q]', debounce(() => { readForm(); draw(); }, 200));
  form.addEventListener('change', () => { readForm(); draw(); });
  form.addEventListener('input', debounce((e) => { if (e.target.name === 'min' || e.target.name === 'max') { readForm(); draw(); } }, 300));
  on(view, 'click', '[data-type]', (e, el) => {
    f.type = el.dataset.type;
    if (f.status && f.type && !STATUS_BY_TYPE[f.type].includes(f.status)) f.status = '';
    form.querySelector('[name=status]').innerHTML = '';
    mount(form.querySelector('[name=status]'), statusOptions());
    draw();
  });
  on(view, 'click', '[data-act=clear]', () => {
    f = { ...DEFAULTS };
    form.reset();
    form.querySelectorAll('input').forEach((i) => { i.value = ''; });
    form.querySelector('[name=sort]').value = 'dateDesc';
    form.querySelector('[name=group]').value = 'none';
    form.querySelectorAll('select[name=status],select[name=client],select[name=currency]').forEach((s) => { s.value = ''; });
    mount(form.querySelector('[name=status]'), statusOptions());
    draw();
  });
}

/* ---------------- Trail page ---------------- */

/** Pure: the whole job a document belongs to. Exported for tests. */
export function trailFor(id, idx) {
  const start = idx.byId.get(id);
  if (!start) return null;
  let quotation = null;
  let invoices = [];
  if (start.type === 'quotation') quotation = start;
  else {
    const inv = start.type === 'invoice' ? start : idx.byId.get(start.invoiceId);
    if (inv && inv.quotationId) quotation = idx.byId.get(inv.quotationId) || null;
    if (!quotation && inv) invoices = [inv];
  }
  if (quotation) invoices = idx.invoicesByQuotation.get(quotation.id) || [];
  if (start.type === 'invoice' && !invoices.includes(start)) invoices = [...invoices, start];
  const rowOf = new Map(idx.rows.map((r) => [r.id, r]));
  return {
    start,
    quotation: quotation ? rowOf.get(quotation.id) : null,
    invoices: invoices.map((inv) => ({
      row: rowOf.get(inv.id),
      payments: (idx.payByInvoice.get(inv.id) || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.id || '').localeCompare(b.id || '')),
      receipts: idx.receiptsByInvoice.get(inv.id) || [],
    })),
  };
}

function eventsOf(d) {
  const ev = [{ at: d.createdAt, text: 'Created' }];
  const logged = new Set();
  (d.history || []).forEach((h) => {
    logged.add(h.action);
    ev.push({ at: h.at, text: `${h.action[0].toUpperCase()}${h.action.slice(1)}${h.note && !/^PAY-/.test(h.note) ? ` (${h.note})` : ''}` });
  });
  // Older records keep some steps only as dates on the document.
  const FIELDS = { sentAt: ['sent', 'Sent'], approvedAt: ['approved', 'Approved'], rejectedAt: ['rejected', 'Rejected'], issuedAt: ['issued', 'Issued'], cancelledAt: ['cancelled', 'Cancelled'], voidedAt: ['void', 'Void'] };
  for (const [field, [action, text]] of Object.entries(FIELDS)) if (d[field] && !logged.has(action)) ev.push({ at: d[field], text: text + (field === 'voidedAt' && d.voidReason ? ` (${d.voidReason})` : '') });
  return ev.filter((e) => e.at).sort((a, b) => a.at.localeCompare(b.at));
}
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

function docCard(r, current) {
  const d = r.d;
  return html`<div class="trail-doc ${r.id === current ? 'current' : ''}">
    <div class="trail-doc-head">
      <span class="hist-type t-${r.type}">${icon(TYPE_ICON[r.type])}${TYPE_LABEL[r.type]}</span>
      <a href="#/${TYPE_ROUTE[r.type]}/${r.id}"><strong>${r.number || 'Draft'}</strong></a>
      ${statusBadge(r.status)}
      ${r.id === current ? html`<span class="small muted">(you came from here)</span>` : ''}
    </div>
    <div class="trail-doc-meta">
      <span>${formatDate(r.date)}</span><span class="num">${formatMoney(r.amount, { currency: r.currency })}</span>
      ${d.language ? html`<span>${d.language === 'bn' ? 'বাংলা' : 'English'}</span>` : ''}
    </div>
    <ul class="trail-events">${eventsOf(d).map((e) => html`<li><span class="when">${when(e.at)}</span> ${e.text}</li>`)}</ul>
  </div>`;
}

async function renderTrail(view, params) {
  const idx = await loadHistory();
  const t = trailFor(params.id, idx);
  if (!t) {
    mount(view, html`<div class="alert alert-error">This document was not found. <a href="#/history">Back to Document History</a></div>`);
    return;
  }
  const first = t.quotation || t.invoices[0]?.row || idx.rows.find((r) => r.id === t.start.id);
  const receiptById = new Map(t.invoices.flatMap((i) => i.receipts.map((r) => [r.id, r])));
  const rowOf = new Map(idx.rows.map((r) => [r.id, r]));

  mount(view, html`
    <div class="page-head">
      <div><a class="small back-link" href="#/history">${icon('chevronLeft')} Document History</a>
        <h1>Document trail</h1>
        <p>${first.client || 'No client'}${first.d.projectTitle ? html` · ${first.d.projectTitle}` : ''}</p></div>
    </div>
    <div class="trail">
      ${t.quotation ? html`<section class="trail-step"><div class="trail-step-label">1 · Quotation</div>${docCard(t.quotation, t.start.id)}</section>` : html`<section class="trail-step"><div class="trail-step-label">1 · Quotation</div><div class="trail-none muted small">No quotation: this invoice was created directly.</div></section>`}
      ${t.invoices.length ? t.invoices.map((inv, n) => html`
        <section class="trail-step">
          <div class="trail-step-label">${t.invoices.length > 1 ? `2.${n + 1}` : '2'} · Invoice</div>
          ${docCard(inv.row, t.start.id)}
          <div class="trail-step-label">3 · Payments and receipts</div>
          ${inv.payments.length ? html`<div class="table-wrap"><table class="table trail-pay">
            <thead><tr><th>Payment</th><th>Date</th><th class="hide-sm">Method</th><th class="right">Amount</th><th>Receipt</th></tr></thead>
            <tbody>${inv.payments.map((p) => {
              const rc = p.receiptId ? receiptById.get(p.receiptId) : null;
              const rr = rc ? rowOf.get(rc.id) : null;
              return html`<tr class="${p.reversed ? 'reversed' : ''}">
                <td class="nowrap"><strong>${p.id}</strong>${p.reversed ? html`<div class="small" style="color:var(--c-error)">Reversed${p.reversedReason ? `: ${p.reversedReason}` : ''}</div>` : ''}</td>
                <td class="nowrap">${formatDate(p.date)}</td>
                <td class="hide-sm">${p.methodLabel || ''}${p.transactionId ? html`<div class="small muted">${p.transactionId}</div>` : ''}</td>
                <td class="right num nowrap">${formatMoney(p.amount, { currency: p.currency || inv.row.currency })}</td>
                <td class="nowrap">${rc ? html`${docLink(rc)} ${statusBadge(rr.status)}${rc.id === t.start.id ? html` <span class="small muted">(you came from here)</span>` : ''}` : html`<span class="muted small">Not created</span>`}</td>
              </tr>`;
            })}</tbody></table></div>
            <div class="small muted trail-balance">Paid ${formatMoney(inv.row.paid || 0, { currency: inv.row.currency })} of ${formatMoney(inv.row.amount, { currency: inv.row.currency })} · outstanding ${formatMoney(Math.max(inv.row.amount - (inv.row.paid || 0), 0), { currency: inv.row.currency })}</div>`
            : html`<div class="trail-none muted small">No payments recorded yet.${inv.row.status !== 'draft' && inv.row.status !== 'cancelled' ? html` <a href="#/payments/new?invoice=${inv.row.id}">Record a payment</a>` : ''}</div>`}
        </section>`) : html`<section class="trail-step"><div class="trail-step-label">2 · Invoice</div><div class="trail-none muted small">Not invoiced yet.${t.quotation && t.quotation.status === 'approved' ? html` <a href="#/quotations/${t.quotation.id}">Open the quotation to convert it</a>` : ''}</div></section>`}
    </div>`);
}

export async function render(view, params) {
  if (params.id) return renderTrail(view, params);
  return renderList(view, params);
}
