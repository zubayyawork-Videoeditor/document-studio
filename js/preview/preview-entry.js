/**
 * preview-entry.js — entry point for the ONLINE PREVIEW copy only.
 * Marks preview mode (sample data, preview banner) and, if the hosting
 * frame blocks IndexedDB, falls back to an in-memory database so the
 * preview still works. Not used by the real app (dist/app.js).
 */
import { indexedDB as memoryIDB, IDBKeyRange as MemKeyRange } from 'fake-indexeddb';

window.BDS_PREVIEW = true;

async function realIndexedDBWorks() {
  try {
    if (!window.indexedDB) return false;
    return await new Promise((resolve) => {
      const r = window.indexedDB.open('bds-probe');
      r.onsuccess = () => { r.result.close(); resolve(true); };
      r.onerror = () => resolve(false);
      setTimeout(() => resolve(false), 1500);
    });
  } catch (_) { return false; }
}

(async () => {
  if (!(await realIndexedDBWorks())) {
    Object.defineProperty(window, 'indexedDB', { value: memoryIDB, configurable: true });
    Object.defineProperty(window, 'IDBKeyRange', { value: MemKeyRange, configurable: true });
    window.BDS_MEMORY_ONLY = true;
  }
  await import('../app.js');
})();
