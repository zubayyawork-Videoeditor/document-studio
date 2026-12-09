/**
 * design-samples.js — fixed sample content for the Design & Branding preview.
 * The preview runs these through the real templates and page engine, so what
 * you see there is exactly what an exported document looks like.
 * Nothing here is saved or numbered.
 */
const TXT = {
  en: {
    client: { name: 'Bright Leaf Agency', contactPerson: 'Farhana Rahman', designation: 'Marketing Lead', address: 'House 12, Road 5, Dhanmondi, Dhaka 1205', phone: '+880 1711-000000', email: 'hello@brightleaf.example' },
    project: 'Product launch video campaign',
    overview: 'A short launch campaign for the new skincare line: one hero video and supporting social cuts.',
    items: [
      ['Talking Head Video Editing', 'Cutting, colour correction, captions and sound clean-up.', 4, 'Video', 300000],
      ['Motion Graphics', 'Animated titles and product call-outs.', 2, 'Video', 500000],
      ['Content Strategy', 'Posting plan and hooks for four weeks.', 1, 'Month', 800000],
    ],
    paymentTerms: '50% advance before work starts; the rest on final delivery.',
    terms: 'Two rounds of revisions are included.\nRaw footage is supplied by the client.',
    notes: '',
    method: 'bKash', txn: 'BK7X29QD41',
  },
  bn: {
    client: { name: 'ব্রাইট লিফ এজেন্সি', contactPerson: 'ফারহানা রহমান', designation: 'মার্কেটিং লিড', address: 'বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা ১২০৫', phone: '+880 1711-000000', email: 'hello@brightleaf.example' },
    project: 'প্রোডাক্ট লঞ্চ ভিডিও ক্যাম্পেইন',
    overview: 'নতুন স্কিনকেয়ার লাইনের জন্য একটি লঞ্চ ক্যাম্পেইন: একটি মূল ভিডিও ও সোশ্যাল মিডিয়ার ছোট ভার্সন।',
    items: [
      ['টকিং হেড ভিডিও এডিটিং', 'কাটিং, কালার কারেকশন, ক্যাপশন ও সাউন্ড ক্লিন-আপ।', 4, 'Video', 300000],
      ['মোশন গ্রাফিক্স', 'অ্যানিমেটেড টাইটেল ও প্রোডাক্ট কল-আউট।', 2, 'Video', 500000],
      ['কনটেন্ট স্ট্র্যাটেজি', 'চার সপ্তাহের পোস্টিং প্ল্যান ও হুক।', 1, 'Month', 800000],
    ],
    paymentTerms: 'কাজ শুরুর আগে ৫০% অগ্রিম; বাকি অংশ চূড়ান্ত ডেলিভারির সময়।',
    terms: 'দুই দফা রিভিশন অন্তর্ভুক্ত।\nকাঁচা ফুটেজ ক্লায়েন্ট সরবরাহ করবেন।',
    notes: '',
    method: 'বিকাশ', txn: 'BK7X29QD41',
  },
};

const ISSUE = '2026-12-09';

/** Returns { doc, extra } where extra is merged into the render context. */
export function designSample(type, lang = 'en') {
  const s = TXT[lang === 'bn' ? 'bn' : 'en'];
  const base = {
    id: 'design-sample', language: lang, bnNumerals: 'bn', currency: 'BDT',
    issueDate: ISSUE, client: s.client, projectTitle: s.project,
  };
  const items = s.items.map(([name, description, quantity, unit, unitPrice], i) => ({ id: 'i' + i, name, description, quantity, unit, unitPrice, discount: null }));
  const common = {
    ...base, items, discount: { type: 'percent', value: 0 }, tax: { enabled: false, rate: 0, label: '' },
    project: { overview: s.overview, scope: '', deliverables: '', timeline: '', milestones: '' },
    terms: { paymentTerms: s.paymentTerms, advancePayment: '', deliveryTimeline: '', revisionPolicy: '', terms: s.terms, notes: s.notes },
  };
  // 4 × 3,000 + 2 × 5,000 + 1 × 8,000 = 30,000 Taka (in paisa below)
  const payment = { id: 'PAY-S1', date: '2026-12-05', amount: 1500000, methodLabel: s.method, transactionId: s.txn, reversed: false };
  if (type === 'quotation') {
    return { doc: { ...common, type, number: 'QT-2026-001', status: 'sent', validUntil: '2026-12-24' }, extra: {} };
  }
  if (type === 'invoice') {
    return {
      doc: { ...common, type, number: 'INV-2026-001', status: 'unpaid', dueDate: '2026-12-16', quotationNumber: 'QT-2026-001' },
      extra: { payments: [payment] },
    };
  }
  return {
    doc: {
      ...base, type: 'receipt', number: 'RC-2026-001', status: 'issued', invoiceNumber: 'INV-2026-001', quotationNumber: 'QT-2026-001',
      amount: payment.amount, notes: '',
      payment: { date: payment.date, method: s.method, transactionId: s.txn, reference: '' },
      figures: { invoiceTotal: 3000000, previous: 0, current: 1500000, cumulative: 1500000, remaining: 1500000, earlierCount: 0 },
    },
    extra: {},
  };
}
