/**
 * dom.js — tiny helpers for safe HTML rendering.
 *
 * `html` is a tagged template that escapes every interpolated value unless it
 * is wrapped with raw(). Arrays are joined. This keeps user-entered text
 * (client names, notes) from ever being interpreted as HTML.
 */

const RAW = Symbol('raw');

export function raw(str) { return { [RAW]: true, value: String(str ?? '') }; }

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function render(v) {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(render).join('');
  if (typeof v === 'object' && v[RAW]) return v.value;
  return esc(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return raw(out);
}

/** Converts an html`` result (or string) into a DOM fragment / element. */
export function toNode(markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = (typeof markup === 'object' && markup[RAW] ? markup.value : String(markup)).trim();
  return tpl.content.childElementCount === 1 && tpl.content.childNodes.length === 1
    ? tpl.content.firstElementChild
    : tpl.content;
}

export function mount(el, markup) {
  el.innerHTML = typeof markup === 'object' && markup[RAW] ? markup.value : String(markup);
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Event delegation: on(root, 'click', '[data-action=save]', handler). */
export function on(root, type, selector, handler) {
  const fn = (e) => {
    const target = e.target.closest(selector);
    if (target && root.contains(target)) handler(e, target);
  };
  root.addEventListener(type, fn);
  return () => root.removeEventListener(type, fn);
}

export function debounce(fn, ms = 300) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** Reads a form into a plain object. Checkboxes become booleans. */
export function formData(form) {
  const out = {};
  for (const el of Array.from(form.elements)) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

/** Reads an image file, scales it down to fit `max` px and returns a data URL. */
export function readImageFile(file, max = 800) {
  return new Promise((resolve, reject) => {
    if (!file) { resolve(null); return; }
    if (!/^image\/(png|jpe?g|webp|svg\+xml|gif)$/.test(file.type)) { reject(new Error('Please choose a PNG, JPG, WEBP or SVG image.')); return; }
    if (file.size > 8 * 1024 * 1024) { reject(new Error('The image is larger than 8 MB. Please choose a smaller file.')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The image could not be read.'));
    reader.onload = () => {
      if (file.type === 'image/svg+xml') { resolve(reader.result); return; }
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('The image could not be opened.'));
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Saves a generated file. In a normal browser this triggers a download.
 * Inside the Claude preview (sandboxed frame) it uses the platform's
 * downloads capability, which asks the viewer to confirm.
 * Resolves true when the file was handed to the browser, false if declined.
 */
export async function downloadBlob(blob, filename) {
  if (window.claude && typeof window.claude.use === 'function') {
    const downloads = await window.claude.use('downloads').catch(() => null);
    if (downloads) {
      try { await downloads.save({ filename, data: blob }); return true; }
      catch (e) { if (e && e.code === 'declined') return false; throw new Error(e && e.message ? e.message : 'The file could not be saved here.'); }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}
