// Shared expense categories + financial-week helpers for backend functions.
// Mirrors src/components/financial/expenseCategories.jsx (backend can't import src/).

export const EXPENSE_CATEGORIES = [
  {
    key: 'housing',
    label: 'דיור ותקשורת',
    items: [
      'מזון ומכולת', 'משכנתא', 'שכירות', 'ארנונה', 'חשמל', 'מים', 'גז',
      'טלויזיה ואינטרנט', 'טלפון נייד', 'ועד בית', 'ביטוח משכנתא', 'ריהוט ודברים לבית',
    ],
  },
  {
    key: 'vehicles',
    label: 'רכבים ונסיעות',
    items: ['ביטוחי רכב', 'טסט', 'דלק', 'חניה', 'תיקוני רכב', 'תחבורה ציבורית'],
  },
  {
    key: 'insurance',
    label: 'ביטוחים ובריאות',
    items: ['ביטוחי חיים', 'ביטוחי בריאות', 'קופת חולים', 'טיפולי שיניים'],
  },
  {
    key: 'leisure',
    label: 'תחביבים ופנאי',
    items: [
      'בילויים ומסעדות', 'בגדים ונעליים', 'הזמנת אוכל הביתה', 'חופשה / טיול',
      'חדר כושר', 'סיגריות', 'תספורת וקוסמטיקה', 'מתנות ואירועים',
    ],
  },
  {
    key: 'children',
    label: 'ילדים',
    items: ['חינוך', 'חוגים וקייטנות', 'עוזרת / בייביסיטר'],
  },
  {
    key: 'misc',
    label: 'שונות',
    items: [
      'החזר הלוואות', 'הוראות קבע', 'עמלות וריביות בנקים', 'אופטיקה',
      'חגים ויהדות', 'סופר פארם', 'ביטוח לאומי', 'מזומן', 'ביט',
      'תרומות', 'התפתחות אישית', 'בעלי חיים',
    ],
  },
];

export const FIXED_EXPENSE_ITEMS = new Set([
  'משכנתא', 'שכירות', 'ארנונה', 'טלויזיה ואינטרנט', 'טלפון נייד', 'ועד בית',
  'ביטוח משכנתא', 'ביטוחי רכב', 'טסט', 'ביטוחי חיים', 'ביטוחי בריאות',
  'קופת חולים', 'טיפולי שיניים', 'חדר כושר', 'החזר הלוואות',
]);

export function isFixedItem(itemName: string) {
  return FIXED_EXPENSE_ITEMS.has(itemName);
}

export function isVariableItem(itemName: string) {
  return !FIXED_EXPENSE_ITEMS.has(itemName);
}

export function findCategoryKey(itemName) {
  for (const cat of EXPENSE_CATEGORIES) {
    if (cat.items.includes(itemName)) return cat.key;
  }
  return 'misc';
}

// Synonym map: common variations / free-text terms → predefined item name.
// Used by addMyExpense to normalize incoming item names from the WhatsApp agent
// so that "מסעדה" maps to "בילויים ומסעדות", "סופר" to "מזון ומכולת", etc.
const ITEM_SYNONYMS: Record<string, string[]> = {
  'מזון ומכולת': ['סופר', 'סופרמרקט', 'סופר-מרקט', 'מכולת', 'מצרכים', 'קניות מזון', 'מזון', 'שופרסל', 'יינות ביתן', 'טיב טעם', 'אוכל סופר', 'מכולת ומזון'],
  'משכנתא': ['משכנתה', 'משכנתה בנקאית', 'החזר משכנתא'],
  'שכירות': ['שכר דירה', 'שכ"ד', 'שכרדירה', 'דמי שכירות'],
  'ארנונה': ['מס נכס', 'ארנונה עירייה', 'מסנכס', 'מס נכסים'],
  'חשמל': ['חשמל חברת חשמל', 'חברת חשמל', 'חשמלית', 'חשבון חשמל'],
  'מים': ['מים תאגיד', 'מים עירייה', 'תאגיד מים', 'חשבון מים'],
  'גז': ['גז בישול', 'גז טבעי', 'חשבון גז'],
  'טלויזיה ואינטרנט': ['טלוויזיה', 'אינטרנט', 'כבלים', 'yes', 'הוט', 'סלקום טיוי', 'טלוויזיה ואינטרנט', 'טלויזיה', 'טלוויזיה ואינטרנט'],
  'טלפון נייד': ['סלולרי', 'פלאפון', 'סלקום', 'פרטנר', 'ראדיו סלולר', 'סלולר', 'חשבון טלפון', 'סלולרי וטלפון'],
  'ועד בית': ['ועד', 'ועד-בית', 'תחזוקה', 'ועד בניין'],
  'ביטוח משכנתא': ['ביטוח חיים משכנתא'],
  'ריהוט ודברים לבית': ['ריהוט', 'דברים לבית', 'איקאה', 'ריהוט ובית'],
  'ביטוחי רכב': ['ביטוח רכב', 'ביטוח צד ג', 'ביטוח חובה', 'ביטוח מקיף', 'ביטוחים רכב'],
  'טסט': ['טסט רכב', 'טסט שנתי'],
  'דלק': ['דלק רכב', 'בנזין', 'פזול', 'סולר', 'דלקים', 'פאזול', 'דלק95', 'דלק 95', 'תדלוק'],
  'חניה': ['חניה חניון', 'חניון', 'חניה חודשית', 'חניון חודשי', 'חנייה'],
  'תיקוני רכב': ['תיקון רכב', 'מוסך', 'מכונאי', 'טיפול רכב'],
  'תחבורה ציבורית': ['אוטובוס', 'רכבת', 'חופשי שנתי', 'חופשי חודשי', 'רב קו', 'רב-קו', 'תחבורה', 'מטרונית', 'מונית', 'מוניות', 'נסיעות'],
  'ביטוחי חיים': ['ביטוח חיים', 'ביטוחי-חיים'],
  'ביטוחי בריאות': ['ביטוח בריאות', 'ביטוח משלים', 'מדיקל', 'ביטוח משלים בריאות'],
  'קופת חולים': ['קופ"ח', 'מכבי', 'מאוחדת', 'לאומית', 'קופת-חולים', 'קופ"ח וטיפולים'],
  'טיפולי שיניים': ['שיניים', 'רופא שיניים', 'דנטיסט', 'טיפול שיניים'],
  'בילויים ומסעדות': ['מסעדה', 'מסעדות', 'בילויים', 'קפה', 'בית קפה', 'פאב', 'בר', 'יציאה', 'בילוי', 'ארוחה', 'ארוחות', 'פיצה', 'המבורגר', 'מעדנייה', 'בתי קפה', 'מסעדת', 'בילוי ומסעדות', 'בילויים ומסעדה', 'מסעדה ובילוי', 'בית-קפה'],
  'בגדים ונעליים': ['בגדים', 'נעליים', 'חולצה', 'מכנסיים', 'שמלה', 'הנעלה', 'אופנה', 'קניות בגדים', 'פוקס', 'רנואר', 'בגד', 'נעל', 'נעליים ובגדים', 'ביגוד'],
  'הזמנת אוכל הביתה': ['אוכל הביתה', 'דליברי', 'wolt', 'ייס', '10bis', '10ביס', 'אוכל עד הבית', 'הזמנת אוכל', 'הזמנת מזון', 'wolt ישראל', 'תן-ביס'],
  'חופשה / טיול': ['חופשה', 'טיול', 'נופש', 'מלון', 'צימר', 'חופשה משפחתית', 'טיול מאורגן', 'טיולים', 'נופשים', 'חופשה וטיול'],
  'חדר כושר': ['חדר כושר', "ג'ימ", 'גימ', 'כושר', 'מכון כושר', 'פילאטיס', 'סטודיו', 'גימנסיה', "ג'ימנסיה"],
  'סיגריות': ['סיגריה', 'עישון', 'טבק', 'סיגר'],
  'תספורת וקוסמטיקה': ['תספורת', 'מספרה', 'קוסמטיקה', 'טיפול פנים', 'צבע שיער', 'שיער', 'יופי', 'תספורת וקוסמטיקה', 'טיפוח'],
  'מתנות ואירועים': ['מתנות', 'מתנה', 'אירוע', 'אירועים', 'יום הולדת', 'חתונה', 'ברית', 'בת מצווה', 'מתנה ואירוע'],
  'חינוך': ['שכר לימוד', 'בית ספר', 'צהרון', 'שכר לימוד וחינוך'],
  'חוגים וקייטנות': ['חוג', 'חוגים', 'קייטנה', 'קייטנות', 'חוג כדורגל', 'חוג ריקוד'],
  'עוזרת / בייביסיטר': ['עוזרת', 'בייביסיטר', 'שמרטף', 'מטפלת', 'עוזרת ובייביסיטר'],
  'החזר הלוואות': ['הלוואה', 'החזר הלוואה', 'הלוואות', 'החזר הלוואות'],
  'הוראות קבע': ['הוראת קבע', 'קבע', 'הוראות-קבע'],
  'עמלות וריביות בנקים': ['עמלות', 'ריבית', 'עמלת בנק', 'עמלה', 'עמלות בנקים', 'ריביות בנקים'],
  'אופטיקה': ['משקפיים', 'משקפי ראייה', 'עדשות', 'אופטומטריסט', 'משקפי שמש'],
  'חגים ויהדות': ['חג', 'חגים', 'פסח', 'ראש השנה', 'סוכות', 'פורים', 'חנוכה', 'שבת', 'חג ויהדות'],
  'סופר פארם': ['פארם', 'סופר-פארם', 'בית מרקחת', 'תרופות', 'תרופה'],
  'ביטוח לאומי': ['המוסד לביטוח לאומי', 'דמי ביטוח', 'ביטוח-לאומי'],
  'מזומן': ['כסף מזומן', 'cash', 'מזומנים'],
  'ביט': ['bit', 'ביט פי', 'bit pay'],
  'תרומות': ['תרומה', 'צדקה', 'תרומה וצדקה'],
  'התפתחות אישית': ['ספר', 'ספרים', 'קורס', 'סדנה', 'התפתחות', 'אימון אישי', "קואוצ'ינג", 'ספר וקורס'],
  'בעלי חיים': ['כלב', 'חתול', 'חיית מחמד', 'מזון לכלב', 'וטרינר', 'וט', 'חיות מחמד', 'בעלי-חיים'],
};

// Normalize a free-text item name to a predefined expense item.
// 1. Exact match against predefined items.
// 2. Exact match against custom categories (user-defined items).
// 3. Synonym map lookup.
// 4. Substring containment (both directions) against predefined items.
// Returns the matched predefined item name, or the original input if no match.
export function normalizeItemName(
  itemName: string,
  customCategories: { name: string }[] = [],
): string {
  const trimmed = (itemName || '').trim();
  if (!trimmed) return trimmed;

  const allItems = EXPENSE_CATEGORIES.flatMap(c => c.items);

  // 1. Exact match
  if (allItems.includes(trimmed)) return trimmed;

  // 2. Custom categories exact match
  for (const cc of customCategories) {
    if (cc.name === trimmed) return trimmed;
  }

  const lower = trimmed.toLowerCase();

  // 3. Synonym map
  for (const [target, synonyms] of Object.entries(ITEM_SYNONYMS)) {
    for (const syn of synonyms) {
      if (syn.toLowerCase() === lower) return target;
    }
  }

  // 4. Substring containment — check if input contains or is contained in a predefined item
  for (const item of allItems) {
    const itemLower = item.toLowerCase();
    if (itemLower.includes(lower) || lower.includes(itemLower)) {
      return item;
    }
  }

  // 4b. Substring against custom categories
  for (const cc of customCategories) {
    const ccLower = (cc.name || '').toLowerCase();
    if (ccLower && (ccLower.includes(lower) || lower.includes(ccLower))) {
      return cc.name;
    }
  }

  return trimmed;
}

// ── Israel clock ─────────────────────────────────────────────────────────────
// The app runs on Israel time, but a backend function's clock is UTC. Every
// date / month / week decision therefore goes through Asia/Jerusalem — without
// it an expense sent in the evening (or on the first days of a month) lands on
// the wrong day, the wrong week and even the wrong month.
const ISRAEL_TZ = 'Asia/Jerusalem';

const HEBREW_MONTHS = [
  'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
  'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר',
];

// The real (Israel) calendar date of a moment, whatever the server's zone is.
export function getIsraelParts(date = new Date()) {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: ISRAEL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date); // YYYY-MM-DD
  const [year, month, day] = formatted.split('-').map(Number);
  return { year, month, day };
}

export function getIsraelDateLabel(date = new Date()) {
  const { year, month, day } = getIsraelParts(date);
  return `${day} ב${HEBREW_MONTHS[month - 1]} ${year}`;
}

// The day range of a financial week, written exactly the way the app's weekly
// tracker (WeeklyVariableTracker.getRangeLabel) writes it, so the bot's answer
// and the screen always say the same thing.
export function getWeekRangeLabel(week, cycleStart = 10, date = new Date()) {
  const { year, month, day } = getIsraelParts(date);

  // The app anchors the cycle to the month the current cycle started in.
  let anchorYear = year;
  let anchorMonth = month;
  if (cycleStart !== 1 && day < 10) {
    anchorMonth = month === 1 ? 12 : month - 1;
    if (month === 1) anchorYear = year - 1;
  }
  const monthLabel = HEBREW_MONTHS[anchorMonth - 1];
  const lastDay = new Date(Date.UTC(anchorYear, anchorMonth, 0)).getUTCDate();

  if (cycleStart === 1) {
    if (week === 1) return `1-7 ב${monthLabel}`;
    if (week === 2) return `8-15 ב${monthLabel}`;
    if (week === 3) return `16-23 ב${monthLabel}`;
    return `24-${lastDay} ב${monthLabel}`;
  }
  if (week === 1) return `10-16 ב${monthLabel}`;
  if (week === 2) return `17-23 ב${monthLabel}`;
  if (week === 3) return `24-${lastDay} ב${monthLabel}`;
  const nextMonthLabel = HEBREW_MONTHS[anchorMonth === 12 ? 0 : anchorMonth];
  return `1-9 ב${nextMonthLabel}`;
}

// Financial week, honoring the user's chosen cycle start day
// (matches WeeklyVariableTracker / ExpenseTracking).
// cycleStart=10 (default): 10-16 = week1, 17-23 = week2, 24-end = week3, 1-9 = week4
// cycleStart=1:             1-7 = week1, 8-15 = week2, 16-23 = week3, 24-end = week4
export function getCurrentFinWeek(date = new Date(), cycleStart = 10) {
  const day = getIsraelParts(date).day;
  if (cycleStart === 1) {
    if (day >= 1 && day <= 7) return 1;
    if (day >= 8 && day <= 15) return 2;
    if (day >= 16 && day <= 23) return 3;
    return 4;
  }
  if (day >= 10 && day <= 16) return 1;
  if (day >= 17 && day <= 23) return 2;
  if (day >= 24) return 3;
  return 4;
}

export function getCurrentMonth(date = new Date()) {
  const { year, month } = getIsraelParts(date);
  return `${year}-${String(month).padStart(2, '0')}`;
}

// The FINANCIAL month a moment belongs to — the month the client's cycle started in.
// With the default 10th-of-month cycle, days 1-9 are still week 4 of the previous
// month's record (e.g. 1-8.12 belong to the November cycle), exactly like the app's
// getFinMonthAnchor / WeeklyVariableTracker. Using the calendar month here is what
// made expenses sent at the start of a month land in the "next" month's record.
export function getFinMonth(date = new Date(), cycleStart = 10) {
  const { year, month, day } = getIsraelParts(date);
  if (cycleStart === 1 || day >= cycleStart) {
    return `${year}-${String(month).padStart(2, '0')}`;
  }
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  return `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
}

// Add amount to a week entry (number | { week1..week4 })
export function addAmountToWeek(entry, week, amount) {
  const base = typeof entry === 'number'
    ? { week1: entry, week2: 0, week3: 0, week4: 0 }
    : { week1: 0, week2: 0, week3: 0, week4: 0, ...(entry || {}) };
  base[`week${week}`] = (base[`week${week}`] || 0) + amount;
  return base;
}

export function getItemMonthTotal(entry) {
  if (entry == null) return 0;
  if (typeof entry === 'number') return entry;
  return (entry.week1 || 0) + (entry.week2 || 0) + (entry.week3 || 0) + (entry.week4 || 0);
}

export function sumVariableExpenses(variableExpenses = {}) {
  let total = 0;
  for (const catKey of Object.keys(variableExpenses)) {
    const catData = variableExpenses[catKey] || {};
    for (const item of Object.keys(catData)) {
      total += getItemMonthTotal(catData[item]);
    }
  }
  return Math.round(total);
}