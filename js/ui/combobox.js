/**
 * combobox.js — searchable dropdown used for picking clients and services.
 *
 * createCombobox(container, {
 *   items: [{ value, label, sub, search }],
 *   value, placeholder,
 *   onSelect(item),
 *   action: { label, onClick }   // optional "Add new…" row
 * })
 * Keyboard: ↑/↓ to move, Enter to choose, Esc to close.
 */
import { esc } from './dom.js';

export function createCombobox(container, opts) {
  const state = { items: opts.items || [], active: 0, filtered: [], value: opts.value ?? null };
  container.classList.add('combo');
  container.innerHTML = `
    <input class="input" type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off"
      placeholder="${esc(opts.placeholder || 'Search…')}">
    <div class="combo-list" role="listbox"></div>`;
  const input = container.querySelector('input');
  const list = container.querySelector('.combo-list');
  const listId = 'cb-' + Math.random().toString(36).slice(2, 8);
  list.id = listId;
  input.setAttribute('aria-controls', listId);

  const current = () => state.items.find((i) => String(i.value) === String(state.value));
  const showValue = () => { const c = current(); input.value = c ? c.label : ''; };

  function filter(q) {
    const s = q.trim().toLowerCase();
    state.filtered = !s ? state.items.slice(0, 200)
      : state.items.filter((i) => (i.search || `${i.label} ${i.sub || ''}`).toLowerCase().includes(s)).slice(0, 200);
    state.active = 0;
    renderList();
  }

  function renderList() {
    const rows = state.filtered.map((i, idx) => `
      <div class="combo-option ${idx === state.active ? 'active' : ''}" role="option" data-idx="${idx}" aria-selected="${idx === state.active}">
        ${esc(i.label)}${i.sub ? `<span class="sub">${esc(i.sub)}</span>` : ''}
      </div>`).join('');
    list.innerHTML = (rows || '<div class="combo-empty">No matches</div>') +
      (opts.action ? `<div class="combo-action"><div class="combo-option" data-action role="option">${esc(opts.action.label)}</div></div>` : '');
  }

  function open() { container.classList.add('open'); input.setAttribute('aria-expanded', 'true'); filter(''); }
  function close() { container.classList.remove('open'); input.setAttribute('aria-expanded', 'false'); showValue(); }
  function choose(item) {
    state.value = item.value;
    close();
    if (opts.onSelect) opts.onSelect(item);
  }

  input.addEventListener('focus', open);
  input.addEventListener('input', () => { container.classList.add('open'); filter(input.value); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!container.classList.contains('open')) open(); state.active = Math.min(state.active + 1, state.filtered.length - 1); renderList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); state.active = Math.max(state.active - 1, 0); renderList(); }
    else if (e.key === 'Enter') { if (container.classList.contains('open') && state.filtered[state.active]) { e.preventDefault(); choose(state.filtered[state.active]); } }
    else if (e.key === 'Escape') { close(); }
  });
  list.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const opt = e.target.closest('.combo-option');
    if (!opt) return;
    if (opt.hasAttribute('data-action')) { const typed = input.value.trim(); const cur = current(); close(); opts.action.onClick(cur && cur.label === typed ? '' : typed); return; }
    choose(state.filtered[Number(opt.dataset.idx)]);
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
  showValue();

  return {
    setItems(items) { state.items = items; showValue(); },
    setValue(v) { state.value = v; showValue(); },
    getValue() { return state.value; },
    focus() { input.focus(); },
  };
}
