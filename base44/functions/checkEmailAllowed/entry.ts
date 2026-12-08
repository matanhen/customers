import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

const asArray = (result) => (Array.isArray(result) ? result : result?.items || []);
const VALID_TYPES = ['client', 'advisor', 'admin'];

// Decides who may sign in to the app:
// - an active registration record (AllowedUser) with a valid role — allowed;
// - a deleted registration record — permanently blocked (the tombstone left by
//   a deletion), so a deleted user never comes back;
// - anyone else — blocked: a user who is not defined as client, advisor or
//   admin gets no access at all.
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { email } = await req.json();

    if (!email) {
      return Response.json({ error: 'Missing email' }, { status: 400 });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const allowedUsers = asArray(await base44.asServiceRole.entities.AllowedUser.filter({ email: normalizedEmail }));
    const active = allowedUsers.find(a => !a.is_deleted && VALID_TYPES.includes(a.user_type || 'client'));
    if (active) {
      return Response.json({ allowed: true });
    }

    // A deleted user stays blocked — their record is a tombstone, not a gap.
    if (allowedUsers.some(a => a.is_deleted)) {
      return Response.json({ allowed: false });
    }

    // An existing account that is already defined as client / advisor / admin is
    // registered: let them in and backfill the registration record.
    const users = asArray(await base44.asServiceRole.entities.User.list('-created_date', 2000));
    const user = users.find(u => (u.email || '').toLowerCase().trim() === normalizedEmail);
    if (user && (VALID_TYPES.includes(user.user_type) || user.role === 'admin')) {
      try {
        await base44.asServiceRole.entities.AllowedUser.create({
          email: normalizedEmail,
          full_name: user.full_name || user.custom_name || '',
          user_type: VALID_TYPES.includes(user.user_type) ? user.user_type : 'admin',
          phone: user.phone || '',
          personal_code: user.personal_code || '',
        });
      } catch (e) { /* non-critical — still allow the login */ }
      return Response.json({ allowed: true });
    }

    return Response.json({ allowed: false });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});