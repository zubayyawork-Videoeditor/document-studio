/**
 * backup-page.js — Backup & Restore page with storage status.
 */
import { html, mount } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/feedback.js';
import { storeCounts, storageStatus, getSetting, requestPersistence, DB_VERSION } from '../database.js';
import { exportBackup, restoreFromFile, clearAllData } from '../backup.js';
import { getPreferences } from '../settings-data.js';
import { APP_VERSION } from '../defaults.js';

function bytes(n) {
  if (n == null) return 'unknown';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export async function render(view) {
  const [counts, st, last, prefs] = await Promise.all([storeCounts(), storageStatus(), getSetting('lastBackupAt', null), getPreferences()]);
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
  const overdue = days === null || days > prefs.backupReminderDays;

  mount(view, html`
    <div class="page-head"><div><h1>Backup & Restore</h1><p>Your data lives only in this browser. A backup file is the way to move it or keep it safe.</p></div></div>

    ${overdue ? html`<div class="alert alert-warning" style="margin-bottom:20px">${icon('alert')}<div>${last ? `Your last backup was ${days} days ago.` : 'You have not made a backup yet.'} Download one now and keep it in Google Drive or OneDrive.</div></div>` : ''}

    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>Back up</h2></div>
        <div class="card-body">
          <p>Downloads one JSON file with every client, service, document, payment and setting.</p>
          <p class="muted small">Last backup: <strong>${last ? new Date(last).toLocaleString('en-GB') : 'never'}</strong></p>
          <button type="button" class="btn btn-primary" data-act="export">${icon('download')} Export full backup</button>
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Restore</h2></div>
        <div class="card-body">
          <p>Checks the file first (format, version, check value and links between records) and compares it with your current data. Then you choose:</p>
          <ul class="small" style="margin:0 0 12px;padding-left:18px"><li><strong>Add new records only</strong>: nothing you have now is changed.</li><li><strong>Replace all data</strong>: a backup of your current data is downloaded first, and you type REPLACE to confirm.</li></ul>
          <p class="small muted">Importing the same backup twice is recognised and changes nothing.</p>
          <button type="button" class="btn" data-act="import">${icon('upload')} Import backup file</button>
        </div>
      </section>
    </div>

    <section class="card" style="margin-top:24px">
      <div class="card-head"><h2>Storage status</h2>${st.persisted ? html`<span class="badge badge-success">Persistent storage on</span>` : html`<button type="button" class="btn btn-sm" data-act="persist">Ask browser to keep data permanently</button>`}</div>
      <div class="card-body">
        <div class="grid-3" style="gap:16px">
          <div><div class="muted small">Location</div><div>This browser (IndexedDB)</div></div>
          <div><div class="muted small">Space used</div><div>${bytes(st.usage)}</div></div>
          <div><div class="muted small">App / database version</div><div>${APP_VERSION} / schema ${DB_VERSION}</div></div>
        </div>
        <div class="table-wrap" style="margin-top:16px"><table class="table">
          <thead><tr><th>Records</th><th class="right">Count</th></tr></thead>
          <tbody>
            <tr><td>Clients</td><td class="right num">${counts.clients}</td></tr>
            <tr><td>Services</td><td class="right num">${counts.services}</td></tr>
            <tr><td>Documents (quotations, invoices, receipts)</td><td class="right num">${counts.documents}</td></tr>
            <tr><td>Payments</td><td class="right num">${counts.payments}</td></tr>
            <tr><td>Activity log entries</td><td class="right num">${counts.audit}</td></tr>
          </tbody></table></div>
      </div>
    </section>

    <section class="card" style="margin-top:24px;border-color:#EBCFD1">
      <div class="card-head"><h2 style="color:var(--c-error)">Danger zone</h2></div>
      <div class="card-body row" style="justify-content:space-between">
        <p style="margin:0">Delete all data from this browser. You will be offered a backup first.</p>
        <button type="button" class="btn btn-danger" data-act="clear">${icon('trash')} Clear all data</button>
      </div>
    </section>`);

  view.querySelector('[data-act=export]').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      const r = await exportBackup();
      toast(`Backup saved: ${r.name}`);
      render(view);
    } catch (err) { toast('Backup failed: ' + err.message, 'error'); e.currentTarget.disabled = false; }
  });
  view.querySelector('[data-act=import]').addEventListener('click', async () => {
    if (await restoreFromFile()) location.reload();
  });
  view.querySelector('[data-act=clear]').addEventListener('click', async () => {
    if (await clearAllData()) { toast('All data cleared.'); setTimeout(() => location.reload(), 600); }
  });
  view.querySelector('[data-act=persist]')?.addEventListener('click', async () => {
    const ok = await requestPersistence();
    toast(ok ? 'The browser will keep your data permanently.' : 'The browser declined for now. Chrome usually grants this after you use the app for a while or install it.', ok ? 'success' : 'info');
    render(view);
  });
}
