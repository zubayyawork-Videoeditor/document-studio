/**
 * backup-compare.js — pure functions (no browser APIs) that compare a backup
 * with the data already stored and plan a safe merge. Used by backup.js and
 * by the unit tests.
 *
 * Merge rule: existing records are NEVER changed. A record from the backup is
 * added only when nothing here uses its key (or its document number); records
 * that already exist with different content are reported and skipped.
 */

export const KEY_OF = { settings: 'key', clients: 'id', services: 'id', documents: 'id', payments: 'id', counters: 'key', audit: 'seq' };
export const COMPARED_STORES = ['clients', 'services', 'documents', 'payments', 'settings'];
// Bookkeeping settings that change by themselves (e.g. when a backup is made) are not compared or merged.
const IGNORED_SETTINGS = new Set(['lastBackupAt']);
const relevant = (s, rows) => (s === 'settings' ? (rows || []).filter((r) => !IGNORED_SETTINGS.has(r.key)) : (rows || []));

/** Small, fast string hash (cyrb53); used as the backup's check value. */
export function hashString(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** Check value of a backup's data section. */
export function backupChecksum(data) { return hashString(JSON.stringify(data)); }

/** Same content, ignoring key order. */
export function sameRecord(a, b) { return stable(a) === stable(b); }
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

export function recordLabel(store, r) {
  if (store === 'documents') return r.number ? `${r.number}` : `draft ${r.id}`;
  if (store === 'clients') return `${r.name || ''} (${r.id})`;
  if (store === 'services') return `${r.nameEn || r.nameBn || ''} (${r.id})`;
  if (store === 'settings') return `setting “${r.key}”`;
  return String(r[KEY_OF[store]]);
}

/**
 * Compares backup data with current data.
 * Returns { stores: { name: { incoming, same, added, different } }, identical, conflicts: [text] }
 */
export function compareData(backupData, currentData) {
  const stores = {};
  const conflicts = [];
  for (const s of COMPARED_STORES) {
    const key = KEY_OF[s];
    const cur = new Map(relevant(s, currentData[s]).map((r) => [r[key], r]));
    const st = { incoming: 0, same: 0, added: 0, different: 0 };
    for (const r of relevant(s, backupData[s])) {
      st.incoming++;
      const here = cur.get(r[key]);
      if (!here) st.added++;
      else if (sameRecord(here, r)) st.same++;
      else { st.different++; if (s !== 'settings') conflicts.push(`${recordLabel(s, r)} exists here with different content`); }
    }
    stores[s] = st;
  }
  // The same document number on a different record would break numbering.
  const numHere = new Map((currentData.documents || []).filter((d) => d.number).map((d) => [d.number, d.id]));
  for (const d of backupData.documents || []) {
    if (d.number && numHere.has(d.number) && numHere.get(d.number) !== d.id) conflicts.push(`Document number ${d.number} is already used by a different document here`);
  }
  const identical = COMPARED_STORES.every((s) => stores[s].added === 0 && stores[s].different === 0)
    && COMPARED_STORES.every((s) => relevant(s, currentData[s]).length === stores[s].same);
  return { stores, identical, conflicts };
}

/**
 * Plans a merge that only ADDS records. Returns
 * { add: { store: [rows] }, counters: [rows to put], skipped: [text], warnings: [text] }
 */
export function planMerge(backupData, currentData) {
  const add = { settings: [], clients: [], services: [], documents: [], payments: [] };
  const skipped = [];
  const warnings = [];
  const has = (s, k) => (currentData[s] || []).some((r) => r[KEY_OF[s]] === k);
  const get = (s, k) => (currentData[s] || []).find((r) => r[KEY_OF[s]] === k);

  for (const s of ['settings', 'clients', 'services']) {
    for (const r of relevant(s, backupData[s])) {
      const k = r[KEY_OF[s]];
      if (!has(s, k)) add[s].push(r);
      else if (!sameRecord(get(s, k), r) && s !== 'settings') skipped.push(`${recordLabel(s, r)}: a different record with this ID exists here (kept yours)`);
    }
  }
  // Possible duplicate clients: same name or email under another ID.
  const norm = (v) => String(v || '').trim().toLowerCase();
  for (const c of add.clients) {
    const twin = (currentData.clients || []).find((x) => x.id !== c.id && ((norm(x.name) && norm(x.name) === norm(c.name)) || (norm(x.email) && norm(x.email) === norm(c.email))));
    if (twin) warnings.push(`Client “${c.name}” (${c.id}) looks like “${twin.name}” (${twin.id}) that you already have; both will be kept.`);
  }

  const numbersHere = new Set((currentData.documents || []).map((d) => d.number).filter(Boolean));
  const docOk = (d) => {
    if (has('documents', d.id)) {
      if (!sameRecord(get('documents', d.id), d)) skipped.push(`${recordLabel('documents', d)}: a different document with this ID exists here (kept yours)`);
      return false;
    }
    if (d.number && numbersHere.has(d.number)) { skipped.push(`${d.number}: this number is already used here by another document (kept yours)`); return false; }
    return true;
  };
  for (const d of (backupData.documents || []).filter((x) => x.type !== 'receipt')) {
    if (docOk(d)) { add.documents.push(d); if (d.number) numbersHere.add(d.number); }
  }
  const invoiceIds = new Set([...(currentData.documents || []), ...add.documents].filter((d) => d.type === 'invoice').map((d) => d.id));
  for (const p of backupData.payments || []) {
    if (has('payments', p.id)) {
      if (!sameRecord(get('payments', p.id), p)) skipped.push(`Payment ${p.id}: a different payment with this ID exists here (kept yours)`);
      continue;
    }
    if (!invoiceIds.has(p.invoiceId)) { skipped.push(`Payment ${p.id}: its invoice is not here and was not added`); continue; }
    add.payments.push({ ...p });
  }
  const paymentById = new Map([...(currentData.payments || []), ...add.payments].map((p) => [p.id, p]));
  const addedPayments = new Set(add.payments.map((p) => p.id));
  for (const r of (backupData.documents || []).filter((x) => x.type === 'receipt')) {
    const pay = paymentById.get(r.paymentId);
    if (!pay) { if (!has('documents', r.id)) skipped.push(`${recordLabel('documents', r)}: its payment is not here`); continue; }
    if (!addedPayments.has(pay.id) && pay.receiptId && pay.receiptId !== r.id) { skipped.push(`${recordLabel('documents', r)}: payment ${pay.id} already has another receipt here`); continue; }
    if (docOk(r)) { add.documents.push(r); if (r.number) numbersHere.add(r.number); }
  }
  // A payment added without its receipt must not point to a receipt that is not here.
  const receiptIds = new Set([...(currentData.documents || []), ...add.documents].filter((d) => d.type === 'receipt').map((d) => d.id));
  for (const p of add.payments) {
    if (p.receiptId && !receiptIds.has(p.receiptId)) { p.receiptId = null; warnings.push(`Payment ${p.id} was added without its receipt; you can create the receipt again from the payment.`); }
  }
  // Counters: keep the higher value, so no number is ever given out twice.
  const counters = [];
  const curCounters = new Map((currentData.counters || []).map((c) => [c.key, c.value]));
  for (const c of backupData.counters || []) {
    const here = curCounters.get(c.key);
    if (here === undefined || Number(c.value) > Number(here)) counters.push({ ...c, value: Math.max(Number(c.value) || 0, Number(here) || 0) });
  }
  return { add, counters, skipped, warnings };
}
