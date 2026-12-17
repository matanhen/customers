import React, { useState, useEffect, useCallback } from 'react';
import { base44 } from '@/api/base44Client';
import { pickBestRecord } from '@/lib/pickBestRecord';
import { loadRecords } from '@/lib/dataGateway';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Target } from 'lucide-react';
import PullToRefresh from '../components/PullToRefresh';
import TradingViewRatesWidget from '@/components/TradingViewRatesWidget';
import MacroRatesWidget from '@/components/MacroRatesWidget';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import AIChatAssistant from '../components/chat/AIChatAssistant';
import { EXPENSE_CATEGORIES, getItemMonthTotal } from '../components/financial/expenseCategories';
import { pensionTotalForMonth } from '@/lib/pension';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  PieChart, Pie, Cell, LineChart, Line
} from 'recharts';

const DONUT_COLORS = [
  'hsl(168,55%,32%)',
  'hsl(42,80%,55%)',
  'hsl(210,60%,50%)',
  'hsl(340,65%,55%)',
  'hsl(280,55%,55%)',
  'hsl(120,40%,45%)',
  'hsl(30,70%,50%)',
  'hsl(190,60%,45%)',
  'hsl(0,60%,50%)',
  'hsl(60,70%,45%)',
];

const ASSET_COLORS = ['#105330', '#1a7a4a', '#c8a863', '#3b82f6', '#8b5cf6', '#14b8a6'];

function prevMonthKey() {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 7);
}

function formatMonthLabel(monthKey) {
  const [year, month] = monthKey.split('-');
  const months = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
  return `${months[parseInt(month) - 1]} ${year}`;
}

const ASSET_CATEGORY_LABELS = {
  cash: 'מזומנים',
  real_estate: 'נדל״ן',
  vehicles: 'רכבים',
  stocks: 'שוק ההון',
  alternative: 'השקעות אלטרנטיביות',
};

export default function Home() {
  const [user, setUser] = useState(null);
  const [showAIChat, setShowAIChat] = useState(false);
  const [viewingClientId, setViewingClientId] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState(prevMonthKey());
  const queryClient = useQueryClient();

  useEffect(() => {
    loadUser();
    const clientData = sessionStorage.getItem('viewingClient');
    if (clientData) {
      const client = JSON.parse(clientData);
      setViewingClientId(client.id);
    }
  }, []);

  const loadUser = async () => {
    try {
      const currentUser = await base44.auth.me();
      setUser(currentUser);
    } catch (e) {}
  };

  const effectiveUserId = viewingClientId || user?.id;

  const { data: monthlyPlans } = useQuery({
    queryKey: ['monthlyPlans', effectiveUserId],
    queryFn: () => loadRecords({ entity: 'MonthlyPlan', scope: { clientUserId: effectiveUserId } }),
    enabled: !!effectiveUserId,
  });

  const { data: expenseTrackings } = useQuery({
    queryKey: ['expenseTrackings', effectiveUserId],
    queryFn: () => loadRecords({ entity: 'ExpenseTracking', scope: { clientUserId: effectiveUserId } }),
    enabled: !!effectiveUserId,
  });

  const { data: debts } = useQuery({
    queryKey: ['debts', effectiveUserId],
    queryFn: () => loadRecords({ entity: 'Debt', scope: { clientUserId: effectiveUserId } }),
    enabled: !!effectiveUserId,
  });

  const { data: pensionData } = useQuery({
    queryKey: ['pensionData', effectiveUserId],
    queryFn: () => loadRecords({ entity: 'PensionData', scope: { clientUserId: effectiveUserId } }),
    enabled: !!effectiveUserId,
  });

  const { data: monthlyBalances } = useQuery({
    queryKey: ['monthlyBalances', effectiveUserId],
    queryFn: () => loadRecords({ entity: 'MonthlyBalance', scope: { clientUserId: effectiveUserId } }),
    enabled: !!effectiveUserId,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  // Live updates: when balance records change (e.g. edits made in the Balance
  // page), refresh the home snapshot immediately so the Assets vs Liabilities
  // card always reflects the current month's data.
  useEffect(() => {
    const unsubscribe = base44.entities.MonthlyBalance.subscribe(() => {
      queryClient.invalidateQueries({ queryKey: ['monthlyBalances'] });
    });
    return unsubscribe;
  }, [queryClient]);

  const { data: balancePlan } = useQuery({
    queryKey: ['balance_plan', effectiveUserId],
    queryFn: async () => {
      const results = await loadRecords({ entity: 'FinancialPlan', scope: { clientUserId: effectiveUserId } });
      return pickBestRecord(results.filter(r => r.plan_type === 'balance_sheet'));
    },
    enabled: !!effectiveUserId,
  });

  const { data: financialGoals } = useQuery({
    queryKey: ['financialGoals', effectiveUserId],
    queryFn: () => loadRecords({ entity: 'FinancialGoal', scope: { clientUserId: effectiveUserId } }),
    enabled: !!effectiveUserId,
  });

  // No auto-open chat popup - user manages monthly planning themselves

  const sortedTrackings = (expenseTrackings || [])
    .filter(t => t.month)
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-6);

  const availableMonths = sortedTrackings.map(t => t.month);

  const effectiveSelectedMonth = availableMonths.includes(selectedMonth)
    ? selectedMonth
    : (availableMonths[availableMonths.length - 1] || selectedMonth);

  const incomeVsExpensesData = sortedTrackings.map(t => {
    // Each entry is either a flat number or a week breakdown ({ week1..week4 })
    const fixedTotal = Object.values(t.fixed_expenses || {}).reduce((s, v) => s + getItemMonthTotal(v), 0);
    const variableTotal = Object.values(t.variable_expenses || {}).reduce((s, v) => s + getItemMonthTotal(v), 0);
    const customTotal = (t.custom_expenses || []).reduce((s, e) => s + (e.amount || 0), 0);
    return {
      month: formatMonthLabel(t.month).split(' ')[0] || '',
      fullMonth: t.month,
      הכנסות: t.actual_income || 0,
      הוצאות: fixedTotal + variableTotal + customTotal,
    };
  });

  // Expense breakdown by CATEGORY from ExpenseTracking (monthly tracking) for selected month
  const selectedTracking = (expenseTrackings || []).find(t => t.month === effectiveSelectedMonth)
    || sortedTrackings[sortedTrackings.length - 1];

  const expenseBreakdown = (() => {
    if (!selectedTracking) return [];
    const byCategory = {};
    EXPENSE_CATEGORIES.forEach(cat => { byCategory[cat.key] = 0; });

    // fixed_expenses and variable_expenses map itemName → amount | { week1..week4 }
    const allFlat = {
      ...selectedTracking.fixed_expenses,
      ...selectedTracking.variable_expenses,
    };
    Object.entries(allFlat).forEach(([itemName, entry]) => {
      let catKey = 'misc';
      for (const cat of EXPENSE_CATEGORIES) {
        if (cat.items.includes(itemName)) { catKey = cat.key; break; }
      }
      byCategory[catKey] = (byCategory[catKey] || 0) + getItemMonthTotal(entry);
    });

    (selectedTracking.custom_expenses || []).forEach(e => {
      byCategory['misc'] = (byCategory['misc'] || 0) + (e.amount || 0);
    });

    return EXPENSE_CATEGORIES
      .map(cat => ({ name: cat.label, value: byCategory[cat.key] || 0 }))
      .filter(e => e.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  })();

  // Current month and monthly balance lookup (MonthlyBalance is the source of truth;
  // FinancialPlan plan_type=balance_sheet is only a legacy fallback)
  const currentMonthStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const balanceByMonth = {};
  (monthlyBalances || []).forEach(b => {
    if (!b.month) return;
    // If duplicate records exist for the same month, keep the most recently
    // updated one so the card reflects the latest balance, not a stale copy.
    const existing = balanceByMonth[b.month];
    if (!existing || new Date(b.updated_date || b.created_date || 0) > new Date(existing.updated_date || existing.created_date || 0)) {
      balanceByMonth[b.month] = b;
    }
  });
  if (!balanceByMonth[currentMonthStr] && balancePlan && (monthlyBalances || []).length === 0) {
    balanceByMonth[currentMonthStr] = {
      month: currentMonthStr,
      assets: { items: (balancePlan.assets?.items || []).map(a => ({ ...a, value: Number(a.value) || 0 })) },
      liabilities: { items: (balancePlan.liabilities?.items || []).map(l => ({ ...l, balance: Number(l.balance) || 0 })) },
    };
  }

  // Use current month's balance, or latest available month if current month has no record
  const sortedBalanceMonths = (monthlyBalances || [])
    .filter(b => b.month)
    .sort((a, b) => a.month.localeCompare(b.month));
  const latestBalance = sortedBalanceMonths[sortedBalanceMonths.length - 1];
  const currentBalance = balanceByMonth[currentMonthStr] || latestBalance || { assets: { items: [] }, liabilities: { items: [] } };

  // Assets and liabilities from the current month's balance
  const balanceAssets = currentBalance.assets?.items || [];
  const balanceLiabilities = currentBalance.liabilities?.items || [];
  const totalAssets = balanceAssets.reduce((s, a) => s + (Number(a.value) || 0), 0);
  const totalPension = pensionTotalForMonth(pensionData, currentMonthStr);
  const totalDebts = balanceLiabilities.reduce((s, l) => s + (Number(l.balance) || 0), 0);
  const netWorth = totalAssets + totalPension - totalDebts;
  const netWorthExPension = totalAssets - totalDebts;

  // Group balance assets by category for breakdown
  const assetCatTotals = {};
  balanceAssets.forEach(a => {
    const catKey = a.category || 'other';
    const label = ASSET_CATEGORY_LABELS[catKey] || catKey;
    assetCatTotals[label] = (assetCatTotals[label] || 0) + (Number(a.value) || 0);
  });
  const assetBreakdown = [
    ...Object.entries(assetCatTotals).map(([name, value]) => ({ name, value })),
    ...(totalPension > 0 ? [{ name: 'פנסיוני וקרנות', value: totalPension }] : []),
  ].filter(e => e.value > 0);

  // Generate last N months (including current) for progression chart
  function generateLastMonths(count) {
    const months = [];
    const now = new Date();
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return months;
  }
  const netWorthMonths = generateLastMonths(4);

  // Net worth progression data (last 4 months)
  const netWorthProgressionData = netWorthMonths.map(m => {
    const b = balanceByMonth[m];
    const aTotal = b ? (b.assets?.items || []).reduce((s, a) => s + (Number(a.value) || 0), 0) : 0;
    const lTotal = b ? (b.liabilities?.items || []).reduce((s, l) => s + (Number(l.balance) || 0), 0) : 0;
    return {
      month: formatMonthLabel(m).split(' ')[0] || '',
      fullMonth: m,
      נכסים: aTotal,
      התחייבויות: lTotal,
      'שווי נקי': aTotal + pensionTotalForMonth(pensionData, m) - lTotal,
    };
  });

  const hasData = incomeVsExpensesData.length > 0 || (totalAssets + totalPension) > 0 || totalDebts > 0;

  const handleRefresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['monthlyPlans', effectiveUserId] });
    await queryClient.invalidateQueries({ queryKey: ['expenseTrackings', effectiveUserId] });
    await queryClient.invalidateQueries({ queryKey: ['debts', effectiveUserId] });
    await queryClient.invalidateQueries({ queryKey: ['pensionData', effectiveUserId] });
    await queryClient.invalidateQueries({ queryKey: ['balance_plan', effectiveUserId] });
    await queryClient.invalidateQueries({ queryKey: ['financialGoals', effectiveUserId] });
    await queryClient.invalidateQueries({ queryKey: ['monthlyBalances', effectiveUserId] });
    await queryClient.invalidateQueries({ queryKey: ['expenseMappings'] });
  }, [queryClient, effectiveUserId]);

  // Hide goals whose target date has already passed (compare by month)
  const currentMonthStart = new Date();
  currentMonthStart.setDate(1);
  currentMonthStart.setHours(0, 0, 0, 0);
  const topGoals = (financialGoals || [])
    .filter(g => {
      if (!g.target_date) return true; // goals without a date are always shown
      const targetDate = new Date(g.target_date);
      return targetDate >= currentMonthStart;
    })
    .slice(0, 5);

  return (
    <PullToRefresh onRefresh={handleRefresh}>
    <div className="max-w-6xl mx-auto">
      {/* Compact Hero */}
      <div className="relative mb-6 rounded-2xl overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-r from-[#105330] via-[#0d4027] to-[#105330]" />
        <div className="relative px-6 py-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-xl font-black text-white leading-tight">
                שלום{(user?.custom_name || user?.full_name) ? `, ${(user.custom_name || user.full_name).split(' ')[0]}` : ''} 👋
              </h1>
              <p className="text-white/70 text-xs">מערכת פרימיום לניהול כסף של ה-1%</p>
            </div>
          </div>
          <button
            onClick={() => {
              const event = new CustomEvent('openFinancialAdvisor');
              window.dispatchEvent(event);
            }}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#c8a863] hover:bg-[#d4b87a] text-[#105330] font-bold rounded-xl shadow text-sm transition-all"
          >
            <Sparkles className="w-4 h-4" />
            יועץ AI
          </button>
        </div>
      </div>

      {/* Live market quotes (FX, Bitcoin, TA-125) */}
      <div className="mb-4">
        <TradingViewRatesWidget />
      </div>

      {/* Monthly macroeconomic indicators (BoI rate, prime, inflation) — refreshed once a month */}
      <MacroRatesWidget />

      {!hasData ? (
        <Card className="border-0 shadow-lg text-center py-16">
          <CardContent>
            <Sparkles className="w-12 h-12 text-[#c8a863] mx-auto mb-4" />
            <h3 className="text-xl font-bold text-[#105330] mb-2">ברוך הבא!</h3>
            <p className="text-gray-500 mb-6">התחל על ידי הזנת נתונים דרך "התנהלות כלכלית"</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid lg:grid-cols-2 gap-6">
          {/* Income vs Expenses Bar Chart */}
          <Card className="border-0 shadow-lg">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="text-[#105330] text-base font-bold">הכנסות לעומת הוצאות (בפועל)</CardTitle>
                {availableMonths.length > 0 && (
                  <Select value={effectiveSelectedMonth} onValueChange={setSelectedMonth}>
                    <SelectTrigger className="w-36 h-8 text-xs border-[#105330]/30">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {availableMonths.map(m => (
                        <SelectItem key={m} value={m}>{formatMonthLabel(m)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {incomeVsExpensesData.length > 0 ? (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={incomeVsExpensesData} barGap={4}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={v => `₪${(v/1000).toFixed(0)}K`} />
                    <Tooltip formatter={(v) => `₪${v.toLocaleString()}`} />
                    <Legend />
                    <Bar dataKey="הכנסות" fill="#105330" radius={[4,4,0,0]} />
                    <Bar dataKey="הוצאות" fill="#ef4444" radius={[4,4,0,0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-gray-400 text-sm text-center py-8">אין נתוני מעקב חודשי</p>
              )}
            </CardContent>
          </Card>

          {/* Expense Breakdown Donut Chart by Category */}
          <Card className="border-0 shadow-lg">
            <CardHeader className="pb-2">
              <CardTitle className="text-[#105330] text-base font-bold">פילוח הוצאות לפי קטגוריה</CardTitle>
            </CardHeader>
            <CardContent>
              {expenseBreakdown.length > 0 ? (
                <div className="flex gap-4 items-center">
                  <div className="flex-shrink-0">
                    <PieChart width={150} height={150}>
                      <Pie
                        data={expenseBreakdown}
                        cx={70} cy={70}
                        innerRadius={40}
                        outerRadius={68}
                        dataKey="value"
                        strokeWidth={2}
                      >
                        {expenseBreakdown.map((_, i) => (
                          <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v) => `₪${v.toLocaleString()}`} />
                    </PieChart>
                  </div>
                  <div className="flex-1 space-y-1.5 min-w-0">
                    {expenseBreakdown.map((item, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        <span
                          className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                          style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }}
                        />
                        <span className="text-slate-700 truncate flex-1">{item.name}</span>
                        <span className="font-semibold text-slate-600 flex-shrink-0">₪{item.value.toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-gray-400 text-sm text-center py-8">אין נתוני הוצאות</p>
              )}
            </CardContent>
          </Card>

          {/* Financial Goals - Luxury */}
          <Card className="border-0 shadow-lg overflow-hidden">
            <div className="h-1 bg-gradient-to-r from-[#c8a863] via-[#105330] to-[#c8a863]" />
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-[#105330] text-base font-bold">
                <Target className="w-4 h-4 text-[#c8a863]" />
                יעדים פיננסיים
              </CardTitle>
            </CardHeader>
            <CardContent>
              {topGoals.length > 0 ? (
                <div className="space-y-5">
                  {topGoals.map((goal, idx) => {
                    const current = goal.current_amount || 0;
                    const target = goal.target_amount || 1;
                    const pct = Math.min(100, Math.round((current / target) * 100));
                    const remaining = Math.max(0, target - current);
                    const goalColors = [
                      { bar: 'from-[#105330] to-[#1a7a4a]', bg: 'bg-emerald-50', badge: 'text-emerald-700 bg-emerald-100' },
                      { bar: 'from-[#c8a863] to-[#d4b87a]', bg: 'bg-amber-50', badge: 'text-amber-700 bg-amber-100' },
                      { bar: 'from-blue-500 to-indigo-500', bg: 'bg-blue-50', badge: 'text-blue-700 bg-blue-100' },
                      { bar: 'from-purple-500 to-pink-500', bg: 'bg-purple-50', badge: 'text-purple-700 bg-purple-100' },
                      { bar: 'from-rose-500 to-orange-400', bg: 'bg-rose-50', badge: 'text-rose-700 bg-rose-100' },
                    ];
                    const col = goalColors[idx % goalColors.length];
                    return (
                      <div key={goal.id} className={`rounded-2xl p-4 ${col.bg}`}>
                        <div className="flex items-start justify-between mb-3">
                          <div>
                            <p className="font-bold text-slate-800 text-sm">{goal.name}</p>
                            {goal.target_date && (
                              <p className="text-xs text-slate-400 mt-0.5">יעד: {new Date(goal.target_date).toLocaleDateString('he-IL')}</p>
                            )}
                          </div>
                          <span className={`text-xs font-black px-2.5 py-1 rounded-full ${col.badge}`}>{pct}%</span>
                        </div>
                        {/* Progress bar */}
                        <div className="relative h-3 bg-white/70 rounded-full overflow-hidden mb-2">
                          <div
                            className={`h-full rounded-full bg-gradient-to-r ${col.bar} transition-all duration-700`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-xs text-slate-500">
                          <span>₪{current.toLocaleString()} <span className="text-slate-400">הושג</span></span>
                          {remaining > 0
                            ? <span className="font-semibold">נותר: ₪{remaining.toLocaleString()}</span>
                            : <span className="font-bold text-emerald-600">✓ הושלם!</span>
                          }
                          <span>₪{target.toLocaleString()} <span className="text-slate-400">יעד</span></span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8">
                  <Target className="w-10 h-10 text-[#c8a863]/40 mx-auto mb-2" />
                  <p className="text-gray-400 text-sm">אין יעדים עדיין</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Net Worth Progression */}
          <Card className="border-0 shadow-lg overflow-hidden">
            <div className="h-1 bg-gradient-to-r from-[#105330] via-[#c8a863] to-[#105330]" />
            <CardHeader className="pb-2">
              <CardTitle className="text-[#105330] text-base font-bold">שווי נקי</CardTitle>
            </CardHeader>
            <CardContent>
              {netWorthProgressionData.some(d => d.נכסים > 0 || d.התחייבויות > 0) ? (
                <div className="space-y-4">
                  {/* Assets & Liabilities Bar Chart */}
                  <div>
                    <p className="text-xs text-slate-400 mb-2">התקדמות נכסים והתחייבויות</p>
                    <ResponsiveContainer width="100%" height={180}>
                      <BarChart data={netWorthProgressionData} barGap={4}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 10 }} tickFormatter={v => `₪${(v/1000).toFixed(0)}K`} />
                        <Tooltip formatter={(v) => `₪${v.toLocaleString()}`} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="נכסים" fill="#105330" radius={[4,4,0,0]} />
                        <Bar dataKey="התחייבויות" fill="#ef4444" radius={[4,4,0,0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Net Worth Line Chart */}
                  <div className="border-t border-slate-100 pt-4">
                    <p className="text-xs text-slate-400 mb-2">התקדמות שווי נקי</p>
                    <ResponsiveContainer width="100%" height={140}>
                      <LineChart data={netWorthProgressionData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 10 }} tickFormatter={v => `₪${(v/1000).toFixed(0)}K`} />
                        <Tooltip formatter={(v) => `₪${v.toLocaleString()}`} />
                        <Line
                          type="monotone"
                          dataKey="שווי נקי"
                          stroke="#c8a863"
                          strokeWidth={3}
                          dot={{ r: 5, fill: '#c8a863', stroke: '#fff', strokeWidth: 2 }}
                          activeDot={{ r: 7 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                <p className="text-gray-400 text-sm text-center py-8">אין נתוני מאזן עדיין. הזן נתונים בדף "מאזן".</p>
              )}
            </CardContent>
          </Card>

          {/* Assets vs Liabilities */}
          <Card className="border-0 shadow-lg">
            <CardHeader className="pb-2">
              <CardTitle className="text-[#105330] text-base font-bold">נכסים לעומת התחייבויות</CardTitle>
            </CardHeader>
            <CardContent>
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div className="text-center p-3 rounded-2xl bg-emerald-50">
                  <p className="text-xs text-gray-500 mb-1">נכסים (כולל פנסיוני)</p>
                  <p className="text-sm font-black text-emerald-700 break-all leading-tight">₪{(totalAssets + totalPension).toLocaleString()}</p>
                </div>
                <div className="text-center p-3 rounded-2xl bg-red-50">
                  <p className="text-xs text-gray-500 mb-1">התחייבויות</p>
                  <p className="text-sm font-black text-red-600 break-all leading-tight">₪{totalDebts.toLocaleString()}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mb-4">
                <div className={`text-center p-3 rounded-2xl ${netWorthExPension >= 0 ? 'bg-blue-50' : 'bg-orange-50'}`}>
                  <p className="text-xs text-gray-500 mb-1">שווי נקי (ללא פנסיוני)</p>
                  <p className={`text-sm font-black break-all leading-tight ${netWorthExPension >= 0 ? 'text-blue-700' : 'text-orange-600'}`}>
                    ₪{netWorthExPension.toLocaleString()}
                  </p>
                </div>
                <div className={`text-center p-3 rounded-2xl ${netWorth >= 0 ? 'bg-purple-50' : 'bg-orange-50'}`}>
                  <p className="text-xs text-gray-500 mb-1">שווי נקי (כולל פנסיוני)</p>
                  <p className={`text-sm font-black break-all leading-tight ${netWorth >= 0 ? 'text-purple-700' : 'text-orange-600'}`}>
                    ₪{netWorth.toLocaleString()}
                  </p>
                </div>
              </div>

              {/* Visual Bar Chart (current snapshot) */}
              {(totalAssets + totalPension > 0 || totalDebts > 0) && (() => {
                const totalAssetsVal = totalAssets + totalPension;
                const maxVal = Math.max(totalAssetsVal, totalDebts, 1);
                const assetPct = Math.round((totalAssetsVal / maxVal) * 100);
                const liabPct = Math.round((totalDebts / maxVal) * 100);
                return (
                  <div className="space-y-3 mb-4">
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-500">
                        <span className="font-medium text-emerald-700">נכסים</span>
                        <span>₪{totalAssetsVal.toLocaleString()}</span>
                      </div>
                      <div className="h-5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#105330] to-[#1a7a4a] transition-all duration-700"
                          style={{ width: `${assetPct}%` }}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-500">
                        <span className="font-medium text-red-600">התחייבויות</span>
                        <span>₪{totalDebts.toLocaleString()}</span>
                      </div>
                      <div className="h-5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-red-500 to-red-400 transition-all duration-700"
                          style={{ width: `${liabPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Asset breakdown legend */}
              {assetBreakdown.length > 0 && (
                <div className="flex gap-4 items-center border-t border-slate-100 pt-3">
                  <div className="flex-shrink-0">
                    <PieChart width={90} height={90}>
                      <Pie data={assetBreakdown} cx={42} cy={42} innerRadius={22} outerRadius={42} dataKey="value" strokeWidth={2}>
                        {assetBreakdown.map((_, i) => (
                          <Cell key={i} fill={ASSET_COLORS[i % ASSET_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v) => `₪${v.toLocaleString()}`} />
                    </PieChart>
                  </div>
                  <div className="flex-1 space-y-1 min-w-0">
                    {assetBreakdown.map((item, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: ASSET_COLORS[i % ASSET_COLORS.length] }} />
                        <span className="text-slate-700 truncate flex-1">{item.name}</span>
                        <span className="font-semibold text-slate-600 flex-shrink-0">₪{item.value.toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {showAIChat && (
        <AIChatAssistant
          onClose={() => setShowAIChat(false)}
          userId={effectiveUserId}
        />
      )}
    </div>
    </PullToRefresh>
  );
}