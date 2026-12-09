/**
 * localization.js — the single dictionary for document labels, plus
 * number, money and date formatting in English and Bangla.
 *
 * Proper names (clients, projects, services, brand) are never translated;
 * only the fixed labels below are.
 */

import { CURRENCIES } from './defaults.js';

export const LANGUAGES = { en: 'English', bn: 'বাংলা' };

export const DICT = {
  // Document titles
  quotation: { en: 'Quotation', bn: 'কোটেশন' },
  quotationAlt: { en: 'Quotation', bn: 'মূল্য প্রস্তাব' },
  invoice: { en: 'Invoice', bn: 'ইনভয়েস' },
  invoiceAlt: { en: 'Bill', bn: 'বিল' },
  receipt: { en: 'Payment Receipt', bn: 'পেমেন্ট রিসিপ্ট' },
  receiptAlt: { en: 'Payment Receipt', bn: 'অর্থ গ্রহণের রসিদ' },

  // Parties
  client: { en: 'Client', bn: 'ক্লায়েন্ট' },
  clientAlt: { en: 'Client', bn: 'গ্রাহক' },
  billedTo: { en: 'Billed To', bn: 'বিল প্রাপক' },
  preparedFor: { en: 'Prepared For', bn: 'যার জন্য প্রস্তুত' },
  receivedFrom: { en: 'Received From', bn: 'যার কাছ থেকে গৃহীত' },
  from: { en: 'From', bn: 'প্রেরক' },
  contactPerson: { en: 'Contact Person', bn: 'যোগাযোগকারী' },
  company: { en: 'Company', bn: 'প্রতিষ্ঠান' },
  email: { en: 'Email', bn: 'ইমেইল' },
  phone: { en: 'Phone', bn: 'ফোন' },
  whatsapp: { en: 'WhatsApp', bn: 'হোয়াটসঅ্যাপ' },
  website: { en: 'Website', bn: 'ওয়েবসাইট' },
  address: { en: 'Address', bn: 'ঠিকানা' },

  // Document info
  quotationNo: { en: 'Quotation No.', bn: 'কোটেশন নং' },
  invoiceNo: { en: 'Invoice No.', bn: 'ইনভয়েস নং' },
  receiptNo: { en: 'Receipt No.', bn: 'রসিদ নং' },
  issueDate: { en: 'Issue Date', bn: 'ইস্যুর তারিখ' },
  validUntil: { en: 'Valid Until', bn: 'মেয়াদ' },
  dueDate: { en: 'Due Date', bn: 'পরিশোধের শেষ তারিখ' },
  receiptDate: { en: 'Receipt Date', bn: 'রসিদের তারিখ' },
  paymentDate: { en: 'Payment Date', bn: 'পেমেন্টের তারিখ' },
  project: { en: 'Project', bn: 'প্রজেক্ট' },
  relatedQuotation: { en: 'Quotation Ref.', bn: 'সংশ্লিষ্ট প্রস্তাব' },
  relatedInvoice: { en: 'Invoice Ref.', bn: 'সংশ্লিষ্ট ইনভয়েস' },

  // Sections
  projectOverview: { en: 'Project Overview', bn: 'প্রজেক্টের সারসংক্ষেপ' },
  projectScope: { en: 'Project Scope', bn: 'কাজের পরিধি' },
  deliverables: { en: 'Services & Deliverables', bn: 'সেবা ও সরবরাহযোগ্য কাজ' },
  timeline: { en: 'Timeline', bn: 'সময়সূচি' },
  milestones: { en: 'Milestones', bn: 'ধাপসমূহ' },
  paymentTerms: { en: 'Payment Terms', bn: 'পেমেন্টের শর্তাবলি' },
  advancePayment: { en: 'Advance Payment', bn: 'অগ্রিম পেমেন্ট' },
  deliveryTimeline: { en: 'Delivery Timeline', bn: 'ডেলিভারির সময়' },
  revisionPolicy: { en: 'Revision Policy', bn: 'রিভিশন নীতি' },
  terms: { en: 'Terms & Conditions', bn: 'শর্তাবলি' },
  notes: { en: 'Notes', bn: 'নোট' },
  paymentInstructions: { en: 'Payment Instructions', bn: 'পেমেন্টের নির্দেশনা' },
  paymentHistory: { en: 'Payment History', bn: 'পেমেন্টের ইতিহাস' },

  // Table
  sl: { en: '#', bn: 'ক্রম' },
  service: { en: 'Service', bn: 'সেবা' },
  description: { en: 'Description', bn: 'বিবরণ' },
  quantity: { en: 'Qty', bn: 'পরিমাণ' },
  quantityFull: { en: 'Quantity', bn: 'পরিমাণ' },
  unit: { en: 'Unit', bn: 'একক' },
  unitPrice: { en: 'Unit Price', bn: 'একক মূল্য' },
  discount: { en: 'Discount', bn: 'ছাড়' },
  lineTotal: { en: 'Amount', bn: 'মোট' },

  // Totals
  subtotal: { en: 'Subtotal', bn: 'উপমোট' },
  tax: { en: 'VAT / Tax', bn: 'ভ্যাট / কর' },
  grandTotal: { en: 'Grand Total', bn: 'সর্বমোট' },
  totalAmount: { en: 'Total Amount', bn: 'মোট পরিমাণ' },
  invoiceTotal: { en: 'Invoice Total', bn: 'ইনভয়েসের মোট' },
  previousPayments: { en: 'Previous Payments', bn: 'পূর্বের পেমেন্ট' },
  previouslyPaid: { en: 'Previously Paid', bn: 'পূর্বে পরিশোধিত' },
  amountPaid: { en: 'Amount Paid', bn: 'পরিশোধিত' },
  currentPayment: { en: 'Current Payment', bn: 'বর্তমান পেমেন্ট' },
  cumulativePaid: { en: 'Total Paid to Date', bn: 'মোট পরিশোধিত' },
  outstanding: { en: 'Outstanding Balance', bn: 'বকেয়া' },
  remainingBalance: { en: 'Remaining Balance', bn: 'অবশিষ্ট বকেয়া' },
  amountInWords: { en: 'In Words', bn: 'কথায়' },

  // Payment
  paymentStatus: { en: 'Payment Status', bn: 'পেমেন্টের অবস্থা' },
  paymentMethod: { en: 'Payment Method', bn: 'পেমেন্ট পদ্ধতি' },
  transactionId: { en: 'Transaction ID', bn: 'ট্রানজেকশন আইডি' },
  reference: { en: 'Reference', bn: 'রেফারেন্স' },
  accountHolder: { en: 'Account Name', bn: 'অ্যাকাউন্টের নাম' },
  bankName: { en: 'Bank', bn: 'ব্যাংক' },
  branch: { en: 'Branch', bn: 'শাখা' },
  accountNumber: { en: 'Account No.', bn: 'অ্যাকাউন্ট নং' },
  accountType: { en: 'Account Type', bn: 'অ্যাকাউন্টের ধরন' },
  routingNumber: { en: 'Routing No.', bn: 'রাউটিং নং' },
  mobileNumber: { en: 'Number', bn: 'নম্বর' },
  paymentReceived: { en: 'Payment Received', bn: 'পেমেন্ট গৃহীত' },
  partialPaymentReceived: { en: 'Partial Payment Received', bn: 'আংশিক পেমেন্ট গৃহীত' },
  fullPaymentReceived: { en: 'Full Payment Received', bn: 'সম্পূর্ণ পেমেন্ট গৃহীত' },
  amountReceived: { en: 'Amount Received', bn: 'গৃহীত অর্থ' },
  amount: { en: 'Amount', bn: 'অর্থের পরিমাণ' },
  date: { en: 'Date', bn: 'তারিখ' },
  paymentDetails: { en: 'Payment Details', bn: 'পেমেন্টের বিবরণ' },
  paymentSummary: { en: 'Payment Summary', bn: 'পেমেন্টের হিসাব' },
  balanceDue: { en: 'Balance Due', bn: 'পরিশোধযোগ্য বকেয়া' },
  receiptRef: { en: 'Receipt', bn: 'রসিদ' },
  void: { en: 'Void', bn: 'বাতিলকৃত' },
  voidNote: { en: 'This receipt is void because the payment was reversed.', bn: 'পেমেন্টটি প্রত্যাহার করায় এই রসিদটি বাতিল।' },
  confirmationNote: { en: 'This receipt confirms that the payment above has been received with thanks.', bn: 'উপরোক্ত অর্থ সধন্যবাদে গ্রহণ করা হয়েছে মর্মে এই রসিদ প্রদান করা হলো।' },

  // Status
  status: { en: 'Status', bn: 'অবস্থা' },
  draft: { en: 'Draft', bn: 'খসড়া' },
  sent: { en: 'Sent', bn: 'প্রেরিত' },
  approved: { en: 'Approved', bn: 'অনুমোদিত' },
  rejected: { en: 'Rejected', bn: 'প্রত্যাখ্যাত' },
  expired: { en: 'Expired', bn: 'মেয়াদোত্তীর্ণ' },
  converted: { en: 'Converted', bn: 'রূপান্তরিত' },
  partiallyPaid: { en: 'Partially Paid', bn: 'আংশিক পরিশোধিত' },
  paid: { en: 'Paid', bn: 'পরিশোধিত' },
  unpaid: { en: 'Unpaid', bn: 'অপরিশোধিত' },
  overdue: { en: 'Overdue', bn: 'মেয়াদোত্তীর্ণ বকেয়া' },
  cancelled: { en: 'Cancelled', bn: 'বাতিল' },

  // Footer / misc
  page: { en: 'Page', bn: 'পৃষ্ঠা' },
  of: { en: 'of', bn: '/' },
  continued: { en: 'continued', bn: 'চলমান' },
  authorizedSignature: { en: 'Authorized Signature', bn: 'অনুমোদিত স্বাক্ষর' },
  thankYou: { en: 'Thank you for your business.', bn: 'আপনার সাথে কাজ করতে পেরে আমরা আনন্দিত।' },
};

/** Returns the label for `key` in `lang`, falling back to English. */
/** Bangla names for the standard units; custom units are printed as typed. */
export const UNIT_BN = {
  video: 'ভিডিও', project: 'প্রজেক্ট', design: 'ডিজাইন', post: 'পোস্ট', hour: 'ঘণ্টা', day: 'দিন',
  month: 'মাস', minute: 'মিনিট', item: 'আইটেম', package: 'প্যাকেজ',
};
export function unitLabel(unit, lang) {
  if (lang !== 'bn' || !unit) return unit || '';
  return UNIT_BN[String(unit).trim().toLowerCase()] || unit;
}

export function t(key, lang = 'en') {
  const entry = DICT[key];
  if (!entry) return key;
  return entry[lang] || entry.en;
}

/* ---------- Numerals ---------- */

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(str) {
  return String(str).replace(/[0-9]/g, (d) => BN_DIGITS[d]);
}

export function toEnglishDigits(str) {
  return String(str).replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

/** Applies Bangla numerals when the document uses them. */
export function digits(str, opts = {}) {
  return opts.lang === 'bn' && opts.bnNumerals !== 'en' ? toBanglaDigits(str) : String(str);
}

/**
 * Groups an integer string. 'indian' gives 12,34,567 (lakh/crore, standard for BDT);
 * 'western' gives 1,234,567.
 */
function group(intStr, grouping) {
  if (intStr.length <= 3) return intStr;
  if (grouping === 'indian') {
    const last3 = intStr.slice(-3);
    const rest = intStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    return `${rest},${last3}`;
  }
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats an amount held in minor units (paisa / cents).
 * formatMoney(1250000, {currency:'BDT'}) -> "৳ 12,500.00"
 */
export function formatMoney(minor, opts = {}) {
  const currency = opts.currency || 'BDT';
  const cur = CURRENCIES[currency] || { symbol: currency, grouping: 'western' };
  const n = Math.round(Number(minor) || 0);
  const neg = n < 0;
  const abs = Math.abs(n);
  const intPart = group(String(Math.floor(abs / 100)), cur.grouping);
  const frac = String(abs % 100).padStart(2, '0');
  const body = `${intPart}.${frac}`;
  const sym = opts.symbol === false ? '' : `${cur.symbol} `;
  return digits(`${neg ? '−' : ''}${sym}${body}`, opts);
}

/** Plain number with grouping, e.g. quantities: 1.5 -> "1.5". */
export function formatNumber(value, opts = {}) {
  const n = Number(value) || 0;
  const [i, f] = String(Math.round(n * 1000) / 1000).split('.');
  const out = group(i.replace('-', ''), 'western');
  return digits(`${n < 0 ? '−' : ''}${out}${f ? '.' + f : ''}`, opts);
}

/* ---------- Dates ---------- */

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_EN_SHORT = MONTHS_EN.map((m) => m.slice(0, 3));
const MONTHS_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];

/** Parses 'YYYY-MM-DD' as a local calendar date (no timezone shift). */
export function parseISODate(iso) {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3] };
}

/** Today's date as 'YYYY-MM-DD' in the user's local time zone. */
export function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(iso, days) {
  const p = parseISODate(iso);
  if (!p) return '';
  const dt = new Date(p.y, p.m - 1, p.d + Number(days || 0));
  return todayISO(dt);
}

/**
 * Formats an ISO date for documents and the UI.
 * en: "09 Dec 2026"; bn: "০৯ ডিসেম্বর ২০২৬"
 */
export function formatDate(iso, opts = {}) {
  const p = parseISODate(iso);
  if (!p) return '';
  const lang = opts.lang || 'en';
  const fmt = opts.format || 'DD MMM YYYY';
  const dd = String(p.d).padStart(2, '0');
  const mm = String(p.m).padStart(2, '0');
  let out;
  if (fmt === 'DD/MM/YYYY') out = `${dd}/${mm}/${p.y}`;
  else if (fmt === 'YYYY-MM-DD') out = `${p.y}-${mm}-${dd}`;
  else if (lang === 'bn') out = `${dd} ${MONTHS_BN[p.m - 1]} ${p.y}`;
  else out = `${dd} ${(opts.longMonth ? MONTHS_EN : MONTHS_EN_SHORT)[p.m - 1]} ${p.y}`;
  return digits(out, opts);
}

/** Relative time for activity feeds, e.g. "5 min ago". */
export function timeAgo(isoDateTime) {
  const then = new Date(isoDateTime).getTime();
  if (!then) return '';
  const s = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return formatDate(todayISO(new Date(then)));
}

/* ---------- Last-used language (LocalStorage, lightweight) ---------- */

const LS_LANG = 'bds.lastLanguage';
export function getLastLanguage(fallback = 'en') {
  try { return localStorage.getItem(LS_LANG) || fallback; } catch (_) { return fallback; }
}
export function setLastLanguage(lang) {
  try { localStorage.setItem(LS_LANG, lang); } catch (_) { /* storage disabled */ }
}
