import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { safeSave, safeDelete, resolveOwnerIds } from '../../shared/dataGuard.ts';

// The single write path for a client's financial data — used by the app itself
// (client editing their own data) and by advisors/admins editing a client.
//
// Every save is a PATCH: only the fields that were sent are written, the rest of
// the record is untouched, duplicates are consolidated into one canonical record
// and the previous state is stored as a snapshot in DataBackup first.
const ALLOWED_ENTITIES = [
  'FinancialReflection',
  'ExpenseTracking',
  'MonthlyPlan',
  'MonthlyBalance',
  'Debt',
  'Investment',
  'PortfolioSettings',
  'GoalSettings',
  'FinancialGoal',
  'PensionData',
  'FinancialPlan',
  'FinancialPlanData',
  'FinancialPlanItem',
  'ExpenseFixedOverride',
  'CustomExpenseCategory',
  'WorkbookAnswers',
];

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const me = await base44.auth.me();
    if (!me) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { entityName, clientUserId, clientEmail, recordId, data, createOnly } = body;
    const action = body.action || 'save';

    if (!entityName) {
      return Response.json({ error: 'Invalid entity name' }, { status: 400 });
    }
    if (action !== 'delete' && (!data || typeof data !== 'object')) {
      return Response.json({ error: 'Missing data' }, { status: 400 });
    }

    const isStaff = me.user_type === 'admin' || me.user_type === 'advisor';

    // A client's own preferences (e.g. the day their financial month starts) may
    // only be changed by staff, and only these fields — never a role or identity.
    if (entityName === 'User') {
      if (!isStaff) {
        return Response.json({ error: 'Forbidden' }, { status: 403 });
      }
      const allowed = ['cycle_start_day', 'custom_name', 'full_name'];
      const patch: any = {};
      for (const [field, value] of Object.entries(data || {})) {
        if (allowed.includes(field)) patch[field] = value;
      }
      const target = recordId || clientUserId;
      if (!target || !Object.keys(patch).length) {
        return Response.json({ error: 'Missing data' }, { status: 400 });
      }
      const updated = await base44.asServiceRole.entities.User.update(target, patch);
      return Response.json({ success: true, ...updated });
    }

    if (!ALLOWED_ENTITIES.includes(entityName)) {
      return Response.json({ error: 'Invalid entity name' }, { status: 400 });
    }

    // A client can only write records that belong to them.
    let targetId = isStaff ? (clientUserId || '') : me.id;
    let targetEmail = isStaff ? (clientEmail || '') : me.email;

    if (!isStaff && clientUserId) {
      const ownIds = await resolveOwnerIds(base44, { clientUserId: me.id, clientEmail: me.email });
      if (!ownIds.includes(clientUserId)) {
        return Response.json({ error: 'Forbidden' }, { status: 403 });
      }
      targetId = clientUserId;
    }

    const ownerIds = await resolveOwnerIds(base44, { clientUserId: targetId, clientEmail: targetEmail });
    if (!ownerIds.length) {
      return Response.json({ error: 'Missing client identity' }, { status: 400 });
    }

    if (action === 'delete') {
      const result = await safeDelete(base44, {
        entity: entityName,
        ownerIds,
        clientEmail: targetEmail || me.email,
        recordId,
        actor: me.email,
        source: isStaff ? 'advisor' : 'app',
      });
      return Response.json(result);
    }

    const saved = await safeSave(base44, {
      entity: entityName,
      ownerIds,
      clientEmail: targetEmail || me.email,
      recordId: recordId || null,
      patch: data,
      reason: body.reason || 'update',
      source: isStaff ? 'advisor' : 'app',
      actor: me.email,
      createOnly: !!createOnly,
    });

    if (!saved) {
      return Response.json({ success: true, skipped: true });
    }

    return Response.json({ success: true, ...saved, owner_ids: ownerIds });
  } catch (error) {
    console.error('saveClientData failed:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});