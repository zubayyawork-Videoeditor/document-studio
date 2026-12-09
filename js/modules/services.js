/**
 * services.js — Service & Pricing Library.
 * Routes: #/services, #/services/new
 * Changing a service here never changes documents that already use it.
 */
import { html, mount, formData, on, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { textField, textArea, selectField, numberField, emptyState, searchBox, badge } from '../ui/fields.js';
import { modal, toast, confirmDialog } from '../ui/feedback.js';
import { rules, validateForm } from '../validation.js';
import { listServices, getService, saveService, setServiceArchived, deleteService, UNITS } from '../services-data.js';
import { CURRENCIES } from '../defaults.js';
import { toMinor, fromMinor } from '../calculations.js';
import { formatMoney } from '../localization.js';
import { getPreferences } from '../settings-data.js';

const SCHEMA = {
  rate: [rules.range(0, 100000000, 'Default price')],
};

export async function openServiceForm(existing = null) {
  const prefs = await getPreferences();
  const s = existing || { nameEn: '', nameBn: '', description: '', category: '', rate: 0, unit: 'Project', currency: prefs.defaultCurrency, notes: '' };
  const categories = [...new Set((await listServices({ includeArchived: true })).map((x) => x.category).filter(Boolean))];
  let result = null;
  await modal({
    title: existing ? `Edit ${existing.nameEn || existing.nameBn}` : 'Add service',
    size: 'lg',
    body: html`<form id="svc-form" novalidate><div class="form-grid">
      ${textField({ name: 'nameEn', label: 'Service name (English)', value: s.nameEn })}
      ${textField({ name: 'nameBn', label: 'Service name (বাংলা)', value: s.nameBn, lang: 'bn' })}
      ${textArea({ name: 'description', label: 'Default description', value: s.description, rows: 3, cls: 'span-2', hint: 'Copied into a document line when you pick this service. You can still change it per document.' })}
      ${textField({ name: 'category', label: 'Category', value: s.category, attrs: 'list="svc-categories"' })}
      <datalist id="svc-categories">${categories.map((c) => html`<option value="${c}">`)}</datalist>
      ${selectField({ name: 'unit', label: 'Unit', value: s.unit, options: [...new Set([...UNITS, s.unit])].map((u) => ({ value: u, label: u })) })}
      ${numberField({ name: 'rate', label: 'Default price', value: fromMinor(s.rate), min: 0, step: '0.01' })}
      ${selectField({ name: 'currency', label: 'Currency', value: s.currency, options: Object.keys(CURRENCIES).map((k) => ({ value: k, label: `${k} (${CURRENCIES[k].symbol})` })) })}
      ${textArea({ name: 'notes', label: 'Notes (private)', value: s.notes, rows: 2, cls: 'span-2' })}
    </div></form>`,
    actions: [{ label: 'Cancel', value: null }, { label: existing ? 'Save changes' : 'Add service', value: 'save', kind: 'primary' }],
    onAction: async (v, m) => {
      if (v !== 'save') return true;
      const form = m.querySelector('#svc-form');
      const d = formData(form);
      if (!d.nameEn.trim() && !d.nameBn.trim()) {
        validateForm(form, { nameEn: [() => 'Enter an English or Bangla name.'] });
        return false;
      }
      if (!validateForm(form, SCHEMA)) return false;
      result = await saveService({ ...(existing || {}), ...Object.fromEntries(Object.entries(d).map(([k, x]) => [k, String(x).trim()])), rate: toMinor(d.rate) });
      toast(existing ? 'Service saved.' : `Service added (${result.id}).`);
      return true;
    },
  });
  return result;
}

export async function render(view, params) {
  let q = '';
  let showArchived = false;
  let category = '';
  mount(view, html`
    <div class="page-head">
      <div><h1>Services</h1><p>Your service and pricing library. Pick a service in a quotation to fill its name, description, unit and price.</p></div>
      <div class="page-actions"><button type="button" class="btn btn-primary" data-act="add">${icon('plus')} Add service</button></div>
    </div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 260px;max-width:380px">${searchBox({ placeholder: 'Search services in English or বাংলা' })}</div>
        <select class="input" style="width:auto;min-width:180px" data-act="category" aria-label="Category"><option value="">All categories</option></select>
        <label class="check"><input type="checkbox" data-act="archived"><span>Show archived</span></label>
      </div>
      <div id="svc-list"></div>
    </section>`);
  const listEl = view.querySelector('#svc-list');
  const catSel = view.querySelector('[data-act=category]');

  const draw = async () => {
    const all = await listServices({ includeArchived: showArchived });
    const cats = [...new Set(all.map((s) => s.category).filter(Boolean))].sort();
    catSel.innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option ${c === category ? 'selected' : ''}>${c.replace(/</g, '&lt;')}</option>`).join('');
    const s = q.trim().toLowerCase();
    const rows = all.filter((x) => (!category || x.category === category) && (!s || [x.id, x.nameEn, x.nameBn, x.category, x.description].join(' ').toLowerCase().includes(s)));
    if (!all.length && !s) {
      mount(listEl, emptyState({ iconName: 'services', title: 'No services yet', text: 'Add the services you offer, with Bangla and English names and a default price.', action: html`<button type="button" class="btn btn-primary" data-act="add">${icon('plus')} Add service</button>` }));
      return;
    }
    mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table">
      <thead><tr><th>Service</th><th class="hide-sm">Category</th><th class="right">Default price</th><th class="hide-sm">Unit</th><th></th></tr></thead>
      <tbody>${rows.map((x) => html`<tr>
        <td><strong>${x.nameEn || x.nameBn}</strong>${x.archived ? html` ${badge('Archived')}` : ''}<div class="small muted bn">${x.nameEn ? x.nameBn : ''}</div>${x.description ? html`<div class="small muted">${x.description.slice(0, 90)}${x.description.length > 90 ? '…' : ''}</div>` : ''}</td>
        <td class="hide-sm">${x.category || '—'}</td>
        <td class="right num nowrap">${x.rate ? formatMoney(x.rate, { currency: x.currency }) : html`<span class="muted">Not set</span>`}</td>
        <td class="hide-sm">${x.unit}</td>
        <td class="right nowrap">
          <button type="button" class="btn btn-sm" data-act="edit" data-id="${x.id}">${icon('edit')}<span class="hide-sm">Edit</span></button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="${x.archived ? 'restore' : 'archive'}" data-id="${x.id}">${x.archived ? 'Restore' : 'Archive'}</button>
          <button type="button" class="btn btn-sm btn-danger btn-icon" data-act="delete" data-id="${x.id}" aria-label="Delete ${x.nameEn}">${icon('trash')}</button>
        </td></tr>`)}</tbody></table></div>`
      : html`<div class="mini-empty">No services match.</div>`);
  };
  await draw();

  view.querySelector('input[type=search]').addEventListener('input', debounce((e) => { q = e.target.value; draw(); }, 150));
  view.querySelector('[data-act=archived]').addEventListener('change', (e) => { showArchived = e.target.checked; draw(); });
  catSel.addEventListener('change', () => { category = catSel.value; draw(); });
  on(view, 'click', '[data-act=add]', async () => { if (await openServiceForm()) draw(); });
  on(view, 'click', '[data-act=edit]', async (e, b) => { if (await openServiceForm(await getService(b.dataset.id))) draw(); });
  on(view, 'click', '[data-act=archive],[data-act=restore]', async (e, b) => {
    await setServiceArchived(b.dataset.id, b.dataset.act === 'archive');
    toast(b.dataset.act === 'archive' ? 'Service archived. It no longer appears in pickers.' : 'Service restored.');
    draw();
  });
  on(view, 'click', '[data-act=delete]', async (e, b) => {
    const sv = await getService(b.dataset.id);
    const ok = await confirmDialog({ title: `Delete ${sv.nameEn || sv.nameBn}?`, message: 'The service is removed from your library. Documents keep their own copy of the service lines.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    const r = await deleteService(sv.id);
    if (!r.ok) {
      const arch = await confirmDialog({ title: 'This service is used in documents', message: `It appears in ${r.usedIn.slice(0, 5).join(', ')}${r.usedIn.length > 5 ? '…' : ''}. Archive it instead, so it is hidden from pickers but history stays complete?`, confirmLabel: 'Archive instead' });
      if (arch) { await setServiceArchived(sv.id, true); toast('Service archived.'); }
    } else toast('Service deleted.');
    draw();
  });

  if (params.id === 'new') {
    const r = await openServiceForm();
    history.replaceState(null, '', '#/services');
    if (r) draw();
  }
}
