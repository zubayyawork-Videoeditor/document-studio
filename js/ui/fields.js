/**
 * fields.js — consistent form controls. Every helper returns an html`` value.
 * Ids are generated from the field name so labels are always linked.
 */
import { html, raw } from './dom.js';
import { icon } from './icons.js';

let uid = 0;
const nextId = (name) => `f-${name}-${++uid}`;

function wrap({ id, label, required, hint, cls = '' }, control) {
  return html`<div class="field ${cls}">
    ${label ? html`<label for="${id}">${label}${required ? html`<span class="req" aria-hidden="true">*</span>` : ''}</label>` : ''}
    ${control}
    ${hint ? html`<div class="hint">${hint}</div>` : ''}
    <div class="error-text" role="alert"></div>
  </div>`;
}

export function textField({ name, label, value = '', type = 'text', placeholder = '', required, hint, cls, attrs = '', lang }) {
  const id = nextId(name);
  return wrap({ id, label, required, hint, cls }, html`<input class="input" id="${id}" name="${name}" type="${type}" value="${value ?? ''}" placeholder="${placeholder}" ${required ? raw('required') : ''} ${lang ? raw(`lang="${lang}"`) : ''} ${raw(attrs)}>`);
}

export function textArea({ name, label, value = '', rows = 3, placeholder = '', required, hint, cls, lang }) {
  const id = nextId(name);
  return wrap({ id, label, required, hint, cls }, html`<textarea class="input" id="${id}" name="${name}" rows="${rows}" placeholder="${placeholder}" ${lang ? raw(`lang="${lang}"`) : ''}>${value ?? ''}</textarea>`);
}

export function selectField({ name, label, value, options, required, hint, cls }) {
  const id = nextId(name);
  const opts = Array.isArray(options) ? options : Object.entries(options).map(([v, l]) => ({ value: v, label: l }));
  return wrap({ id, label, required, hint, cls }, html`<select class="input" id="${id}" name="${name}">
    ${opts.map((o) => html`<option value="${o.value}" ${String(o.value) === String(value) ? raw('selected') : ''}>${o.label}</option>`)}
  </select>`);
}

export function numberField({ name, label, value = '', min, max, step = '1', suffix, required, hint, cls }) {
  const id = nextId(name);
  const input = html`<input class="input" id="${id}" name="${name}" type="number" inputmode="decimal" value="${value}" step="${step}" ${min !== undefined ? raw(`min="${min}"`) : ''} ${max !== undefined ? raw(`max="${max}"`) : ''}>`;
  return wrap({ id, label, required, hint, cls }, suffix ? html`<div class="input-group">${input}<span class="addon">${suffix}</span></div>` : input);
}

export function switchField({ name, label, checked, hint }) {
  return html`<div class="field">
    <label class="switch"><input type="checkbox" name="${name}" ${checked ? raw('checked') : ''}><span class="track"></span><span>${label}</span></label>
    ${hint ? html`<div class="hint">${hint}</div>` : ''}
  </div>`;
}

export function checkField({ name, label, checked }) {
  return html`<label class="check"><input type="checkbox" name="${name}" ${checked ? raw('checked') : ''}><span>${label}</span></label>`;
}

export function segmented({ name, label, value, options, cls }) {
  const opts = Array.isArray(options) ? options : Object.entries(options).map(([v, l]) => ({ value: v, label: l }));
  return html`<div class="field ${cls || ''}" role="radiogroup" aria-label="${label || name}">
    ${label ? html`<span class="field-label">${label}</span>` : ''}
    <div class="segmented">
      ${opts.map((o) => html`<label><input type="radio" name="${name}" value="${o.value}" ${String(o.value) === String(value) ? raw('checked') : ''}><span>${o.label}</span></label>`)}
    </div>
  </div>`;
}

export function colorField({ name, label, value, hint }) {
  const id = nextId(name);
  return wrap({ id, label, hint }, html`<div class="color-field" data-color-field>
    <input type="color" value="${value}" aria-label="${label} picker" data-color-picker>
    <input class="input" id="${id}" name="${name}" value="${value}" maxlength="7" data-color-text>
  </div>`);
}

/** Keeps colour picker and hex text field in sync inside `root`. */
export function bindColorFields(root) {
  root.querySelectorAll('[data-color-field]').forEach((wrapEl) => {
    const picker = wrapEl.querySelector('[data-color-picker]');
    const text = wrapEl.querySelector('[data-color-text]');
    picker.addEventListener('input', () => { text.value = picker.value.toUpperCase(); text.dispatchEvent(new Event('input', { bubbles: true })); });
    text.addEventListener('input', () => { if (/^#[0-9a-f]{6}$/i.test(text.value)) picker.value = text.value; });
  });
}

export function imageField({ name, label, value, hint, wide }) {
  const id = nextId(name);
  return html`<div class="field" data-image-field="${name}">
    <span class="field-label">${label}</span>
    <div class="image-upload">
      <div class="image-preview ${wide ? 'wide' : ''}" data-image-preview>${value ? html`<img src="${value}" alt="${label}">` : 'No image'}</div>
      <div class="stack" style="gap:8px">
        <div class="row">
          <label class="btn btn-sm" for="${id}">${icon('upload')} Upload</label>
          <input id="${id}" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" class="sr-only" data-image-input>
          <button type="button" class="btn btn-sm btn-ghost" data-image-remove ${value ? '' : raw('hidden')}>Remove</button>
        </div>
        ${hint ? html`<div class="hint">${hint}</div>` : ''}
      </div>
    </div>
  </div>`;
}

export function searchBox({ name = 'q', placeholder = 'Search', value = '' }) {
  return html`<div class="search">${icon('search')}<input class="input" type="search" name="${name}" placeholder="${placeholder}" value="${value}" aria-label="${placeholder}"></div>`;
}

export function badge(text, tone = '') {
  return html`<span class="badge ${tone ? 'badge-' + tone : ''}">${text}</span>`;
}

export function emptyState({ iconName = 'file', title, text, action }) {
  return html`<div class="empty">
    <div class="empty-icon">${icon(iconName)}</div>
    <h3>${title}</h3>
    ${text ? html`<p>${text}</p>` : ''}
    ${action || ''}
  </div>`;
}
