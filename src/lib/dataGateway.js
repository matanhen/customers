import { base44 } from '@/api/base44Client';

// Reads the client currently in context: an advisor/admin viewing a client sets
// `viewingClient`, everyone else works on their own account.
export function currentClientScope() {
  try {
    const viewing = JSON.parse(sessionStorage.getItem('viewingClient') || 'null');
    if (viewing?.id || viewing?.email) {
      return { clientUserId: viewing.id || undefined, clientEmail: viewing.email || undefined };
    }
  } catch (e) {
    // ignore a broken session value
  }
  return { clientUserId: undefined, clientEmail: undefined };
}

// An explicit scope wins, and the client's email is always added when known so
// the server can find history stored under their registration id.
function resolveScope(scope) {
  const session = currentClientScope();
  return {
    clientUserId: scope?.clientUserId || session.clientUserId,
    clientEmail: scope?.clientEmail || session.clientEmail,
  };
}

// The one way the app writes financial data. The server merges only the fields
// that were sent, keeps a single canonical record per month/plan and stores a
// snapshot of the previous state before every change.
export async function saveRecord({ entity, data, recordId = null, createOnly = false, reason, scope }) {
  const client = resolveScope(scope);
  const res = await base44.functions.invoke('saveClientData', {
    entityName: entity,
    data,
    recordId,
    createOnly,
    reason,
    clientUserId: client.clientUserId,
    clientEmail: client.clientEmail,
  });
  if (res?.data?.error) throw new Error(res.data.error);
  return res.data;
}

// The one way the app reads financial data — includes records stored under the
// client's registration id, so nothing looks lost after a re-created account.
export async function loadRecords({ entity, scope }) {
  const client = resolveScope(scope);
  const res = await base44.functions.invoke('getClientData', {
    entityName: entity,
    clientUserId: client.clientUserId,
    clientEmail: client.clientEmail,
  });
  if (res?.data?.error) throw new Error(res.data.error);
  return res?.data?.data || [];
}

// Deleting a row (an asset, an investment) always keeps a snapshot first, so a
// delete can be undone from the backup screen.
export async function deleteRecord({ entity, recordId, scope }) {
  const client = resolveScope(scope);
  const res = await base44.functions.invoke('saveClientData', {
    entityName: entity,
    action: 'delete',
    recordId,
    clientUserId: client.clientUserId,
    clientEmail: client.clientEmail,
  });
  if (res?.data?.error) throw new Error(res.data.error);
  return res.data;
}