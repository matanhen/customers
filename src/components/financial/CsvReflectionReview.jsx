import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import ResponsiveSelect from '@/components/ui/responsive-select';
import { Check, ChevronDown, ChevronUp, CheckCircle2, AlertCircle } from 'lucide-react';
import { ALL_EXPENSE_ITEMS } from './expenseCategories';

const money = (v) => `₪${Math.round(Number(v) || 0).toLocaleString()}`;
const moneyExact = (v) => `₪${(Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const sum = (arr) => arr.reduce((s, v) => s + (Number(v) || 0), 0);

export default function CsvReflectionReview({
  periodLabels, summary, months, hasTransactions, expenseGroups, incomeGroups,
  applyBalance, applyCreditCard, onToggleBalance, onToggleCreditCard,
  onExpenseItemChange, onExpenseToggle, onIncomeToggle, onBack, onApply,
}) {
  const [expanded, setExpanded] = useState({});

  const balance = summary?.checkingBalance;
  const creditCardTotal = summary?.creditCardTotal;
  const hasBalances = balance != null || creditCardTotal != null;

  const totalIncome = sum(months.map(m => m.income));
  const totalExpense = sum(months.map(m => m.expense));
  const avgIncome = totalIncome / 3;
  const avgExpense = totalExpense / 3;

  const reportAvgIncome = summary.avgIncome ?? summary.totalIncome / 3;
  const reportAvgExpense = summary.avgExpense != null ? Math.abs(summary.avgExpense) : Math.abs(summary.totalExpense) / 3;

  const incomeMatches = reportAvgIncome == null || Math.abs(reportAvgIncome - avgIncome) < 0.01;
  const expenseMatches = reportAvgExpense == null || Math.abs(reportAvgExpense - avgExpense) < 0.01;

  const confirmedExpenses = expenseGroups.filter(g => g.confirmed);
  const confirmedIncome = incomeGroups.filter(g => g.confirmed);
  const confirmedExpenseAvg = confirmedExpenses.reduce((s, g) => s + sum(g.months) / 3, 0);

  const canApply = (hasTransactions && (confirmedExpenses.length > 0 || confirmedIncome.length > 0))
    || (applyBalance && balance != null)
    || (applyCreditCard && creditCardTotal != null);

  return (
    <div className="space-y-4 py-2">
      {/* Balances parsed from the text */}
      {hasBalances && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
          <p className="font-semibold text-slate-800 text-sm">יתרות מהטקסט</p>
          {balance != null && (
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={applyBalance}
                onChange={onToggleBalance}
                className="w-4 h-4 accent-[#105330] shrink-0"
              />
              <span className="flex-1 text-slate-600">יתרת עובר ושב נוכחית</span>
              <span className="font-bold text-slate-800" dir="ltr">{moneyExact(balance)}</span>
            </label>
          )}
          {creditCardTotal != null && (
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={applyCreditCard}
                onChange={onToggleCreditCard}
                className="w-4 h-4 accent-[#105330] shrink-0"
              />
              <span className="flex-1 text-slate-600">סך הכל חיוב אשראי נוכחי</span>
              <span className="font-bold text-orange-700" dir="ltr">{moneyExact(creditCardTotal)}</span>
            </label>
          )}
        </div>
      )}

      {hasTransactions && (
        <>
          {/* Verification against the uploaded summary */}
          <div className={`p-3 rounded-xl border ${incomeMatches && expenseMatches ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`}>
            <p className="text-xs font-semibold text-slate-600 mb-2">
              תקופת הדוח: {periodLabels.join(' · ')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
              <div className="flex items-center justify-between gap-2 bg-white/70 rounded-lg px-3 py-2">
                <span className="text-slate-600">ממוצע הכנסות חודשי</span>
                <span className="font-bold text-emerald-700 flex items-center gap-1">
                  {money(avgIncome)}
                  {incomeMatches ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-amber-600" />}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 bg-white/70 rounded-lg px-3 py-2">
                <span className="text-slate-600">ממוצע הוצאות חודשי</span>
                <span className="font-bold text-rose-700 flex items-center gap-1">
                  {money(avgExpense)}
                  {expenseMatches ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-amber-600" />}
                </span>
              </div>
            </div>
            {reportAvgIncome != null && (
              <p className="text-xs text-slate-500 mt-2">
                מהדוח שהועלה: הכנסות {money(reportAvgIncome)} · הוצאות {money(reportAvgExpense)}
              </p>
            )}
          </div>

          {/* Income rows */}
          <div>
            <p className="font-semibold text-slate-800 text-sm mb-2">הכנסות ({confirmedIncome.length} מקורות)</p>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {incomeGroups.map((g, i) => (
                <div key={g.name} className={`flex items-center gap-2 text-xs rounded-lg border px-2 py-1.5 ${g.confirmed ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-100 opacity-50'}`}>
                  <input
                    type="checkbox"
                    checked={g.confirmed}
                    onChange={() => onIncomeToggle(i)}
                    className="w-4 h-4 accent-[#105330] shrink-0"
                  />
                  <span className="flex-1 truncate text-slate-700">{g.name}</span>
                  {g.months.map((v, mi) => (
                    <span key={mi} className="w-20 text-left text-slate-500 shrink-0" dir="ltr">{v ? money(v) : '—'}</span>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Expense groups */}
          <div>
            <p className="font-semibold text-slate-800 text-sm mb-2">
              הוצאות לפי סעיפים ({confirmedExpenses.length} סעיפים — ממוצע {money(confirmedExpenseAvg)})
            </p>
            <div className="space-y-2 max-h-[320px] overflow-y-auto">
              {expenseGroups.map((g, index) => (
                <div key={g.item} className={`rounded-xl border ${g.confirmed ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-100 opacity-50'}`}>
                  <div className="flex items-center gap-2 p-2.5 flex-wrap">
                    <input
                      type="checkbox"
                      checked={g.confirmed}
                      onChange={() => onExpenseToggle(index)}
                      className="w-4 h-4 accent-[#105330] shrink-0"
                    />
                    <button
                      onClick={() => setExpanded(prev => ({ ...prev, [g.item]: !prev[g.item] }))}
                      className="text-slate-400 hover:text-slate-600 shrink-0"
                      aria-label="פירוט תנועות"
                    >
                      {expanded[g.item] ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                    <div className="flex-1 min-w-[140px]">
                      <ResponsiveSelect
                        value={g.item}
                        onValueChange={(v) => onExpenseItemChange(index, v)}
                        title="סעיף הוצאה"
                        triggerClassName="h-8 w-full text-xs"
                        options={[
                          ...(ALL_EXPENSE_ITEMS.includes(g.item) ? [] : [{ value: g.item, label: g.item }]),
                          ...ALL_EXPENSE_ITEMS.map(item => ({ value: item, label: item })),
                        ]}
                      />
                    </div>
                    {g.months.map((v, mi) => (
                      <span key={mi} className="w-20 text-left text-xs font-semibold text-slate-700 shrink-0" dir="ltr">
                        {v ? money(v) : '—'}
                      </span>
                    ))}
                    <span className="w-24 text-left text-sm font-bold text-[#105330] shrink-0" dir="ltr">
                      {money(sum(g.months))}
                    </span>
                  </div>
                  {expanded[g.item] && (
                    <div className="px-3 pb-2.5 pt-0 border-t border-slate-100 space-y-1 mt-1">
                      {g.tx.map((t, ti) => (
                        <div key={ti} className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="w-14 shrink-0" dir="ltr">{String(t.day).padStart(2, '0')}/{String(t.month).padStart(2, '0')}</span>
                          <span className="truncate flex-1 text-slate-700">{t.name}</span>
                          <span className="shrink-0 font-medium text-slate-600" dir="ltr">{money(t.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="flex gap-2 pt-2">
        <Button variant="outline" onClick={onBack}>חזור לטקסט</Button>
        <Button onClick={onApply} disabled={!canApply} className="flex-1 bg-[#105330] hover:bg-[#0d4027]">
          <Check className="w-4 h-4 ml-1" />
          אשר ויישם בשיקוף הפיננסי
        </Button>
      </div>
    </div>
  );
}