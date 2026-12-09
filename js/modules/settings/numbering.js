/**
 * Numbering settings tab — prefixes and formats for each document type.
 */
import { html, mount, formData } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { textField, numberField, checkField } from '../../ui/fields.js';
import { toast } from '../../ui/feedback.js';
import { rules, validateForm } from '../../validation.js';
import { getNumbering, saveNumbering } from '../../settings-data.js';
import { formatNumber, peekNextNumber, sanitizePrefix } from '../../numbering.js';
import { DOC_TYPES, DOC_TYPE_LABELS } from '../../defaults.js';
import { transaction, req } from '../../database.js';

async function currentSeq(type, cfg) {
  const y = new Date().getFullYear();
  const key = cfg.yearlyReset ? `num:${type}:${y}` : `num:${type}`;
  const row = await transaction(['counters'], 'readonly', (tx) => req(tx.objectStore('counters').get(key)));
  return row ? row.value : 0;
}

export async function render(el, ctx) {
  const cfg = await getNumbering();
  const seqs = {};
  for (const t of DOC_TYPES) seqs[t] = await currentSeq(t, cfg[t]);
  const nexts = {};
  for (const t of DOC_TYPES) nexts[t] = await peekNextNumber(t);

  mount(el, html`
  <div class="alert" style="margin-bottom:16px">${icon('info')}<div>Numbers are reserved the moment a document is first saved and are never reused, even if that draft is deleted. Changing the format affects new documents only.</div></div>
  <form class="card" id="num-form" novalidate>
    <div class="card-body">
      ${DOC_TYPES.map((t) => html`
      <div class="form-section">
        <div class="row" style="justify-content:space-between"><h3>${DOC_TYPE_LABELS[t]}</h3><span class="badge badge-primary">Next: <strong data-next="${t}" style="margin-left:4px">${nexts[t]}</strong></span></div>
        <div class="form-grid form-grid-3" style="margin-top:12px">
          ${textField({ name: `${t}_prefix`, label: 'Prefix', value: cfg[t].prefix, required: true })}
          ${textField({ name: `${t}_format`, label: 'Format', value: cfg[t].format, hint: 'Tokens: {PREFIX} {YYYY} {YY} {MM} {SEQ}' })}
          ${numberField({ name: `${t}_digits`, label: 'Sequence digits', value: cfg[t].digits, min: 1, max: 8 })}
        </div>
        <div style="margin-top:12px">${checkField({ name: `${t}_yearlyReset`, label: 'Start again from 001 each calendar year', checked: cfg[t].yearlyReset })}</div>
      </div>`)}
    </div>
    <div class="card-foot"><button type="submit" class="btn btn-primary">Save numbering</button></div>
  </form>`);

  const form = el.querySelector('#num-form');
  const read = () => {
    const d = formData(form);
    return Object.fromEntries(DOC_TYPES.map((t) => [t, {
      prefix: sanitizePrefix(d[`${t}_prefix`]),
      format: d[`${t}_format`].trim() || '{PREFIX}-{YYYY}-{SEQ}',
      digits: Number(d[`${t}_digits`]) || 3,
      yearlyReset: d[`${t}_yearlyReset`],
    }]));
  };
  form.addEventListener('input', () => {
    ctx.markDirty();
    const next = read();
    DOC_TYPES.forEach((t) => {
      // Preview only: the real next number is taken atomically at save time.
      const sameCounter = next[t].yearlyReset === cfg[t].yearlyReset;
      form.querySelector(`[data-next=${t}]`).textContent = formatNumber(next[t], (sameCounter ? seqs[t] : 0) + 1);
    });
  });
  const schema = {};
  DOC_TYPES.forEach((t) => {
    schema[`${t}_prefix`] = [rules.prefix()];
    schema[`${t}_format`] = [rules.numberFormat()];
    schema[`${t}_digits`] = [rules.range(1, 8, 'Digits')];
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validateForm(form, schema)) return;
    const next = read();
    const prefixes = DOC_TYPES.map((t) => next[t].prefix);
    if (new Set(prefixes).size !== prefixes.length) { toast('Each document type needs a different prefix.', 'warning'); return; }
    await saveNumbering(next);
    ctx.markClean();
    toast('Numbering saved.');
    render(el, ctx);
  });
}
