import React, { useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, AlertCircle, ClipboardPaste } from 'lucide-react';
import { parseReflectionCsv } from '@/lib/csvReflectionImport';
import { classifyExpenseNames } from '@/lib/expenseClassification';
import { groupTransactionsForTracking } from '@/lib/trackingImport';
import CsvTrackingReview from './CsvTrackingReview';

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

export default function CsvTrackingImport({ open, onOpenChange, cycleStart = 10, onApply }) {
  const [step, setStep] = useState('input');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [transactions, setTransactions] = useState([]);
  const [classification, setClassification] = useState({});
  const [incomeConfirmed, setIncomeConfirmed] = useState({});
  const [itemConfirmed, setItemConfirmed] = useState({});
  const [applying, setApplying] = useState(false);

  const { data: expenseMappings = [] } = useQuery({
    queryKey: ['expenseMappings'],
    queryFn: () => base44.entities.ExpenseMapping.list(),
    staleTime: 60000,
  });

  const months = useMemo(
    () => groupTransactionsForTracking(transactions, classification, cycleStart),
    [transactions, classification, cycleStart]
  );

  const analyze = async () => {
    setError('');
    const result = parseReflectionCsv(text);
    if (!result.transactions.length) {
      setError('לא נמצאו תנועות בטקסט. הדבק את הטקסט המלא של הדוח (פירוט התנועות).');
      return;
    }
    setStep('loading');

    const expenseNames = [...new Set(result.transactions.filter(t => t.type === 'expense' && t.name).map(t => t.name))];
    let cls = {};
    try {
      cls = await classifyExpenseNames(expenseNames, expenseMappings);
    } catch (e) {
      setError('שגיאה בסיווג ההוצאות. נסה שוב.');
      setStep('input');
      return;
    }

    setTransactions(result.transactions);
    setClassification(cls);
    setIncomeConfirmed({});
    setItemConfirmed({});
    setStep('review');
  };

  const toggleIncome = (monthKey) => {
    setIncomeConfirmed(prev => ({ ...prev, [monthKey]: prev[monthKey] === false }));
  };

  const toggleItem = (key) => {
    setItemConfirmed(prev => ({ ...prev, [key]: prev[key] === false }));
  };

  // Changing the item of a group re-classifies every merchant name in it, so the
  // same merchant stays in the same item across all months.
  const changeItem = (monthKey, oldItem, newItem) => {
    const month = months.find(m => m.monthKey === monthKey);
    const group = month?.items.find(g => g.item === oldItem);
    if (!group) return;
    setClassification(prev => {
      const next = { ...prev };
      group.tx.forEach(t => { if (t.name) next[t.name] = newItem; });
      return next;
    });
  };

  const handleApply = async () => {
    const payload = months
      .map(m => ({
        monthKey: m.monthKey,
        items: m.items
          .filter(g => itemConfirmed[`${m.monthKey}|${g.item}`] !== false)
          .map(g => ({ item: g.item, weeks: g.weeks.map(round2) })),
        income: m.income != null && incomeConfirmed[m.monthKey] !== false ? round2(m.income) : null,
      }))
      .filter(m => m.items.length > 0 || m.income != null);

    if (!payload.length) {
      setError('לא נבחרו נתונים לייבוא.');
      return;
    }

    setApplying(true);
    try {
      await onApply(payload);
      handleClose();
    } catch (e) {
      setError('שגיאה בשמירת הנתונים. נסה שוב.');
    } finally {
      setApplying(false);
    }
  };

  const handleClose = () => {
    setStep('input');
    setError('');
    setTransactions([]);
    setClassification({});
    setIncomeConfirmed({});
    setItemConfirmed({});
    setApplying(false);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent dir="rtl" className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardPaste className="w-5 h-5 text-[#105330]" />
            ייבוא מטקסט למעקב החודשי
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="flex items-center gap-2 text-red-600 bg-red-50 p-3 rounded-lg">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span className="text-sm">{error}</span>
          </div>
        )}

        {step === 'input' && (
          <div className="space-y-4 py-2">
            <Textarea
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder="הדבק כאן את הטקסט של הדוח (פירוט התנועות) — אותו פורמט כמו בשיקוף הפיננסי"
              className="min-h-[220px] text-xs font-mono"
              dir="ltr"
            />
            <div className="p-3 bg-blue-50 rounded-lg text-sm text-blue-800">
              <p className="font-semibold mb-1">💡 איך זה עובד?</p>
              <p>
                הטקסט מפורק לשורות תנועה לפי התאריך של כל תנועה: היא משויכת לחודש המעקב הנכון
                ולשבוע הנכון בו (לפי מעגל החודשי שלך — ה-10 או ה-1 בחודש), ולפי הסעיף שלה.
                הכנסות יעדכנו את ההכנסה בפועל של אותו חודש.
                הייבוא יעדכן את הסעיפים והשבועות שנמצאו בטקסט; שאר הנתונים בחודש יישמרו.
              </p>
            </div>
            <Button onClick={analyze} disabled={!text.trim()} className="w-full bg-[#105330] hover:bg-[#0d4027]">
              נתח ובחר סעיפים
            </Button>
          </div>
        )}

        {step === 'loading' && (
          <div className="py-16 text-center space-y-4">
            <Loader2 className="w-12 h-12 animate-spin text-[#105330] mx-auto" />
            <p className="text-slate-700 font-medium text-lg">מנתח את התנועות ומסווג את ההוצאות...</p>
            <p className="text-slate-400 text-sm">התהליך עשוי לקחת עד 30 שניות</p>
          </div>
        )}

        {step === 'review' && months.length > 0 && (
          <CsvTrackingReview
            months={months}
            incomeConfirmed={incomeConfirmed}
            itemConfirmed={itemConfirmed}
            onToggleIncome={toggleIncome}
            onToggleItem={toggleItem}
            onChangeItem={changeItem}
            onBack={() => setStep('input')}
            onApply={handleApply}
            applying={applying}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}