// Central guard for every write to a client's financial data.
//
// The problem it solves: the app used to write a whole record on every save, so
// a screen that had not finished loading (or that held a blank duplicate) could
// overwrite real data with empty values, and a client whose history was split
// across several ids (account + registration record) could see only part of it.
//
// Rules enforced here, for every save, everywhere in the app:
// 1. ONE canonical record per client + key (month / plan type). Duplicates are
//    never deleted — their data is copied into the canonical record.
// 2. MERGE only: a save writes just the fields it was given. Nothing else is
//    touched, so a partial screen can never blank the rest of the record.
// 3. A full snapshot of the record is stored in DataBackup BEFORE it changes,
//    so any write can be inspected and restored from inside the app.
// 4. The save is verified by reading the record back; if the platform did not
//    apply the change, it is retried once and then reported as an error so the
//    client keeps the data and retries.

const asArray = (result: any) => (Array.isArray(result) ? result : (result?.items || []));

const META_FIELDS = new Set(['id', 'user_id', 'created_date', 'updated_date', 'created_by_id', 'created_by']);

// Entities that keep one row per client + key.
export const KEY_FIELDS: Record<string, string> = {
  ExpenseTracking: 'month',
  MonthlyPlan: 'month',
  MonthlyBalance: 'month',
  FinancialPlan: 'plan_type',
};

export function keyOf(entity: string, record: any): string {
  const field = KEY_FIELDS[entity];
  if (!field || !record) return '';
  const value = record[field];
  return value === null || value === undefined ? '' : String(value);
}

const isEmptyValue = (value: any) => {
  if (value === null || value === undefined || value === '' || value === 0) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
};

export function recordWeight(record: any): number {
  if (!record) return 0;
  return Object.entries(record).reduce((total, [key, value]) => {
    if (META_FIELDS.has(key)) return total;
    if (isEmptyValue(value)) return total;
    if (Array.isArray(value) || typeof value === 'object') return total + 2;
    return total + 1;
  }, 0);
}

export function pickBest(records: any[]): any {
  const list = (records || []).filter(Boolean);
  if (list.length <= 1) return list[0] || null;
  return [...list].sort((a, b) => {
    const diff = recordWeight(b) - recordWeight(a);
    if (diff !== 0) return diff;
    return new Date(b.updated_date || 0).getTime() - new Date(a.updated_date || 0).getTime();
  })[0];
}

// Every id that may hold this client's history: the account id and every
// registration record id. Data written before the client's first login lives
// under the registration id, so both must always be read.
export async function resolveOwnerIds(
  base44: any,
  { clientUserId, clientEmail }: { clientUserId?: string; clientEmail?: string },
): Promise<string[]> {
  const ids: string[] = [];
  const push = (id: any) => {
    if (id && !ids.includes(id)) ids.push(id);
  };
  push(clientUserId);
  const email = (clientEmail || '').toLowerCase().trim();
  if (email) {
    const [users, allowed] = await Promise.all([
      base44.asServiceRole.entities.User.filter({ email }).catch(() => []),
      base44.asServiceRole.entities.AllowedUser.filter({ email }).catch(() => []),
    ]);
    for (const record of [...asArray(users), ...asArray(allowed)]) push(record.id);
  }
  return ids;
}

export async function loadAll(base44: any, entity: string, ids: string[], extra: any = {}): Promise<any[]> {
  const byId = new Map();
  for (const id of ids) {
    let rows: any[] = [];
    try {
      rows = asArray(await base44.asServiceRole.entities[entity].filter({ ...extra, user_id: id }));
    } catch (e) {
      continue;
    }
    for (const row of rows) {
      if (row?.id) byId.set(row.id, row);
    }
  }
  return [...byId.values()];
}

// Nested objects (expenses per category, weekly snapshots) merge instead of
// replacing, so a save that sends part of the object never erases the rest.
export function mergePatch(existing: any, patch: any): any {
  const out: any = { ...patch };
  for (const [key, value] of Object.entries(patch || {})) {
    const current = existing?.[key];
    const bothObjects = value && typeof value === 'object' && !Array.isArray(value)
      && current && typeof current === 'object' && !Array.isArray(current);
    if (bothObjects) out[key] = { ...current, ...(value as any) };
  }
  return out;
}

// Copies fields the canonical record lacks from a duplicate. Never overwrites
// a value that already exists.
function fillFromDuplicate(canonical: any, duplicate: any): any | null {
  const filled: any = {};
  for (const [key, value] of Object.entries(duplicate || {})) {
    if (META_FIELDS.has(key) || KEY_FIELDS[key]) continue;
    if (isEmptyValue(canonical?.[key]) && !isEmptyValue(value)) filled[key] = value;
  }
  return Object.keys(filled).length ? filled : null;
}

// Throttle: while someone types, one recovery point per record per 90 seconds is
// enough — important events (WhatsApp, restore, consolidating duplicates) are
// always recorded.
const ALWAYS_SNAPSHOT = new Set(['restore', 'pre_restore', 'consolidate', 'whatsapp', 'import']);

export async function snapshot(
  base44: any,
  { entity, record, clientEmail, reason, source, actor }: any,
): Promise<void> {
  if (record?.id && !ALWAYS_SNAPSHOT.has(reason)) {
    try {
      const recent: any = await base44.asServiceRole.entities.DataBackup.filter(
        { record_id: record.id },
        { sort: '-created_date', limit: 1 },
      );
      const last = (recent?.items || (Array.isArray(recent) ? recent : []))[0];
      if (last?.created_date && Date.now() - new Date(last.created_date).getTime() < 90000) return;
    } catch (e) {
      // if the check fails, still take the snapshot
    }
  }
  try {
    await base44.asServiceRole.entities.DataBackup.create({
      user_id: record?.user_id || '',
      client_email: clientEmail || '',
      entity_name: entity,
      record_id: record?.id || '',
      record_key: keyOf(entity, record),
      payload: record,
      reason: reason || 'update',
      source: source || 'app',
      actor_email: actor || '',
    });
  } catch (e) {
    // A failed backup must never block or lose the save itself.
  }
}

export async function safeSave(
  base44: any,
  { entity, ownerIds, clientEmail, recordId, patch, reason, source, actor, createOnly }: any,
): Promise<any> {
  const api = base44.asServiceRole.entities[entity];
  if (!api) throw new Error('Unknown entity: ' + entity);

  // Never write platform metadata back into a record.
  const cleanPatch: any = {};
  for (const [field, value] of Object.entries(patch || {})) {
    if (META_FIELDS.has(field) || field === 'is_sample') continue;
    cleanPatch[field] = value;
  }

  const keyField = KEY_FIELDS[entity];
  const patchKey = keyField ? keyOf(entity, cleanPatch) : '';
  let siblings: any[] = [];
  let target: any = null;

  if (recordId) {
    try {
      const found = await api.get(recordId);
      // Ignore a record that belongs to a different month / plan than this save.
      const sameKey = !keyField || !patchKey || keyOf(entity, found) === patchKey;
      if (found?.id && sameKey) target = found;
    } catch (e) {
      // record was removed — fall through to the key lookup
    }
  }

  if (keyField && patchKey) {
    siblings = await loadAll(base44, entity, ownerIds, { [keyField]: patchKey });
    if (!target) target = pickBest(siblings);
  }

  if (target) {
    if (createOnly) return target;

    // Pull data held by a duplicate row into the canonical record.
    let canonical = target;
    if (keyField && patchKey) {
      for (const sibling of siblings) {
        if (sibling.id === canonical.id) continue;
        const filled = fillFromDuplicate(canonical, sibling);
        if (filled) {
          await snapshot(base44, { entity, record: canonical, clientEmail, reason: 'consolidate', source: 'system', actor });
          try {
            const merged = await api.update(canonical.id, filled);
            canonical = merged?.id ? merged : { ...canonical, ...filled };
          } catch (e) {
            canonical = { ...canonical, ...filled };
          }
        }
      }
    }

    await snapshot(base44, { entity, record: canonical, clientEmail, reason: reason || 'update', source, actor });

    const body = mergePatch(canonical, cleanPatch);
    let updated = await api.update(canonical.id, body);
    if (!updated?.id) updated = await api.get(canonical.id);

    // Verify the platform actually applied the change; retry once, then fail
    // loudly so the client keeps the payload instead of silently losing it.
    const missing = Object.keys(cleanPatch).filter((field) => {
      const sent = cleanPatch[field];
      if (sent && typeof sent === 'object') return false;
      const saved = updated?.[field];
      if (sent === null || sent === undefined) return saved !== null && saved !== undefined && saved !== '';
      if (typeof sent === 'number') return Number(saved) !== Number(sent);
      return String(saved ?? '') !== String(sent);
    });
    if (missing.length) {
      updated = await api.update(canonical.id, body);
      const check = updated?.id ? updated : await api.get(canonical.id);
      const stillMissing = missing.filter((field) => {
        const sent = cleanPatch[field];
        if (sent === null || sent === undefined) return false;
        if (typeof sent === 'number') return Number(check?.[field]) !== Number(sent);
        return String(check?.[field] ?? '') !== String(sent);
      });
      if (stillMissing.length) throw new Error('השמירה לא נקלטה במערכת: ' + stillMissing.join(', '));
      return check;
    }
    return updated;
  }

  if (createOnly) return null;

  const created = await api.create({ ...cleanPatch, user_id: ownerIds?.[0] || cleanPatch?.user_id });
  return created;
}

// Deleting a row keeps a snapshot first, so even a delete can be undone.
export async function safeDelete(
  base44: any,
  { entity, ownerIds, clientEmail, recordId, actor, source }: any,
): Promise<any> {
  const api = base44.asServiceRole.entities[entity];
  if (!api) throw new Error('Unknown entity: ' + entity);
  if (!recordId) throw new Error('Missing record id');

  let record: any = null;
  try {
    record = await api.get(recordId);
  } catch (e) {
    record = null;
  }
  if (!record?.id) return { success: true, already_gone: true };
  if (ownerIds?.length && record.user_id && !ownerIds.includes(record.user_id)) {
    throw new Error('Forbidden');
  }

  await snapshot(base44, { entity, record, clientEmail, reason: 'update', source: source || 'app', actor });
  await api.delete(recordId);
  return { success: true, deleted: recordId };
}

// Restores a record from one of its snapshots. The current state is snapshotted
// first, so a restore is itself reversible.
export async function restoreSnapshot(base44: any, backupId: string, actor: string): Promise<any> {
  const backup = await base44.asServiceRole.entities.DataBackup.get(backupId);
  if (!backup?.payload) throw new Error('הגיבוי לא נמצא');

  const payload = backup.payload;
  const entity = backup.entity_name;
  const api = base44.asServiceRole.entities[entity];
  if (!api) throw new Error('סוג נתון לא מוכר: ' + entity);

  const fields: any = {};
  for (const [key, value] of Object.entries(payload)) {
    if (META_FIELDS.has(key)) continue;
    fields[key] = value;
  }

  let current: any = null;
  try {
    current = await api.get(backup.record_id);
  } catch (e) {
    current = null;
  }

  if (current?.id) {
    await snapshot(base44, {
      entity,
      record: current,
      clientEmail: backup.client_email,
      reason: 'pre_restore',
      source: 'restore',
      actor,
    });
    const updated = await api.update(current.id, fields);
    return updated?.id ? updated : await api.get(current.id);
  }

  return await api.create({ ...fields, user_id: payload.user_id || backup.user_id });
}