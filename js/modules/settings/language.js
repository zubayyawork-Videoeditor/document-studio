/**
 * Language & Documents settings tab — defaults for new documents.
 * Each document still has its own language selector; these are the defaults.
 */
import { html, mount, formData } from '../../ui/dom.js';
import { selectField, segmented, numberField } from '../../ui/fields.js';
import { toast } from '../../ui/feedback.js';
import { rules, validateForm } from '../../validation.js';
import { getPreferences, savePreferences } from '../../settings-data.js';
import { CURRENCIES } from '../../defaults.js';
import { DICT, formatMoney, formatDate, todayISO, setLastLanguage } from '../../localization.js';

function examples(prefs) {
  const today = todayISO();
  const en = { lang: 'en', format: prefs.dateFormat, currency: prefs.defaultCurrency };
  const bn = { lang: 'bn', bnNumerals: prefs.bnNumerals, format: prefs.dateFormat, currency: prefs.defaultCurrency };
  return html`<div class="table-wrap"><table class="table">
    <thead><tr><th></th><th>English document</th><th>বাংলা ডকুমেন্ট</th></tr></thead>
    <tbody>
      <tr><td class="muted">Title</td><td>${DICT[prefs.bnTitles.quotation].en}</td><td lang="bn">${DICT[prefs.bnTitles.quotation].bn} · ${DICT[prefs.bnTitles.invoice].bn} · ${DICT[prefs.bnTitles.receipt].bn}</td></tr>
      <tr><td class="muted">Date</td><td>${formatDate(today, en)}</td><td lang="bn">${formatDate(today, bn)}</td></tr>
      <tr><td class="muted">Amount</td><td class="num">${formatMoney(12500050, en)}</td><td class="num" lang="bn">${formatMoney(12500050, bn)}</td></tr>
      <tr><td class="muted">Label</td><td>${DICT.outstanding.en}</td><td lang="bn">${DICT.outstanding.bn}</td></tr>
    </tbody></table></div>`;
}

export async function render(el, ctx) {
  const prefs = await getPreferences();

  mount(el, html`
  <form class="card" id="lang-form" novalidate>
    <div class="card-body">
      <div class="form-section">
        <h3>Document language</h3>
        <p class="section-desc">The default for new documents. You can still choose English or বাংলা on every document.</p>
        <div class="stack" style="gap:16px">
          ${segmented({ name: 'defaultLanguage', label: 'Default document language', value: prefs.defaultLanguage, options: { en: 'English', bn: 'বাংলা' } })}
          ${segmented({ name: 'bnNumerals', label: 'Numbers in Bangla documents', value: prefs.bnNumerals, options: { bn: 'বাংলা সংখ্যা (১২৩)', en: 'English digits (123)' } })}
        </div>
      </div>
      <div class="form-section">
        <h3>Bangla document titles</h3>
        <p class="section-desc">Choose the wording printed at the top of Bangla documents.</p>
        <div class="form-grid form-grid-3">
          ${selectField({ name: 'bnTitle_quotation', label: 'Quotation', value: prefs.bnTitles.quotation, options: [{ value: 'quotation', label: DICT.quotation.bn }, { value: 'quotationAlt', label: DICT.quotationAlt.bn }] })}
          ${selectField({ name: 'bnTitle_invoice', label: 'Invoice', value: prefs.bnTitles.invoice, options: [{ value: 'invoice', label: DICT.invoice.bn }, { value: 'invoiceAlt', label: DICT.invoiceAlt.bn }] })}
          ${selectField({ name: 'bnTitle_receipt', label: 'Payment receipt', value: prefs.bnTitles.receipt, options: [{ value: 'receipt', label: DICT.receipt.bn }, { value: 'receiptAlt', label: DICT.receiptAlt.bn }] })}
        </div>
      </div>
      <div class="form-section">
        <h3>Currency, dates and terms</h3>
        <div class="form-grid">
          ${selectField({ name: 'defaultCurrency', label: 'Default currency', value: prefs.defaultCurrency, options: Object.entries(CURRENCIES).map(([k, c]) => ({ value: k, label: `${k} (${c.symbol}) — ${c.name}` })) })}
          ${selectField({ name: 'dateFormat', label: 'Date format', value: prefs.dateFormat, options: { 'DD MMM YYYY': '09 Dec 2026', 'DD/MM/YYYY': '09/12/2026', 'YYYY-MM-DD': '2026-12-09' } })}
          ${numberField({ name: 'quotationValidityDays', label: 'Quotations valid for', value: prefs.quotationValidityDays, min: 1, max: 365, suffix: 'days' })}
          ${numberField({ name: 'invoiceDueDays', label: 'Invoices due after', value: prefs.invoiceDueDays, min: 0, max: 365, suffix: 'days' })}
          ${numberField({ name: 'backupReminderDays', label: 'Remind me to back up after', value: prefs.backupReminderDays, min: 1, max: 90, suffix: 'days' })}
        </div>
      </div>
      <div class="form-section">
        <h3>Preview</h3>
        <div id="lang-examples">${examples(prefs)}</div>
      </div>
    </div>
    <div class="card-foot"><button type="submit" class="btn btn-primary">Save preferences</button></div>
  </form>`);

  const form = el.querySelector('#lang-form');
  const read = () => {
    const d = formData(form);
    return {
      ...prefs,
      defaultLanguage: d.defaultLanguage,
      bnNumerals: d.bnNumerals,
      defaultCurrency: d.defaultCurrency,
      dateFormat: d.dateFormat,
      quotationValidityDays: Number(d.quotationValidityDays),
      invoiceDueDays: Number(d.invoiceDueDays),
      backupReminderDays: Number(d.backupReminderDays),
      bnTitles: { quotation: d.bnTitle_quotation, invoice: d.bnTitle_invoice, receipt: d.bnTitle_receipt },
    };
  };
  const schema = {
    quotationValidityDays: [rules.range(1, 365, 'Validity')],
    invoiceDueDays: [rules.range(0, 365, 'Due days')],
    backupReminderDays: [rules.range(1, 90, 'Reminder')],
  };
  form.addEventListener('input', () => { ctx.markDirty(); mount(el.querySelector('#lang-examples'), examples(read())); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validateForm(form, schema)) return;
    const next = read();
    await savePreferences(next);
    setLastLanguage(next.defaultLanguage);
    ctx.markClean();
    toast('Language and document preferences saved.');
  });
}
