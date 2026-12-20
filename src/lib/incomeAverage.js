// Income average is computed over the months that actually carry income data.
// When the reflection holds 3 months (e.g. an imported report) the average matches
// the report's monthly average; with all 6 months filled it behaves as before.
export const INCOME_MONTHS = ['month1', 'month2', 'month3', 'month4', 'month5', 'month6'];

const isPensionRow = (r) => r?.id === 'pension_male' || r?.id === 'pension_female';

export function countActiveIncomeMonths(rows) {
  const list = (Array.isArray(rows) ? rows : []).filter(r => r && !isPensionRow(r));
  let count = 0;
  for (const m of INCOME_MONTHS) {
    if (list.some(r => (Number(r[m]) || 0) !== 0)) count++;
  }
  return count || INCOME_MONTHS.length;
}

export function incomeRowAverage(row, divisor) {
  if (!row) return 0;
  const sum = INCOME_MONTHS.reduce((s, m) => s + (Number(row[m]) || 0), 0);
  const d = divisor || countActiveIncomeMonths([row]);
  return sum / d;
}

export function incomeTableAverage(rows) {
  const list = (Array.isArray(rows) ? rows : []).filter(r => r && !isPensionRow(r));
  const divisor = countActiveIncomeMonths(list);
  return list.reduce((s, r) => s + INCOME_MONTHS.reduce((a, m) => a + (Number(r[m]) || 0), 0) / divisor, 0);
}