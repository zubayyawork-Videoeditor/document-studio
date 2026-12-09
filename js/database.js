/**
 * database.js — IndexedDB access layer.
 *
 * The only module that talks to IndexedDB. Every other module goes through
 * these functions, so storage rules live in one place.
 *
 * Schema is versioned: each entry in MIGRATIONS upgrades the database by one
 * version. Existing data is never dropped; a migration only adds stores,
 * indexes or fields.
 */

export const DB_NAME = 'zubayya-bds';
export const DB_VERSION = 1;

export const STORES = ['settings', 'clients', 'services', 'documents', 'payments', 'counters', 'audit'];

/** Each function upgrades from version (index) to (index + 1). */
const MIGRATIONS = [
  // v0 -> v1: initial schema
  (db) => {
    db.createObjectStore('settings', { keyPath: 'key' });

    const clients = db.createObjectStore('clients', { keyPath: 'id' });
    clients.createIndex('name', 'nameLower', { unique: false });
    clients.createIndex('archived', 'archived', { unique: false });

    const services = db.createObjectStore('services', { keyPath: 'id' });
    services.createIndex('category', 'category', { unique: false });

    const docs = db.createObjectStore('documents', { keyPath: 'id' });
    docs.createIndex('number', 'number', { unique: true });
    docs.createIndex('type', 'type', { unique: false });
    docs.createIndex('clientId', 'clientId', { unique: false });
    docs.createIndex('status', 'status', { unique: false });
    docs.createIndex('updatedAt', 'updatedAt', { unique: false });

    const pays = db.createObjectStore('payments', { keyPath: 'id' });
    pays.createIndex('invoiceId', 'invoiceId', { unique: false });
    pays.createIndex('clientId', 'clientId', { unique: false });
    pays.createIndex('date', 'date', { unique: false });

    db.createObjectStore('counters', { keyPath: 'key' });

    const audit = db.createObjectStore('audit', { keyPath: 'seq', autoIncrement: true });
    audit.createIndex('at', 'at', { unique: false });
  },
];

let dbPromise = null;
let upgradedFrom = null;

/** Opens (and if needed upgrades) the database. Cached after the first call. */
export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('This browser does not support IndexedDB, so data cannot be saved.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      const from = e.oldVersion || 0;
      if (from > 0) upgradedFrom = from;
      for (let v = from; v < DB_VERSION; v++) MIGRATIONS[v](db, req.transaction);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        alertReload();
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Could not open the database.'));
    req.onblocked = () => reject(new Error('The database is open in another tab with an older version. Close other tabs of this app and reload.'));
  });
  return dbPromise;
}

function alertReload() {
  const el = document.createElement('div');
  el.className = 'alert alert-warning';
  el.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:999';
  el.textContent = 'The app was updated in another tab. Please reload this page.';
  document.body.appendChild(el);
}

/** Version the database was upgraded from in this session (null if none). */
export function getUpgradeInfo() { return upgradedFrom; }

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Runs `fn(tx)` inside one transaction across `stores`.
 * Resolves with fn's return value only after the transaction commits,
 * so callers know the data is really on disk.
 */
export async function transaction(stores, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction was cancelled.'));
    Promise.resolve()
      .then(() => fn(tx))
      .then((r) => { result = r; })
      .catch((err) => { try { tx.abort(); } catch (_) { /* already finished */ } reject(err); });
  });
}

/** Helper for use inside transaction callbacks. */
export const req = promisify;

export async function get(store, key) {
  return transaction([store], 'readonly', (tx) => promisify(tx.objectStore(store).get(key)));
}

export async function getAll(store) {
  return transaction([store], 'readonly', (tx) => promisify(tx.objectStore(store).getAll()));
}

export async function getAllByIndex(store, index, value) {
  return transaction([store], 'readonly', (tx) => promisify(tx.objectStore(store).index(index).getAll(value)));
}

export async function count(store) {
  return transaction([store], 'readonly', (tx) => promisify(tx.objectStore(store).count()));
}

export async function put(store, value) {
  return transaction([store], 'readwrite', (tx) => promisify(tx.objectStore(store).put(value)));
}

export async function add(store, value) {
  return transaction([store], 'readwrite', (tx) => promisify(tx.objectStore(store).add(value)));
}

export async function remove(store, key) {
  return transaction([store], 'readwrite', (tx) => promisify(tx.objectStore(store).delete(key)));
}

/* ---------- Settings (key/value) ---------- */

export async function getSetting(key, fallback = null) {
  const row = await get('settings', key);
  return row ? row.value : fallback;
}

export async function setSetting(key, value) {
  await put('settings', { key, value, updatedAt: new Date().toISOString() });
  notifyChange('settings', key);
  return value;
}

/* ---------- Audit log ---------- */

export async function logAudit(action, details = {}) {
  try {
    await add('audit', { at: new Date().toISOString(), action, ...details });
  } catch (e) {
    console.warn('Audit log write failed', e);
  }
}

export async function recentAudit(limit = 10) {
  return transaction(['audit'], 'readonly', (tx) => new Promise((resolve, reject) => {
    const out = [];
    const cur = tx.objectStore('audit').openCursor(null, 'prev');
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c || out.length >= limit) { resolve(out); return; }
      out.push(c.value);
      c.continue();
    };
    cur.onerror = () => reject(cur.error);
  }));
}

/* ---------- Unique ids ---------- */

/** Next sequential id such as CL-001, using the counters store atomically. */
export async function nextId(prefix, pad = 3) {
  return transaction(['counters'], 'readwrite', async (tx) => {
    const store = tx.objectStore('counters');
    const key = `id:${prefix}`;
    const row = (await promisify(store.get(key))) || { key, value: 0 };
    row.value += 1;
    await promisify(store.put(row));
    return `${prefix}-${String(row.value).padStart(pad, '0')}`;
  });
}

/* ---------- Storage status ---------- */

export async function storageStatus() {
  const out = { usage: null, quota: null, persisted: null };
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      out.usage = est.usage; out.quota = est.quota;
    }
    if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted();
  } catch (_) { /* not available on this origin */ }
  return out;
}

/** Asks the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (_) { /* ignore */ }
  return false;
}

/* ---------- Change notifications (UI refresh) ---------- */

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function notifyChange(store, key) { listeners.forEach((fn) => { try { fn(store, key); } catch (e) { console.error(e); } }); }

/** Returns counts for every store (used by the storage panel and backups). */
export async function storeCounts() {
  const out = {};
  for (const s of STORES) out[s] = await count(s);
  return out;
}
