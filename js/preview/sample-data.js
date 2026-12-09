/**
 * sample-data.js — realistic SAMPLE data for the online preview copy only.
 * The real app never loads this unless window.BDS_PREVIEW is set by the
 * preview build's index.html. All names, numbers and accounts are fictional.
 */
import { transaction, req, STORES } from '../database.js';
import { STARTER_SERVICES, defaultPreferences, defaultNumbering, defaultTemplates, TEMPLATE_VERSION } from '../defaults.js';
import { todayISO, addDaysISO } from '../localization.js';
import { receiptFigures } from '../payments-data.js';
import { documentTotals } from '../calculations.js';

const SAMPLE_RATES = [3000, 6500, 1500, 12000, 20000, 25000, 5000, 35000];

export async function seedSampleData() {
  const today = todayISO();
  const now = new Date().toISOString();
  const ago = (days) => addDaysISO(today, -days);
  const ts = (days, h = 10) => new Date(Date.now() - days * 86400000 - h * 3600000).toISOString();

  const settings = [
    { key: 'profile', value: {
      fullName: 'Zubayya Nowsin', brandName: 'Zubayya Nowsin',
      title: 'Video Editor | Social Media Content Strategist | Creative Professional',
      description: 'Video editing, motion graphics and social media content for brands.',
      email: 'hello@example.com', phone: '+880 1700-000000', whatsapp: '+880 1700-000000',
      website: 'www.example.com', address: 'Dhanmondi, Dhaka 1209, Bangladesh',
      logo: null, signature: null, signatureName: 'Zubayya Nowsin',
    } },
    { key: 'paymentMethods', value: [
      { id: 'pm_bkash', type: 'bkash', label: 'bKash', enabled: true, accountHolder: 'Zubayya Nowsin', mobileNumber: '01700-000000', walletType: 'Personal', instructions: 'Send Money করুন এবং রেফারেন্সে ইনভয়েস নম্বর লিখুন।', bankName: '', branch: '', accountNumber: '', accountType: 'Savings', routingNumber: '', swift: '', methodName: '' },
      { id: 'pm_bank', type: 'bank', label: 'Bank Transfer', enabled: true, accountHolder: 'Zubayya Nowsin', bankName: 'Sample Bank PLC', branch: 'Dhanmondi Branch', accountNumber: '1234567890123', accountType: 'Savings', routingNumber: '000000000', swift: '', instructions: 'Please use the invoice number as the transfer reference.', mobileNumber: '', walletType: 'Personal', methodName: '' },
      { id: 'pm_nagad', type: 'nagad', label: 'Nagad', enabled: false, accountHolder: 'Zubayya Nowsin', mobileNumber: '01800-000000', walletType: 'Personal', instructions: '', bankName: '', branch: '', accountNumber: '', accountType: 'Savings', routingNumber: '', swift: '', methodName: '' },
    ] },
    { key: 'preferences', value: { ...defaultPreferences() } },
    { key: 'numbering', value: defaultNumbering() },
    { key: 'templates', value: defaultTemplates() },
    { key: 'setup', value: { completed: true, at: now, sample: true } },
  ];

  const clients = [
    { id: 'CL-001', name: 'Bright Leaf Agency', contactPerson: 'Tanvir Ahmed', designation: 'Marketing Manager', email: 'tanvir@brightleaf.example', phone: '+880 1711-000001', whatsapp: '+880 1711-000001', address: 'Gulshan 2, Dhaka', country: 'Bangladesh', preferredLanguage: 'en', notes: 'Monthly social media retainer.' },
    { id: 'CL-002', name: 'শাপলা অর্গানিকস', contactPerson: 'নুসরাত জাহান', designation: 'স্বত্বাধিকারী', email: 'info@shapla.example', phone: '+880 1811-000002', whatsapp: '+880 1811-000002', address: 'মিরপুর ১০, ঢাকা', country: 'Bangladesh', preferredLanguage: 'bn', notes: 'বাংলায় ডকুমেন্ট পছন্দ করেন।' },
    { id: 'CL-003', name: 'Nordic Pixel Studio', contactPerson: 'Emma Larsen', designation: 'Producer', email: 'emma@nordicpixel.example', phone: '+47 400 00 000', whatsapp: '', address: 'Oslo, Norway', country: 'Norway', preferredLanguage: 'en', notes: 'Pays in USD.' },
    { id: 'CL-004', name: 'Dhaka Food Hub', contactPerson: 'Rafiq Hasan', designation: 'Founder', email: 'rafiq@dhakafood.example', phone: '+880 1911-000004', whatsapp: '+880 1911-000004', address: 'Banani, Dhaka', country: 'Bangladesh', preferredLanguage: 'bn', notes: '' },
  ].map((c, i) => ({ ...c, nameLower: c.name.toLowerCase(), archived: false, createdAt: ts(40 - i * 5), updatedAt: ts(10 - i * 2) }));

  const services = STARTER_SERVICES.map((s, i) => ({
    id: `SV-${String(i + 1).padStart(3, '0')}`, nameEn: s.nameEn, nameBn: s.nameBn, description: '', category: s.category,
    rate: SAMPLE_RATES[i] * 100, unit: s.unit, currency: 'BDT', notes: '', archived: false, createdAt: ts(45), updatedAt: ts(45),
  }));

  const clientSnap = (c) => ({ name: c.name, contactPerson: c.contactPerson, email: c.email, phone: c.phone, address: c.address });
  const item = (svcIdx, qty, rate, lang = 'en', discount = null) => ({
    id: 'it' + Math.random().toString(36).slice(2, 8),
    serviceId: services[svcIdx].id,
    name: lang === 'bn' ? services[svcIdx].nameBn : services[svcIdx].nameEn,
    description: '', quantity: qty, unit: services[svcIdx].unit, unitPrice: rate * 100, discount,
  });
  const base = (o) => ({ archived: false, history: [], project: {}, terms: {}, tax: { enabled: false, rate: 0 }, discount: null, bnNumerals: 'bn', paymentMethodIds: [], ...o });

  const EN_TERMS = {
    paymentTerms: '50% advance to start the work. The remaining 50% is due on final delivery.',
    advancePayment: 'The advance confirms your booking and production schedule.',
    deliveryTimeline: 'First drafts within 5 working days after the brief and raw footage are received.',
    revisionPolicy: '- Two rounds of revisions are included per video.\n- Further revisions are charged per hour.',
    terms: '- Prices are valid until the date shown above.\n- Raw footage, music licences and stock assets are provided by the client unless listed above.\n- Final files are delivered after full payment.',
    notes: 'Thank you for considering this proposal. I look forward to working with you.',
  };
  const BN_TERMS = {
    paymentTerms: 'কাজ শুরুর আগে ৫০% অগ্রিম এবং চূড়ান্ত ডেলিভারির সময় বাকি ৫০% পরিশোধযোগ্য।',
    advancePayment: 'অগ্রিম পেমেন্টের মাধ্যমে প্রোডাকশনের সময়সূচি নিশ্চিত করা হবে।',
    deliveryTimeline: 'ব্রিফ ও প্রয়োজনীয় ফুটেজ পাওয়ার পর ৫ কর্মদিবসের মধ্যে প্রথম খসড়া।',
    revisionPolicy: '- প্রতিটি ভিডিওর জন্য দুইবার সংশোধন অন্তর্ভুক্ত।\n- অতিরিক্ত সংশোধনের জন্য ঘণ্টাপ্রতি চার্জ প্রযোজ্য।',
    terms: '- উল্লিখিত তারিখ পর্যন্ত মূল্য কার্যকর থাকবে।\n- সম্পূর্ণ পেমেন্টের পর চূড়ান্ত ফাইল হস্তান্তর করা হবে।\n- মিউজিক লাইসেন্স ও স্টক কনটেন্টের খরচ ক্লায়েন্ট বহন করবেন।',
    notes: 'আপনার আগ্রহের জন্য আন্তরিক ধন্যবাদ। একসাথে কাজ করার অপেক্ষায় রইলাম।',
  };
  const withDesc = (it, description) => ({ ...it, description });

  const documents = [
    base({ id: 'd1', type: 'quotation', number: 'QT-2026-001', status: 'converted', language: 'en', currency: 'BDT', issueDate: ago(34), validUntil: ago(19), projectTitle: 'Winter campaign video series', clientId: 'CL-001', client: clientSnap(clients[0]), items: [item(0, 8, 3000), item(1, 2, 6500)], discount: { type: 'percent', value: 10 }, terms: EN_TERMS, paymentMethodIds: ['pm_bank', 'pm_bkash'], convertedInvoiceId: 'd4', convertedInvoiceNumber: 'INV-2026-001', project: { overview: 'A series of eight short videos for the winter product campaign across Facebook and Instagram.' }, createdAt: ts(34), updatedAt: ts(30) }),
    base({ id: 'd2', type: 'quotation', number: 'QT-2026-002', status: 'sent', language: 'bn', currency: 'BDT', issueDate: ago(3), validUntil: addDaysISO(today, 12), projectTitle: 'পণ্য পরিচিতি ভিডিও', clientId: 'CL-002', client: clientSnap(clients[1]), items: [withDesc(item(6, 4, 5000, 'bn'), 'পণ্যের ব্যবহার, উপকারিতা ও বৈশিষ্ট্য তুলে ধরে ৩০–৪৫ সেকেন্ডের ভিডিও; স্ক্রিপ্ট ও সাবটাইটেলসহ।'), withDesc(item(2, 6, 1500, 'bn'), 'ফেসবুক ও ইনস্টাগ্রামের জন্য পোস্ট ডিজাইন, প্রতিটি দুই মাপে।')],
      discount: { type: 'fixed', value: 200000 }, terms: BN_TERMS, paymentMethodIds: ['pm_bkash', 'pm_bank'],
      project: { overview: 'শাপলা অর্গানিকসের নতুন অর্গানিক পণ্যের জন্য সামাজিক মাধ্যমে প্রচারের উপযোগী ভিডিও ও ডিজাইন তৈরি।', scope: '- পণ্যের শুটিং পরিকল্পনা ও স্ক্রিপ্ট\n- ভিডিও সম্পাদনা, কালার গ্রেডিং ও বাংলা সাবটাইটেল\n- পোস্ট ডিজাইন ও ক্যাপশন', deliverables: '- ৪টি প্রোডাক্ট ভিডিও (১০৮০×১৯২০)\n- ৬টি পোস্ট ডিজাইন\n- সোর্স ফাইল ও এক্সপোর্ট', timeline: 'মোট ১২ কর্মদিবস', milestones: '' },
      createdAt: ts(3), updatedAt: ts(3) }),
    base({ id: 'd3', type: 'quotation', number: 'QT-2026-003', status: 'draft', language: 'en', currency: 'BDT', issueDate: today, validUntil: addDaysISO(today, 15), projectTitle: 'Restaurant launch reels', clientId: 'CL-004', client: clientSnap(clients[3]), items: [withDesc(item(3, 1, 12000), '30-second launch advertisement with script, voice-over coordination, colour grading and music licensing support.'), withDesc(item(0, 3, 3000, 'en', { type: 'percent', value: 10 }), 'Chef interview reels, 45–60 seconds each, with captions in English and Bangla.'), withDesc(item(2, 8, 1500), 'Launch-week post designs for Facebook and Instagram.')],
      tax: { enabled: true, rate: 5, label: 'VAT' }, terms: EN_TERMS, paymentMethodIds: ['pm_bank', 'pm_bkash'],
      project: { overview: 'Video and design content for the opening of the new Banani outlet, ready for the launch week.', scope: '- One hero advertisement for paid promotion\n- Three short reels featuring the chef and signature dishes\n- Eight social posts for the launch week', deliverables: '- Final videos in 9:16 and 1:1\n- Post designs in PNG and the editable source files', timeline: 'Delivery within 10 working days of the shoot.', milestones: '- Day 1: Brief and shot list\n- Day 3: Shoot\n- Day 8: First drafts\n- Day 10: Final delivery' },
      createdAt: ts(0, 2), updatedAt: ts(0, 1) }),
    base({ id: 'd8', type: 'quotation', number: 'QT-2026-004', status: 'approved', language: 'en', currency: 'USD', issueDate: ago(6), validUntil: addDaysISO(today, 9), projectTitle: 'Product explainer, part 2', clientId: 'CL-003', client: clientSnap(clients[2]), items: [{ id: 'itq8', serviceId: 'SV-002', name: 'Motion Graphics', description: '90-second explainer animation in the same style as part 1, 2 revision rounds.', quantity: 1, unit: 'Video', unitPrice: 65000, discount: null }, { id: 'itq9', serviceId: null, name: 'Voice-over sync & sound design', description: 'Client provides the voice-over recording.', quantity: 4, unit: 'Hour', unitPrice: 4000, discount: null }], terms: EN_TERMS, paymentMethodIds: ['pm_bank'], approvedAt: ts(1), createdAt: ts(6), updatedAt: ts(1) }),
    base({ issuedAt: ts(29), terms: { paymentTerms: 'Please pay within the due date shown above.', terms: '- Final files are delivered after full payment.\n- Please mention the invoice number as the payment reference.', notes: 'Thank you for your business.' }, id: 'd4', type: 'invoice', number: 'INV-2026-001', status: 'sent', language: 'en', currency: 'BDT', issueDate: ago(29), dueDate: ago(22), quotationId: 'd1', quotationNumber: 'QT-2026-001', projectTitle: 'Winter campaign video series', clientId: 'CL-001', client: clientSnap(clients[0]), items: [item(0, 8, 3000), item(1, 2, 6500)], discount: { type: 'percent', value: 10 }, paymentMethodIds: ['pm_bank', 'pm_bkash'], createdAt: ts(29), updatedAt: ts(12) }),
    base({ issuedAt: ts(10), terms: { paymentTerms: 'Please pay within the due date shown above.', terms: '- Final files are delivered after full payment.\n- Please mention the invoice number as the payment reference.', notes: 'Thank you for your business.' }, id: 'd5', type: 'invoice', number: 'INV-2026-002', status: 'sent', language: 'en', currency: 'BDT', issueDate: ago(10), dueDate: addDaysISO(today, 5), projectTitle: 'Social media management, December', clientId: 'CL-001', client: clientSnap(clients[0]), items: [item(5, 1, 25000), item(2, 12, 1500)], paymentMethodIds: ['pm_bank'], createdAt: ts(10), updatedAt: ts(4) }),
    base({ issuedAt: ts(25), terms: { paymentTerms: 'Please pay within the due date shown above.', terms: '- Final files are delivered after full payment.\n- Please mention the invoice number as the payment reference.', notes: 'Thank you for your business.' }, id: 'd6', type: 'invoice', number: 'INV-2026-003', status: 'sent', language: 'en', currency: 'USD', issueDate: ago(25), dueDate: ago(11), projectTitle: 'Explainer motion graphics', clientId: 'CL-003', client: clientSnap(clients[2]), items: [{ id: 'itx', serviceId: 'SV-002', name: 'Motion Graphics', description: '60-second explainer, 2 revisions', quantity: 1, unit: 'Video', unitPrice: 45000, discount: null }], createdAt: ts(25), updatedAt: ts(25) }),
    base({ issuedAt: ts(2), terms: { paymentTerms: 'নির্ধারিত তারিখের মধ্যে পেমেন্ট সম্পন্ন করার অনুরোধ রইল।', terms: '- সম্পূর্ণ পেমেন্টের পর চূড়ান্ত ফাইল হস্তান্তর করা হবে।\n- পেমেন্টের রেফারেন্সে ইনভয়েস নম্বর উল্লেখ করুন।', notes: 'আপনার সাথে কাজ করতে পেরে আমরা আনন্দিত।' }, id: 'd7', type: 'invoice', number: 'INV-2026-004', status: 'unpaid', language: 'bn', currency: 'BDT', issueDate: ago(2), dueDate: addDaysISO(today, 12), projectTitle: 'কনটেন্ট স্ট্র্যাটেজি, জানুয়ারি', clientId: 'CL-002', client: clientSnap(clients[1]), items: [item(4, 1, 20000, 'bn')], paymentMethodIds: ['pm_bkash'], createdAt: ts(2), updatedAt: ts(2) }),
    base({ id: 'd9', type: 'invoice', number: 'INV-2026-005', status: 'draft', language: 'en', currency: 'BDT', issueDate: today, dueDate: addDaysISO(today, 7), projectTitle: 'Menu photo reels, January', clientId: 'CL-004', client: clientSnap(clients[3]), items: [withDesc(item(0, 4, 3000), 'Short menu reels with captions.')], tax: { enabled: true, rate: 5, label: 'VAT' }, terms: { paymentTerms: 'Please pay within the due date shown above.', terms: '- Final files are delivered after full payment.\n- Please mention the invoice number as the payment reference.', notes: 'Thank you for your business.' }, paymentMethodIds: ['pm_bank', 'pm_bkash'], createdAt: ts(0, 3), updatedAt: ts(0, 3) }),
  ];

  const payments = [
    { id: 'PAY-0001', invoiceId: 'd4', invoiceNumber: 'INV-2026-001', currency: 'BDT', receiptId: 'r1', clientId: 'CL-001', date: ago(26), amount: 2500000, methodId: 'pm_bank', methodLabel: 'Bank Transfer', transactionId: 'TRX-88213', reference: 'INV-2026-001', notes: 'Advance', reversed: false, createdAt: ts(26) },
    { id: 'PAY-0002', invoiceId: 'd4', invoiceNumber: 'INV-2026-001', currency: 'BDT', receiptId: 'r2', clientId: 'CL-001', date: ago(12), amount: 830000, methodId: 'pm_bkash', methodLabel: 'bKash', transactionId: 'BK7H2K9Q1', reference: 'INV-2026-001', notes: 'Final payment', reversed: false, createdAt: ts(12) },
    { id: 'PAY-0003', invoiceId: 'd5', invoiceNumber: 'INV-2026-002', currency: 'BDT', receiptId: 'r3', clientId: 'CL-001', date: ago(4), amount: 2000000, methodId: 'pm_bank', methodLabel: 'Bank Transfer', transactionId: 'TRX-90544', reference: 'INV-2026-002', notes: 'Part payment', reversed: false, createdAt: ts(4) },
    { id: 'PAY-0004', invoiceId: 'd5', invoiceNumber: 'INV-2026-002', currency: 'BDT', receiptId: 'r4', clientId: 'CL-001', date: ago(3), amount: 2300000, methodId: 'pm_bkash', methodLabel: 'bKash', transactionId: 'BK9X1M0Z7', reference: 'INV-2026-002', notes: '', reversed: true, reversedAt: ts(2), reversedReason: 'Entered by mistake: the client had not paid the balance yet', createdAt: ts(3) },
  ];

  // Receipts made from those payments (figures frozen as at each payment).
  const methodType = { pm_bank: 'bank', pm_bkash: 'bkash' };
  const receiptFor = (rid, num, pay, extra = {}) => {
    const inv = documents.find((d) => d.id === pay.invoiceId);
    const fig = receiptFigures(inv, payments.filter((p) => p.invoiceId === inv.id && (!p.reversed || p.id === pay.id)), pay);
    return {
      id: rid, type: 'receipt', number: num, status: 'issued', language: inv.language, bnNumerals: 'bn', currency: inv.currency,
      issueDate: pay.date, paymentDate: pay.date, paymentId: pay.id, invoiceId: inv.id, invoiceNumber: inv.number, quotationNumber: inv.quotationNumber || null,
      clientId: inv.clientId, client: inv.client, projectTitle: inv.projectTitle, amount: pay.amount,
      payment: { id: pay.id, date: pay.date, method: pay.methodLabel, methodType: methodType[pay.methodId] || '', transactionId: pay.transactionId, reference: pay.reference },
      figures: fig, notes: '', snapshot: null, history: [], archived: false, createdAt: pay.createdAt, updatedAt: pay.createdAt, ...extra,
    };
  };
  const year = new Date().getFullYear();
  documents.push(
    receiptFor('r1', `RC-${year}-001`, payments[0]),
    receiptFor('r2', `RC-${year}-002`, payments[1]),
    receiptFor('r3', `RC-${year}-003`, payments[2], { language: 'bn' }),
    receiptFor('r4', `RC-${year}-004`, payments[3], { status: 'void', voidReason: payments[3].reversedReason, voidedAt: payments[3].reversedAt }),
  );

  // ---- Long documents (Phase 04): page breaks, repeated table headings, Bangla and mixed text ----
  const longItemsBn = [
    [0, 6, 3000, 'প্রতিটি ভিডিওর জন্য কাটিং, কালার কারেকশন, সাবটাইটেল (বাংলা ও English), সাউন্ড ব্যালান্স এবং ব্র্যান্ডের লোগো অ্যানিমেশন অন্তর্ভুক্ত।'],
    [1, 3, 6500, 'পণ্যের বৈশিষ্ট্য ব্যাখ্যা করতে ২০–৩০ সেকেন্ডের অ্যানিমেটেড ইনফোগ্রাফিক্স; স্টোরিবোর্ড অনুমোদনের পর কাজ শুরু হবে।'],
    [2, 12, 1500, 'ফেসবুক ও ইনস্টাগ্রামের জন্য পোস্ট ডিজাইন — প্রতিটি ডিজাইন ১:১ ও ৪:৫ দুই মাপে, সম্পাদনযোগ্য ফাইলসহ।'],
    [3, 2, 12000, 'ঈদ ক্যাম্পেইনের জন্য ৩০ সেকেন্ডের বিজ্ঞাপন: স্ক্রিপ্ট, শুটিং পরিকল্পনা, এডিটিং ও মিউজিক লাইসেন্সিং সহায়তা।'],
    [4, 2, 20000, 'দুই মাসের কনটেন্ট ক্যালেন্ডার, হুক ও ক্যাপশন লেখা, প্রতিযোগী বিশ্লেষণ এবং মাসিক রিপোর্ট।'],
    [5, 2, 25000, 'পেজ ম্যানেজমেন্ট: পোস্ট শিডিউলিং, কমেন্ট ও ইনবক্সের উত্তর, সাপ্তাহিক পারফরম্যান্স সারসংক্ষেপ।'],
    [6, 5, 5000, 'পণ্যের ব্যবহার দেখিয়ে ইউজিসি-স্টাইলের ভিডিও; মডেল ও লোকেশনের খরচ আলাদা।'],
    [7, 1, 35000, 'পূর্ণাঙ্গ প্রোডাকশন: প্রি-প্রোডাকশন মিটিং, এক দিনের শুটিং, এডিটিং, কালার গ্রেডিং ও চূড়ান্ত ডেলিভারি।'],
    [0, 4, 3000, 'রিলস ও শর্টসের জন্য উল্লম্ব (৯:১৬) ভার্সন, ক্যাপশনসহ।'],
    [2, 6, 1500, 'স্টোরি ডিজাইন সেট — অফার, কাউন্টডাউন ও টেস্টিমোনিয়াল।'],
    [1, 2, 6500, 'লোগো রিভিল ও ইনট্রো/আউট্রো অ্যানিমেশন, ব্র্যান্ড গাইডলাইন অনুযায়ী।'],
    [4, 1, 20000, 'লঞ্চ-পরবর্তী এক মাসের কৌশল পর্যালোচনা ও উন্নয়ন পরিকল্পনা।'],
  ];
  documents.push(base({
    id: 'd10', type: 'quotation', number: `QT-${year}-005`, status: 'sent', language: 'bn', currency: 'BDT', issueDate: ago(1), validUntil: addDaysISO(today, 14), sentAt: ts(1),
    projectTitle: 'শাপলা অর্গানিকস — বার্ষিক ব্র্যান্ড ক্যাম্পেইন ২০২৭ (Brand Campaign)', clientId: 'CL-002', client: clientSnap(clients[1]),
    items: longItemsBn.map(([i, q, r, d]) => withDesc(item(i, q, r, 'bn'), d)),
    discount: { type: 'percent', value: 5 }, tax: { enabled: true, rate: 5, label: 'ভ্যাট' },
    project: {
      overview: 'শাপলা অর্গানিকসের নতুন অর্গানিক পণ্যের লাইনের জন্য বছরব্যাপী একটি সমন্বিত ব্র্যান্ড ক্যাম্পেইন। লক্ষ্য হলো ফেসবুক, ইনস্টাগ্রাম ও ইউটিউবে ব্র্যান্ডের পরিচিতি বাড়ানো, নিয়মিত কনটেন্টের মাধ্যমে গ্রাহকের আস্থা তৈরি করা এবং অনলাইন অর্ডার বৃদ্ধি করা। প্রতিটি কনটেন্ট বাংলায় তৈরি হবে; প্রয়োজনে English সাবটাইটেল যুক্ত করা হবে।',
      scope: '- ক্যাম্পেইনের সৃজনশীল ধারণা ও ভিজ্যুয়াল স্টাইল নির্ধারণ\n- ভিডিও এডিটিং, মোশন গ্রাফিক্স ও সোশ্যাল মিডিয়া ডিজাইন\n- কনটেন্ট ক্যালেন্ডার ও পোস্টিং ব্যবস্থাপনা\n- মাসিক পারফরম্যান্স রিপোর্ট ও পরামর্শ',
      deliverables: '- ১০টি সম্পাদিত ভিডিও (১৬:৯ ও ৯:১৬)\n- ৫টি মোশন গ্রাফিক্স ভিডিও\n- ১৮টি পোস্ট ও ৬টি স্টোরি ডিজাইন\n- দুই মাসের কনটেন্ট ক্যালেন্ডার',
      timeline: 'প্রথম মাসে পরিকল্পনা ও প্রথম ধাপের কনটেন্ট; দ্বিতীয় ও তৃতীয় মাসে নিয়মিত প্রকাশ; চতুর্থ মাসে পর্যালোচনা ও পরবর্তী পরিকল্পনা।',
      milestones: '- সপ্তাহ ১: ব্রিফ, মুড বোর্ড ও স্ক্রিপ্ট অনুমোদন\n- সপ্তাহ ৩: প্রথম ভিডিও সেট ডেলিভারি\n- সপ্তাহ ৬: ঈদ ক্যাম্পেইন বিজ্ঞাপন\n- সপ্তাহ ১২: চূড়ান্ত রিপোর্ট',
    },
    terms: {
      ...BN_TERMS,
      terms: BN_TERMS.terms + '\n- ক্লায়েন্টের দেওয়া ছবি, ফুটেজ ও তথ্যের নির্ভুলতার দায় ক্লায়েন্টের।\n- কাজের মাঝপথে পরিধি পরিবর্তন হলে সময়সূচি ও মূল্য পুনর্নির্ধারণ করা হবে।\n- চূড়ান্ত ফাইলের ব্যবহারস্বত্ব সম্পূর্ণ পেমেন্টের পর ক্লায়েন্টের কাছে হস্তান্তরিত হবে; পোর্টফোলিওতে কাজটি দেখানোর অধিকার সংরক্ষিত।',
    },
    paymentMethodIds: ['pm_bkash', 'pm_bank'], createdAt: ts(2), updatedAt: ts(1),
  }));
  const mixedItems = [
    ['Talking Head Video Editing', 'Interview cuts — বাংলা সাবটাইটেলসহ, 60–90 sec each.', 6, 'Video', 3000],
    ['Motion Graphics', 'Lower thirds, title cards ও animated price tags.', 3, 'Video', 6500],
    ['Social Media Content Design', 'Facebook/Instagram posts, 1:1 + 4:5 — অফার ও প্রোডাক্ট হাইলাইট।', 15, 'Design', 1500],
    ['Video Advertisement', '30-sec Boosted ad, দুইটি ভার্সন (A/B test)।', 2, 'Video', 12000],
    ['Content Strategy', 'Monthly calendar, hooks, ক্যাপশন রাইটিং।', 1, 'Month', 20000],
    ['Social Media Management', 'Scheduling, inbox replies, weekly report — ২৪ ঘণ্টার মধ্যে রিপ্লাই।', 1, 'Month', 25000],
    ['UGC / Product Presentation', 'Creator-style unboxing ও রিভিউ ভিডিও।', 4, 'Video', 5000],
    ['Thumbnail Design', 'YouTube thumbnails, বাংলা টাইটেল টাইপোগ্রাফি।', 10, 'Design', 800],
    ['Reels Versions', '9:16 cut-downs with captions — প্রতিটি ১৫–৩০ সেকেন্ড।', 8, 'Video', 1800],
    ['Colour Grading', 'Consistent brand look across all videos।', 6, 'Video', 1200],
    ['Sound Design', 'Music licensing support, noise clean-up ও mixing।', 6, 'Video', 1000],
    ['Story Templates', 'Editable Canva templates — বাংলা ও English দুই ভাষায়।', 6, 'Design', 1500],
    ['Campaign Report', 'Reach, engagement ও sales summary with recommendations।', 1, 'Project', 6000],
    ['Revision Hours', 'Extra revision requests beyond two rounds — ঘণ্টাভিত্তিক।', 5, 'Hour', 1500],
  ];
  documents.push(base({
    issuedAt: ts(5), id: 'd11', type: 'invoice', number: `INV-${year}-006`, status: 'sent', sentAt: ts(5), language: 'en', currency: 'BDT', issueDate: ago(5), dueDate: addDaysISO(today, 9),
    projectTitle: 'Shapla Organics — Eid campaign (ঈদ ক্যাম্পেইন) full package', clientId: 'CL-002', client: clientSnap(clients[1]),
    items: mixedItems.map(([name, description, quantity, unit, rate], i) => ({ id: 'itm' + i, serviceId: null, name, description, quantity, unit, unitPrice: rate * 100, discount: null })),
    discount: { type: 'fixed', value: 500000 },
    project: { overview: 'Full Eid campaign package for Shapla Organics: video, design and page management. সব কনটেন্ট বাংলা ও English দুই ভাষায় তৈরি।' },
    terms: {
      paymentTerms: 'Please pay the balance by the due date. পেমেন্টের রেফারেন্সে ইনভয়েস নম্বর লিখুন।',
      terms: '- Final files are delivered after full payment. সম্পূর্ণ পেমেন্টের পর চূড়ান্ত ফাইল দেওয়া হবে।\n- Late payments may delay the next month\'s schedule.',
      notes: 'Thank you — আপনার সাথে কাজ করতে পেরে ভালো লাগছে।',
    },
    paymentMethodIds: ['pm_bkash', 'pm_bank'], createdAt: ts(5), updatedAt: ts(1),
  }));
  const pay5 = { id: 'PAY-0005', invoiceId: 'd11', invoiceNumber: `INV-${year}-006`, currency: 'BDT', receiptId: 'r5', clientId: 'CL-002', date: ago(1), amount: 10000000, methodId: 'pm_bkash', methodLabel: 'bKash', transactionId: 'BKQ4M8T2ZX', reference: `INV-${year}-006`, notes: 'Advance', reversed: false, createdAt: ts(1) };
  payments.push(pay5);
  documents.push(receiptFor('r5', `RC-${year}-005`, pay5, { notes: 'Advance received for the Eid campaign. বাকি টাকা চূড়ান্ত ডেলিভারির সময় পরিশোধযোগ্য।' }));

  // Sent, issued and receipted documents carry the settings they were issued with (frozen snapshot).
  const settingVal = (k) => settings.find((x) => x.key === k).value;
  const freeze = (d) => ({
    profile: { ...settingVal('profile') },
    template: JSON.parse(JSON.stringify(settingVal('templates')[d.type])),
    paymentMethods: settingVal('paymentMethods').filter((m) => (d.paymentMethodIds || []).includes(m.id)),
    prefs: { dateFormat: settingVal('preferences').dateFormat, bnTitles: settingVal('preferences').bnTitles },
    templateVersion: TEMPLATE_VERSION,
    client: d.client ? { ...d.client } : null,
    language: d.language, currency: d.currency,
    ...(d.type === 'receipt' ? { figures: d.figures } : { totals: documentTotals(d) }),
    frozenAt: d.updatedAt,
  });
  for (const d of documents) if (d.status !== 'draft') d.snapshot = freeze(d);

  const audit = [
    [34, 'Quotation QT-2026-001 created'], [30, 'Quotation QT-2026-001 approved'], [29, 'Invoice INV-2026-001 issued from QT-2026-001'],
    [26, 'Payment PAY-0001 recorded for INV-2026-001'], [12, 'Payment PAY-0002 recorded — INV-2026-001 fully paid'],
    [10, 'Invoice INV-2026-002 issued'], [4, 'Payment PAY-0003 recorded for INV-2026-002'], [3, 'Quotation QT-2026-002 sent'],
    [3, 'Payment PAY-0004 recorded for INV-2026-002'], [2, 'Payment PAY-0004 reversed: entered by mistake'], [2, 'Invoice INV-2026-004 issued'], [5, 'Invoice INV-2026-006 issued'], [1, 'Quotation QT-2026-005 sent'], [1, 'Payment PAY-0005 recorded for INV-2026-006'], [1, 'Quotation QT-2026-004 approved'], [0, 'Quotation QT-2026-003 saved as draft'],
  ].map(([d, label], i) => ({ seq: i + 1, at: ts(d, 1), action: 'sample', label }));

  const counters = [
    { key: `num:quotation:${new Date().getFullYear()}`, value: 5 },
    { key: `num:invoice:${new Date().getFullYear()}`, value: 6 },
    { key: `num:receipt:${new Date().getFullYear()}`, value: 5 },
    { key: 'id:CL', value: 4 }, { key: 'id:SV', value: 8 }, { key: 'id:PAY', value: 5 },
  ];

  const data = { settings: settings.map((s) => ({ ...s, updatedAt: now })), clients, services, documents, payments, counters, audit };
  await transaction(STORES, 'readwrite', async (tx) => {
    for (const s of STORES) {
      const store = tx.objectStore(s);
      await req(store.clear());
      for (const row of data[s] || []) await req(store.put(row));
    }
  });
}
