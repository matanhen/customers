import { createClientFromRequest } from 'npm:@base44/sdk@0.8.52';
import { ensureClientPersonalCode } from '../../shared/userIdentification.ts';

// Returns the full client directory to every advisor and admin: an advisor sees
// ALL clients in the system, not only the ones assigned to them. Also returns the
// advisors (for grouping) and the emails of deleted clients (tombstones).
// Uses asServiceRole to bypass User RLS — advisors can't list User entities directly.
// Clients that registered but never logged in are included as well.
const LIST_LIMIT = 2000;
const emailOf = (value) => (value || '').toString().trim().toLowerCase();
const codeOf = (value) => (value || '').toString().trim().toUpperCase();

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const caller = await base44.auth.me();
    if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    // The registration record decides the role when the account record carries none
    let userType = caller.user_type;
    if (!userType && caller.email) {
      const own = await base44.asServiceRole.entities.AllowedUser.filter({ email: emailOf(caller.email) });
      userType = (own.find(a => !a.is_deleted) || {}).user_type;
    }

    const isAdmin = caller.role === 'admin' || userType === 'admin';
    const isAdvisor = userType === 'advisor';
    if (!isAdmin && !isAdvisor) return Response.json({ error: 'Forbidden' }, { status: 403 });

    const [allUsersRaw, allAllowedRaw] = await Promise.all([
      base44.asServiceRole.entities.User.list('-created_date', LIST_LIMIT),
      base44.asServiceRole.entities.AllowedUser.list('-created_date', LIST_LIMIT),
    ]);

    const deletedEmails = new Set(
      allAllowedRaw.filter(a => a.is_deleted).map(a => emailOf(a.email)).filter(Boolean),
    );

    // Deleted users never appear in any client list
    const allUsers = allUsersRaw.filter(u => !u.is_deleted && !deletedEmails.has(emailOf(u.email)));
    const allAllowed = allAllowedRaw.filter(a => !a.is_deleted);

    const allowedByEmail = new Map(allAllowed.map(a => [emailOf(a.email), a]));
    const registeredEmails = new Set(allUsers.map(u => emailOf(u.email)));

    const clients = [
      ...allUsers.filter(u => u.user_type === 'client'),
      // registered clients that have not logged in yet
      ...allAllowed
        .filter(a => (a.user_type || 'client') === 'client' && !registeredEmails.has(emailOf(a.email)))
        .map(a => ({ email: a.email, full_name: a.full_name, phone: a.phone, personal_code: a.personal_code, user_type: 'client' })),
    ];

    const seen = new Set();
    const clientList = [];
    for (const c of clients) {
      const email = emailOf(c.email);
      if (!email || seen.has(email)) continue;
      seen.add(email);
      const allowed = allowedByEmail.get(email);
      clientList.push({
        id: c.id || '',
        email: c.email || '',
        full_name: c.custom_name || c.full_name || allowed?.full_name || '',
        custom_name: c.custom_name || '',
        phone: c.phone || allowed?.phone || '',
        personal_code: codeOf(c.personal_code) || codeOf(allowed?.personal_code),
        user_type: 'client',
      });
    }

    // A client can never be left without a personal code: any missing one is
    // created here, so the dashboard and their WhatsApp link always carry it.
    for (const client of clientList) {
      if (client.personal_code) continue;
      try {
        const ensured = await ensureClientPersonalCode(base44, {
          email: client.email,
          full_name: client.full_name,
          phone: client.phone,
        });
        client.personal_code = codeOf(ensured.personal_code);
      } catch (e) { /* non-critical */ }
    }

    // Advisors and admins (for the per-advisor groups in the dashboard)
    const advisorList = allUsers
      .filter(u => u.user_type === 'advisor' || u.user_type === 'admin')
      .map(u => ({
        id: u.id,
        email: u.email || '',
        full_name: u.custom_name || u.full_name || '',
        custom_name: u.custom_name || '',
        user_type: u.user_type,
      }));

    return Response.json({
      clients: clientList,
      advisors: advisorList,
      deleted_emails: [...deletedEmails],
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}