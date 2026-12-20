import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import ResponsiveSelect from '@/components/ui/responsive-select';
import { Check, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { ALL_EXPENSE_ITEMS } from './expenseCategories';

const money = (v) => `₪${Math.round(Number(v) || 0).toLocaleString()}`;

export default function CsvTrackingReview({
  months, incomeConfirmed, itemConfirmed,
  onToggleIncome, onToggleItem, onChangeItem, onBack, onApply, applying,
}) {
  const [expanded, setExpanded] = useState({});

  const txCount = months.reduce((s, m) => s + m.items.reduce((a, g) => a + g.tx.length, 0), 0);
  const hasSelected = months.some(m =>
    (m.income != null && incomeConfirmed[m.monthKey] !== false) ||
    m.items.some(g => itemConfirmed[`${m.monthKey}|${g.item}`] !== false)
  );

  return (
    <div className="space-y-3 py-2">
      <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">
        נמצאו {txCount} תנועות ב-{months.length} חודשי מעקב. כל תנועה משויכת לשבוע לפי התאריך שלה.
        הייבוא יעדכן את הסעיפים והשבועות שנמצאו בטקסט; שאר הנתונים בחודש יישמרו.
      </div>

      <div className="space-y-3 max-h-[55vh] overflow-y-auto pl-0.5">
        {months.map(m => (
          <div key={m.monthKey} className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-t-xl border-b border-slate-100">
              <span className="font-bold text-slate-800 text-sm">{m.label}</span>
              <span className="text-[11px] text-slate-500">מעגל: {m.rangeText}</span>
            </div>
            <div className="p-2 space-y-2">
              {m.income != null && (
                <label className="flex items-center gap-2 text-sm bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={incomeConfirmed[m.monthKey] !== false}
                    onChange={() => onToggleIncome(m.monthKey)}
                    className="w-4 h-4 accent-[#105330] shrink-0"
                  />
                  <span className="flex-1 text-emerald-800">הכנסה בפועל</span>
                  <span className="font-bold text-emerald-700" dir="ltr">{money(m.income)}</span>
                </label>
              )}

              {m.items.map(g => {
                const key = `${m.monthKey}|${g.item}`;
                const confirmed = itemConfirmed[key] !== false;
                const isOpen = !!expanded[key];
                const total = g.weeks.reduce((s, v) => s + (Number(v) || 0), 0);
                return (
                  <div key={g.item} className={`rounded-xl border ${confirmed ? 'border-slate-200 bg-white' : 'border-slate-100 bg-slate-50 opacity-50'}`}>
                    <div className="flex items-center gap-2 p-2 flex-wrap">
                      <input
                        type="checkbox"
                        checked={confirmed}
                        onChange={() => onToggleItem(key)}
                        className="w-4 h-4 accent-[#105330] shrink-0"
                      />
                      <button
                        onClick={() => setExpanded(prev => ({ ...prev, [key]: !prev[key] }))}
                        className="text-slate-400 hover:text-slate-600 shrink-0"
                        aria-label="פירוט תנועות"
                      >
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      <div className="flex-1 min-w-[150px]">
                        <ResponsiveSelect
                          value={g.item}
                          onValueChange={(v) => onChangeItem(m.monthKey, g.item, v)}
                          title="סעיף הוצאה"
                          triggerClassName="h-8 w-full text-xs"
                          options={[
                            ...(ALL_EXPENSE_ITEMS.includes(g.item) ? [] : [{ value: g.item, label: g.item }]),
                            ...ALL_EXPENSE_ITEMS.map(item => ({ value: item, label: item })),
                          ]}
                        />
                      </div>
                      <span className="font-bold text-sm text-[#105330] shrink-0" dir="ltr">{money(total)}</span>
                    </div>
                    <div className="px-3 pb-2 flex flex-wrap gap-1.5">
                      {g.weeks.map((v, wi) => (v > 0 ? (
                        <span key={wi} className="text-[11px] bg-slate-100 text-slate-600 rounded-md px-1.5 py-0.5">
                          שבוע {wi + 1}: <span dir="ltr">{money(v)}</span>
                        </span>
                      ) : null))}
                    </div>
                    {isOpen && (
                      <div className="px-3 pb-2.5 border-t border-slate-100 pt-2 space-y-1">
                        {g.tx.map((t, ti) => (
                          <div key={ti} className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="w-24 shrink-0" dir="ltr">
                              {String(t.day).padStart(2, '0')}/{String(t.month).padStart(2, '0')} · שבוע {t.week}
                            </span>
                            <span className="truncate flex-1 text-slate-700">{t.name}</span>
                            <span className="shrink-0 font-medium text-slate-600" dir="ltr">{money(t.amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-2 pt-2">
        <Button variant="outline" onClick={onBack} disabled={applying}>חזור לטקסט</Button>
        <Button onClick={onApply} disabled={!hasSelected || applying} className="flex-1 bg-[#105330] hover:bg-[#0d4027]">
          {applying ? <Loader2 className="w-4 h-4 ml-1 animate-spin" /> : <Check className="w-4 h-4 ml-1" />}
          {applying ? 'מייבא...' : 'אשר וייבא למעקב'}
        </Button>
      </div>
    </div>
  );
}