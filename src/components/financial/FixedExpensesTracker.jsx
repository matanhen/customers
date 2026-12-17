import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Repeat } from 'lucide-react';

const money = (value) => `₪${Math.round(value || 0).toLocaleString()}`;

/**
 * Fixed (committed) expenses for the month — completely separate from the
 * variable weekly tracker: what was planned vs what was actually recorded.
 */
export default function FixedExpensesTracker({ plannedFixed = 0, actualFixedSpent = 0 }) {
  const hasPlan = Number(plannedFixed) > 0;
  const remaining = (Number(plannedFixed) || 0) - (Number(actualFixedSpent) || 0);
  const progress = hasPlan
    ? Math.min(100, Math.round(((Number(actualFixedSpent) || 0) / Number(plannedFixed)) * 100))
    : 0;

  return (
    <Card className="border-2 border-slate-300 bg-slate-50/60">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-slate-700">
          <Repeat className="w-5 h-5 text-slate-600" />
          הוצאות קבועות החודש
        </CardTitle>
        <p className="text-xs text-slate-500 mt-1">רק פריטים שסומנו כהוצאה קבועה — בנפרד מההוצאות המשתנות.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {hasPlan ? (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white/80 border border-slate-200 py-2">
                <p className="text-[11px] text-gray-500">לפי התכנון</p>
                <p className="text-base font-bold text-slate-700">{money(plannedFixed)}</p>
              </div>
              <div className="rounded-xl bg-white/80 border border-slate-200 py-2">
                <p className="text-[11px] text-gray-500">נרשם בפועל</p>
                <p className="text-base font-bold text-slate-800">
                  {money(actualFixedSpent)}
                  <span className="text-xs font-semibold text-gray-500"> ({progress}%)</span>
                </p>
              </div>
              <div className={`rounded-xl border py-2 ${remaining < 0 ? 'bg-red-50 border-red-200' : 'bg-white/80 border-slate-200'}`}>
                <p className="text-[11px] text-gray-500">נותר</p>
                <p className={`text-base font-bold ${remaining < 0 ? 'text-red-600' : 'text-slate-700'}`}>
                  {money(remaining)}
                </p>
              </div>
            </div>
            <Progress
              value={progress}
              className={`h-3 ${remaining < 0 ? 'bg-red-200' : 'bg-slate-200'}`}
            />
          </>
        ) : (
          <>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">נרשם החודש:</span>
              <span className="font-bold text-slate-700">{money(actualFixedSpent)}</span>
            </div>
            <p className="text-[11px] text-slate-500">
              לא הוגדרה יתרת הוצאות קבועות בתכנון החודשי, לכן אין למה להשוות.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}