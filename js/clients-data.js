/**
 * clients-data.js — client records (CL-001 …).
 */
import { getAll, get, put, nextId, logAudit } from './database.js';

export const EMPTY_CLIENT = {
  name: '', contactPerson: '', designation: '', email: '', phone: '', whatsapp: '',
  address: '', country: 'Bangladesh', preferredLanguage: 'en', notes: '',
};

export async function listClients({ includeArchived = false } = {}) {
  const all = await getAll('clients');
  return all
    .filter((c) => includeArchived || !c.archived)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const getClient = (id) => get('clients', id);

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9ঀ-৿@]+/g, '');

/** Returns existing clients that look like the same person or company. */
export async function findDuplicates(c, exceptId = null) {
  const all = await getAll('clients');
  const name = norm(c.name);
  const email = norm(c.email);
  const phone = String(c.phone || '').replace(/\D/g, '').slice(-10);
  return all.filter((x) => x.id !== exceptId && (
    (name && norm(x.name) === name) ||
    (email && norm(x.email) === email) ||
    (phone.length >= 8 && String(x.phone || '').replace(/\D/g, '').slice(-10) === phone)
  ));
}

export async function saveClient(data) {
  const now = new Date().toISOString();
  const isNew = !data.id;
  const rec = {
    ...EMPTY_CLIENT,
    ...data,
    id: data.id || await nextId('CL'),
    name: String(data.name || '').trim(),
    nameLower: String(data.name || '').trim().toLowerCase(),
    archived: !!data.archived,
    createdAt: data.createdAt || now,
    updatedAt: now,
  };
  await put('clients', rec);
  await logAudit(isNew ? 'client.create' : 'client.update', { label: `Client ${rec.name} ${isNew ? 'added' : 'updated'}`, ref: rec.id });
  return rec;
}

export async function setClientArchived(id, archived) {
  const c = await getClient(id);
  if (!c) return null;
  c.archived = archived;
  c.updatedAt = new Date().toISOString();
  await put('clients', c);
  await logAudit('client.archive', { label: `Client ${c.name} ${archived ? 'archived' : 'restored'}`, ref: id });
  return c;
}

/** The client details copied into a document. */
export function clientSnapshot(c) {
  if (!c) return null;
  return {
    name: c.name, contactPerson: c.contactPerson, designation: c.designation, email: c.email,
    phone: c.phone, whatsapp: c.whatsapp, address: c.address, country: c.country,
  };
}
