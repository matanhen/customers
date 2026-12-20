// Parser for the reflection CSV text pasted by the user (summary + transactions).
// Months follow the financial cycle: the 10th of a month starts the next month,
// so month1 = 10/09–09/10, month2 = 10/10–09/11, month3 = 10/11–09/12.

const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const ISO_DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
// A cell that is only an amount (optionally with ₪/$ and thousands separators)
const STRICT_AMOUNT_RE = /^-?\s*[₪$€]?\s*-?\d[\d,]*(\.\d+)?$/;

export function parseCsvLine(line) {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { cells.push(cur); cur = ''; }
    else cur += ch;
  }
  cells.push(cur);
  return cells.map(c => c.trim());
}

const toNumber = (v) => {
  if (v == null) return 0;
  const s = String(v).replace(/[^\d.-]/g, '');
  const n = parseFloat(s);
  return Number.isNaN(n) ? 0 : n;
};

// Returns a number only when the cell really holds an amount (null for headers/ids).
const parseAmount = (v) => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!/\d/.test(s)) return null;
  const n = parseFloat(s.replace(/[^\d.-]/g, ''));
  return Number.isNaN(n) ? null : n;
};

// Accepts both dd/mm/yyyy and yyyy-mm-dd
function parseDate(s) {
  const str = String(s || '').trim();
  let day, month, year;
  const m = DATE_RE.exec(str);
  if (m) {
    day = +m[1]; month = +m[2]; year = +m[3];
  } else {
    const iso = ISO_DATE_RE.exec(str);
    if (!iso) return null;
    year = +iso[1]; month = +iso[2]; day = +iso[3];
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { day, month, year, ts: Date.UTC(year, month - 1, day) };
}

// Only a cell whose whole content is an amount (ignores notes/dates that contain digits)
function parseStrictAmount(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!STRICT_AMOUNT_RE.test(s)) return null;
  const n = parseFloat(s.replace(/[^\d.-]/g, ''));
  return Number.isNaN(n) ? null : n;
}

// Extracts the report period from a "סיכום ... (10/09/2026 - 09/12/2026)" header line
function extractPeriod(line) {
  if (!/סיכום|פירוט|תקופה/.test(line)) return null;
  const pm = /\(([^)]+)\)/.exec(line);
  if (!pm) return null;
  const parts = pm[1].split(/\s*[-–—]\s*/);
  if (parts.length !== 2) return null;
  const a = parseDate(parts[0]);
  const b = parseDate(parts[1]);
  return a && b ? { start: a, end: b } : null;
}

export function parseReflectionCsv(text) {
  const lines = String(text || '').split(/\r?\n/);
  const transactions = [];
  const summary = {
    totalIncome: null, totalExpense: null, avgIncome: null, avgExpense: null,
    checkingBalance: null, creditCardTotal: null,
  };
  let period = null;
  let balanceRegistered = null;
  let balanceAvailable = null;
  let creditCardExplicit = null;
  let creditCardCardsSum = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const cells = parseCsvLine(line);

    if (!period) {
      const p = extractPeriod(line);
      if (p) period = p;
    }

    if (cells.length >= 2) {
      const label = cells[0];
      const val = toNumber(cells[1]);
      const amount = parseAmount(cells[1]);
      if (/ממוצע הכנסות/.test(label)) summary.avgIncome = val;
      else if (/ממוצע הוצאות/.test(label)) summary.avgExpense = val;
      else if (/הכנסות שוטפות/.test(label) || /^סה["״']?כ\s*הכנסות/.test(label)) summary.totalIncome = val;
      else if (/הוצאות שוטפות/.test(label) || /^סה["״']?כ\s*הוצאות/.test(label)) summary.totalExpense = val;
      else if (/חיובי כרטיסים מחוברים/.test(label) && amount != null) {
        creditCardExplicit = Math.abs(amount);
      } else if (/חיוב מוערך|חיובי אשראי צפויים/.test(label) && amount != null) {
        if (creditCardExplicit == null) creditCardExplicit = Math.abs(amount);
      } else if (/סה["״']?כ\s*חיוב אשראי עתידי/.test(label) && amount != null) {
        creditCardExplicit = Math.abs(amount);
      } else if (/חיוב אשראי עתידי/.test(label) && /כרטיס/.test(label) && amount != null) {
        creditCardCardsSum = (creditCardCardsSum || 0) + Math.abs(amount);
      }
    }

    // Balance rows: "יתרת עו״ש נוכחית (בספרים),30623.80,נכון ל-20/12/2026"
    if (/^יתר/.test(cells[0])) {
      let bal = parseStrictAmount(cells[1]);
      if (bal == null && cells.length >= 4) bal = parseStrictAmount(cells[3]);
      if (bal == null && cells.length >= 3) bal = parseStrictAmount(cells[2]);
      if (bal != null) {
        if (/זמינה/.test(cells[0])) {
          if (balanceAvailable == null) balanceAvailable = bal;
        } else if (/רשומה|בספרים|נוכחית|עו["״']?ש/.test(cells[0])) {
          balanceRegistered = bal;
        }
      }
    }

    // Transaction rows: date, merchant, payment method (or kind), amount.
    // In the bank/credit statement format the amount sign decides the direction;
    // when the third column is a kind (הכנסה/הוצאה) it decides.
    if (cells.length >= 3) {
      const date = parseDate(cells[0]);
      if (!date) continue;
      const kind = cells.length >= 4 ? cells[2] : '';
      const amountCell = cells.length >= 4 ? cells[3] : cells[cells.length - 1];
      const amount = toNumber(amountCell);
      if (!amount) continue;
      let type;
      if (/הכנס/.test(kind)) type = 'income';
      else if (/הוצא/.test(kind)) type = 'expense';
      else type = amount > 0 ? 'income' : 'expense';
      transactions.push({
        day: date.day,
        month: date.month,
        year: date.year,
        ts: date.ts,
        name: cells[1] || '',
        type,
        amount: Math.abs(amount),
      });
    }
  }

  summary.creditCardTotal = creditCardExplicit != null ? creditCardExplicit : creditCardCardsSum;

  if (!period && transactions.length) {
    const first = transactions.reduce((a, t) => (t.ts < a.ts ? t : a));
    period = { start: { day: first.day, month: first.month, year: first.year, ts: first.ts }, end: null };
  }

  summary.checkingBalance = balanceRegistered != null ? balanceRegistered : balanceAvailable;

  return { period, summary, transactions };
}

export function getCycleKey({ day, month, year }) {
  const idx = year * 12 + (month - 1);
  return day >= 10 ? idx : idx - 1;
}

export function monthIndexForDate(tx, periodStart) {
  if (!periodStart) return 1;
  const idx = getCycleKey(tx) - getCycleKey(periodStart) + 1;
  if (idx < 1) return 1;
  if (idx > 3) return 3; // dates after the 3rd cycle still belong to the report total
  return idx;
}

function addMonths(date, n) {
  const d = new Date(Date.UTC(date.year, date.month - 1 + n, date.day));
  return { day: d.getUTCDate(), month: d.getUTCMonth() + 1, year: d.getUTCFullYear() };
}

export function monthRangeLabels(periodStart) {
  if (!periodStart) return ['חודש 1', 'חודש 2', 'חודש 3'];
  const pad = n => String(n).padStart(2, '0');
  return [0, 1, 2].map(i => {
    const from = addMonths(periodStart, i);
    const nextStart = addMonths(periodStart, i + 1);
    const endMs = Date.UTC(nextStart.year, nextStart.month - 1, nextStart.day) - 1;
    const toDate = new Date(endMs);
    const toDay = toDate.getUTCDate();
    const toMonth = toDate.getUTCMonth() + 1;
    return `${pad(from.day)}/${pad(from.month)}–${pad(toDay)}/${pad(toMonth)}`;
  });
}

export function summarizeByMonth(transactions, periodStart) {
  const months = [
    { income: 0, expense: 0 },
    { income: 0, expense: 0 },
    { income: 0, expense: 0 },
  ];
  (transactions || []).forEach(t => {
    const mi = monthIndexForDate(t, periodStart) - 1;
    months[mi][t.type] += t.amount;
  });
  return months;
}