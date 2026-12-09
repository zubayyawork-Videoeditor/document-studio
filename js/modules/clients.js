/**
 * clients.js — Client Database pages and the reusable client form dialog.
 * Routes: #/clients, #/clients/new, #/clients/CL-001
 */
import { html, mount, formData, on, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { textField, textArea, selectField, segmented, badge, emptyState, searchBox } from '../ui/fields.js';
import { modal, toast, confirmDialog } from '../ui/feedback.js';
import { rules, validateForm } from '../validation.js';
import { listClients, getClient, saveClient, setClientArchived, findDuplicates, EMPTY_CLIENT } from '../clients-data.js';
import { getAll } from '../database.js';
import { formatMoney, formatDate } from '../localization.js';
import { documentTotals } from '../calculations.js';
import { quotationStatus, invoiceSummary, STATUS_LABEL, STATUS_TONE } from '../status.js';

const SCHEMA = {
  name: [rules.required('Client / company name')],
  email: [rules.email()],
  phone: [rules.phone()],
  whatsapp: [rules.phone()],
};

/**
 * Opens the add/edit client dialog. Resolves with the saved client, an existing
 * client the user chose instead of creating a duplicate, or null.
 */
export async function openClientForm(existing = null, prefill = {}) {
  const c = { ...EMPTY_CLIENT, ...(existing || {}), ...prefill };
  let result = null;
  await modal({
    title: existing ? `Edit ${existing.name}` : 'Add client',
    size: 'lg',
    body: html`<form id="client-form" novalidate><div class="form-grid">
      ${textField({ name: 'name', label: 'Client / company name', value: c.name, required: true, cls: 'span-2' })}
      ${textField({ name: 'contactPerson', label: 'Contact person', value: c.contactPerson })}
      ${textField({ name: 'designation', label: 'Designation', value: c.designation })}
      ${textField({ name: 'email', label: 'Email', type: 'email', value: c.email })}
      ${textField({ name: 'phone', label: 'Phone', type: 'tel', value: c.phone })}
      ${textField({ name: 'whatsapp', label: 'WhatsApp', type: 'tel', value: c.whatsapp })}
      ${textField({ name: 'country', label: 'Country', value: c.country })}
      ${textArea({ name: 'address', label: 'Address', value: c.address, rows: 2, cls: 'span-2' })}
      ${segmented({ name: 'preferredLanguage', label: 'Preferred document language', value: c.preferredLanguage, options: { en: 'English', bn: 'বাংলা' } })}
      ${textArea({ name: 'notes', label: 'Notes (private, not printed)', value: c.notes, rows: 2, cls: 'span-2' })}
    </div></form>`,
    actions: [{ label: 'Cancel', value: null }, { label: existing ? 'Save changes' : 'Add client', value: 'save', kind: 'primary' }],
    onAction: async (v, m) => {
      if (v !== 'save') return true;
      const form = m.querySelector('#client-form');
      if (!validateForm(form, SCHEMA)) return false;
      const data = Object.fromEntries(Object.entries(formData(form)).map(([k, val]) => [k, String(val).trim()]));
      const dupes = await findDuplicates(data, existing?.id);
      if (dupes.length) {
        const d = dupes[0];
        const choice = await modal({
          title: 'This client may already exist',
          body: html`<p><strong>${d.name}</strong> (${d.id})${d.archived ? ' — archived' : ''} has the same ${[
            d.name.toLowerCase() === data.name.toLowerCase() && 'name',
            data.email && d.email && d.email.toLowerCase() === data.email.toLowerCase() && 'email',
            data.phone && String(d.phone).replace(/\D/g, '').slice(-10) === data.phone.replace(/\D/g, '').slice(-10) && 'phone number',
          ].filter(Boolean).join(' and ') || 'details'}.</p><p class="muted">Using the existing client avoids duplicates in your database.</p>`,
          actions: [{ label: 'Save anyway', value: 'save' }, ...(existing ? [] : [{ label: `Use ${d.name}`, value: 'use', kind: 'primary' }])],
        });
        if (!choice) return false;
        if (choice === 'use') {
          if (d.archived) await setClientArchived(d.id, false);
          result = await getClient(d.id);
          return true;
        }
      }
      result = await saveClient({ ...(existing || {}), ...data });
      toast(existing ? 'Client saved.' : `${result.name} added (${result.id}).`);
      return true;
    },
  });
  return result;
}

function clientDocsSummary(docs, payments) {
  const pmap = new Map();
  payments.forEach((p) => { if (!pmap.has(p.invoiceId)) pmap.set(p.invoiceId, []); pmap.get(p.invoiceId).push(p); });
  return docs.map((d) => {
    const st = d.type === 'quotation' ? quotationStatus(d) : d.type === 'invoice' ? invoiceSummary(d, pmap.get(d.id) || []).status : (d.status || 'issued');
    return { d, st, total: d.type === 'receipt' ? d.amount : documentTotals(d).total };
  });
}

async function renderList(view, params) {
  let showArchived = false;
  let q = '';
  mount(view, html`
    <div class="page-head">
      <div><h1>Clients</h1><p>Your client database. Select a client in any document to fill in their details.</p></div>
      <div class="page-actions"><button type="button" class="btn btn-primary" data-act="add">${icon('plus')} Add client</button></div>
    </div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 280px;max-width:420px">${searchBox({ placeholder: 'Search by name, contact, email, phone or ID' })}</div>
        <label class="check"><input type="checkbox" data-act="archived"><span>Show archived</span></label>
      </div>
      <div id="client-list"></div>
    </section>`);

  const listEl = view.querySelector('#client-list');
  const draw = async () => {
    const all = await listClients({ includeArchived: showArchived });
    const s = q.trim().toLowerCase();
    const rows = !s ? all : all.filter((c) => [c.id, c.name, c.contactPerson, c.email, c.phone, c.whatsapp, c.address].join(' ').toLowerCase().includes(s));
    if (!all.length && !s) {
      mount(listEl, emptyState({ iconName: 'clients', title: 'No clients yet', text: 'Add your first client. You can also add clients while creating a quotation.', action: html`<button type="button" class="btn btn-primary" data-act="add">${icon('plus')} Add client</button>` }));
      return;
    }
    mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
      <thead><tr><th>Client</th><th>Contact</th><th class="hide-sm">Phone / Email</th><th class="hide-sm">Language</th><th></th></tr></thead>
      <tbody>${rows.map((c) => html`<tr>
        <td><a href="#/clients/${c.id}"><strong>${c.name}</strong></a><div class="small muted">${c.id}${c.archived ? ' · archived' : ''}</div></td>
        <td>${c.contactPerson || '—'}<div class="small muted">${c.designation || ''}</div></td>
        <td class="hide-sm">${c.phone || ''}<div class="small muted">${c.email || ''}</div></td>
        <td class="hide-sm">${c.preferredLanguage === 'bn' ? 'বাংলা' : 'English'}</td>
        <td class="right nowrap">
          <a class="btn btn-sm btn-ghost" href="#/quotations/new?client=${c.id}" title="New quotation for ${c.name}">${icon('quotation')}<span class="hide-sm">Quote</span></a>
          <button type="button" class="btn btn-sm" data-act="edit" data-id="${c.id}">${icon('edit')}<span class="hide-sm">Edit</span></button>
        </td></tr>`)}</tbody></table></div>`
      : html`<div class="mini-empty">No clients match “${q}”.</div>`);
  };
  await draw();

  view.querySelector('input[type=search]').addEventListener('input', debounce((e) => { q = e.target.value; draw(); }, 150));
  view.querySelector('[data-act=archived]').addEventListener('change', (e) => { showArchived = e.target.checked; draw(); });
  on(view, 'click', '[data-act=add]', async () => { const c = await openClientForm(); if (c) draw(); });
  on(view, 'click', '[data-act=edit]', async (e, b) => { const c = await openClientForm(await getClient(b.dataset.id)); if (c) draw(); });

  if (params.id === 'new') {
    const c = await openClientForm();
    history.replaceState(null, '', '#/clients');
    if (c) draw();
  }
}

async function renderDetail(view, id) {
  const c = await getClient(id);
  if (!c) { mount(view, emptyState({ iconName: 'clients', title: 'Client not found', text: `There is no client with ID ${id}.`, action: html`<a class="btn" href="#/clients">Back to clients</a>` })); return; }
  const [docs, payments] = await Promise.all([getAll('documents'), getAll('payments')]);
  const mine = clientDocsSummary(docs.filter((d) => d.clientId === id && !d.archived), payments.filter((p) => p.clientId === id))
    .sort((a, b) => (b.d.issueDate || '').localeCompare(a.d.issueDate || ''));
  const route = { quotation: 'quotations', invoice: 'invoices', receipt: 'payments' };
  const row = (label, value) => (value ? html`<div><div class="small muted">${label}</div><div style="white-space:pre-line">${value}</div></div>` : '');

  mount(view, html`
    <div class="page-head">
      <div><a href="#/clients" class="small">← Clients</a><h1 style="margin-top:6px">${c.name}</h1><p>${c.id}${c.archived ? ' · Archived' : ''}</p></div>
      <div class="page-actions">
        <a class="btn btn-primary" href="#/quotations/new?client=${c.id}">${icon('plus')} New quotation</a>
        <button type="button" class="btn" data-act="edit">${icon('edit')} Edit</button>
        <button type="button" class="btn ${c.archived ? '' : 'btn-danger'}" data-act="archive">${c.archived ? 'Restore client' : 'Archive'}</button>
      </div>
    </div>
    <div class="grid-2">
      <section class="card"><div class="card-head"><h2>Details</h2></div>
        <div class="card-body grid-2" style="gap:16px">
          ${row('Contact person', c.contactPerson)}${row('Designation', c.designation)}
          ${row('Email', c.email)}${row('Phone', c.phone)}${row('WhatsApp', c.whatsapp)}${row('Country', c.country)}
          ${row('Address', c.address)}${row('Preferred language', c.preferredLanguage === 'bn' ? 'বাংলা' : 'English')}
          ${row('Notes', c.notes)}
        </div></section>
      <section class="card"><div class="card-head"><h2>Documents</h2><span class="muted small">${mine.length}</span></div>
        ${mine.length ? html`<div class="table-wrap"><table class="table"><tbody>${mine.map(({ d, st, total }) => html`<tr>
            <td class="nowrap"><a href="#/${route[d.type]}/${d.id}"><strong>${d.number}</strong></a><div class="small muted">${d.projectTitle || ''}</div></td>
            <td class="nowrap hide-sm">${formatDate(d.issueDate)}</td>
            <td class="right num nowrap">${formatMoney(total, { currency: d.currency })}</td>
            <td>${badge(STATUS_LABEL[st] || st, STATUS_TONE[st])}</td></tr>`)}</tbody></table></div>`
        : html`<div class="mini-empty">No documents for this client yet.</div>`}
      </section>
    </div>`);

  view.querySelector('[data-act=edit]').addEventListener('click', async () => { if (await openClientForm(c)) renderDetail(view, id); });
  view.querySelector('[data-act=archive]').addEventListener('click', async () => {
    if (!c.archived) {
      const ok = await confirmDialog({ title: `Archive ${c.name}?`, message: 'Archived clients are hidden from lists and pickers. Their documents are kept, and you can restore the client at any time.', confirmLabel: 'Archive' });
      if (!ok) return;
    }
    await setClientArchived(id, !c.archived);
    toast(c.archived ? 'Client restored.' : 'Client archived.');
    renderDetail(view, id);
  });
}

export async function render(view, params) {
  if (params.id && params.id !== 'new') return renderDetail(view, params.id);
  return renderList(view, params);
}

