import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { normalizePhone } from '../../shared/phoneUtils.ts';
import { fixScrambledEmail } from '../../shared/emailUtils.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Retries an entity write on platform rate-limit errors with exponential backoff.
async function withRetry(fn, retries = 5, baseDelay = 600) {
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (e) {
      const isRateLimit = /rate limit/i.test(e.message || '');
      if (!isRateLimit || i === retries) throw e;
      await sleep(baseDelay * Math.pow(2, i));
    }
  }
}

// Reads every page of an entity (a single list call caps at 500 records).
async function listAll(entity) {
  const PAGE = 500;
  const all = [];
  for (let skip = 0; skip < 20000; skip += PAGE) {
    const page = await entity.list('-created_date', PAGE, skip);
    const items = Array.isArray(page) ? page : (page?.items || []);
    all.push(...items);
    if (items.length < PAGE) break;
  }
  return all;
}

// Updates phone numbers, names, AND advisor assignments for existing users by matching
// emails from a PDF file. The PDF has 4 columns: שם מלא, טלפון, דואר אלקטרוני, יועץ אחראי.
// Admin-only function.
export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    if (user.role !== 'admin' && user.user_type !== 'admin') {
      return Response.json({ error: 'אין הרשאה - נדרש מנהל מערכת' }, { status: 403 });
    }

    const body = await req.json();
    const { file_url } = body;
    if (!file_url) return Response.json({ error: 'נדרש file_url' }, { status: 400 });

    // Extract name+email+phone+advisor from the PDF.
    // The PDF has Hebrew columns: שם מלא (name), טלפון (phone), דואר אלקטרוני (email), יועץ אחראי (advisor name).
    const extractRes = await base44.integrations.Core.ExtractDataFromUploadedFile({
      file_url,
      json_schema: {
        type: 'object',
        properties: {
          contacts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'שם מלא של הלקוח' },
                email: { type: 'string', description: 'דואר אלקטרוני (אימייל) של הלקוח' },
                phone: { type: 'string', description: 'מספר טלפון של הלקוח' },
                advisor_name: { type: 'string', description: 'שם היועץ האחראי (יהיה רשום שם היועץ, לא אימייל)' },
              },
              required: ['email', 'phone'],
            },
          },
        },
        required: ['contacts'],
      },
    });

    if (extractRes.status !== 'success' || !extractRes.output) {
      return Response.json({ error: 'שגיאה בניתוח הקובץ: ' + (extractRes.details || 'לא ניתן לחלץ נתונים') }, { status: 400 });
    }

    const contacts = extractRes.output.contacts || [];
    if (contacts.length === 0) {
      return Response.json({ error: 'לא נמצאו אנשי קשר עם אימייל וטלפון בקובץ' }, { status: 400 });
    }

    // Get all users, allowed users, and assignments.
    // Use base44.entities (bypasses RLS for admin user) instead of asServiceRole.
    const allUsers = await listAll(base44.entities.User);
    const allAllowed = await listAll(base44.entities.AllowedUser);
    const allAssignments = await listAll(base44.entities.ClientAdvisorAssignment);

    // Build advisor lookup by name and email.
    // Known advisors: ניק קרישנוביץ, איתי בסטיקר, ניב דוד
    const advisors = allUsers.filter(u => u.user_type === 'advisor' || u.user_type === 'admin');
    const findAdvisor = (name) => {
      const nameLower = (name || '').trim().toLowerCase();
      if (!nameLower) return null;
      // Try exact match first
      let match = advisors.find(a => {
        const full = (a.custom_name || a.full_name || '').toLowerCase();
        return full === nameLower;
      });
      if (match) return match;
      // Try partial match (either direction)
      match = advisors.find(a => {
        const full = (a.custom_name || a.full_name || '').toLowerCase();
        return full.includes(nameLower) || nameLower.includes(full);
      });
      return match || null;
    };

    let updated = 0;
    let notFound = 0;
    let failed = 0;
    let advisorsUpdated = 0;
    const results = [];
    const notFoundClients = [];

    const processContact = async (contact) => {
      if (!contact.email || !contact.phone) {
        return { email: contact.email || '', name: contact.name || '', phone: contact.phone || '', status: 'failed', error: 'חסר אימייל או טלפון' };
      }
      const email = fixScrambledEmail(contact.email).toLowerCase().trim();
      const phone = normalizePhone(contact.phone);
      const name = (contact.name || '').trim();

      const userRecord = allUsers.find(u => u.email?.toLowerCase() === email);
      const allowedRecord = allAllowed.find(a => a.email?.toLowerCase() === email);

      if (!userRecord && !allowedRecord) {
        return { email, phone, name, status: 'not_found', advisor_name: contact.advisor_name || '' };
      }

      if (userRecord) {
        const updateData = { phone };
        if (name) {
          updateData.full_name = name;
          updateData.custom_name = name;
        }
        await withRetry(() => base44.entities.User.update(userRecord.id, updateData));
      }
      if (allowedRecord) {
        const allowedUpdate = { phone };
        if (name) allowedUpdate.full_name = name;
        await withRetry(() => base44.entities.AllowedUser.update(allowedRecord.id, allowedUpdate));
      }

      const advisor = findAdvisor(contact.advisor_name);
      let reassigned = false;
      if (advisor && userRecord) {
        const existingAssignment = allAssignments.find(a =>
          a.client_id === userRecord.id ||
          (a.client_email && a.client_email.toLowerCase() === email)
        );
        if (existingAssignment && existingAssignment.advisor_id !== advisor.id) {
          await withRetry(() => base44.entities.ClientAdvisorAssignment.update(existingAssignment.id, {
            advisor_id: advisor.id,
            advisor_email: advisor.email,
          }));
          reassigned = true;
        } else if (!existingAssignment) {
          await withRetry(() => base44.entities.ClientAdvisorAssignment.create({
            client_id: userRecord.id,
            client_email: email,
            client_name: name || userRecord.full_name || '',
            advisor_id: advisor.id,
            advisor_email: advisor.email,
          }));
          reassigned = true;
        }
      }

      return {
        email, phone, name, status: 'updated', reassigned,
        advisor: advisor ? (advisor.custom_name || advisor.full_name) : (contact.advisor_name || ''),
      };
    };

    // Contacts are processed in small parallel batches, so even a large PDF
    // finishes well inside the request time limit.
    const BATCH = 6;
    for (let i = 0; i < contacts.length; i += BATCH) {
      const settled = await Promise.allSettled(contacts.slice(i, i + BATCH).map(processContact));
      settled.forEach((outcome, index) => {
        const contact = contacts[i + index];
        if (outcome.status === 'fulfilled') {
          const row = outcome.value;
          if (row.status === 'updated') {
            updated++;
            if (row.reassigned) advisorsUpdated++;
          } else if (row.status === 'not_found') {
            notFound++;
            notFoundClients.push({ email: row.email, phone: row.phone, name: row.name, advisor_name: row.advisor_name });
          } else {
            failed++;
          }
          results.push(row);
        } else {
          failed++;
          const message = outcome.reason?.message || 'שגיאה';
          console.error('Failed to update contact', contact?.email, message);
          results.push({ email: contact?.email || '', name: contact?.name || '', phone: contact?.phone || '', status: 'failed', error: message });
        }
      });
    }

    return Response.json({
      success: true,
      total: contacts.length,
      updated,
      notFound,
      failed,
      advisorsUpdated,
      notFoundClients,
      results,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}