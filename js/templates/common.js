/**
 * common.js — pieces shared by the quotation, invoice and receipt templates:
 * page styling from the template settings, headers, footers, client block,
 * totals, payment methods and signature.
 */
import { esc } from '../ui/dom.js';
import { t, formatMoney, formatDate, digits } from '../localization.js';
import { DICT } from '../localization.js';

/** Formatting options for a document. */
export function fmtOpts(doc, ctx) {
  return { lang: doc.language, bnNumerals: doc.bnNumerals, currency: doc.currency, format: ctx.prefs?.dateFormat };
}

export function pageSetup(doc, ctx) {
  const cfg = ctx.template;
  const m = cfg.margins || { top: 16, right: 16, bottom: 16, left: 16 };
  return {
    lang: doc.language === 'bn' ? 'bn' : 'en',
    pageClass: [`lang-${doc.language}`, `font-${cfg.font}`, cfg.pageSize === 'Letter' ? 'letter' : '',
      `logo-${cfg.logoSize || 'medium'}`, `body-${cfg.bodySize || 'normal'}`, `thead-${cfg.tableHead || 'accent'}`].join(' '),
    style: `--doc-primary:${cfg.primaryColor};--doc-accent:${cfg.accentColor};--doc-text:${cfg.textColor};` +
      `--m-top:${m.top}mm;--m-right:${m.right}mm;--m-bottom:${m.bottom}mm;--m-left:${m.left}mm;`,
  };
}

/** Document title in the right language and chosen Bangla wording. */
export function docTitle(type, doc, ctx) {
  const key = doc.language === 'bn' ? (ctx.prefs?.bnTitles?.[type] || type) : type;
  return (DICT[key] || DICT[type])[doc.language] || DICT[type].en;
}

/** The user's own wording for this language, if they set one. */
export function ownText(v, lang) {
  if (!v) return '';
  if (typeof v === 'string') return v.trim();
  return String(v[lang === 'bn' ? 'bn' : 'en'] || '').trim();
}

function initials(name) {
  return esc(String(name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '•');
}

function contactBits(profile, cfg) {
  const c = cfg.contact || {};
  return [c.phone && profile.phone, c.email && profile.email, c.whatsapp && profile.whatsapp && profile.whatsapp !== profile.phone && `WhatsApp ${profile.whatsapp}`, c.website && profile.website]
    .filter(Boolean);
}

/**
 * First-page header and the compact header used on following pages.
 * metaLines: [[label, value], …] shown under the title (number etc.)
 */
export function makeHeader({ doc, ctx, title, number, statusTag }) {
  const { profile, template: cfg } = ctx;
  const o = fmtOpts(doc, ctx);
  const logo = cfg.showLogo
    ? (profile.logo ? `<img class="doc-logo" src="${esc(profile.logo)}" alt="">` : `<div class="doc-logo-mark">${initials(profile.brandName || profile.fullName)}</div>`)
    : '';
  const bits = contactBits(profile, cfg);
  const address = cfg.contact?.address && profile.address ? `<div class="doc-brand-contact wrap">${esc(profile.address)}</div>` : '';
  const brand = `<div class="doc-brand">${logo}<div>
      <div class="doc-brand-name">${esc(profile.brandName || profile.fullName)}</div>
      ${profile.title && cfg.showTagline !== false ? `<div class="doc-brand-title">${esc(profile.title)}</div>` : ''}
      ${bits.length ? `<div class="doc-brand-contact">${bits.map(esc).join(' &nbsp;·&nbsp; ')}</div>` : ''}
      ${address}
    </div></div>`;
  const titleBlock = `<div class="doc-title-block">
      <div class="doc-title">${esc(title)}</div>
      <div class="doc-number">${esc(digits(number || '', o))}</div>
      ${statusTag ? `<div class="doc-status-tag">${esc(statusTag)}</div>` : ''}
    </div>`;
  const layout = cfg.headerLayout || 'classic';
  return (first) => first
    ? `<div class="doc-header ${layout}">${brand}${titleBlock}</div>`
    : `<div class="doc-header-cont"><span><strong>${esc(profile.brandName || profile.fullName)}</strong> · ${esc(title)}</span><span><strong>${esc(digits(number || '', o))}</strong> · ${esc(t('continued', doc.language))}</span></div>`;
}

export function makeFooter({ doc, ctx }) {
  const { profile, template: cfg } = ctx;
  const o = fmtOpts(doc, ctx);
  const left = cfg.footerLayout === 'contact'
    ? esc([profile.brandName || profile.fullName, ...contactBits(profile, cfg)].join('  ·  '))
    : cfg.footerLayout === 'simple' ? esc(ownText(cfg.footerText, doc.language) || t('thankYou', doc.language)) : '';
  return (n, total) => {
    const pg = total ? `${t('page', doc.language)} ${digits(n, o)} ${t('of', doc.language)} ${digits(total, o)}` : '';
    return cfg.footerLayout === 'minimal'
      ? `<div class="doc-footer minimal"><span class="pg">${esc(pg)}</span></div>`
      : `<div class="doc-footer"><span class="wrap">${left}</span><span class="pg">${esc(pg)}</span></div>`;
  };
}

/** Client block + meta table side by side. */
export function partiesBlock({ doc, ctx, partyLabel, meta }) {
  const c = ctx.client || doc.client || {};
  const showContact = ctx.template.sections?.clientContact !== false;
  const lines = [
    c.contactPerson && (c.designation ? `${c.contactPerson}, ${c.designation}` : c.contactPerson),
    showContact && c.address,
    showContact && [c.phone, c.email].filter(Boolean).join('  ·  '),
  ].filter(Boolean);
  return `<div class="doc-parties">
    <div><div class="doc-label">${esc(partyLabel)}</div>
      <div class="doc-client-name wrap">${esc(c.name || '—')}</div>
      ${lines.length ? `<div class="doc-client-lines wrap">${lines.map(esc).join('\n')}</div>` : ''}</div>
    <div><table class="doc-meta"><tbody>${meta.filter(([, v]) => v).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div>
  </div>`;
}

export function money(v, doc, ctx) { return formatMoney(v, fmtOpts(doc, ctx)); }
export function date(v, doc, ctx) { return formatDate(v, fmtOpts(doc, ctx)); }

/** Totals table. rows: [[label, minor, cls]] — the 'grand' row is highlighted. */
export function totalsBlock(rows, doc, ctx) {
  return `<div class="doc-totals-wrap"><table class="doc-totals"><tbody>${rows.filter(Boolean).map(([label, v, cls]) =>
    `<tr class="${cls || ''}"><td>${esc(label)}</td><td class="num">${esc(typeof v === 'number' ? money(v, doc, ctx) : v)}</td></tr>`).join('')}</tbody></table></div>`;
}

const PAY_FIELDS = {
  bank: ['accountHolder', 'bankName', 'branch', 'accountNumber', 'accountType', 'routingNumber'],
  bkash: ['accountHolder', 'mobileNumber', 'accountType'],
  nagad: ['accountHolder', 'mobileNumber', 'accountType'],
  rocket: ['accountHolder', 'mobileNumber', 'accountType'],
  custom: ['accountHolder', 'accountNumber'],
};

export function paymentMethodsBlock(methods, doc) {
  if (!methods || !methods.length) return '';
  const lang = doc.language;
  const cards = methods.map((m) => {
    const rows = PAY_FIELDS[m.type].map((f) => {
      const v = f === 'accountType' && m.type !== 'bank' ? m.walletType : m[f];
      return v ? `<div class="doc-pay-row"><span>${esc(t(f, lang))}</span><span class="wrap">${esc(v)}</span></div>` : '';
    }).join('');
    const name = m.type === 'custom' && m.methodName ? m.methodName : m.label;
    return `<div class="doc-pay"><div class="doc-pay-name">${esc(name)}</div>${rows}${m.instructions ? `<div class="doc-pay-note">${esc(m.instructions)}</div>` : ''}</div>`;
  }).join('');
  return `<div class="doc-section"><div class="doc-section-title">${esc(t('paymentInstructions', lang))}</div><div class="doc-pay-grid">${cards}</div></div>`;
}

export function signatureBlock(doc, ctx) {
  const { profile, template: cfg } = ctx;
  if (!cfg.showSignature || cfg.sections?.signature === false) return '';
  return `<div class="doc-sign"><div class="doc-sign-box">
    <div class="doc-sign-img">${profile.signature ? `<img src="${esc(profile.signature)}" alt="">` : ''}</div>
    <div class="doc-sign-line">${esc(profile.signatureName || profile.fullName || '')}</div>
    <div class="doc-sign-cap">${esc(ownText(cfg.signatureCaption, doc.language) || t('authorizedSignature', doc.language))}</div>
  </div></div>`;
}
