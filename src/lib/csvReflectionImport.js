// Parser for the reflection CSV text pasted by the user (summary + transactions).
// Months follow the financial cycle: the 10th of a month starts the next month,
// so month1 = 10/09–09/10, month2 = 10/10–09/11, month3 = 10/11–09/12.

const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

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

function parseDate(s) {
  const m = DATE_RE.exec(String(s || '').trim());
  if (!m) return null;
  const day = +m[1], month = +m[2], year = +m[3];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { day, month, year, ts: Date.UTC(year, month - 1, day) };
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

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const cells = parseCsvLine(line);

    if (!period) {
      const pm = /סיכום כללי\s*\(([^)]+)\)/.exec(line);
      if (pm) {
        const parts = pm[1].split(/\s*-\s*/);
        if (parts.length === 2) {
          const a = parseDate(parts[0]);
          const b = parseDate(parts[1]);
          if (a && b) period = { start: a, end: b };
        }
      }
    }

    if (cells.length >= 2) {
      const label = cells[0];
      const val = toNumber(cells[1]);
      const amount = parseAmount(cells[1]);
      if (/הכנסות שוטפות/.test(label)) summary.totalIncome = val;
      else if (/הוצאות שוטפות/.test(label)) summary.totalExpense = val;
      else if (/ממוצע הכנסות/.test(label)) summary.avgIncome = val;
      else if (/ממוצע הוצאות/.test(label)) summary.avgExpense = val;
      else if (/חיובי כרטיסים מחוברים/.test(label) && amount != null) {
        summary.creditCardTotal = Math.abs(amount);
      } else if (/חיוב מוערך|חיובי אשראי צפויים/.test(label) && amount != null && summary.creditCardTotal == null) {
        summary.creditCardTotal = Math.abs(amount);
      }
    }

    if (cells.length >= 4) {
      const label0 = cells[0];
      if (/^יתר/.test(label0)) {
        const bal = parseAmount(cells[3]);
        if (bal != null) {
          if (/רשומה/.test(label0)) balanceRegistered = bal;
          else if (/זמינה/.test(label0) && balanceAvailable == null) balanceAvailable = bal;
        }
      }
      const date = parseDate(cells[0]);
      const kind = cells[2];
      const amount = toNumber(cells[3]);
      if (!date || !kind || !amount) continue;
      const isIncome = /הכנס/.test(kind);
      const isExpense = /הוצא/.test(kind);
      if (!isIncome && !isExpense) continue;
      transactions.push({
        day: date.day,
        month: date.month,
        year: date.year,
        ts: date.ts,
        name: cells[1] || '',
        type: isIncome ? 'income' : 'expense',
        amount: Math.abs(amount),
      });
    }
  }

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