import { createClientFromRequest } from 'npm:@base44/sdk@0.8.52';
import { ensureClientPersonalCode } from '../../shared/userIdentification.ts';

// Returns the full client list to every advisor and admin: an advisor sees ALL
// clients in the system, not only the ones assigned to them.
// Uses asServiceRole to bypass User RLS — advisors can't list User entities directly.
// Clients that registered but never logged in are included as well.
// A deleted client leaves a tombstone (AllowedUser.is_deleted) — neither the
// tombstone nor a re-created account ever returns to a list.
const LIST_LIMIT = 2000;
const emailOf = (value) => (value || '').toString().trim().toLowerCase();
const codeOf = (value) => (value || '').toString().trim().toUpperCase();

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const caller = await base44.auth.me();
    if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const isAdmin = caller.role === 'admin' || caller.user_type === 'admin';
    const isAdvisor = caller.user_type === 'advisor';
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

    return Response.json({ clients: clientList });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}