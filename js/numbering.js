/**
 * numbering.js — document numbers (QT-2026-001, INV-2026-001, RC-2026-001).
 *
 * Rules:
 * - Each document type has its own sequence (per year when yearlyReset is on).
 * - A number is taken inside one IndexedDB transaction, so two quick clicks
 *   can never receive the same number.
 * - A taken number is never handed out again, even if its draft is deleted.
 *   The documents store also has a unique index on `number` as a second guard.
 */

import { transaction, req, getSetting } from './database.js';
import { defaultNumbering } from './defaults.js';

export async function getNumberingConfig() {
  const saved = await getSetting('numbering', null);
  const def = defaultNumbering();
  if (!saved) return def;
  return Object.fromEntries(Object.keys(def).map((k) => [k, { ...def[k], ...(saved[k] || {}) }]));
}

/** Builds a number string from the format. Tokens: {PREFIX} {YYYY} {YY} {MM} {SEQ} */
export function formatNumber(cfg, seq, date = new Date()) {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const fmt = cfg.format || '{PREFIX}-{YYYY}-{SEQ}';
  return fmt
    .replace(/\{PREFIX\}/g, sanitizePrefix(cfg.prefix))
    .replace(/\{YYYY\}/g, yyyy)
    .replace(/\{YY\}/g, yyyy.slice(2))
    .replace(/\{MM\}/g, mm)
    .replace(/\{SEQ\}/g, String(seq).padStart(Math.min(Math.max(Number(cfg.digits) || 3, 1), 8), '0'));
}

export function sanitizePrefix(p) {
  return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

function counterKey(type, cfg, date) {
  return cfg.yearlyReset ? `num:${type}:${date.getFullYear()}` : `num:${type}`;
}

/** Shows what the next number would be, without taking it. */
export async function peekNextNumber(type, date = new Date()) {
  const all = await getNumberingConfig();
  const cfg = all[type];
  const key = counterKey(type, cfg, date);
  const row = await transaction(['counters'], 'readonly', (tx) => req(tx.objectStore('counters').get(key)));
  return formatNumber(cfg, (row ? row.value : 0) + 1, date);
}

/**
 * Takes the next number for `type` atomically. If the produced string already
 * exists on a document (for example after a prefix change back), it keeps
 * counting until a free number is found.
 */
export async function takeNextNumber(type, date = new Date()) {
  const all = await getNumberingConfig();
  const cfg = all[type];
  const key = counterKey(type, cfg, date);
  return transaction(['counters', 'documents'], 'readwrite', async (tx) => {
    const counters = tx.objectStore('counters');
    const byNumber = tx.objectStore('documents').index('number');
    const row = (await req(counters.get(key))) || { key, value: 0 };
    let candidate;
    for (let guard = 0; guard < 10000; guard++) {
      row.value += 1;
      candidate = formatNumber(cfg, row.value, date);
      const clash = await req(byNumber.getKey(candidate));
      if (clash === undefined) break;
    }
    await req(counters.put(row));
    return candidate;
  });
}
