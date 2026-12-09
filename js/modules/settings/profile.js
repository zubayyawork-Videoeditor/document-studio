/**
 * Business Profile settings tab.
 */
import { html, mount, formData, readImageFile } from '../../ui/dom.js';
import { textField, textArea, imageField } from '../../ui/fields.js';
import { toast } from '../../ui/feedback.js';
import { rules, validateForm } from '../../validation.js';
import { getProfile, saveProfile } from '../../settings-data.js';

export const PROFILE_SCHEMA = {
  fullName: [rules.required('Full name')],
  brandName: [rules.required('Brand name')],
  email: [rules.email()],
  phone: [rules.phone()],
  whatsapp: [rules.phone()],
  website: [rules.url()],
};

/** Binds upload/remove behaviour of image fields; `images` holds current data URLs. */
export function bindImageFields(root, images, onChange) {
  root.querySelectorAll('[data-image-field]').forEach((wrap) => {
    const name = wrap.dataset.imageField;
    const input = wrap.querySelector('[data-image-input]');
    const preview = wrap.querySelector('[data-image-preview]');
    const removeBtn = wrap.querySelector('[data-image-remove]');
    const show = () => {
      preview.innerHTML = '';
      if (images[name]) { const img = new Image(); img.src = images[name]; img.alt = ''; preview.appendChild(img); }
      else preview.textContent = 'No image';
      removeBtn.hidden = !images[name];
    };
    input.addEventListener('change', async () => {
      try {
        images[name] = await readImageFile(input.files[0], name === 'signature' ? 600 : 800);
        show(); onChange && onChange();
      } catch (e) { toast(e.message, 'error'); }
      input.value = '';
    });
    removeBtn.addEventListener('click', () => { images[name] = null; show(); onChange && onChange(); });
  });
}

export async function render(el, ctx) {
  const p = await getProfile();
  const images = { logo: p.logo, signature: p.signature };

  mount(el, html`
  <form class="card" id="profile-form" novalidate>
    <div class="card-body">
      <div class="form-section">
        <h3>Identity</h3>
        <p class="section-desc">Shown in the header of every new quotation, invoice and receipt.</p>
        <div class="form-grid">
          ${textField({ name: 'fullName', label: 'Full name', value: p.fullName, required: true })}
          ${textField({ name: 'brandName', label: 'Brand name', value: p.brandName, required: true })}
          ${textField({ name: 'title', label: 'Professional title', value: p.title, cls: 'span-2', hint: 'For example: Video Editor | Social Media Content Strategist' })}
          ${textArea({ name: 'description', label: 'Business description', value: p.description, cls: 'span-2', rows: 2, hint: 'A short line about your work. Optional.' })}
        </div>
      </div>
      <div class="form-section">
        <h3>Contact information</h3>
        <p class="section-desc">Choose which of these appear on each document type in Design & Branding.</p>
        <div class="form-grid">
          ${textField({ name: 'email', label: 'Email', type: 'email', value: p.email })}
          ${textField({ name: 'phone', label: 'Phone', type: 'tel', value: p.phone })}
          ${textField({ name: 'whatsapp', label: 'WhatsApp', type: 'tel', value: p.whatsapp })}
          ${textField({ name: 'website', label: 'Website', value: p.website, placeholder: 'www.example.com' })}
          ${textArea({ name: 'address', label: 'Business address', value: p.address, cls: 'span-2', rows: 2 })}
        </div>
      </div>
      <div class="form-section">
        <h3>Logo and signature</h3>
        <p class="section-desc">Images are stored only in this browser. PNG with a transparent background looks best.</p>
        <div class="form-grid">
          ${imageField({ name: 'logo', label: 'Profile logo', value: p.logo, hint: 'Square or wide logo, at least 300 px.' })}
          ${imageField({ name: 'signature', label: 'Signature image (optional)', value: p.signature, wide: true, hint: 'Signature on a white or transparent background.' })}
          ${textField({ name: 'signatureName', label: 'Name under signature', value: p.signatureName })}
        </div>
      </div>
    </div>
    <div class="card-foot">
      <button type="button" class="btn" data-reset>Discard changes</button>
      <button type="submit" class="btn btn-primary">Save profile</button>
    </div>
  </form>`);

  const form = el.querySelector('#profile-form');
  form.addEventListener('input', () => ctx.markDirty());
  bindImageFields(form, images, () => ctx.markDirty());
  form.querySelector('[data-reset]').addEventListener('click', () => { ctx.markClean(); render(el, ctx); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validateForm(form, PROFILE_SCHEMA)) { toast('Please fix the highlighted fields.', 'warning'); return; }
    const data = formData(form);
    const next = { ...p, ...trimAll(data), logo: images.logo, signature: images.signature };
    await saveProfile(next);
    ctx.markClean();
    toast('Business profile saved.');
  });
}

export function trimAll(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
}
