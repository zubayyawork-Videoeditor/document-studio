/**
 * line-items.js — the dynamic service & pricing table used by quotations
 * and invoices. Add, remove, reorder (buttons or Alt+↑/↓), edit, pick from
 * the service library, or type a custom item.
 *
 * Editing a line never changes the saved service in the library.
 */
import { esc } from './dom.js';
import { createCombobox } from './combobox.js';
import { lineTotals, toMinor, fromMinor, toQty } from '../calculations.js';
import { formatMoney } from '../localization.js';
import { serviceName, UNITS } from '../services-data.js';
import { emptyItem } from '../documents-data.js';
import { icon } from './icons.js';

/**
 * mountLineItems(container, {
 *   items, services, getLang(), getCurrency(), onChange(items), readOnly, onAddService()
 * })
 */
export function mountLineItems(container, opts) {
  let items = opts.items.map((i) => ({ ...i }));
  const svcItems = () => opts.services.filter((s) => !s.archived).map((s) => ({
    value: s.id,
    label: serviceName(s, opts.getLang()),
    sub: [opts.getLang() === 'bn' ? s.nameEn : s.nameBn, s.rate ? formatMoney(s.rate, { currency: s.currency }) + ' / ' + s.unit : s.unit].filter(Boolean).join(' · '),
    search: `${s.nameEn} ${s.nameBn} ${s.category} ${s.id}`,
  }));

  const emit = () => opts.onChange(items.map((i) => ({ ...i })));

  function rowHtml(it, idx) {
    const lt = lineTotals(it);
    const ro = opts.readOnly ? 'disabled' : '';
    const dType = it.discount?.type || 'percent';
    const dVal = it.discount?.value ? (dType === 'fixed' ? fromMinor(it.discount.value) : it.discount.value) : '';
    return `<div class="li-row" data-idx="${idx}" data-id="${esc(it.id)}">
      <div class="li-head">
        <span class="li-num">${idx + 1}</span>
        <div class="li-picker" data-picker></div>
        <div class="li-tools">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-li="up" ${idx === 0 || opts.readOnly ? 'disabled' : ''} aria-label="Move item ${idx + 1} up" title="Move up (Alt+↑)">${icon('chevronUp').value}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-li="down" ${idx === items.length - 1 || opts.readOnly ? 'disabled' : ''} aria-label="Move item ${idx + 1} down" title="Move down (Alt+↓)">${icon('chevronDown').value}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm li-del" data-li="remove" ${opts.readOnly ? 'disabled' : ''} aria-label="Remove item ${idx + 1}" title="Remove">${icon('trash').value}</button>
        </div>
      </div>
      <div class="li-grid">
        <div class="field li-name"><label>Item name</label><input class="input" data-f="name" value="${esc(it.name)}" placeholder="Service name" ${ro}></div>
        <div class="field li-desc"><label>Description</label><textarea class="input" data-f="description" rows="2" placeholder="What is included (optional)" ${ro}>${esc(it.description)}</textarea></div>
        <div class="field"><label>Quantity</label><input class="input" data-f="quantity" type="number" step="any" min="0" inputmode="decimal" value="${esc(it.quantity)}" ${ro}></div>
        <div class="field"><label>Unit</label><input class="input" data-f="unit" value="${esc(it.unit)}" list="li-units" ${ro}></div>
        <div class="field"><label>Unit price</label><input class="input" data-f="unitPrice" type="number" step="0.01" min="0" inputmode="decimal" value="${it.unitPrice ? fromMinor(it.unitPrice) : ''}" placeholder="0.00" ${ro}></div>
        <div class="field"><label>Discount</label><div class="input-group">
          <input class="input" data-f="discValue" type="number" step="any" min="0" inputmode="decimal" value="${esc(dVal)}" placeholder="0" ${ro}>
          <select class="input li-dtype" data-f="discType" aria-label="Discount type" ${ro}><option value="percent" ${dType === 'percent' ? 'selected' : ''}>%</option><option value="fixed" ${dType === 'fixed' ? 'selected' : ''}>Fixed</option></select>
        </div></div>
        <div class="field li-total"><label>Line total</label><div class="li-total-val num" data-total>${esc(formatMoney(lt.total, { currency: opts.getCurrency() }))}</div></div>
      </div>
    </div>`;
  }

  function render(focusIdx = null, focusSel = null) {
    container.innerHTML = `<datalist id="li-units">${UNITS.map((u) => `<option value="${u}">`).join('')}</datalist>
      <div class="li-list">${items.map(rowHtml).join('')}</div>
      ${opts.readOnly ? '' : `<div class="row" style="margin-top:12px">
        <button type="button" class="btn btn-soft" data-li="add">${icon('plus').value} Add item</button>
        <button type="button" class="btn btn-ghost" data-li="add-service">${icon('services').value} New library service</button>
      </div>`}`;
    container.querySelectorAll('.li-row').forEach((row) => {
      const idx = Number(row.dataset.idx);
      if (opts.readOnly) { row.querySelector('[data-picker]').remove(); return; }
      createCombobox(row.querySelector('[data-picker]'), {
        items: svcItems(),
        value: items[idx].serviceId,
        placeholder: 'Choose from service library…',
        onSelect: (sel) => {
          const s = opts.services.find((x) => x.id === sel.value);
          if (!s) return;
          items[idx] = {
            ...items[idx],
            serviceId: s.id,
            name: serviceName(s, opts.getLang()),
            description: s.description || items[idx].description,
            unit: s.unit,
            unitPrice: s.rate || items[idx].unitPrice,
          };
          render(idx, '[data-f=quantity]');
          emit();
        },
      });
    });
    if (focusIdx !== null) {
      const target = container.querySelector(`.li-row[data-idx="${focusIdx}"] ${focusSel || '[data-f=name]'}`);
      if (target) target.focus();
    }
  }

  function readRow(row) {
    const idx = Number(row.dataset.idx);
    const v = (f) => row.querySelector(`[data-f=${f}]`).value;
    const dType = v('discType');
    const dRaw = v('discValue');
    items[idx] = {
      ...items[idx],
      name: v('name'),
      description: v('description'),
      quantity: toQty(v('quantity')),
      unit: v('unit'),
      unitPrice: toMinor(v('unitPrice')),
      discount: dRaw && Number(dRaw) > 0 ? { type: dType, value: dType === 'fixed' ? toMinor(dRaw) : Math.min(Number(dRaw), 100) } : null,
    };
    row.querySelector('[data-total]').textContent = formatMoney(lineTotals(items[idx]).total, { currency: opts.getCurrency() });
  }

  const move = (idx, dir) => {
    const j = idx + dir;
    if (j < 0 || j >= items.length) return;
    [items[idx], items[j]] = [items[j], items[idx]];
    render(j, '[data-li=' + (dir < 0 ? 'up' : 'down') + ']');
    emit();
  };

  container.addEventListener('input', (e) => {
    const row = e.target.closest('.li-row');
    if (row && e.target.matches('[data-f]')) { readRow(row); emit(); }
  });
  container.addEventListener('change', (e) => {
    const row = e.target.closest('.li-row');
    if (row && e.target.matches('select[data-f]')) { readRow(row); emit(); }
  });
  container.addEventListener('keydown', (e) => {
    const row = e.target.closest('.li-row');
    if (!row || !e.altKey) return;
    if (e.key === 'ArrowUp') { e.preventDefault(); move(Number(row.dataset.idx), -1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); move(Number(row.dataset.idx), 1); }
  });
  container.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-li]');
    if (!b || b.disabled) return;
    const row = b.closest('.li-row');
    const idx = row ? Number(row.dataset.idx) : -1;
    const act = b.dataset.li;
    if (act === 'add') { items.push(emptyItem()); render(items.length - 1); emit(); }
    if (act === 'remove') {
      items.splice(idx, 1);
      if (!items.length) items.push(emptyItem());
      render(Math.min(idx, items.length - 1));
      emit();
    }
    if (act === 'up') move(idx, -1);
    if (act === 'down') move(idx, 1);
    if (act === 'add-service' && opts.onAddService) {
      const s = await opts.onAddService();
      if (s) {
        opts.services.push(s);
        const blank = items.findIndex((i) => !i.name && !i.unitPrice);
        const line = { ...emptyItem(), serviceId: s.id, name: serviceName(s, opts.getLang()), description: s.description, unit: s.unit, unitPrice: s.rate };
        if (blank >= 0) items[blank] = { ...line, id: items[blank].id }; else items.push(line);
        render(); emit();
      }
    }
  });

  render();

  return {
    /** Language changed: swap names that still match the library name. */
    relabel(oldLang, newLang) {
      items = items.map((it) => {
        const s = it.serviceId && opts.services.find((x) => x.id === it.serviceId);
        if (s && it.name === serviceName(s, oldLang)) return { ...it, name: serviceName(s, newLang) };
        return it;
      });
      render(); emit();
    },
    refreshTotals() { container.querySelectorAll('.li-row').forEach(readRow); },
    getItems: () => items.map((i) => ({ ...i })),
  };
}
