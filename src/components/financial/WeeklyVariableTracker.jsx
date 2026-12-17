import React from 'react';
import { format, lastDayOfMonth } from 'date-fns';
import { he } from 'date-fns/locale';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { CalendarDays, ChevronRight, ChevronLeft } from 'lucide-react';

// Financial month cycle can start on the 10th (default) or the 1st.
// cycle=10: week1=10-16, week2=17-23, week3=24-end, week4=1-9 (NEXT month)
// cycle=1:  week1=1-7,   week2=8-15,  week3=16-23, week4=24-end (SAME month)
export function getFinMonthAnchor(cycleStart = 10) {
  const today = new Date();
  const day = today.getDate();
  const year = today.getFullYear();
  const month = today.getMonth();
  let currentWeek, finYear, finMonth;

  if (cycleStart === 1) {
    if (day >= 1 && day <= 7) { currentWeek = 1; finYear = year; finMonth = month; }
    else if (day >= 8 && day <= 15) { currentWeek = 2; finYear = year; finMonth = month; }
    else if (day >= 16 && day <= 23) { currentWeek = 3; finYear = year; finMonth = month; }
    else { currentWeek = 4; finYear = year; finMonth = month; }
  } else {
    // default 10-cycle (existing behavior)
    if (day >= 10 && day <= 16) { currentWeek = 1; finYear = year; finMonth = month; }
    else if (day >= 17 && day <= 23) { currentWeek = 2; finYear = year; finMonth = month; }
    else if (day >= 24) { currentWeek = 3; finYear = year; finMonth = month; }
    else { currentWeek = 4; finYear = month === 0 ? year - 1 : year; finMonth = month === 0 ? 11 : month - 1; }
  }

  return { finYear, finMonth, currentWeek };
}

function getRangeLabel(week, finYear, finMonth, cycleStart = 10) {
  const finMonthDate = new Date(finYear, finMonth, 1);
  const monthLabel = format(finMonthDate, 'MMMM', { locale: he });
  const lastDay = format(lastDayOfMonth(finMonthDate), 'd');

  if (cycleStart === 1) {
    if (week === 1) return `1-7 ב${monthLabel}`;
    if (week === 2) return `8-15 ב${monthLabel}`;
    if (week === 3) return `16-23 ב${monthLabel}`;
    return `24-${lastDay} ב${monthLabel}`;
  }

  // default 10-cycle
  if (week === 1) return `10-16 ב${monthLabel}`;
  if (week === 2) return `17-23 ב${monthLabel}`;
  if (week === 3) return `24-${lastDay} ב${monthLabel}`;
  const nextMonthLabel = format(new Date(finYear, finMonth + 1, 1), 'MMMM', { locale: he });
  return `1-9 ב${nextMonthLabel}`;
}

const money = (value) => `₪${Math.round(value || 0).toLocaleString()}`;

/**
 * Weekly progress for variable (discretionary) expenses ONLY.
 * plannedVariable: the "יתרת הוצאות" budget from the Monthly Plan.
 * actualVariableSpent: cumulative sum of variable items for the whole month.
 * weeklyTotals: { week1, week2, week3, week4 } — per-week variable spending,
 *   computed directly from the week objects in fixed_expenses (accurate, no snapshots).
 */
export default function WeeklyVariableTracker({
  plannedVariable = 0,
  actualVariableSpent = 0,
  weeklyTotals = {},
  selectedWeek,
  onWeekChange,
  cycleStart = 10,
  displayDate = null,
}) {
  const { finYear, finMonth, currentWeek: currentRealWeek } = getFinMonthAnchor(cycleStart);

  // Week ranges are labelled by the month the page is showing, so a record always
  // describes its own cycle (e.g. November: week 4 = 1-9 בדצמבר).
  const labelYear = displayDate ? displayDate.getFullYear() : finYear;
  const labelMonth = displayDate ? displayDate.getMonth() : finMonth;
  const rangeLabel = getRangeLabel(selectedWeek, labelYear, labelMonth, cycleStart);
  const weeklyBudget = plannedVariable / 4;

  const weekSpent = [1, 2, 3, 4].map((week) => Number(weeklyTotals[`week${week}`]) || 0);
  const weeksSum = weekSpent.reduce((sum, value) => sum + value, 0);

  const spentThisWeek = weekSpent[selectedWeek - 1] || 0;
  const remainingThisWeek = (Number(weeklyBudget) || 0) - spentThisWeek;
  const weekProgress = weeklyBudget > 0 ? Math.min(100, Math.round((spentThisWeek / weeklyBudget) * 100)) : 0;
  const notReached = selectedWeek > currentRealWeek;

  // Variable expenses that carry no week (custom items) are shown separately so the
  // month total never looks like it disagrees with the sum of the weeks.
  const unassigned = Math.max(0, Math.round((Number(actualVariableSpent) || 0) - weeksSum));

  const goPrev = () => onWeekChange && onWeekChange(Math.max(1, selectedWeek - 1));
  const goNext = () => onWeekChange && onWeekChange(Math.min(4, selectedWeek + 1));

  if (!plannedVariable) {
    return (
      <Card className="border-2 border-teal-300 bg-teal-50/40">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg text-teal-700">
            <CalendarDays className="w-5 h-5 text-teal-600" />
            מעקב שבועי - הוצאות משתנות
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-gray-500">
            יש להזין "יתרת הוצאות" בתכנון החודשי כדי לראות כאן את המעקב השבועי.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-2 border-teal-300 bg-teal-50/40">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-teal-700">
          <CalendarDays className="w-5 h-5 text-teal-600" />
          מעקב שבועי - הוצאות משתנות
        </CardTitle>
        <p className="text-xs text-teal-800/70 mt-1">רק הוצאות משתנות. הוצאות קבועות מוצגות בכרטיס נפרד מתחת.</p>
        <div className="flex items-center justify-center gap-3 mt-1">
          <button
            onClick={goPrev}
            disabled={selectedWeek === 1}
            className="p-1 rounded-full text-teal-700 disabled:opacity-30 hover:bg-teal-100"
            aria-label="שבוע קודם"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <span className="text-sm text-gray-600 min-w-[140px] text-center">
            שבוע {selectedWeek} ({rangeLabel})
          </span>
          <button
            onClick={goNext}
            disabled={selectedWeek === 4}
            className="p-1 rounded-full text-teal-700 disabled:opacity-30 hover:bg-teal-100"
            aria-label="שבוע הבא"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {notReached ? (
          <p className="text-sm text-gray-500 text-center">השבוע הזה עוד לא הגיע.</p>
        ) : (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white/80 border border-teal-200 py-2">
                <p className="text-[11px] text-gray-500">תקציב שבועי</p>
                <p className="text-base font-bold text-teal-700">{money(weeklyBudget)}</p>
              </div>
              <div className="rounded-xl bg-white/80 border border-teal-200 py-2">
                <p className="text-[11px] text-gray-500">הוצאו השבוע</p>
                <p className="text-base font-bold text-slate-700">
                  {money(spentThisWeek)}
                  {weeklyBudget > 0 && (
                    <span className="text-xs font-semibold text-gray-500"> ({Math.round((spentThisWeek / weeklyBudget) * 100)}%)</span>
                  )}
                </p>
              </div>
              <div className={`rounded-xl border py-2 ${remainingThisWeek < 0 ? 'bg-red-50 border-red-200' : 'bg-white/80 border-teal-200'}`}>
                <p className="text-[11px] text-gray-500">נותר בשבוע</p>
                <p className={`text-base font-bold ${remainingThisWeek < 0 ? 'text-red-600' : 'text-teal-700'}`}>
                  {money(remainingThisWeek)}
                </p>
              </div>
            </div>
            <Progress
              value={weekProgress}
              className={`h-3 ${remainingThisWeek < 0 ? 'bg-red-200' : 'bg-teal-200'}`}
            />
          </div>
        )}

        {/* Per-week variable spending — the four numbers that make up the month total */}
        <div className="grid grid-cols-4 gap-1.5">
          {[1, 2, 3, 4].map((week) => {
            const isActive = week === selectedWeek;
            return (
              <button
                key={week}
                type="button"
                onClick={() => onWeekChange && onWeekChange(week)}
                className={`rounded-lg py-1.5 text-center border transition-colors ${
                  isActive
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white/70 text-teal-800 border-teal-200 hover:bg-teal-100'
                }`}
              >
                <span className="block text-[11px] opacity-80">שבוע {week}</span>
                <span className="block text-xs font-bold">{money(weekSpent[week - 1])}</span>
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-teal-200 space-y-1">
          <div className="flex justify-between text-sm">
            <span className="text-gray-600">סה"כ הוצאות משתנות החודש:</span>
            <span className="font-bold text-teal-700">
              {money(actualVariableSpent)} מתוך {money(plannedVariable)}
              {plannedVariable > 0 && (
                <span className="text-xs font-semibold text-gray-500"> ({Math.round((actualVariableSpent / plannedVariable) * 100)}%)</span>
              )}
            </span>
          </div>
          {unassigned > 0 && (
            <p className="text-[11px] text-gray-500">
              כולל {money(unassigned)} הוצאות משתנות שלא שויכו לאף שבוע.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}