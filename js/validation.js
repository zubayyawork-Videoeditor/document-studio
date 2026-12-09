/**
 * validation.js — field rules shared by all forms.
 * Each rule returns an error message, or '' when the value is valid.
 */

export const rules = {
  required: (label = 'This field') => (v) => (String(v ?? '').trim() ? '' : `${label} is required.`),
  email: () => (v) => (!v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim()) ? '' : 'Enter a valid email address.'),
  phone: () => (v) => (!v || /^[+]?[0-9০-৯\s\-()]{6,20}$/.test(String(v).trim()) ? '' : 'Enter a valid phone number.'),
  url: () => (v) => (!v || /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(String(v).trim()) ? '' : 'Enter a valid website address.'),
  hexColor: () => (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? '' : 'Use a colour like #6D55A5.'),
  range: (min, max, label = 'Value') => (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? '' : `${label} must be between ${min} and ${max}.`;
  },
  maxLength: (n) => (v) => (String(v ?? '').length <= n ? '' : `Use ${n} characters or fewer.`),
  prefix: () => (v) => (/^[A-Za-z0-9]{1,10}$/.test(String(v || '')) ? '' : 'Use 1–10 letters or numbers, no spaces.'),
  numberFormat: () => (v) => (String(v || '').includes('{SEQ}') ? '' : 'The format must include {SEQ}.'),
};

/**
 * Validates a form element. `schema` maps field names to arrays of rules.
 * Marks invalid fields and focuses the first one. Returns true when valid.
 */
export function validateForm(form, schema) {
  let firstBad = null;
  for (const [name, fieldRules] of Object.entries(schema)) {
    const input = form.elements[name];
    if (!input) continue;
    const value = input.type === 'checkbox' ? input.checked : input.value;
    let msg = '';
    for (const rule of fieldRules) { msg = rule(value); if (msg) break; }
    setFieldError(input, msg);
    if (msg && !firstBad) firstBad = input;
  }
  if (firstBad) firstBad.focus();
  return !firstBad;
}

export function setFieldError(input, msg) {
  const field = input.closest('.field');
  if (!field) return;
  field.classList.toggle('has-error', !!msg);
  let el = field.querySelector('.error-text');
  if (!el) { el = document.createElement('div'); el.className = 'error-text'; field.appendChild(el); }
  el.textContent = msg || '';
  input.setAttribute('aria-invalid', msg ? 'true' : 'false');
}

/** Safe file name: "QT-2026-001-Client Name/Ltd" -> "QT-2026-001-Client-Name-Ltd". */
export function safeFileName(...parts) {
  return parts
    .filter(Boolean)
    .join('-')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|#%&{}$!'`@=+^~\[\];,]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120) || 'document';
}
