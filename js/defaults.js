/**
 * defaults.js — factory defaults for every setting.
 * "Reset to default" always restores these values, so the default
 * template can never be lost.
 */

export const APP_VERSION = '1.0.1';
export const TEMPLATE_VERSION = 2; // 2: logo size, tagline, text size, table header, columns, footer and signature wording

export const DOC_TYPES = ['quotation', 'invoice', 'receipt'];

export const DOC_TYPE_LABELS = {
  quotation: 'Quotation',
  invoice: 'Invoice',
  receipt: 'Payment Receipt',
};

export function defaultProfile() {
  return {
    fullName: 'Zubayya Nowsin',
    brandName: 'Zubayya Nowsin',
    title: 'Video Editor | Social Media Content Strategist | Creative Professional',
    description: '',
    email: '',
    phone: '',
    whatsapp: '',
    website: '',
    address: '',
    logo: null,        // data URL
    signature: null,   // data URL
    signatureName: 'Zubayya Nowsin',
  };
}

export const PAYMENT_TYPES = {
  bank: { label: 'Bank Transfer', short: 'BANK' },
  bkash: { label: 'bKash', short: 'bK' },
  nagad: { label: 'Nagad', short: 'NG' },
  rocket: { label: 'Rocket', short: 'RK' },
  custom: { label: 'Other / Custom', short: '•••' },
};

/** Fields shown for each payment type, in order. */
export const PAYMENT_FIELDS = {
  bank: ['accountHolder', 'bankName', 'branch', 'accountNumber', 'accountType', 'routingNumber', 'swift', 'instructions'],
  bkash: ['accountHolder', 'mobileNumber', 'walletType', 'instructions'],
  nagad: ['accountHolder', 'mobileNumber', 'walletType', 'instructions'],
  rocket: ['accountHolder', 'mobileNumber', 'walletType', 'instructions'],
  custom: ['methodName', 'accountHolder', 'accountNumber', 'instructions'],
};

export const PAYMENT_FIELD_LABELS = {
  methodName: 'Method name',
  accountHolder: 'Account holder name',
  bankName: 'Bank name',
  branch: 'Branch',
  accountNumber: 'Account number',
  accountType: 'Account type',
  routingNumber: 'Routing number',
  swift: 'SWIFT code (optional)',
  mobileNumber: 'Mobile banking number',
  walletType: 'Account type',
  instructions: 'Payment instructions',
};

export function newPaymentMethod(type) {
  return {
    id: 'pm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type,
    label: PAYMENT_TYPES[type].label,
    enabled: true,
    accountHolder: '',
    bankName: '',
    branch: '',
    accountNumber: '',
    accountType: 'Savings',
    routingNumber: '',
    swift: '',
    mobileNumber: '',
    walletType: 'Personal',
    methodName: '',
    instructions: '',
  };
}

export const CURRENCIES = {
  BDT: { symbol: '৳', name: 'Bangladeshi Taka', grouping: 'indian' },
  USD: { symbol: '$', name: 'US Dollar', grouping: 'western' },
  EUR: { symbol: '€', name: 'Euro', grouping: 'western' },
  GBP: { symbol: '£', name: 'British Pound', grouping: 'western' },
  INR: { symbol: '₹', name: 'Indian Rupee', grouping: 'indian' },
};

export function defaultPreferences() {
  return {
    defaultLanguage: 'en',        // 'en' | 'bn'
    bnNumerals: 'bn',             // numerals used in Bangla documents: 'bn' | 'en'
    defaultCurrency: 'BDT',
    dateFormat: 'DD MMM YYYY',    // 'DD MMM YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD'
    quotationValidityDays: 15,
    invoiceDueDays: 7,
    backupReminderDays: 7,
    // Which Bangla wording to use for document titles (see DICT in localization.js)
    bnTitles: { quotation: 'quotation', invoice: 'invoice', receipt: 'receipt' },
  };
}

export function defaultNumbering() {
  return {
    quotation: { prefix: 'QT', format: '{PREFIX}-{YYYY}-{SEQ}', digits: 3, yearlyReset: true },
    invoice: { prefix: 'INV', format: '{PREFIX}-{YYYY}-{SEQ}', digits: 3, yearlyReset: true },
    receipt: { prefix: 'RC', format: '{PREFIX}-{YYYY}-{SEQ}', digits: 3, yearlyReset: true },
  };
}

const SECTION_DEFAULTS = {
  quotation: {
    projectOverview: true, projectScope: true, deliverables: true, timeline: true, milestones: true,
    paymentTerms: true, revisionPolicy: true, terms: true, notes: true, paymentInstructions: false,
    signature: true, clientContact: true,
  },
  invoice: {
    projectOverview: false, paymentTerms: true, terms: true, notes: true, paymentInstructions: true,
    paymentHistory: true, signature: true, clientContact: true,
  },
  receipt: {
    paymentBreakdown: true, notes: true, signature: true, clientContact: true,
  },
};

export const SECTION_LABELS = {
  projectOverview: 'Project overview',
  projectScope: 'Project scope',
  deliverables: 'Services & deliverables',
  timeline: 'Timeline',
  milestones: 'Milestones',
  paymentTerms: 'Payment terms',
  revisionPolicy: 'Revision policy',
  terms: 'Terms & conditions',
  notes: 'Notes',
  paymentInstructions: 'Payment instructions',
  paymentHistory: 'Payment history',
  paymentBreakdown: 'Payment breakdown',
  signature: 'Signature',
  clientContact: 'Client contact details',
};

export function defaultTemplate(type) {
  return {
    version: TEMPLATE_VERSION,
    primaryColor: '#6D55A5',
    accentColor: '#EEE9F7',
    textColor: '#25232A',
    font: 'inter',               // 'inter' (Inter + Noto Sans Bengali) | 'noto' (Noto Sans Bengali for all) | 'system'
    headerLayout: 'classic',     // 'classic' | 'centered' | 'band'
    footerLayout: 'contact',     // 'contact' | 'simple' | 'minimal'
    tableStyle: 'lined',         // 'lined' | 'striped' | 'bordered' | 'minimal'
    pageSize: 'A4',              // 'A4' | 'Letter'
    margins: { top: 16, right: 16, bottom: 16, left: 16 }, // millimetres
    showLogo: true,
    showSignature: true,
    contact: { email: true, phone: true, whatsapp: true, website: true, address: true },
    sections: { ...SECTION_DEFAULTS[type] },
    // Added in template version 2. The defaults reproduce the version 1 look,
    // so documents frozen before these options existed render unchanged.
    logoSize: 'medium',          // 'small' | 'medium' | 'large'
    showTagline: true,           // professional title under the brand name
    bodySize: 'normal',          // 'small' | 'normal' | 'large' body text
    tableHead: 'accent',         // table heading fill: 'accent' | 'primary'
    columns: { sl: true, unit: true },
    footerText: { en: '', bn: '' },        // own line for the "Thank-you line" footer; empty = default wording
    signatureCaption: { en: '', bn: '' },  // empty = "Authorized Signature"
  };
}

export function defaultTemplates() {
  return Object.fromEntries(DOC_TYPES.map((t) => [t, defaultTemplate(t)]));
}

export const STARTER_SERVICES = [
  { nameEn: 'Talking Head Video Editing', nameBn: 'টকিং হেড ভিডিও এডিটিং', category: 'Video Editing', rate: 0, unit: 'Video' },
  { nameEn: 'Motion Graphics', nameBn: 'মোশন গ্রাফিক্স', category: 'Motion Design', rate: 0, unit: 'Video' },
  { nameEn: 'Social Media Content Design', nameBn: 'সোশ্যাল মিডিয়া কনটেন্ট ডিজাইন', category: 'Design', rate: 0, unit: 'Design' },
  { nameEn: 'Video Advertisement', nameBn: 'ভিডিও বিজ্ঞাপন', category: 'Video Production', rate: 0, unit: 'Video' },
  { nameEn: 'Content Strategy', nameBn: 'কনটেন্ট স্ট্র্যাটেজি', category: 'Strategy', rate: 0, unit: 'Month' },
  { nameEn: 'Social Media Management', nameBn: 'সোশ্যাল মিডিয়া ম্যানেজমেন্ট', category: 'Management', rate: 0, unit: 'Month' },
  { nameEn: 'UGC / Product Presentation', nameBn: 'ইউজিসি / প্রোডাক্ট প্রেজেন্টেশন', category: 'Video Production', rate: 0, unit: 'Video' },
  { nameEn: 'Multimedia Production', nameBn: 'মাল্টিমিডিয়া প্রোডাকশন', category: 'Video Production', rate: 0, unit: 'Project' },
];
