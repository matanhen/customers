import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import {
  isVariableItem,
  getFinMonth,
  getCurrentFinWeek,
  addAmountToWeek,
  getItemMonthTotal,
  findCategoryKey,
  normalizeItemName,
  getWeekRangeLabel,
  getIsraelDateLabel,
  EXPENSE_CATEGORIES,
} from '../../shared/expenseCategories.ts';
import { identifyUser } from '../../shared/userIdentification.ts';
import { resolveClientIds, resolvePlannedVariable, loadFixedOverrides, computeVariableSpend } from '../../shared/expenseBudget.ts';
import { resolveOwnerIds, loadAll, pickBest, safeSave } from '../../shared/dataGuard.ts';

const HEBREW_MONTHS = [
  'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
  'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר',
];

// Adds an expense to the current client's monthly tracking record.
// Called by the WhatsApp expense agent. Identifies the client via personal_code.
//
// IMPORTANT: the app stores ALL expenses (fixed + variable) in `fixed_expenses`.
// Each entry can be a flat number (month total) OR a week object { week1..week4 }.
// We store a week object so the expense appears in the correct financial week,
// and the app's getItemMonthTotal() handles both shapes for totals.
//
// A client that registered but has not logged in yet has an AllowedUser record
// but no app User account. We still record the expense against the AllowedUser
// id so it isn't lost — it is re-linked to the client's app account the first
// time they log in (linkPendingClientData).
export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const user = await identifyUser(base44, body);
    if (!user) return Response.json({ error: 'משתמש לא זוהה. אנא שלח קוד אישי.' }, { status: 401 });

    // Use the app account id when the client has one; otherwise fall back to the
    // AllowedUser record id so the expense is still stored and re-linked later.
    const effectiveUserId = user.id || user.allowed_user_id;
    if (!effectiveUserId) {
      return Response.json({ error: 'משתמש לא זוהה. אנא שלח קוד אישי.' }, { status: 401 });
    }
    const accountPending = !user.id;

    const amount = parseFloat(body.amount);
    if (!amount || isNaN(amount) || amount <= 0) {
      return Response.json({ error: 'נדרש סכום חיובי' }, { status: 400 });
    }
    // Everything is decided on the Israel clock: the entry always belongs to the
    // month and the financial week the client sees in the app right now.
    const now = new Date();

    // The client's own monthly cycle (10th or 1st). Read from their account record
    // when the identified object doesn't carry it, so the week is never guessed.
    let cycleStart = Number(user.cycle_start_day) || 10;
    if (!user.cycle_start_day && user.id) {
      try {
        const fresh = await base44.asServiceRole.entities.User.get(user.id);
        if (fresh?.cycle_start_day) cycleStart = Number(fresh.cycle_start_day) || 10;
      } catch (e) { /* keep the default */ }
    }
    // The financial month (cycle month) — on days 1-9 with a 10th-of-month cycle the
    // entry still belongs to the previous month's record, week 4.
    const month = getFinMonth(now, cycleStart);
    const week = getCurrentFinWeek(now, cycleStart);
    const weekRangeLabel = getWeekRangeLabel(week, cycleStart, now);
    const todayLabel = getIsraelDateLabel(now);

    // Income entry ("הכנסה 200") — added on top of the month's actual income.
    const typeRaw = String(body.type || body.entry_type || body.kind || '').trim().toLowerCase();
    const isIncome = typeRaw === 'income' || typeRaw === 'הכנסה' || body.is_income === true;
    if (isIncome) {
      const incomeOwnerIds = await resolveOwnerIds(base44, { clientUserId: user.id, clientEmail: user.email });
      if (!incomeOwnerIds.length) incomeOwnerIds.push(effectiveUserId);
      const incomeExisting = await loadAll(base44, 'ExpenseTracking', incomeOwnerIds, { month });
      const incomeCanonical = pickBest(incomeExisting);
      const previousIncome = Number(incomeCanonical?.actual_income) || 0;
      const newIncome = previousIncome + amount;

      await safeSave(base44, {
        entity: 'ExpenseTracking',
        ownerIds: incomeOwnerIds,
        clientEmail: user.email || '',
        recordId: incomeCanonical?.id || null,
        patch: { month, actual_income: newIncome },
        reason: 'whatsapp',
        source: 'whatsapp',
        actor: 'whatsapp',
      });

      const [incYear, incMonth] = month.split('-');
      const incHebrewMonth = HEBREW_MONTHS[parseInt(incMonth) - 1] || '';
      const incomeSource = (body.item_name || body.item || body.source || '').toString().trim();
      const fmtIncome = (v) => Math.round(v).toLocaleString('he-IL');
      const pendingIncomeNote = accountPending
        ? '\n\n💡 כדי לראות את ההכנסה במעקב החודשי באפליקציה, יש להיכנס פעם אחת למערכת:\nhttps://customers.matanhen.com'
        : '';
      const incomeMessage =
        `ההכנסה תועדה בהצלחה ✅\n` +
        `תאריך: ${todayLabel}\n` +
        `חודש ${incHebrewMonth} ${incYear}\n\n` +
        (incomeSource ? `מקור: ${incomeSource}\n` : '') +
        `סכום: ${fmtIncome(amount)} ₪\n` +
        `סה"כ הכנסות בפועל בחודש ${incHebrewMonth}: ${fmtIncome(newIncome)} ₪\n` +
        ` האם יש עוד משהו שאוכל לעזור איתו? 😊` +
        pendingIncomeNote;

      return Response.json({
        success: true,
        type: 'income',
        month,
        week,
        week_label: weekRangeLabel,
        date_label: todayLabel,
        amount,
        previous_income: previousIncome,
        actual_income: newIncome,
        confirmation_message: incomeMessage,
        account_pending: accountPending,
      });
    }

    const rawItemName = (body.item_name || body.item || '').toString().trim();
    if (!rawItemName) {
      return Response.json({ error: 'נדרש שם סעיף הוצאה' }, { status: 400 });
    }

    // 1. Check advisor-defined ExpenseMapping (keyword → target_item) for this user
    let mappedItem = null;
    try {
      const mappings = await base44.entities.ExpenseMapping.filter({ created_by: effectiveUserId });
      const lower = rawItemName.toLowerCase();
      for (const m of mappings) {
        if (m.keyword && lower.includes(m.keyword.toLowerCase())) {
          mappedItem = m.target_item;
          break;
        }
      }
    } catch (e) { /* non-critical */ }

    // 2. Load custom categories for the user (for normalizeItemName)
    let customCategories = [];
    try {
      customCategories = await base44.entities.CustomExpenseCategory.filter({ user_id: effectiveUserId });
    } catch (e) { /* non-critical */ }

    // 3. Normalize: mapped item → normalizeItemName → original
    const itemName = mappedItem
      ? normalizeItemName(mappedItem, customCategories)
      : normalizeItemName(rawItemName, customCategories);

    // 4. Item the client wrote that matches no existing section → add it as a
    //    manual expense item for this client, so the expense is recorded under a
    //    real section (and keeps showing in the app) instead of being rejected.
    const allItems = EXPENSE_CATEGORIES.flatMap(c => c.items);
    const knownItem = allItems.includes(itemName)
      || customCategories.some(c => (c.name || '').trim() === itemName);
    if (!knownItem) {
      try {
        const created = await base44.entities.CustomExpenseCategory.create({
          user_id: effectiveUserId,
          name: itemName,
          expense_type: 'variable',
          category_key: 'misc',
        });
        customCategories = [...customCategories, created];
      } catch (e) { /* non-critical — the amount is still recorded below */ }
    }

    const variable = body.expense_type ? body.expense_type === 'variable' : isVariableItem(itemName);
    const categoryKey = findCategoryKey(itemName);
    const categoryLabel = EXPENSE_CATEGORIES.find(c => c.key === categoryKey)?.label || 'שונות';

    // The client's history can live under their account id or their registration
    // id, so both are searched and one canonical record is written — the same
    // record the app itself shows, with a snapshot kept before every change.
    const ownerIds = await resolveOwnerIds(base44, { clientUserId: user.id, clientEmail: user.email });
    if (!ownerIds.length) ownerIds.push(effectiveUserId);

    const existing = await loadAll(base44, 'ExpenseTracking', ownerIds, { month });
    const canonical = pickBest(existing);

    // Store the expense in the correct financial week. addAmountToWeek converts a
    // legacy plain number into a week object and adds the amount to the right week.
    const fixedExpenses = { ...(canonical?.fixed_expenses || {}) };
    fixedExpenses[itemName] = addAmountToWeek(fixedExpenses[itemName], week, amount);

    const updated = await safeSave(base44, {
      entity: 'ExpenseTracking',
      ownerIds,
      clientEmail: user.email || '',
      recordId: canonical?.id || null,
      patch: { month, fixed_expenses: fixedExpenses },
      reason: 'whatsapp',
      source: 'whatsapp',
      actor: 'whatsapp',
    });

    // Variable spending now (matches the app: variable items + custom variable
    // expenses, honouring the user's fixed/variable overrides).
    const overrides = await loadFixedOverrides(base44, effectiveUserId);
    const { monthSpent: variableSpent, weekly } = computeVariableSpend(updated, overrides);

    // Monthly variable budget — this month's plan, or the most recent earlier one
    // when the current month has no plan yet. The plan can sit on any of the
    // client's records (app account or registration record), so all are checked.
    const clientIds = await resolveClientIds(base44, user);
    if (!clientIds.length) clientIds.push(effectiveUserId);
    const variableBudget = await resolvePlannedVariable(base44, clientIds, month);
    const budgetKnown = variableBudget > 0;

    const remaining = variableBudget - variableSpent;

    // Weekly remaining, matching the app's WeeklyVariableTracker:
    // weekly budget = monthly variable budget / 4, week spend = variable spend
    // recorded in the current financial week.
    const weekSpent = weekly[`week${week}`] || 0;
    const weekRemaining = variableBudget / 4 - weekSpent;

    // Build a formatted confirmation message with week and month in Hebrew.
    // "סעיף" shows the item name (e.g. "בילויים ומסעדות", "דלק"), not the category.
    const [year, monthNum] = month.split('-');
    const hebrewMonth = HEBREW_MONTHS[parseInt(monthNum) - 1] || '';
    const sectionLabel = itemName;
    const fmtRemaining = (value) => {
      const rounded = Math.round(value);
      return rounded < 0
        ? `-${Math.abs(rounded).toLocaleString('he-IL')}`
        : rounded.toLocaleString('he-IL');
    };
    const remainingStr = fmtRemaining(remaining);
    const weekRemainingStr = fmtRemaining(weekRemaining);
    const spentStr = fmtRemaining(variableSpent);
    // Without a budget there is no meaningful "remaining" — report spending only.
    const budgetLines = budgetKnown
      ? `נותר לבזבז השבוע (שבוע ${week}): ${weekRemainingStr} ₪\n` +
        `סך הכל נותר לבזבז החודש: ${remainingStr} ₪\n`
      : `סה"כ הוצאות משתנות החודש: ${spentStr} ₪\n` +
        `(טרם הוזן תקציב הוצאות משתנות לחודש ${hebrewMonth} בהתנהלות הכלכלית)\n`;
    const pendingNote = accountPending
      ? '\n\n💡 כדי לראות את ההוצאה במעקב החודשי באפליקציה, יש להיכנס פעם אחת למערכת:\nhttps://customers.matanhen.com'
      : '';
    const confirmationMessage =
      `ההוצאה תועדה בהצלחה ✅\n` +
      `תאריך: ${todayLabel}\n` +
      `חודש ${hebrewMonth} ${year} · שבוע ${week} (${weekRangeLabel})\n\n` +
      `סעיף: ${sectionLabel}\n` +
      `סכום: ${amount} ₪\n` +
      budgetLines +
      ` האם יש עוד משהו שאוכל לעזור איתו? 😊` +
      pendingNote;

    return Response.json({
      success: true,
      month,
      week,
      week_label: weekRangeLabel,
      date_label: todayLabel,
      item: itemName,
      amount,
      variable,
      category: categoryKey,
      category_label: categoryLabel,
      variableSpent: Math.round(variableSpent),
      variableBudget,
      budget_known: budgetKnown,
      remaining: Math.round(remaining),
      weekSpent: Math.round(weekSpent),
      weekBudget: variableBudget / 4,
      weekRemaining: Math.round(weekRemaining),
      confirmation_message: confirmationMessage,
      account_pending: accountPending,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}