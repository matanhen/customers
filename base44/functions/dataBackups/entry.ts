import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { restoreSnapshot } from '../../shared/dataGuard.ts';

// In-app backup screen: lists the automatic snapshots taken before every change
// to a client's financial data, and restores any of them.
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const me = await base44.auth.me();
    if (!me) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (me.user_type !== 'admin' && me.user_type !== 'advisor') {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const action = body.action || 'list';

    if (action === 'restore') {
      if (!body.backupId) {
        return Response.json({ error: 'Missing backupId' }, { status: 400 });
      }
      const restored = await restoreSnapshot(base44, body.backupId, me.email);
      return Response.json({ success: true, record: restored });
    }

    // list
    const limit = Math.min(Number(body.limit) || 100, 300);
    const email = body.clientEmail ? body.clientEmail.toLowerCase().trim() : '';
    const entityName = body.entityName || '';

    const all = await base44.asServiceRole.entities.DataBackup.list('-created_date', limit);
    const backups = (all || []).filter((b: any) => {
      if (email && (b.client_email || '').toLowerCase() !== email) return false;
      if (entityName && b.entity_name !== entityName) return false;
      return true;
    });

    return Response.json({
      success: true,
      backups: (backups || []).map((b: any) => ({
        id: b.id,
        entity_name: b.entity_name,
        record_key: b.record_key || '',
        client_email: b.client_email || '',
        user_id: b.user_id || '',
        reason: b.reason || '',
        source: b.source || '',
        actor_email: b.actor_email || '',
        created_date: b.created_date,
        fields: Object.keys(b.payload || {}).filter(k => !['id', 'user_id', 'created_date', 'updated_date', 'created_by_id'].includes(k)),
      })),
    });
  } catch (error) {
    console.error('dataBackups failed:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});