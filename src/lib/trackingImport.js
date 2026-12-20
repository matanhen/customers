// Assigns parsed transactions to the monthly tracking: which financial-month
// record (YYYY-MM) and which week (1-4) inside it each transaction belongs to.
import { format } from 'date-fns';
import { he } from 'date-fns/locale';

const sumWeeks = (weeks) => weeks.reduce((s, v) => s + (Number(v) || 0), 0);

// cycle=10: week1=10-16, week2=17-23, week3=24-end, week4=1-9 (next month)
// cycle=1:  week1=1-7,   week2=8-15,  week3=16-23, week4=24-end (same month)
export function assignTrackingSlot(tx, cycleStart = 10) {
  let recYear = tx.year;
  let recMonth = tx.month;
  let week;

  if (cycleStart === 1) {
    week = tx.day <= 7 ? 1 : tx.day <= 15 ? 2 : tx.day <= 23 ? 3 : 4;
  } else if (tx.day >= 10) {
    week = tx.day <= 16 ? 1 : tx.day <= 23 ? 2 : 3;
  } else {
    week = 4;
    recMonth -= 1;
    if (recMonth < 1) { recMonth = 12; recYear -= 1; }
  }

  return { monthKey: `${recYear}-${String(recMonth).padStart(2, '0')}`, week };
}

export function trackingMonthLabel(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return format(new Date(y, m - 1, 1), 'MMMM yyyy', { locale: he });
}

export function trackingCycleRange(monthKey, cycleStart = 10) {
  const [y, m] = monthKey.split('-').map(Number);
  const monthLabel = format(new Date(y, m - 1, 1), 'MMMM', { locale: he });
  if (cycleStart === 1) {
    const lastDay = new Date(y, m, 0).getDate();
    return `1–${lastDay} ב${monthLabel}`;
  }
  const nextLabel = format(new Date(y, m, 1), 'MMMM', { locale: he });
  return `10 ב${monthLabel} – 9 ב${nextLabel}`;
}

// Groups transactions into monthly-tracking records:
// [{ monthKey, label, rangeText, income, items: [{ item, weeks: [w1..w4], tx }] }]
export function groupTransactionsForTracking(transactions, classification = {}, cycleStart = 10) {
  const map = {};
  const getMonth = (monthKey) => {
    if (!map[monthKey]) {
      map[monthKey] = {
        monthKey,
        label: trackingMonthLabel(monthKey),
        rangeText: trackingCycleRange(monthKey, cycleStart),
        income: null,
        items: {},
      };
    }
    return map[monthKey];
  };

  (transactions || []).forEach(t => {
    const { monthKey, week } = assignTrackingSlot(t, cycleStart);
    const month = getMonth(monthKey);

    if (t.type === 'income') {
      month.income = (month.income || 0) + t.amount;
      return;
    }

    const item = classification[t.name] || 'אחר';
    if (!month.items[item]) month.items[item] = { item, weeks: [0, 0, 0, 0], tx: [] };
    month.items[item].weeks[week - 1] += t.amount;
    month.items[item].tx.push({ ...t, week });
  });

  return Object.values(map)
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map(m => ({
      ...m,
      items: Object.values(m.items).sort((a, b) => sumWeeks(b.weeks) - sumWeeks(a.weeks)),
    }));
}