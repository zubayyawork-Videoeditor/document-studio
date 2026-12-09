/**
 * backup.js — full JSON backup, validation, restore and clear.
 *
 * Safety rules:
 * - Import validates the whole file (format, versions, check value, links)
 *   before touching anything.
 * - The file is compared with the data here first: identical backups are
 *   recognised, and records that differ are listed.
 * - Two ways to restore, both confirmed by you:
 *   "Add new records only" never changes or removes anything already here;
 *   "Replace all data" downloads a backup of the current data first and asks
 *   you to type REPLACE.
 * - Each restore runs in ONE transaction (all or nothing) and is checked
 *   afterwards by counting the stored records.
 */
import { DB_NAME, DB_VERSION, STORES, getAll, transaction, req, setSetting, logAudit, storeCounts, notifyChange } from './database.js';
import { APP_VERSION } from './defaults.js';
import { html, downloadBlob } from './ui/dom.js';
import { modal, toast, typedConfirm } from './ui/feedback.js';
import { todayISO } from './localization.js';
import { backupChecksum, compareData, planMerge, KEY_OF } from './backup-compare.js';

export const BACKUP_FORMAT = 'zubayya-bds-backup';
export const BACKUP_FORMAT_VERSION = 2; // 2: adds the check value

export async function buildBackup() {
  const data = {};
  for (const s of STORES) data[s] = await getAll(s);
  const counts = Object.fromEntries(STORES.map((s) => [s, data[s].length]));
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    checksum: backupChecksum(data),
    appVersion: APP_VERSION,
    database: DB_NAME,
    schemaVersion: DB_VERSION,
    createdAt: new Date().toISOString(),
    counts,
    data,
  };
}

/** Downloads a full backup. Resolves only after the file has been generated. */
export async function exportBackup(label = '') {
  const backup = await buildBackup();
  const json = JSON.stringify(backup, null, 1);
  const blob = new Blob([json], { type: 'application/json' });
  const time = new Date().toTimeString().slice(0, 5).replace(':', '');
  const name = `BDS-Backup-${todayISO()}-${time}${label ? '-' + label : ''}.json`;
  const saved = await downloadBlob(blob, name);
  if (!saved) throw new Error('The backup download was cancelled.');
  await setSetting('lastBackupAt', backup.createdAt);
  await logAudit('backup.export', { label: `Backup downloaded (${name})` });
  return { name, size: blob.size, counts: backup.counts };
}

/**
 * Validates a parsed backup object. Returns { ok, errors[], warnings[], counts }.
 * Exported for tests.
 */
export function validateBackup(b) {
  const errors = [];
  const warnings = [];
  if (!b || typeof b !== 'object') return { ok: false, errors: ['The file is not a valid backup.'], warnings };
  if (b.format !== BACKUP_FORMAT) errors.push('This file is not a Business Document Studio backup.');
  if (typeof b.formatVersion === 'number' && b.formatVersion > BACKUP_FORMAT_VERSION) errors.push('The backup was made by a newer version of the app. Update the app first.');
  if (typeof b.schemaVersion !== 'number') errors.push('The backup has no schema version.');
  else if (b.schemaVersion > DB_VERSION) errors.push(`The backup was made by a newer version of the app (schema ${b.schemaVersion}). Update the app first.`);
  if (!b.data || typeof b.data !== 'object') errors.push('The backup contains no data section.');
  if (errors.length) return { ok: false, errors, warnings };
  if (b.checksum) {
    if (backupChecksum(b.data) !== b.checksum) errors.push('The file was changed or damaged after it was made (its check value does not match). Use an untouched copy of the backup.');
  } else warnings.push('This backup was made by an older version and has no check value, so damage to the file cannot be detected. It was checked record by record instead.');
  if (errors.length) return { ok: false, errors, warnings };

  const d = b.data;
  for (const s of STORES) {
    if (d[s] === undefined) { d[s] = []; warnings.push(`No “${s}” section; it will be empty.`); }
    if (!Array.isArray(d[s])) errors.push(`The “${s}” section is damaged.`);
  }
  if (errors.length) return { ok: false, errors, warnings };

  const keyOf = KEY_OF;
  for (const s of STORES) {
    const seen = new Set();
    d[s].forEach((row, i) => {
      const k = row && row[keyOf[s]];
      if (k === undefined || k === null || k === '') { if (s !== 'audit') errors.push(`${s}: record ${i + 1} has no ${keyOf[s]}.`); return; }
      if (seen.has(k)) errors.push(`${s}: “${k}” appears twice.`);
      seen.add(k);
    });
  }

  const numbers = new Set();
  d.documents.forEach((doc) => {
    if (!['quotation', 'invoice', 'receipt'].includes(doc.type)) errors.push(`Document ${doc.id} has an unknown type.`);
    if (doc.number) {
      if (numbers.has(doc.number)) errors.push(`Document number ${doc.number} is used twice.`);
      numbers.add(doc.number);
    }
  });
  const docIds = new Set(d.documents.map((x) => x.id));
  const invoiceIds = new Set(d.documents.filter((x) => x.type === 'invoice').map((x) => x.id));
  const paymentIds = new Set(d.payments.map((p) => p.id));
  const clientIds = new Set(d.clients.map((c) => c.id));
  d.payments.forEach((p) => {
    if (!invoiceIds.has(p.invoiceId)) errors.push(`Payment ${p.id} points to an invoice that is not in the backup.`);
    if (!Number.isInteger(p.amount) || p.amount <= 0) errors.push(`Payment ${p.id} has an invalid amount.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) errors.push(`Payment ${p.id} has an invalid date.`);
  });
  d.documents.forEach((doc) => {
    const name = doc.number || doc.id;
    if (doc.type !== 'receipt' && !Array.isArray(doc.items)) errors.push(`${name}: its list of services is missing.`);
    (doc.items || []).forEach((it, i) => { if (!Number.isFinite(Number(it.unitPrice)) || !Number.isFinite(Number(it.quantity))) errors.push(`${name}: line ${i + 1} has an invalid price or quantity.`); });
    if (doc.type === 'receipt' && !Number.isInteger(doc.amount)) errors.push(`${name}: invalid amount.`);
    if (doc.issueDate && !/^\d{4}-\d{2}-\d{2}$/.test(doc.issueDate)) errors.push(`${name}: invalid issue date.`);
  });
  d.counters.forEach((c) => { if (!Number.isFinite(Number(c.value))) errors.push(`Counter ${c.key} has an invalid value.`); });
  d.documents.filter((x) => x.type === 'receipt').forEach((r) => {
    if (!paymentIds.has(r.paymentId)) errors.push(`Receipt ${r.number || r.id} has no matching payment record.`);
  });
  d.documents.forEach((doc) => {
    if (doc.clientId && !clientIds.has(doc.clientId)) warnings.push(`${doc.number || doc.id}: its client record is missing (the client details saved in the document are kept).`);
    if (doc.quotationId && !docIds.has(doc.quotationId)) warnings.push(`${doc.number || doc.id}: linked quotation is missing.`);
  });

  const counts = Object.fromEntries(STORES.map((s) => [s, d[s].length]));
  return { ok: errors.length === 0, errors: errors.slice(0, 30), warnings: warnings.slice(0, 30), counts };
}

/**
 * Upgrades a backup made with an older database schema to the current one.
 * Schema 1 is the only schema so far, so there is nothing to convert yet; a
 * future schema change adds its step here (and a test). Newer backups are
 * refused by validateBackup.
 */
const BACKUP_MIGRATIONS = []; // index = from-version - 1
export function migrateBackup(b) {
  let v = b.schemaVersion || 1;
  while (v < DB_VERSION) { BACKUP_MIGRATIONS[v - 1](b); v++; }
  b.schemaVersion = DB_VERSION;
  return b;
}

/** Replaces all data with the backup's data in one transaction. */
export async function restoreBackup(b) {
  const data = migrateBackup(b).data;
  await transaction(STORES, 'readwrite', async (tx) => {
    for (const s of STORES) {
      const store = tx.objectStore(s);
      await req(store.clear());
      for (const row of data[s]) await req(store.put(row));
    }
  });
  await logAudit('backup.restore', { label: `Backup restored, all data replaced (backup created ${String(b.createdAt || '').slice(0, 10)})` });
  notifyChange('*');
  const expected = Object.fromEntries(STORES.map((st) => [st, data[st].length]));
  expected.audit += 1;
  await verifyCounts(expected);
}

/** Reads every store. */
export async function readAllData() {
  const out = {};
  for (const st of STORES) out[st] = await getAll(st);
  return out;
}

/** Adds the backup's new records; nothing already here is changed. Returns the plan that was applied. */
export async function mergeBackup(b) {
  const data = migrateBackup(b).data;
  const current = await readAllData();
  const plan = planMerge(data, current);
  await transaction(['settings', 'clients', 'services', 'documents', 'payments', 'counters'], 'readwrite', async (tx) => {
    for (const [st, rows] of Object.entries(plan.add)) {
      const store = tx.objectStore(st);
      // add() fails instead of overwriting if a record appeared meanwhile, which cancels the whole merge.
      for (const row of rows) await req(store.add(row));
    }
    const counters = tx.objectStore('counters');
    for (const c of plan.counters) await req(counters.put(c));
  });
  const n = Object.values(plan.add).reduce((a, r) => a + r.length, 0);
  await logAudit('backup.merge', { label: `Backup merged: ${n} new records added, ${plan.skipped.length} skipped (backup created ${String(b.createdAt || '').slice(0, 10)})` });
  notifyChange('*');
  const expected = Object.fromEntries(['clients', 'services', 'documents', 'payments'].map((st) => [st, current[st].length + plan.add[st].length]));
  await verifyCounts(expected);
  return plan;
}

/** Confirms the stored record counts after a restore. */
async function verifyCounts(expected) {
  const now = await storeCounts();
  const off = Object.entries(expected).filter(([st, n]) => now[st] !== n);
  if (off.length) throw new Error(`The restore finished, but the record counts do not match (${off.map(([st, n]) => `${st}: expected ${n}, found ${now[st]}`).join('; ')}). Restore the backup that was downloaded before the restore.`);
}

function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

const STORE_LABEL = { clients: 'Clients', services: 'Services', documents: 'Documents', payments: 'Payments', settings: 'Settings' };

function compareTable(cmp, current) {
  return html`<div class="table-wrap"><table class="table">
    <thead><tr><th>Records</th><th class="right">In the file</th><th class="right">Here now</th><th class="right">New</th><th class="right">Same as here</th><th class="right">Different</th></tr></thead>
    <tbody>${Object.entries(cmp.stores).map(([st, c]) => html`<tr><td>${STORE_LABEL[st]}</td><td class="right num">${c.incoming}</td><td class="right num">${current[st].length}</td><td class="right num">${c.added}</td><td class="right num">${c.same}</td><td class="right num" style="${c.different ? 'color:var(--c-warning-text,#8a5a00);font-weight:600' : ''}">${c.different}</td></tr>`)}</tbody>
  </table></div>`;
}
const list = (items, max = 8) => html`<ul style="margin:4px 0 0;padding-left:18px">${items.slice(0, max).map((w) => html`<li>${w}</li>`)}${items.length > max ? html`<li>… and ${items.length - max} more</li>` : ''}</ul>`;

/**
 * Full import flow: pick file → validate → compare with current data →
 * choose "add new records only" or "replace all" → restore → verify.
 * Returns true if anything was changed.
 */
export async function restoreFromFile({ fromWizard = false } = {}) {
  const file = await pickFile();
  if (!file) return false;
  let parsed;
  try {
    if (file.size > 200 * 1024 * 1024) throw new Error('too large');
    parsed = JSON.parse(await file.text());
  } catch (_) {
    toast('This file could not be read as a backup (it is not a valid backup file).', 'error');
    return false;
  }
  const v = validateBackup(parsed);
  if (!v.ok) {
    await modal({
      title: 'This backup cannot be imported',
      body: html`<div class="alert alert-error" style="margin-bottom:12px">Nothing was changed. The file has these problems:</div>${list(v.errors, 30)}`,
      actions: [{ label: 'Close', value: true, kind: 'primary' }],
    });
    return false;
  }
  const current = await readAllData();
  const cmp = compareData(parsed.data, current);
  const hasData = ['documents', 'clients', 'payments', 'services'].some((st) => current[st].length > 0);
  const created = parsed.createdAt ? new Date(parsed.createdAt).toLocaleString('en-GB') : 'unknown date';

  if (hasData && cmp.identical) {
    await modal({
      title: 'This backup is already here',
      body: html`<p>The backup from <strong>${created}</strong> contains exactly the clients, services, documents, payments and settings that are stored now. There is nothing to restore, so nothing was changed.</p>`,
      actions: [{ label: 'OK', value: true, kind: 'primary' }],
    });
    return false;
  }

  const plan = hasData ? planMerge(parsed.data, current) : null;
  const newCount = plan ? Object.values(plan.add).reduce((a, r) => a + r.length, 0) : 0;
  const choice = await modal({
    title: 'Restore this backup?',
    size: 'lg',
    body: html`
      <p>Backup made on <strong>${created}</strong> by app version ${parsed.appVersion || 'unknown'} (database schema ${parsed.schemaVersion}${parsed.schemaVersion < DB_VERSION ? ', will be upgraded' : ''}).</p>
      ${compareTable(cmp, current)}
      ${v.warnings.length ? html`<div class="alert alert-info" style="margin-top:12px"><div><strong>Notes from the check:</strong>${list(v.warnings)}</div></div>` : ''}
      ${hasData ? html`
        ${cmp.conflicts.length ? html`<div class="alert alert-warning" style="margin-top:12px"><div><strong>${cmp.conflicts.length} record${cmp.conflicts.length === 1 ? '' : 's'} differ from what is stored here:</strong>${list(cmp.conflicts)}</div></div>` : ''}
        ${plan.warnings.length ? html`<div class="alert alert-warning" style="margin-top:12px"><div><strong>Possible duplicates:</strong>${list(plan.warnings)}</div></div>` : ''}
        <div class="restore-choices">
          <div><strong>Add new records only</strong><p class="small muted">Adds the ${newCount} record${newCount === 1 ? '' : 's'} that are not here yet. Nothing you have now is changed or removed; records that differ keep your current version.${plan.skipped.length ? ` ${plan.skipped.length} record${plan.skipped.length === 1 ? ' is' : 's are'} skipped.` : ''}</p></div>
          <div><strong>Replace all data</strong><p class="small muted">Everything here is replaced by the backup. A backup of your current data is downloaded first, and you will be asked to type REPLACE.</p></div>
        </div>` : html`<p style="margin-top:12px">There is no data here yet, so the backup is simply loaded.</p>`}`,
    actions: hasData
      ? [{ label: 'Cancel', value: null }, { label: 'Replace all data…', value: 'replace', kind: 'danger' }, ...(newCount ? [{ label: `Add ${newCount} new record${newCount === 1 ? '' : 's'}`, value: 'merge', kind: 'primary' }] : [])]
      : [{ label: 'Cancel', value: null }, { label: 'Restore backup', value: 'replace', kind: 'primary' }],
  });
  if (!choice) return false;

  if (choice === 'merge') {
    try {
      const done = await mergeBackup(parsed);
      const n = Object.values(done.add).reduce((a, r) => a + r.length, 0);
      await modal({
        title: 'Backup merged',
        body: html`<p>${n} new record${n === 1 ? ' was' : 's were'} added. Nothing that was already here was changed.</p>
          ${done.skipped.length ? html`<div class="alert alert-warning"><div><strong>Skipped:</strong>${list(done.skipped, 15)}</div></div>` : ''}`,
        actions: [{ label: 'OK', value: true, kind: 'primary' }],
      });
      return true;
    } catch (e) {
      toast('The merge failed and nothing was changed: ' + e.message, 'error');
      return false;
    }
  }

  if (hasData) {
    const ok = await typedConfirm({ title: 'Replace all data?', message: 'All clients, services, documents, payments and settings in this browser will be replaced by the backup. A backup of the current data is downloaded first.', word: 'REPLACE', confirmLabel: 'Replace all data' });
    if (!ok) return false;
    if (!fromWizard) {
      try { await exportBackup('before-restore'); } catch (e) {
        toast('The safety backup of your current data could not be saved, so nothing was replaced: ' + e.message, 'error');
        return false;
      }
    }
  }
  try {
    await restoreBackup(parsed);
  } catch (e) {
    toast('Restore failed: ' + e.message, 'error');
    return false;
  }
  toast('Backup restored and checked.');
  return true;
}

/** Deletes every record after typed confirmation (backup offered first). */
export async function clearAllData() {
  const offer = await modal({
    title: 'Clear all data?',
    body: html`<p>This permanently deletes every client, service, document, payment and setting stored in this browser. It cannot be undone.</p><p>Download a backup first so you can restore it later.</p>`,
    actions: [{ label: 'Cancel', value: null }, { label: 'Continue without backup', value: 'skip', kind: 'danger' }, { label: 'Download backup and continue', value: 'backup', kind: 'primary' }],
  });
  if (!offer) return false;
  if (offer === 'backup') await exportBackup('before-clear');
  const ok = await typedConfirm({ title: 'Final confirmation', message: 'All Business Document Studio data in this browser will be deleted.', word: 'DELETE', confirmLabel: 'Delete everything' });
  if (!ok) return false;
  await clearAllStores();
  try { Object.keys(localStorage).filter((k) => k.startsWith('bds.')).forEach((k) => localStorage.removeItem(k)); } catch (_) { /* ignore */ }
  return true;
}

/** Empties every store in one transaction. */
export async function clearAllStores() {
  await transaction(STORES, 'readwrite', async (tx) => {
    for (const s of STORES) await req(tx.objectStore(s).clear());
  });
}
