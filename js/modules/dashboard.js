/**
 * dashboard.js — Overview page. Every figure is calculated from stored data.
 */
import { getAll, recentAudit, getSetting } from '../database.js';
import { html, mount, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { badge, emptyState, searchBox } from '../ui/fields.js';
import { formatMoney, formatDate, timeAgo, todayISO, addDaysISO } from '../localization.js';
import { invoiceSummary, quotationStatus, STATUS_LABEL, STATUS_TONE } from '../status.js';
import { documentTotals } from '../calculations.js';
import { getProfile, getPreferences } from '../settings-data.js';

const TYPE_ROUTE = { quotation: 'quotations', invoice: 'invoices', receipt: 'receipts' };
const TYPE_LABEL = { quotation: 'Quotation', invoice: 'Invoice', receipt: 'Receipt' };

/** Pure calculation, exported for tests. */
export function computeStats(documents, payments, today = todayISO()) {
  const live = documents.filter((d) => !d.archived);
  const quotations = live.filter((d) => d.type === 'quotation');
  const invoices = live.filter((d) => d.type === 'invoice');
  const byInvoice = new Map();
  for (const p of payments) {
    if (!byInvoice.has(p.invoiceId)) byInvoice.set(p.invoiceId, []);
    byInvoice.get(p.invoiceId).push(p);
  }
  const month = today.slice(0, 7);
  const out = {
    quotations: quotations.length,
    openQuotations: quotations.filter((q) => quotationStatus(q, today) === 'sent').length,
    invoices: invoices.filter((i) => i.status !== 'draft' && i.status !== 'cancelled').length,
    draftInvoices: invoices.filter((i) => i.status === 'draft').length,
    paid: 0, unpaid: 0, partial: 0, overdue: 0,
    outstanding: {}, // by currency, minor units
    receivedThisMonth: {}, // by currency, minor units
    paymentsThisMonth: 0,
  };
  for (const inv of invoices) {
    if (inv.status === 'draft' || inv.status === 'cancelled') continue;
    const s = invoiceSummary(inv, byInvoice.get(inv.id) || []);
    // Paid / partially paid / unpaid describe money; overdue is counted on top of that.
    if (s.status === 'paid') out.paid++;
    else if (s.paid > 0) out.partial++;
    else out.unpaid++;
    if (s.status === 'overdue') out.overdue++;
    if (s.outstanding > 0) {
      const cur = inv.currency || 'BDT';
      out.outstanding[cur] = (out.outstanding[cur] || 0) + s.outstanding;
    }
  }
  const currencyOf = new Map(invoices.map((i) => [i.id, i.currency || 'BDT']));
  for (const p of payments) {
    if (p.reversed || !(p.date || '').startsWith(month)) continue;
    const cur = p.currency || currencyOf.get(p.invoiceId) || 'BDT';
    out.receivedThisMonth[cur] = (out.receivedThisMonth[cur] || 0) + p.amount;
    out.paymentsThisMonth++;
  }
  return out;
}

/**
 * Things that need action, most urgent first. Pure, exported for tests.
 * Returns [{ tone, text, sub, href }]
 */
export function attentionItems(documents, payments, { today = todayISO(), lastBackupAt = null, backupDays = 7 } = {}) {
  const items = [];
  const live = documents.filter((d) => !d.archived);
  const byInvoice = new Map();
  payments.forEach((p) => { if (!byInvoice.has(p.invoiceId)) byInvoice.set(p.invoiceId, []); byInvoice.get(p.invoiceId).push(p); });
  const days = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
  live.filter((d) => d.type === 'invoice').forEach((inv) => {
    const s = invoiceSummary(inv, byInvoice.get(inv.id) || []);
    if (s.status === 'overdue') {
      const n = days(inv.dueDate, today);
      items.push({ rank: 0 - n / 1000, tone: 'error', text: `${inv.number} is overdue by ${n} day${n === 1 ? '' : 's'}`, sub: `${(inv.client || {}).name || ''} · ${formatMoney(s.outstanding, { currency: inv.currency })} outstanding`, href: `#/invoices/${inv.id}` });
    } else if (['unpaid', 'sent', 'partiallyPaid'].includes(s.status) && inv.dueDate && days(today, inv.dueDate) <= 3) {
      const n = days(today, inv.dueDate);
      items.push({ rank: 1, tone: 'warning', text: `${inv.number} is due ${n === 0 ? 'today' : `in ${n} day${n === 1 ? '' : 's'}`}`, sub: `${(inv.client || {}).name || ''} · ${formatMoney(s.outstanding, { currency: inv.currency })} outstanding`, href: `#/invoices/${inv.id}` });
    }
  });
  live.filter((d) => d.type === 'quotation').forEach((q) => {
    const st = quotationStatus(q, today);
    if (st === 'expired') items.push({ rank: 3, tone: 'warning', text: `${q.number} expired without an answer`, sub: `${(q.client || {}).name || ''} · valid until ${formatDate(q.validUntil)}`, href: `#/quotations/${q.id}` });
    else if (st === 'sent' && q.validUntil && days(today, q.validUntil) <= 3) items.push({ rank: 2, tone: 'info', text: `${q.number} expires ${q.validUntil === today ? 'today' : `on ${formatDate(q.validUntil)}`}`, sub: `${(q.client || {}).name || ''} · waiting for the client's answer`, href: `#/quotations/${q.id}` });
    else if (st === 'approved') items.push({ rank: 4, tone: 'success', text: `${q.number} is approved and not invoiced yet`, sub: (q.client || {}).name || '', href: `#/quotations/${q.id}` });
  });
  const noReceipt = payments.filter((p) => !p.reversed && !p.receiptId);
  if (noReceipt.length) items.push({ rank: 5, tone: 'info', text: `${noReceipt.length} payment${noReceipt.length === 1 ? ' has' : 's have'} no receipt yet`, sub: noReceipt.slice(0, 3).map((p) => `${p.id} (${p.invoiceNumber || ''})`).join(', '), href: '#/payments' });
  const backupAge = lastBackupAt ? days(lastBackupAt.slice(0, 10), today) : null;
  if (live.length && (backupAge === null || backupAge > backupDays)) items.push({ rank: 6, tone: 'warning', text: backupAge === null ? 'No backup made yet' : `Last backup was ${backupAge} days ago`, sub: 'Download a backup and keep it in Google Drive or OneDrive', href: '#/backup' });
  return items.sort((a, b) => a.rank - b.rank);
}

function docStatus(d, paymentsByInvoice) {
  if (d.type === 'quotation') return quotationStatus(d);
  if (d.type === 'invoice') return invoiceSummary(d, paymentsByInvoice.get(d.id) || []).status;
  return d.status || 'issued';
}

function docAmount(d) {
  if (d.type === 'receipt') return d.amount || 0;
  return documentTotals(d).total;
}

function docRow(d, pmap) {
  const st = docStatus(d, pmap);
  return html`<tr>
    <td class="nowrap"><a href="#/${TYPE_ROUTE[d.type]}/${d.id}"><strong>${d.number || 'Draft'}</strong></a><div class="small muted">${TYPE_LABEL[d.type]}</div></td>
    <td>${d.client?.name || d.clientName || '—'}<div class="small muted">${d.projectTitle || ''}</div></td>
    <td class="hide-sm nowrap">${formatDate(d.issueDate || d.date)}</td>
    <td class="right num nowrap">${formatMoney(docAmount(d), { currency: d.currency })}</td>
    <td>${badge(STATUS_LABEL[st] || st, STATUS_TONE[st])}</td>
  </tr>`;
}

export async function render(view) {
  const [documents, payments, clients, activity, profile, lastBackupAt, prefs] = await Promise.all([
    getAll('documents'), getAll('payments'), getAll('clients'), recentAudit(8), getProfile(), getSetting('lastBackupAt', null), getPreferences(),
  ]);
  const stats = computeStats(documents, payments);
  const attention = attentionItems(documents, payments, { lastBackupAt, backupDays: prefs.backupReminderDays });
  const month = todayISO().slice(0, 7);
  const thisMonth = (type) => documents.filter((d) => d.type === type && !d.archived && (d.issueDate || '').startsWith(month) && !['draft', 'void', 'cancelled'].includes(d.status)).length;
  const received = Object.entries(stats.receivedThisMonth);
  const monthName = new Date().toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  const pmap = new Map();
  payments.forEach((p) => { if (!pmap.has(p.invoiceId)) pmap.set(p.invoiceId, []); pmap.get(p.invoiceId).push(p); });

  const outstandingEntries = Object.entries(stats.outstanding);
  const outstandingText = outstandingEntries.length
    ? outstandingEntries.map(([cur, v]) => formatMoney(v, { currency: cur })).join(' + ')
    : formatMoney(0, { currency: 'BDT' });
  const recentDocs = documents.filter((d) => !d.archived).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 6);
  const recentClients = clients.filter((c) => !c.archived).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 5);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = (profile.fullName || '').split(' ')[0];

  mount(view, html`
    <div class="page-head welcome">
      <div>
        <h1>${greet}${firstName ? ', ' + firstName : ''}</h1>
        <p>Here is where your documents and payments stand today.</p>
      </div>
      <div style="min-width:280px;flex:0 1 360px">${searchBox({ placeholder: 'Search documents by number, client or project' })}</div>
    </div>

    <div id="search-results"></div>

    <section class="stats" aria-label="Summary">
      <a class="card stat stat-link" href="#/history?type=quotation"><div class="stat-label">Total quotations</div><div class="stat-value">${stats.quotations}</div>${stats.openQuotations ? html`<div class="small muted">${stats.openQuotations} awaiting reply</div>` : ''}</a>
      <a class="card stat stat-link" href="#/history?type=invoice"><div class="stat-label">Total invoices</div><div class="stat-value">${stats.invoices}</div>${stats.draftInvoices ? html`<div class="small muted">+ ${stats.draftInvoices} draft</div>` : ''}</a>
      <a class="card stat stat-link" href="#/history?type=invoice&status=paid"><div class="stat-label"><span class="dot" style="background:var(--c-success)"></span>Paid</div><div class="stat-value">${stats.paid}</div></a>
      <a class="card stat stat-link" href="#/invoices"><div class="stat-label"><span class="dot" style="background:var(--c-error)"></span>Unpaid</div><div class="stat-value">${stats.unpaid}</div>${stats.overdue ? html`<div class="small" style="color:var(--c-error)">${stats.overdue} overdue</div>` : ''}</a>
      <a class="card stat stat-link" href="#/history?type=invoice&status=partiallyPaid"><div class="stat-label"><span class="dot" style="background:var(--c-warning)"></span>Partially paid</div><div class="stat-value">${stats.partial}</div></a>
      <a class="card stat stat-accent stat-link" href="#/invoices"><div class="stat-label">Total outstanding</div><div class="stat-value" style="font-size:20px">${outstandingText}</div></a>
    </section>

    <section class="quick" aria-label="Quick create">
      ${[
        ['#/quotations/new', 'quotation', 'Create Quotation'],
        ['#/invoices/new', 'invoice', 'Create Invoice'],
        ['#/payments/new', 'payment', 'Record Payment'],
        ['#/payments/receipt', 'receipt', 'Generate Receipt'],
        ['#/clients/new', 'clients', 'Add Client'],
        ['#/services/new', 'services', 'Add Service'],
      ].map(([href, ic, label]) => html`<a class="quick-btn" href="${href}"><span class="qi">${icon(ic)}</span>${label}</a>`)}
    </section>

    <div class="dash-cols">
      <div class="stack">
      <section class="card" id="attention">
        <div class="card-head"><h2>Needs attention</h2>${attention.length ? html`<span class="badge">${attention.length}</span>` : ''}</div>
        ${attention.length
          ? html`<ul class="attention">${attention.slice(0, 8).map((a) => html`<li><a href="${a.href}"><span class="att-dot tone-${a.tone}"></span><span><strong>${a.text}</strong><span class="small muted">${a.sub}</span></span>${icon('chevronRight')}</a></li>`)}</ul>`
          : html`<div class="mini-empty">${icon('checkCircle')} Nothing needs your attention right now.</div>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>Recent documents</h2><a class="btn btn-ghost btn-sm" href="#/history">View all ${icon('arrowRight')}</a></div>
        ${recentDocs.length
          ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Number</th><th>Client</th><th class="hide-sm">Date</th><th class="right">Amount</th><th>Status</th></tr></thead>
              <tbody>${recentDocs.map((d) => docRow(d, pmap))}</tbody></table></div>`
          : emptyState({ iconName: 'quotation', title: 'No documents yet', text: 'Your quotations, invoices and receipts will appear here as soon as you create them.', action: html`<a class="btn btn-primary" href="#/quotations/new">${icon('plus')} Create your first quotation</a>` })}
      </section>
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${monthName}</h2></div>
          <div class="card-body month-box">
            <div><div class="muted small">Payments received</div><div class="month-value">${received.length ? received.map(([c, v]) => formatMoney(v, { currency: c })).join(' + ') : formatMoney(0, { currency: 'BDT' })}</div><div class="small muted">${stats.paymentsThisMonth} payment${stats.paymentsThisMonth === 1 ? '' : 's'}</div></div>
            <div class="month-row"><span>Quotations sent</span><strong>${thisMonth('quotation')}</strong></div>
            <div class="month-row"><span>Invoices issued</span><strong>${thisMonth('invoice')}</strong></div>
            <div class="month-row"><span>Receipts issued</span><strong>${thisMonth('receipt')}</strong></div>
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h2>Recent clients</h2><a class="btn btn-ghost btn-sm" href="#/clients">All clients</a></div>
          ${recentClients.length
            ? html`<ul class="activity">${recentClients.map((c) => html`<li><div><a href="#/clients/${c.id}"><strong>${c.name}</strong></a><div class="small muted">${c.contactPerson || c.email || c.phone || ''}</div></div><span class="when">${c.id}</span></li>`)}</ul>`
            : html`<div class="mini-empty">No clients yet. <a href="#/clients/new">Add a client</a></div>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>Recent activity</h2></div>
          ${activity.length
            ? html`<ul class="activity">${activity.map((a) => html`<li><span>${a.label || a.action}</span><span class="when">${timeAgo(a.at)}</span></li>`)}</ul>`
            : html`<div class="mini-empty">Nothing yet. Changes you make will be listed here.</div>`}
        </section>
      </div>
    </div>
  `);

  const results = view.querySelector('#search-results');
  const input = view.querySelector('input[type=search]');
  const doSearch = debounce(() => {
    const q = input.value.trim().toLowerCase();
    if (!q) { results.innerHTML = ''; return; }
    const hits = documents.filter((d) => [d.number, d.client?.name, d.clientName, d.projectTitle, d.clientId].filter(Boolean).join(' ').toLowerCase().includes(q)).slice(0, 10);
    mount(results, html`<section class="card" style="margin-bottom:24px">
      <div class="card-head"><h2>Search results</h2><span class="muted small">${hits.length} found</span></div>
      ${hits.length
        ? html`<div class="table-wrap"><table class="table"><tbody>${hits.map((d) => docRow(d, pmap))}</tbody></table></div>`
        : html`<div class="mini-empty">No documents match “${input.value}”.</div>`}
      <div class="card-foot"><a class="btn btn-ghost btn-sm" href="#/history?q=${encodeURIComponent(input.value.trim())}">Search with filters in Document History ${icon('arrowRight')}</a></div>
    </section>`);
  }, 200);
  input.addEventListener('input', doSearch);
}
