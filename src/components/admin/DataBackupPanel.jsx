import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { format } from 'date-fns';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShieldCheck, RotateCcw, Search, Loader2, History, AlertTriangle } from 'lucide-react';

const ENTITY_LABELS = {
  MonthlyBalance: 'מאזן',
  ExpenseTracking: 'מעקב חודשי ושבועי',
  MonthlyPlan: 'תכנון חודשי',
  FinancialReflection: 'שיקוף פיננסי',
  FinancialPlan: 'תכנית פיננסית',
  FinancialPlanItem: 'תכנית פיננסית - סעיף',
  Investment: 'השקעות',
  Debt: 'התחייבויות',
  PensionData: 'פנסיוני',
  FinancialGoal: 'יעדים פיננסיים',
  GoalSettings: 'הגדרות יעדים',
  PortfolioSettings: 'הגדרות תיק',
  ExpenseFixedOverride: 'סיווג הוצאות',
  CustomExpenseCategory: 'סעיף הוצאה מותאם',
  WorkbookAnswers: 'חוברת עבודה',
};

const SOURCE_LABELS = {
  app: 'האפליקציה',
  advisor: 'יועץ',
  whatsapp: 'וואטסאפ',
  restore: 'שחזור',
  system: 'מערכת',
};

const REASON_LABELS = {
  update: 'עדכון',
  create: 'יצירה',
  consolidate: 'איחוד כפילויות',
  restore: 'שחזור',
  pre_restore: 'לפני שחזור',
  whatsapp: 'עדכון מוואטסאפ',
  import: 'ייבוא',
};

export default function DataBackupPanel() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [confirmId, setConfirmId] = useState(null);
  const [restoringId, setRestoringId] = useState(null);
  const [message, setMessage] = useState('');
  const queryClient = useQueryClient();

  const { data: backups = [], isLoading } = useQuery({
    queryKey: ['dataBackups', query],
    queryFn: async () => {
      const res = await base44.functions.invoke('dataBackups', {
        action: 'list',
        clientEmail: query || undefined,
        limit: 100,
      });
      if (res?.data?.error) throw new Error(res.data.error);
      return res?.data?.backups || [];
    },
  });

  const handleRestore = async (backup) => {
    if (confirmId !== backup.id) {
      setConfirmId(backup.id);
      setMessage('');
      return;
    }
    setRestoringId(backup.id);
    setMessage('');
    try {
      const res = await base44.functions.invoke('dataBackups', { action: 'restore', backupId: backup.id });
      if (res?.data?.error) throw new Error(res.data.error);
      setMessage('הנתונים שוחזרו בהצלחה');
      queryClient.invalidateQueries();
    } catch (e) {
      setMessage(e?.message || 'השחזור נכשל');
    }
    setRestoringId(null);
    setConfirmId(null);
  };

  return (
    <Card className="mb-6 border-0 shadow-xl shadow-slate-200/50 bg-white/90 backdrop-blur-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-slate-800">
          <div className="p-2 rounded-xl bg-emerald-500/10">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
          </div>
          גיבוי ושחזור נתונים
          <span className="text-xs font-normal text-slate-500 mr-2">
            נשמר אוטומטית לפני כל שינוי בנתוני הלקוח
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') setQuery(search.trim()); }}
              placeholder="חיפוש לפי אימייל לקוח..."
              className="pr-9"
              dir="ltr"
            />
          </div>
          <Button onClick={() => setQuery(search.trim())} className="bg-[#105330] hover:bg-[#0d4027] gap-2">
            <Search className="w-4 h-4" />חפש
          </Button>
          {query && (
            <Button variant="outline" onClick={() => { setSearch(''); setQuery(''); }}>
              הצג הכל
            </Button>
          )}
        </div>

        {message && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm font-medium">
            {message}
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-[#105330]" />
          </div>
        ) : backups.length === 0 ? (
          <div className="text-center py-10 text-slate-500">
            <History className="w-10 h-10 mx-auto mb-3 text-slate-300" />
            <p className="font-medium">אין גיבויים עדיין</p>
            <p className="text-sm mt-1">כל עדכון של נתוני לקוח ייצור כאן גיבוי אוטומטי</p>
          </div>
        ) : (
          <div className="space-y-2 max-h-[420px] overflow-y-auto pl-1">
            {backups.map(backup => (
              <div
                key={backup.id}
                className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/60"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-slate-800 text-sm">
                      {ENTITY_LABELS[backup.entity_name] || backup.entity_name}
                    </span>
                    {backup.record_key && (
                      <span className="text-xs bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md font-mono">
                        {backup.record_key}
                      </span>
                    )}
                    <span className="text-xs text-slate-500">
                      {REASON_LABELS[backup.reason] || backup.reason}
                      {backup.source ? ` · ${SOURCE_LABELS[backup.source] || backup.source}` : ''}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate" dir="ltr">
                    {backup.client_email || backup.user_id}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {backup.created_date ? format(new Date(backup.created_date), 'dd/MM/yyyy HH:mm') : ''}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={confirmId === backup.id ? 'destructive' : 'outline'}
                  disabled={restoringId === backup.id}
                  onClick={() => handleRestore(backup)}
                  className="gap-1.5 shrink-0"
                >
                  {restoringId === backup.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : confirmId === backup.id ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : (
                    <RotateCcw className="w-4 h-4" />
                  )}
                  {confirmId === backup.id ? 'אשר שחזור' : 'שחזר'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}