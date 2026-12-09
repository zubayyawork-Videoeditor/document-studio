/**
 * Design & Branding settings tab — a separate template for quotations,
 * invoices and receipts. "Reset to default" restores the factory template,
 * which therefore always stays available.
 *
 * The preview on the right is the real template and page engine rendering
 * sample content, so it matches exported documents exactly (English or Bangla).
 * Saved changes apply to drafts; sent, issued and receipted documents keep the
 * design frozen with them.
 */
import { html, mount, formData, raw } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { selectField, segmented, colorField, bindColorFields, numberField, checkField, textField } from '../../ui/fields.js';
import { toast, confirmDialog } from '../../ui/feedback.js';
import { rules, validateForm } from '../../validation.js';
import { getTemplates, saveTemplate, getProfile, getPreferences, getPaymentMethods } from '../../settings-data.js';
import { defaultTemplate, DOC_TYPES, DOC_TYPE_LABELS, SECTION_LABELS, TEMPLATE_VERSION } from '../../defaults.js';
import { renderPages } from '../../templates/index.js';
import { showScaled } from '../../templates/template-engine.js';
import { designSample } from '../../templates/design-samples.js';

const FONTS = { inter: 'Inter + Noto Sans Bengali', noto: 'Noto Sans Bengali (all text)', system: 'System sans-serif' };

let currentType = 'quotation';
let previewLang = 'en';

function readConfig(form, base) {
  const d = formData(form);
  return {
    ...base,
    version: TEMPLATE_VERSION,
    primaryColor: d.primaryColor.toUpperCase(),
    accentColor: d.accentColor.toUpperCase(),
    textColor: d.textColor.toUpperCase(),
    font: d.font,
    bodySize: d.bodySize,
    headerLayout: d.headerLayout,
    logoSize: d.logoSize,
    footerLayout: d.footerLayout,
    footerText: { en: String(d.footerTextEn || '').trim(), bn: String(d.footerTextBn || '').trim() },
    tableStyle: d.tableStyle,
    tableHead: d.tableHead,
    columns: { sl: !!d.col_sl, unit: !!d.col_unit },
    pageSize: d.pageSize,
    margins: { top: +d.mTop, right: +d.mRight, bottom: +d.mBottom, left: +d.mLeft },
    showLogo: !!d.showLogo,
    showTagline: !!d.showTagline,
    showSignature: !!d.showSignature,
    signatureCaption: { en: String(d.sigEn || '').trim(), bn: String(d.sigBn || '').trim() },
    contact: Object.fromEntries(Object.keys(base.contact).map((k) => [k, !!d['contact_' + k]])),
    sections: Object.fromEntries(Object.keys(base.sections).map((k) => [k, !!d['section_' + k]])),
  };
}

/** Off-screen host where sample pages are laid out at full size. */
function measureHost() {
  let h = document.getElementById('design-measure');
  if (!h) { h = document.createElement('div'); h.id = 'design-measure'; h.className = 'doc-measure'; document.body.appendChild(h); }
  return h;
}

export async function render(el, ctx) {
  const [templates, profile, prefs, methods] = await Promise.all([getTemplates(), getProfile(), getPreferences(), getPaymentMethods()]);
  let cfg = templates[currentType];
  const isTable = currentType !== 'receipt';

  mount(el, html`
    <div class="row" style="margin-bottom:16px;justify-content:space-between">
      ${segmented({ name: 'docType', value: currentType, options: DOC_TYPE_LABELS })}
      <span class="muted small">Each document type has its own design. Sent and issued documents keep the design they were sent with.</span>
    </div>
    <div class="design-layout">
      <form class="card" id="design-form" novalidate>
        <div class="card-body">
          <div class="form-section">
            <h3>Colours and font</h3>
            <div class="form-grid form-grid-3">
              ${colorField({ name: 'primaryColor', label: 'Primary colour', value: cfg.primaryColor })}
              ${colorField({ name: 'accentColor', label: 'Accent colour', value: cfg.accentColor, hint: 'Used for table headings and highlight boxes.' })}
              ${colorField({ name: 'textColor', label: 'Text colour', value: cfg.textColor })}
            </div>
            <div class="form-grid" style="margin-top:16px">
              ${selectField({ name: 'font', label: 'Document font', value: cfg.font, options: FONTS, hint: 'Bangla text always uses Noto Sans Bengali for correct conjuncts.' })}
              ${segmented({ name: 'bodySize', label: 'Body text size', value: cfg.bodySize, options: { small: 'Small', normal: 'Normal', large: 'Large' } })}
            </div>
          </div>
          <div class="form-section">
            <h3>Header and logo</h3>
            <p class="section-desc">The logo, signature image and contact details come from the <a href="#/settings/profile">Business profile</a>.</p>
            <div class="stack" style="gap:16px">
              ${segmented({ name: 'headerLayout', label: 'Header layout', value: cfg.headerLayout, options: { classic: 'Classic', centered: 'Centered', band: 'Colour band' } })}
              ${segmented({ name: 'logoSize', label: 'Logo size', value: cfg.logoSize, options: { small: 'Small', medium: 'Medium', large: 'Large' } })}
              <div class="row" style="gap:24px">
                ${checkField({ name: 'showLogo', label: 'Show logo', checked: cfg.showLogo })}
                ${checkField({ name: 'showTagline', label: 'Show professional title', checked: cfg.showTagline })}
              </div>
              <div><span class="field-label">Contact details in the header</span>
                <div class="row" style="gap:24px">
                  ${Object.keys(cfg.contact).map((k) => checkField({ name: 'contact_' + k, label: { email: 'Email', phone: 'Phone', whatsapp: 'WhatsApp', website: 'Website', address: 'Address' }[k], checked: cfg.contact[k] }))}
                </div></div>
            </div>
          </div>
          <div class="form-section">
            <h3>Table layout</h3>
            <div class="stack" style="gap:16px">
              ${segmented({ name: 'tableStyle', label: 'Table style', value: cfg.tableStyle, options: { lined: 'Lined', striped: 'Striped', bordered: 'Bordered', minimal: 'Minimal' } })}
              ${segmented({ name: 'tableHead', label: 'Heading row', value: cfg.tableHead, options: { accent: 'Light (accent colour)', primary: 'Solid (primary colour)' } })}
              ${isTable ? html`<div class="row" style="gap:24px">
                ${checkField({ name: 'col_sl', label: 'Serial number column', checked: cfg.columns.sl })}
                ${checkField({ name: 'col_unit', label: 'Unit column', checked: cfg.columns.unit })}
              </div>` : html`<input type="hidden" name="col_sl" value="${cfg.columns.sl ? 'on' : ''}"><input type="hidden" name="col_unit" value="${cfg.columns.unit ? 'on' : ''}">`}
            </div>
          </div>
          <div class="form-section">
            <h3>Footer</h3>
            <div class="stack" style="gap:16px">
              ${segmented({ name: 'footerLayout', label: 'Footer layout', value: cfg.footerLayout, options: { contact: 'Contact details', simple: 'Own line', minimal: 'Page number only' } })}
              <div class="form-grid" data-footer-text>
                ${textField({ name: 'footerTextEn', label: 'Footer line (English)', value: cfg.footerText.en, placeholder: 'Thank you for your business.' })}
                ${textField({ name: 'footerTextBn', label: 'Footer line (Bangla)', value: cfg.footerText.bn, placeholder: 'আপনার সাথে কাজ করতে পেরে আমরা আনন্দিত।', lang: 'bn' })}
              </div>
            </div>
          </div>
          <div class="form-section">
            <h3>Signature</h3>
            <div class="stack" style="gap:16px">
              ${checkField({ name: 'showSignature', label: 'Show signature block', checked: cfg.showSignature })}
              <div class="form-grid">
                ${textField({ name: 'sigEn', label: 'Caption (English)', value: cfg.signatureCaption.en, placeholder: 'Authorized Signature' })}
                ${textField({ name: 'sigBn', label: 'Caption (Bangla)', value: cfg.signatureCaption.bn, placeholder: 'অনুমোদিত স্বাক্ষর', lang: 'bn' })}
              </div>
            </div>
          </div>
          <div class="form-section">
            <h3>Page</h3>
            <div class="stack" style="gap:16px">
              ${segmented({ name: 'pageSize', label: 'Page size', value: cfg.pageSize, options: { A4: 'A4 (210 × 297 mm)', Letter: 'Letter' } })}
              <div><span class="field-label">Margins in millimetres, between 8 and 30</span>
              <div class="form-grid form-grid-4">
                ${numberField({ name: 'mTop', label: 'Top', value: cfg.margins.top, min: 8, max: 30, suffix: 'mm' })}
                ${numberField({ name: 'mRight', label: 'Right', value: cfg.margins.right, min: 8, max: 30, suffix: 'mm' })}
                ${numberField({ name: 'mBottom', label: 'Bottom', value: cfg.margins.bottom, min: 8, max: 30, suffix: 'mm' })}
                ${numberField({ name: 'mLeft', label: 'Left', value: cfg.margins.left, min: 8, max: 30, suffix: 'mm' })}
              </div></div>
            </div>
          </div>
          <div class="form-section">
            <h3>Optional sections</h3>
            <p class="section-desc">Hidden sections are left out of this document type even when they have content.</p>
            <div class="form-grid">
              ${Object.keys(cfg.sections).map((k) => checkField({ name: 'section_' + k, label: SECTION_LABELS[k], checked: cfg.sections[k] }))}
            </div>
          </div>
        </div>
        <div class="card-foot" style="justify-content:space-between">
          <div class="row">
            <button type="button" class="btn" data-act="reset">${icon('refresh')} Reset to default</button>
            <button type="button" class="btn btn-ghost" data-act="copy">Apply to all types</button>
          </div>
          <button type="submit" class="btn btn-primary">Save ${DOC_TYPE_LABELS[currentType].toLowerCase()} design</button>
        </div>
      </form>
      <aside class="sample-wrap">
        <div class="row" style="justify-content:space-between;margin-bottom:8px">
          <span class="small muted">Live preview, sample content</span>
          ${segmented({ name: 'previewLang', value: previewLang, options: { en: 'English', bn: 'বাংলা' } })}
        </div>
        <div class="doc-preview design-preview" id="design-sample" aria-live="polite"></div>
        <div class="small muted" id="design-pages" style="margin-top:6px"></div>
      </aside>
    </div>`);

  const form = el.querySelector('#design-form');
  const sampleEl = el.querySelector('#design-sample');
  const pagesNote = el.querySelector('#design-pages');
  bindColorFields(form);

  let drawId = 0;
  const draw = async () => {
    const id = ++drawId;
    const { doc, extra } = designSample(currentType, previewLang);
    const rctx = {
      profile, template: cfg, prefs: { dateFormat: prefs.dateFormat, bnTitles: prefs.bnTitles },
      paymentMethods: methods.filter((m) => m.enabled).slice(0, 2), client: doc.client, ...extra,
    };
    try {
      const pages = await renderPages(doc, rctx, measureHost());
      if (id !== drawId || !sampleEl.isConnected) return;
      const width = Math.max(220, Math.min(sampleEl.clientWidth - 32, 420));
      showScaled(sampleEl, pages, width);
      pagesNote.textContent = `${pages.length} page${pages.length > 1 ? 's' : ''} · ${cfg.pageSize === 'Letter' ? 'Letter' : 'A4'}`;
    } catch (e) {
      console.error(e);
      pagesNote.textContent = `Preview failed: ${e.message}`;
    }
  };
  const footerFields = el.querySelector('[data-footer-text]');
  const syncFooter = () => { footerFields.hidden = formData(form).footerLayout !== 'simple'; };
  syncFooter();
  let timer = null;
  const refresh = () => {
    syncFooter();
    const ok = ['primaryColor', 'accentColor', 'textColor'].every((n) => /^#[0-9a-f]{6}$/i.test(form.elements[n].value));
    const m = ['mTop', 'mRight', 'mBottom', 'mLeft'].every((n) => { const v = +form.elements[n].value; return v >= 8 && v <= 30; });
    if (!ok || !m) return;
    cfg = readConfig(form, cfg);
    clearTimeout(timer);
    timer = setTimeout(draw, 150);
  };
  draw();
  el.querySelectorAll('input[name=previewLang]').forEach((r) => r.addEventListener('change', () => { previewLang = r.value; draw(); }));
  form.addEventListener('input', () => { ctx.markDirty(); refresh(); });
  form.addEventListener('change', refresh);

  el.querySelectorAll('input[name=docType]').forEach((r) => r.addEventListener('change', async () => {
    if (ctx.dirty) {
      const ok = await confirmDialog({ title: 'Discard unsaved design changes?', message: `Your changes to the ${DOC_TYPE_LABELS[currentType].toLowerCase()} design are not saved yet.`, confirmLabel: 'Discard', danger: true, cancelLabel: 'Keep editing' });
      if (!ok) { el.querySelector(`input[name=docType][value=${currentType}]`).checked = true; return; }
    }
    currentType = r.value; ctx.markClean(); render(el, ctx);
  }));

  const schema = {
    primaryColor: [rules.hexColor()], accentColor: [rules.hexColor()], textColor: [rules.hexColor()],
    mTop: [rules.range(8, 30, 'Top margin')], mRight: [rules.range(8, 30, 'Right margin')],
    mBottom: [rules.range(8, 30, 'Bottom margin')], mLeft: [rules.range(8, 30, 'Left margin')],
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validateForm(form, schema)) { toast('Please fix the highlighted fields.', 'warning'); return; }
    cfg = readConfig(form, cfg);
    await saveTemplate(currentType, cfg);
    ctx.markClean();
    toast(`${DOC_TYPE_LABELS[currentType]} design saved.`);
  });

  form.querySelector('[data-act=reset]').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Reset to the default design?', message: `The ${DOC_TYPE_LABELS[currentType].toLowerCase()} design returns to the original Business Document Studio template. Issued documents are not affected.`, confirmLabel: 'Reset' });
    if (!ok) return;
    await saveTemplate(currentType, defaultTemplate(currentType));
    ctx.markClean(); toast('Default design restored.'); render(el, ctx);
  });

  form.querySelector('[data-act=copy]').addEventListener('click', async () => {
    if (!validateForm(form, schema)) return;
    const ok = await confirmDialog({ title: 'Apply this design to all document types?', message: 'Colours, font, text size, header, table, footer, signature, margins and page size are copied to quotations, invoices and receipts. Each type keeps its own optional-section choices.', confirmLabel: 'Apply to all' });
    if (!ok) return;
    cfg = readConfig(form, cfg);
    const all = await getTemplates();
    for (const t of DOC_TYPES) {
      const { sections } = all[t];
      await saveTemplate(t, { ...cfg, sections: t === currentType ? cfg.sections : sections });
    }
    ctx.markClean(); toast('Design applied to all document types.');
  });
}
