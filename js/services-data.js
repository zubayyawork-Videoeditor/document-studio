/**
 * services-data.js — the service & pricing library (SV-001 …).
 * Prices are stored in minor units (paisa).
 */
import { getAll, get, put, remove, nextId, logAudit } from './database.js';

export const UNITS = ['Video', 'Project', 'Design', 'Post', 'Hour', 'Day', 'Month', 'Minute', 'Item', 'Package'];

export async function listServices({ includeArchived = false } = {}) {
  const all = await getAll('services');
  return all.filter((s) => includeArchived || !s.archived).sort((a, b) => a.nameEn.localeCompare(b.nameEn));
}

export const getService = (id) => get('services', id);

export async function saveService(data) {
  const now = new Date().toISOString();
  const isNew = !data.id;
  const rec = {
    nameEn: '', nameBn: '', description: '', category: '', rate: 0, unit: 'Project', currency: 'BDT', notes: '',
    ...data,
    id: data.id || await nextId('SV'),
    archived: !!data.archived,
    createdAt: data.createdAt || now,
    updatedAt: now,
  };
  await put('services', rec);
  await logAudit(isNew ? 'service.create' : 'service.update', { label: `Service ${rec.nameEn || rec.nameBn} ${isNew ? 'added' : 'updated'}`, ref: rec.id });
  return rec;
}

export async function setServiceArchived(id, archived) {
  const s = await getService(id);
  if (!s) return null;
  s.archived = archived; s.updatedAt = new Date().toISOString();
  await put('services', s);
  await logAudit('service.archive', { label: `Service ${s.nameEn} ${archived ? 'archived' : 'restored'}`, ref: id });
  return s;
}

/** Deletes a service only if no document uses it; otherwise it must be archived. */
export async function deleteService(id) {
  const docs = await getAll('documents');
  const used = docs.filter((d) => (d.items || []).some((i) => i.serviceId === id));
  if (used.length) return { ok: false, usedIn: used.map((d) => d.number).filter(Boolean) };
  const s = await getService(id);
  await remove('services', id);
  await logAudit('service.delete', { label: `Service ${s ? s.nameEn : id} deleted`, ref: id });
  return { ok: true };
}

/** Service name in the document's language, falling back to the other one. */
export function serviceName(s, lang) {
  return lang === 'bn' ? (s.nameBn || s.nameEn) : (s.nameEn || s.nameBn);
}
