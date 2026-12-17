import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { resolveOwnerIds, loadAll } from '../../shared/dataGuard.ts';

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
    const currentUser = await base44.auth.me();

    if (!currentUser) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { clientUserId, clientEmail } = body;
    const entityName = body.entityName || body.entity;
    const isStaff = currentUser.user_type === 'advisor' || currentUser.user_type === 'admin';

    // Special case: return User records by email (for resolving the real user ID)
    if (entityName === 'User') {
      if (!isStaff) {
        return Response.json({ error: 'Forbidden' }, { status: 403 });
      }
      if (!clientEmail) {
        return Response.json({ error: 'Missing clientEmail for User lookup' }, { status: 400 });
      }
      const users = await base44.asServiceRole.entities.User.filter({ email: clientEmail });
      return Response.json(users);
    }

    if (!entityName) {
      return Response.json({ error: 'Missing entityName parameter' }, { status: 400 });
    }
    if (!ALLOWED_ENTITIES.includes(entityName)) {
      return Response.json({ error: 'Invalid entity name' }, { status: 400 });
    }

    // A client reads only their own history — including records still stored
    // under their registration id, so nothing written before their first login
    // ever looks missing.
    const ownerIds = isStaff
      ? await resolveOwnerIds(base44, { clientUserId, clientEmail })
      : await resolveOwnerIds(base44, { clientUserId: currentUser.id, clientEmail: currentUser.email });

    if (!ownerIds.length) {
      return Response.json({ success: true, data: [], owner_ids: [] });
    }

    const data = await loadAll(base44, entityName, ownerIds);

    return Response.json({ success: true, data, owner_ids: ownerIds });
  } catch (error) {
    console.error('Error fetching client data:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});