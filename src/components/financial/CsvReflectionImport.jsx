import React, { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, AlertCircle, ClipboardPaste } from 'lucide-react';
import { ALL_EXPENSE_ITEMS, EXPENSE_CATEGORIES } from './expenseCategories';
import { parseReflectionCsv, monthIndexForDate, monthRangeLabels, summarizeByMonth } from '@/lib/csvReflectionImport';
import CsvReflectionReview from './CsvReflectionReview';

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const sumMonths = (arr) => arr.reduce((s, v) => s + (Number(v) || 0), 0);

const buildPrompt = (names, mappingNote = '') => `אתה מומחה לניתוח פיננסי. קיבלת רשימת שמות בתי עסק/מקורות מתנועות חשבון בנק וכרטיס אשראי בישראל.

## משימתך: סווג כל שם לרשומה אחת מרשימת הסעיפים (השתמש בשם המדויק מהרשימה):
${ALL_EXPENSE_ITEMS.join(', ')}

## התאמות נפוצות:
- יוחננוף/שופרסל/רמי לוי/יש חסד/קרפור/מרקט/אלונית/פירות → מזון ומכולת
- סופר פארם/גוד פארם/מכבי פארם/ניו פארם → סופר פארם
- WOLT/פיצה/מקדונלדס/ארומה/בורגרים/שווארמה/קפה/מסעדה/מזנון/סנדביץ → בילויים ומסעדות
- זארה/ZARA/פוקס/אדידס/דלתא/שילב/ביגוד/אופנה/נעליים/סטרדיווריוס/סלקשיין/TCP/שיין → בגדים ונעליים
- SHEIN/ALIEXPRESS/NEXT/ZARA ONLINE → בגדים ונעליים
- NETFLIX/APPLE.COM → טלויזיה ואינטרנט
- דלק/פז/סונול/חניה/חניון → דלק וחניה
- ביטוח ישיר-חיים → ביטוחי חיים
- שרותי בריאות כללית → קופת חולים
- יהב/דמי כרטיס/תנועת מס/עמלה → עמלות וריביות בנקים
- משיכה מבנקט → מזומן
- מלון/קראון פלזה/חופשה → חופשה / טיול
- ביטוח לאומי → ביטוח לאומי
- קרביץ/משחקיות/צעצוע → חוגים וקייטנות
- קניות לבית/ריהוט/סופר אלונית → מזון ומכולת
- אם שם הוא העברה בנקאית או שם של אדם → הוראות קבע
- אם אינך בטוח → אחר${mappingNote}

החזר JSON תקין בלבד עם סיווג לכל שם ברשימה.`;

export default function CsvReflectionImport({ open, onOpenChange, onApply }) {
  const [step, setStep] = useState('input');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [parsed, setParsed] = useState(null);
  const [labels, setLabels] = useState(['חודש 1', 'חודש 2', 'חודש 3']);
  const [months, setMonths] = useState([{ income: 0, expense: 0 }, { income: 0, expense: 0 }, { income: 0, expense: 0 }]);
  const [expenseGroups, setExpenseGroups] = useState([]);
  const [incomeGroups, setIncomeGroups] = useState([]);
  const [applyBalance, setApplyBalance] = useState(true);
  const [applyCreditCard, setApplyCreditCard] = useState(true);

  const { data: expenseMappings = [] } = useQuery({
    queryKey: ['expenseMappings'],
    queryFn: () => base44.entities.ExpenseMapping.list(),
    staleTime: 60000,
  });

  const normalizeItem = (raw) => {
    const value = String(raw || '').trim();
    if (ALL_EXPENSE_ITEMS.includes(value)) return value;
    const found = ALL_EXPENSE_ITEMS.find(i => value && (i.includes(value) || value.includes(i)));
    return found || 'אחר';
  };

  const getPrompt = (names) => {
    if (!expenseMappings.length) return buildPrompt(names);
    const lines = expenseMappings.map(m => `- "${m.keyword}" → ${m.target_item}`).join('\n');
    return buildPrompt(names, `\n\n## מיפויים מותאמים אישית (עדיפות גבוהה):\n${lines}`);
  };

  const analyze = async () => {
    setError('');
    const result = parseReflectionCsv(text);
    const hasBalances = result.summary.checkingBalance != null || result.summary.creditCardTotal != null;
    if (!result.transactions.length && !hasBalances) {
      setError('לא נמצאו תנועות או יתרות בטקסט. הדבק את הטקסט המלא (פירוט תנועות ו/או יתרות ועו״ש וחיובי אשראי).');
      return;
    }
    setParsed(result);
    setLabels(monthRangeLabels(result.period?.start));
    setMonths(summarizeByMonth(result.transactions, result.period?.start));
    setStep('loading');

    const expenseNames = [...new Set(result.transactions.filter(t => t.type === 'expense' && t.name).map(t => t.name))];
    let classification = {};
    try {
      if (expenseNames.length > 0) {
        const res = await base44.integrations.Core.InvokeLLM({
          prompt: getPrompt(expenseNames) + `\n\nרשימת השמות לסיווג:\n${expenseNames.join('\n')}`,
          response_json_schema: {
            type: 'object',
            properties: {
              classifications: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { name: { type: 'string' }, item: { type: 'string' } },
                  required: ['name', 'item'],
                },
              },
            },
            required: ['classifications'],
          },
        });
        (res?.classifications || []).forEach(c => {
          if (c?.name) classification[c.name] = normalizeItem(c.item);
        });
      }
    } catch (e) {
      setError('שגיאה בסיווג ההוצאות. נסה שוב.');
      setStep('input');
      return;
    }

    const start = result.period?.start;
    const groupsMap = {};
    const incomeMap = {};
    result.transactions.forEach(t => {
      const mi = monthIndexForDate(t, start);
      if (t.type === 'income') {
        if (!incomeMap[t.name]) incomeMap[t.name] = { name: t.name, months: [0, 0, 0], txCount: 0, confirmed: true };
        incomeMap[t.name].months[mi - 1] += t.amount;
        incomeMap[t.name].txCount += 1;
      } else {
        const item = classification[t.name] || 'אחר';
        if (!groupsMap[item]) groupsMap[item] = { item, months: [0, 0, 0], tx: [], confirmed: true };
        groupsMap[item].months[mi - 1] += t.amount;
        groupsMap[item].tx.push(t);
      }
    });

    setExpenseGroups(Object.values(groupsMap).sort((a, b) => sumMonths(b.months) - sumMonths(a.months)));
    setIncomeGroups(Object.values(incomeMap).sort((a, b) => sumMonths(b.months) - sumMonths(a.months)));
    setStep('review');
  };

  const changeExpenseItem = (index, newItem) => {
    setExpenseGroups(prev => {
      const groups = prev.map(g => ({ ...g, months: [...g.months], tx: [...g.tx] }));
      groups[index].item = newItem;
      const merged = [];
      groups.forEach(g => {
        const existing = merged.find(m => m.item === g.item);
        if (existing) {
          existing.months = existing.months.map((v, i) => v + g.months[i]);
          existing.tx = [...existing.tx, ...g.tx];
          existing.confirmed = existing.confirmed || g.confirmed;
        } else {
          merged.push(g);
        }
      });
      return merged.sort((a, b) => sumMonths(b.months) - sumMonths(a.months));
    });
  };

  const toggleExpense = (index) => {
    setExpenseGroups(prev => prev.map((g, i) => (i === index ? { ...g, confirmed: !g.confirmed } : g)));
  };

  const toggleIncome = (index) => {
    setIncomeGroups(prev => prev.map((g, i) => (i === index ? { ...g, confirmed: !g.confirmed } : g)));
  };

  const categoryKeyForItem = (item) => {
    for (const cat of EXPENSE_CATEGORIES) {
      if (cat.items.includes(item)) return cat.key;
    }
    return 'misc';
  };

  const handleApply = () => {
    const payload = {};
    const hasTransactions = (parsed?.transactions?.length || 0) > 0;

    if (hasTransactions) {
      const expenses = {};
      expenseGroups.filter(g => g.confirmed).forEach(g => {
        const catKey = categoryKeyForItem(g.item);
        if (!expenses[catKey]) expenses[catKey] = {};
        const prev = expenses[catKey][g.item] || { month1: 0, month2: 0, month3: 0 };
        expenses[catKey][g.item] = {
          month1: round2(prev.month1 + g.months[0]),
          month2: round2(prev.month2 + g.months[1]),
          month3: round2(prev.month3 + g.months[2]),
        };
      });

      const incomeRows = incomeGroups.filter(g => g.confirmed).map((g, i) => ({
        id: `inc_csv_${Date.now()}_${i}`,
        name: g.name,
        category: 'personal',
        month1: round2(g.months[0]),
        month2: round2(g.months[1]),
        month3: round2(g.months[2]),
        month4: 0,
        month5: 0,
        month6: 0,
      }));

      payload.incomeRows = incomeRows;
      payload.expenses = expenses;
    }

    const cb = parsed?.summary?.checkingBalance;
    if (applyBalance && cb != null) payload.checkingBalance = cb;
    const cc = parsed?.summary?.creditCardTotal;
    if (applyCreditCard && cc != null) payload.creditCardTotal = cc;

    onApply(payload);
    handleClose();
  };

  const handleClose = () => {
    setStep('input');
    setError('');
    setParsed(null);
    setExpenseGroups([]);
    setIncomeGroups([]);
    setApplyBalance(true);
    setApplyCreditCard(true);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent dir="rtl" className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardPaste className="w-5 h-5 text-[#105330]" />
            ייבוא דוח שיקוף מטקסט
          </DialogTitle>
        </DialogHeader>

        {step === 'input' && (
          <div className="space-y-4 py-2">
            <Textarea
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder="הדבק כאן את הטקסט המלא של הדוח (סיכום כללי + פירוט התנועות)"
              className="min-h-[220px] text-xs font-mono"
              dir="ltr"
            />
            {error && (
              <div className="flex items-center gap-2 text-red-600 bg-red-50 p-3 rounded-lg">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span className="text-sm">{error}</span>
              </div>
            )}
            <div className="p-3 bg-blue-50 rounded-lg text-sm text-blue-800">
              <p className="font-semibold mb-1">💡 איך זה עובד?</p>
              <p>
                הטקסט מפורק לשורות תנועה לפי מחזור חיוב (מ-10 לחודש עד ה-9 לחודש הבא):
                חודש 1, חודש 2, חודש 3. ההוצאות מסווגות לסעיפים, וההכנסות לפי מקור.
                אם הטקסט כולל גם יתרת עו״ש וחיובי אשראי — הם ימולאו בשדות הרלוונטיים.
                ניתן להדביק הכל ביחד או כל חלק בנפרד. הייבוא יחליף את נתוני ההוצאות וההכנסות בשיקוף.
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
            <p className="text-slate-700 font-medium text-lg">מנתח את הדוח ומסווג את ההוצאות...</p>
            <p className="text-slate-400 text-sm">התהליך עשוי לקחת עד 30 שניות</p>
          </div>
        )}

        {step === 'review' && parsed && (
          <CsvReflectionReview
            periodLabels={labels}
            summary={parsed.summary}
            months={months}
            hasTransactions={parsed.transactions.length > 0}
            expenseGroups={expenseGroups}
            incomeGroups={incomeGroups}
            applyBalance={applyBalance}
            applyCreditCard={applyCreditCard}
            onToggleBalance={() => setApplyBalance(v => !v)}
            onToggleCreditCard={() => setApplyCreditCard(v => !v)}
            onExpenseItemChange={changeExpenseItem}
            onExpenseToggle={toggleExpense}
            onIncomeToggle={toggleIncome}
            onBack={() => setStep('input')}
            onApply={handleApply}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}