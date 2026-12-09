/**
 * settings-data.js — read/write access to saved settings, merged with defaults
 * so that new settings added in later versions always have a value.
 */
import { getSetting, setSetting, logAudit } from './database.js';
import {
  defaultProfile, defaultPreferences, defaultNumbering, defaultTemplate, DOC_TYPES,
} from './defaults.js';

function deepMerge(base, over) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = base && typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

export async function getProfile() { return deepMerge(defaultProfile(), await getSetting('profile', {})); }
export async function saveProfile(p) { await setSetting('profile', p); await logAudit('settings.profile', { label: 'Business profile updated' }); }

export async function getPreferences() { return deepMerge(defaultPreferences(), await getSetting('preferences', {})); }
export async function savePreferences(p) { await setSetting('preferences', p); await logAudit('settings.preferences', { label: 'Language and document preferences updated' }); }

export async function getNumbering() { return deepMerge(defaultNumbering(), await getSetting('numbering', {})); }
export async function saveNumbering(n) { await setSetting('numbering', n); await logAudit('settings.numbering', { label: 'Numbering settings updated' }); }

export async function getPaymentMethods() { return (await getSetting('paymentMethods', [])) || []; }
export async function savePaymentMethods(list) { await setSetting('paymentMethods', list); await logAudit('settings.payments', { label: 'Payment methods updated' }); }

/**
 * Fills in options a stored or frozen template does not have yet (older
 * versions). The defaults of new options reproduce the earlier look.
 */
export function completeTemplate(type, cfg) { return deepMerge(defaultTemplate(type), cfg || {}); }

export async function getTemplates() {
  const saved = (await getSetting('templates', {})) || {};
  return Object.fromEntries(DOC_TYPES.map((t) => [t, deepMerge(defaultTemplate(t), saved[t] || {})]));
}
export async function saveTemplate(type, cfg) {
  const all = (await getSetting('templates', {})) || {};
  all[type] = cfg;
  await setSetting('templates', all);
  await logAudit('settings.design', { label: `Design settings updated (${type})` });
}

export async function isSetupComplete() { return !!(await getSetting('setup', null))?.completed; }
export async function markSetupComplete() { await setSetting('setup', { completed: true, at: new Date().toISOString() }); }
