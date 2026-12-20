import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { base44 } from '@/api/base44Client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { format, subMonths, addMonths } from 'date-fns';
import { he } from 'date-fns/locale';
import {
  ChevronLeft, ChevronRight, Wallet, Receipt,
  Plus, Trash2, AlertTriangle, CheckCircle,
  Target, Clock, FileText, Image, CreditCard, PenLine, ClipboardPaste
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import ResponsiveSelect from '@/components/ui/responsive-select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import PDFExpenseImport from './PDFExpenseImport';
import ImageCreditImport from './ImageCreditImport';
import ExpenseTrackingTable from './ExpenseTrackingTable';
import CsvTrackingImport from './CsvTrackingImport';
import { EXPENSE_CATEGORIES, ALL_EXPENSE_ITEMS, FIXED_EXPENSE_ITEMS, getCategoryByKey, getItemWeekAmount, setItemWeekAmount, getItemMonthTotal, getCarriedFixedExpenses } from './expenseCategories';
import FormattedNumberInput from '@/components/ui/FormattedNumberInput';
import WeeklyVariableTracker, { getFinMonthAnchor } from './WeeklyVariableTracker';
import FixedExpensesTracker from './FixedExpensesTracker';
import ExpenseTrackerBot from '@/components/chat/ExpenseTrackerBot';
import { saveRecord, loadRecords } from '@/lib/dataGateway';

// Deterministic JSON compare so realtime echoes of the user's own saves aren't
// mistaken for external changes just because object key order differs.
const stableStringify = (obj) => {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(obj).sort().map(k => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}';
};

// { item: monthlyTotal } — used to detect which fixed amounts the user changed,
// so a change can continue into the following months.
const totalsOf = (fixedExpenses) => {
  const totals = {};
  Object.entries(fixedExpenses || {}).forEach(([item, entry]) => {
    totals[item] = getItemMonthTotal(entry);
  });
  return totals;
};

export default function ExpenseTracking({ userId }) {
  // Open on the client's FINANCIAL month (the month their cycle started in) — on
  // days 1-9 of a 10th-of-month cycle that is still the previous month, which is
  // where their current expenses are.
  const [currentDate, setCurrentDate] = useState(() => {
    const { finYear, finMonth } = getFinMonthAnchor();
    return new Date(finYear, finMonth, 1);
  });
  const [showPDFImportDialog, setShowPDFImportDialog] = useState(false);
  const [showCsvImportDialog, setShowCsvImportDialog] = useState(false);
  const [showImageImportDialog, setShowImageImportDialog] = useState(false);
  const [showCreditDialog, setShowCreditDialog] = useState(false);
  const [showManualDialog, setShowManualDialog] = useState(false);
  const [manualForm, setManualForm] = useState({ catKey: '', item: '', amount: '' });
  const [currentUser, setCurrentUser] = useState(null);
  const [selectedWeek, setSelectedWeek] = useState(() => getFinMonthAnchor().currentWeek);

  // Credit payment form state
  const [creditForm, setCreditForm] = useState({
    category: '',
    total_amount: '',
    total_installments: '',
    paid_installments: '',
  });
  const [creditNameMode, setCreditNameMode] = useState('list'); // 'list' | 'free'

  const [trackingData, setTrackingData] = useState({
    actual_income: 0,
    fixed_expenses: {},
    variable_expenses: {},
    custom_expenses: [],
    credit_payments: [],
    freedom_transfer_done: false,
    weekly_snapshots: {}
  });

  const queryClient = useQueryClient();
  const currentMonth = format(currentDate, 'yyyy-MM');

  const isAdvisorOrAdmin = currentUser?.user_type === 'advisor' || currentUser?.user_type === 'admin';
  const isViewingOther = !!currentUser && currentUser.id !== userId;

  const viewingClientEmail = (() => {
    try { return JSON.parse(sessionStorage.getItem('viewingClient') || '{}').email || null; } catch { return null; }
  })();

  useEffect(() => {
    base44.auth.me().then(setCurrentUser).catch(() => {});
  }, [userId]);

  const { data: allTracking = [], isLoading: trackingLoading } = useQuery({
    queryKey: ['expenseTracking', userId, currentUser?.id, isViewingOther, isAdvisorOrAdmin],
    queryFn: () => loadRecords({
      entity: 'ExpenseTracking',
      scope: { clientUserId: userId, clientEmail: viewingClientEmail || undefined },
    }),
    enabled: !!userId && !!currentUser,
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });

  const { data: monthlyPlans = [] } = useQuery({
    queryKey: ['monthlyPlans', userId, currentUser?.id, String(isViewingOther), String(isAdvisorOrAdmin)],
    queryFn: () => loadRecords({
      entity: 'MonthlyPlan',
      scope: { clientUserId: userId, clientEmail: viewingClientEmail || undefined },
    }),
    enabled: !!userId && !!currentUser,
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });

  // The user's own choice of which expense items count as FIXED expenses.
  // Saved per user (not per month), so it applies to every month automatically
  // until the user changes it again.
  const overridesQueryKey = ['expenseFixedOverrides', userId, currentUser?.id, isViewingOther, isAdvisorOrAdmin, viewingClientEmail];
  const { data: fixedOverridesRaw = [], isLoading: overridesLoading } = useQuery({
    queryKey: overridesQueryKey,
    queryFn: () => loadRecords({
      entity: 'ExpenseFixedOverride',
      scope: { clientUserId: userId, clientEmail: viewingClientEmail || undefined },
    }),
    enabled: !!userId && !!currentUser,
  });

  // Per-user custom expense items, with the category the user added them in.
  // Persisted so a custom item keeps showing under its category instead of
  // falling into "שונות".
  const customItemsQueryKey = ['customExpenseCategories', userId, currentUser?.id, isViewingOther, isAdvisorOrAdmin, viewingClientEmail];
  const { data: customItemsRaw = [] } = useQuery({
    queryKey: customItemsQueryKey,
    queryFn: () => loadRecords({
      entity: 'CustomExpenseCategory',
      scope: { clientUserId: userId, clientEmail: viewingClientEmail || undefined },
    }),
    enabled: !!userId && !!currentUser,
  });

  const customItemIdsRef = useRef({});
  const customItemCategories = {};
  (customItemsRaw || []).forEach(r => {
    if (!r?.name) return;
    if (r.category_key) customItemCategories[r.name] = r.category_key;
    customItemIdsRef.current[r.name] = r.id;
  });

  // Fetch the cycle_start_day preference of the user whose data is being shown
  // (self, or the viewed client when an advisor/admin is viewing a client)
  const { data: targetUser } = useQuery({
    queryKey: ['targetUser', userId, String(isViewingOther), viewingClientEmail],
    queryFn: async () => {
      if (isViewingOther && isAdvisorOrAdmin) {
        try {
          const response = await base44.functions.invoke('getClientData', {
            clientUserId: userId,
            clientEmail: viewingClientEmail,
            entityName: 'User',
          });
          return Array.isArray(response.data) ? response.data[0] : null;
        } catch (e) {
          return null;
        }
      }
      return currentUser;
    },
    enabled: !!userId && !!currentUser,
  });

  // 10 = default cycle (weeks: 10-16, 17-23, 24-end, 1-9 next month)
  // 1  = alternative cycle (weeks: 1-7, 8-15, 16-23, 24-end - same calendar month)
  const cycleStart = targetUser?.cycle_start_day || 10;

  // The real dates this monthly record covers, so the month on screen is never
  // mistaken for a calendar month (e.g. November = 10.11 – 9.12).
  const cycleRangeText = (() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const monthLabel = format(currentDate, 'MMMM', { locale: he });
    if (cycleStart === 1) {
      const lastDay = new Date(year, month + 1, 0).getDate();
      return `1–${lastDay} ב${monthLabel}`;
    }
    const nextLabel = format(new Date(year, month + 1, 1), 'MMMM', { locale: he });
    return `10 ב${monthLabel} – 9 ב${nextLabel}`;
  })();

  const currentTracking = allTracking.find(t => t.month === currentMonth);
  const currentPlan = monthlyPlans.find(p => p.month === currentMonth);

  // item_name -> is_fixed, plus the record ids of the saved choices
  const [fixedOverrides, setFixedOverrides] = useState({});
  const fixedOverrideIdsRef = useRef({});

  useEffect(() => {
    const map = {};
    const ids = {};
    (fixedOverridesRaw || []).forEach(r => {
      if (!r?.item_name) return;
      map[r.item_name] = !!r.is_fixed;
      ids[r.item_name] = r.id;
    });
    setFixedOverrides(map);
    fixedOverrideIdsRef.current = ids;
  }, [fixedOverridesRaw]);

  // The saved choices, read straight from the loaded records so the first
  // render already knows which items are fixed.
  const savedFixedMap = useMemo(() => {
    const map = {};
    (fixedOverridesRaw || []).forEach(r => { if (r?.item_name) map[r.item_name] = !!r.is_fixed; });
    return map;
  }, [fixedOverridesRaw]);

  // The user's choice wins; otherwise fall back to the app's default list.
  const isItemFixed = useCallback(
    (itemName) => (
      fixedOverrides[itemName] !== undefined
        ? fixedOverrides[itemName]
        : savedFixedMap[itemName] !== undefined
          ? savedFixedMap[itemName]
          : FIXED_EXPENSE_ITEMS.has(itemName)
    ),
    [fixedOverrides, savedFixedMap]
  );

  // The fixed amounts as they were loaded for this month, so a change the user
  // makes can be told apart from what was simply carried over.
  const baseFixedTotalsRef = useRef({});
  const isItemFixedRef = useRef(isItemFixed);
  isItemFixedRef.current = isItemFixed;

  const dataLoadedRef = useRef(false);
  const lastLoadedTrackingIdRef = useRef(null);
  const hasSavedForMonthRef = useRef(false);
  const lastSaveAtRef = useRef(0);

  // Reset the "has saved" flag when the month changes
  useEffect(() => {
    hasSavedForMonthRef.current = false;
  }, [currentMonth]);

  useEffect(() => {
    // Wait for the user's fixed/variable choices, so carried items use them.
    if (overridesLoading) return;

    // FIXED expenses carry over to this month until the user changes the amount.
    const carriedFixed = getCarriedFixedExpenses(allTracking, currentMonth, isItemFixed);

    if (currentTracking) {
      if (lastLoadedTrackingIdRef.current === currentTracking.id && dataLoadedRef.current) return;
      lastLoadedTrackingIdRef.current = currentTracking.id;
      dataLoadedRef.current = false;
      const savedFixed = currentTracking.fixed_expenses || {};
      // A fixed item stored as 0 in this month must not block the amount that
      // carried over from an earlier month.
      const fixedExpenses = { ...savedFixed };
      Object.entries(carriedFixed).forEach(([item, total]) => {
        if (getItemMonthTotal(fixedExpenses[item]) === 0) fixedExpenses[item] = total;
      });
      baseFixedTotalsRef.current = totalsOf(fixedExpenses);
      setTrackingData({
        actual_income: currentTracking.actual_income || 0,
        fixed_expenses: fixedExpenses,
        variable_expenses: currentTracking.variable_expenses || {},
        custom_expenses: currentTracking.custom_expenses || [],
        credit_payments: currentTracking.credit_payments || [],
        freedom_transfer_done: currentTracking.freedom_transfer_done || false,
        weekly_snapshots: currentTracking.weekly_snapshots || {}
      });
      // A month record that exists without its fixed expenses (e.g. created by
      // the monthly roll or saved with zeros) gets them saved, so every screen
      // and the WhatsApp bot see the same fixed expenses for it.
      const needsCarrySave = Object.keys(carriedFixed).some(item => getItemMonthTotal(savedFixed[item]) === 0);
      if (needsCarrySave) {
        const recordId = currentTracking.id;
        setTimeout(() => {
          if (lastLoadedTrackingIdRef.current === recordId) performSaveRef.current();
        }, 400);
      }
      setTimeout(() => { dataLoadedRef.current = true; }, 100);
    } else if (!trackingLoading && allTracking !== undefined) {
      // Don't reset to empty if we've already saved data for this month.
      // A refetch (or cache update) might return no record before the save
      // reaches the server, which would wipe the user's in-progress data.
      if (hasSavedForMonthRef.current) return;
      if (lastLoadedTrackingIdRef.current === `empty-${currentMonth}` && dataLoadedRef.current) return;
      lastLoadedTrackingIdRef.current = `empty-${currentMonth}`;
      dataLoadedRef.current = false;

      // Auto-carry-over active credit payments from the immediate previous month
      const prevMonth = format(subMonths(currentDate, 1), 'yyyy-MM');
      const prevMonthTracking = allTracking.find(t => t.month === prevMonth);
      const prevPayments = prevMonthTracking?.credit_payments || [];
      const carriedPayments = prevPayments
        .map(p => ({ ...p, paid_installments: (p.paid_installments || 0) + 1 }))
        .filter(p => (p.total_installments || 1) - (p.paid_installments || 0) > 0);

      baseFixedTotalsRef.current = totalsOf(carriedFixed);
      setTrackingData({
        actual_income: 0,
        fixed_expenses: carriedFixed,
        variable_expenses: {},
        custom_expenses: [],
        credit_payments: carriedPayments,
        freedom_transfer_done: false,
        weekly_snapshots: {}
      });
      setTimeout(() => { dataLoadedRef.current = true; }, 100);
    }
  }, [currentTracking, currentMonth, trackingLoading, allTracking, currentDate, isItemFixed, overridesLoading]);

  const currentTrackingIdRef = useRef(null);
  useEffect(() => {
    currentTrackingIdRef.current = currentTracking?.id || null;
  }, [currentTracking]);

  const trackingDataRef = useRef(trackingData);
  trackingDataRef.current = trackingData;

  // Realtime: when an ExpenseTracking record changes externally (e.g. the WhatsApp
  // expense bot adds an expense), reload the current month's data immediately.
  useEffect(() => {
    const unsubscribe = base44.entities.ExpenseTracking.subscribe((event) => {
      if (!event.data || event.data.user_id !== userId || event.data.month !== currentMonth) return;
      if (event.type === 'delete') return;
      // Skip echoes/races of this user's own saves (including saves still in flight).
      // Without this, a late echo of an earlier keystroke reloads the record and wipes
      // the number the user is typing right now.
      if (event.data.id === currentTrackingIdRef.current && Date.now() - lastSaveAtRef.current < 4000) return;
      // Skip echoes of this user's own saves (server data matches local state).
      // Stable compare ignores key-order differences so a save echo is never
      // mistaken for an external change that would reload and wipe edits.
      if (stableStringify(event.data.fixed_expenses) === stableStringify(trackingDataRef.current.fixed_expenses)) return;
      // External change — force the data-loading effect to pick up the updated record
      lastLoadedTrackingIdRef.current = null;
      dataLoadedRef.current = false;
      queryClient.invalidateQueries({ queryKey: ['expenseTracking', userId, currentUser?.id, isViewingOther, isAdvisorOrAdmin] });
    });
    return unsubscribe;
  }, [userId, currentMonth, currentUser, isViewingOther, isAdvisorOrAdmin, queryClient]);

  // Keep the selected week anchored to the user's chosen cycle start day.
  // When the preference loads (or changes via the toggle), reset the displayed
  // week to the real current week of that cycle.
  useEffect(() => {
    if (targetUser !== undefined) {
      const anchor = getFinMonthAnchor(cycleStart);
      setCurrentDate(new Date(anchor.finYear, anchor.finMonth, 1));
      setSelectedWeek(anchor.currentWeek);
    }
  }, [cycleStart, targetUser]);

  const handleCycleStartChange = async (newVal) => {
    const numVal = parseInt(newVal, 10);
    if (numVal !== 1 && numVal !== 10) return;
    try {
      if (isViewingOther && isAdvisorOrAdmin) {
        await base44.functions.invoke('saveClientData', {
          entityName: 'User',
          clientUserId: userId,
          data: { cycle_start_day: numVal },
          recordId: userId,
        });
        queryClient.invalidateQueries({ queryKey: ['targetUser', userId, String(isViewingOther), viewingClientEmail] });
      } else {
        await base44.entities.User.update(userId, { cycle_start_day: numVal });
        // Refresh local currentUser + write fresh data straight into the targetUser
        // cache so the new cycle_start_day takes effect immediately.
        try {
          const fresh = await base44.auth.me();
          setCurrentUser(fresh);
          queryClient.setQueryData(['targetUser', userId, String(false), null], fresh);
        } catch (e) { /* non-critical */ }
      }
    } catch (e) {
      console.error('Failed to update cycle preference', e);
    }
  };

  // Unified, race-free save. A single save is in flight at any time; edits that
  // arrive while a save is running mark the state "dirty" and are persisted (from
  // the latest trackingDataRef) once the running save finishes. This fixes the
  // dual-create bug where two independent debounced saves (income + table) both
  // created a record for the same month, orphaning one and silently losing the
  // user's data after they left the page.
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef(null);
  const performSaveRef = useRef(null);

  const performSave = useCallback(async () => {
    if (!dataLoadedRef.current) return;
    if (savingRef.current) { dirtyRef.current = true; return; }
    savingRef.current = true;
    dirtyRef.current = false;
    try {
      const data = trackingDataRef.current;
      const month = format(currentDate, 'yyyy-MM');
      // One canonical record per client + month, merged and snapshotted on the
      // server — so the weekly and monthly tracking can never be split in two or
      // blanked by a stale screen.
      const savedRecord = await saveRecord({
        entity: 'ExpenseTracking',
        data: { ...data, month },
        recordId: currentTrackingIdRef.current,
        scope: { clientUserId: userId, clientEmail: viewingClientEmail || undefined },
      });
      if (savedRecord?.id) currentTrackingIdRef.current = savedRecord.id;
      if (savedRecord?.id) {
        lastLoadedTrackingIdRef.current = savedRecord.id;
        hasSavedForMonthRef.current = true;
      }
      const trackingQueryKey = ['expenseTracking', userId, currentUser?.id, isViewingOther, isAdvisorOrAdmin];
      queryClient.setQueryData(trackingQueryKey, (old = []) => {
        if (!savedRecord?.id) return old;
        const exists = old.find(t => t.id === savedRecord.id);
        if (exists) return old.map(t => t.id === savedRecord.id ? { ...t, ...savedRecord } : t);
        return [...old, savedRecord];
      });
      lastSaveAtRef.current = Date.now();

      // A fixed amount the user changed here continues into every following
      // month that still holds the previous amount (months with their own
      // different amount are left untouched).
      const baseline = baseFixedTotalsRef.current || {};
      const nextBaseline = totalsOf(data.fixed_expenses);
      const changedItems = Object.keys(nextBaseline)
        .filter(item => isItemFixedRef.current(item))
        .map(item => ({ item, before: baseline[item] ?? 0, after: nextBaseline[item] ?? 0 }))
        .filter(c => c.before !== c.after);
      baseFixedTotalsRef.current = nextBaseline;

      if (changedItems.length > 0) {
        const laterRecords = (allTracking || []).filter(t => t.month && t.month > month);
        for (const record of laterRecords) {
          const laterFixed = { ...(record.fixed_expenses || {}) };
          let touched = false;
          changedItems.forEach(({ item, before, after }) => {
            if (getItemMonthTotal(laterFixed[item]) !== before) return;
            laterFixed[item] = after;
            touched = true;
          });
          if (!touched) continue;
          try {
            await saveRecord({
              entity: 'ExpenseTracking',
              data: { fixed_expenses: laterFixed, month: record.month },
              recordId: record.id,
              scope: { clientUserId: userId, clientEmail: viewingClientEmail || undefined },
            });
            queryClient.setQueryData(trackingQueryKey, (old = []) => old.map(t => (
              t.id === record.id ? { ...t, fixed_expenses: laterFixed } : t
            )));
          } catch (err) { /* non-critical — the next change retries */ }
        }
      }
    } catch (e) {
      // Retry on the next edit / flush with the latest data
      dirtyRef.current = true;
    } finally {
      savingRef.current = false;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      performSaveRef.current();
    }
  }, [userId, currentDate, queryClient, isViewingOther, isAdvisorOrAdmin, currentUser, allTracking]);

  performSaveRef.current = performSave;

  const scheduleSave = useCallback(() => {
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      if (savingRef.current) { dirtyRef.current = true; return; }
      performSaveRef.current();
    }, 600);
  }, []);

  const flushPendingSaves = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (savingRef.current) { dirtyRef.current = true; return; }
    performSaveRef.current();
  }, []);

  useEffect(() => {
    const handleVisibility = () => { if (document.hidden) flushPendingSaves(); };
    const handlePageHide = () => flushPendingSaves();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      flushPendingSaves();
    };
  }, [flushPendingSaves]);

  const handleBlurSave = flushPendingSaves;

  const updateActualIncome = (newVal) => {
    const newData = { ...trackingDataRef.current, actual_income: newVal };
    trackingDataRef.current = newData;
    setTrackingData(newData);
    scheduleSave();
  };

  // Handle table changes from ExpenseTrackingTable.
  // The table gives { [catKey]: { [item]: entry } } where each entry keeps its
  // week breakdown ({ week1..week4 }). We store that shape directly in
  // fixed_expenses — the single persisted source of truth — so the amount stays
  // saved in the week it was entered in (instead of being flattened away).
  const handleExpenseTableChange = (categoryExpenses) => {
    const flat = {};
    Object.values(categoryExpenses).forEach(catItems => {
      Object.entries(catItems).forEach(([item, entry]) => {
        flat[item] = entry;
      });
    });
    const newData = { ...trackingDataRef.current, fixed_expenses: flat };
    trackingDataRef.current = newData;
    setTrackingData(newData);
    scheduleSave();
  };

  // Import from pasted text (same CSV format as the financial reflection).
  // Each transaction lands in the month record and week its date belongs to.
  const applyTrackingImport = async (monthsPayload) => {
    const trackingQueryKey = ['expenseTracking', userId, currentUser?.id, isViewingOther, isAdvisorOrAdmin];
    const scope = { clientUserId: userId, clientEmail: viewingClientEmail || undefined };

    for (const m of monthsPayload) {
      const existing = (allTracking || []).find(t => t.month === m.monthKey);
      const mergedFixed = { ...(existing?.fixed_expenses || {}) };

      m.items.forEach(({ item, weeks }) => {
        const total = weeks.reduce((s, v) => s + (Number(v) || 0), 0);
        if (isItemFixed(item)) {
          mergedFixed[item] = total;
        } else {
          let entry = mergedFixed[item];
          weeks.forEach((amt, wi) => { if (amt > 0) entry = setItemWeekAmount(entry, wi + 1, amt); });
          mergedFixed[item] = entry;
        }
      });

      if (m.monthKey === currentMonth) {
        // The month on screen is persisted through the regular save path.
        const cur = trackingDataRef.current;
        const next = {
          ...cur,
          fixed_expenses: mergedFixed,
          actual_income: m.income != null ? m.income : cur.actual_income,
        };
        trackingDataRef.current = next;
        baseFixedTotalsRef.current = totalsOf(mergedFixed);
        setTrackingData(next);
      } else {
        const data = { month: m.monthKey, fixed_expenses: mergedFixed };
        if (m.income != null) data.actual_income = m.income;
        const saved = await saveRecord({
          entity: 'ExpenseTracking',
          data,
          recordId: existing?.id,
          scope,
        });
        if (saved?.id) {
          queryClient.setQueryData(trackingQueryKey, (old = []) => {
            const exists = old.find(t => t.id === saved.id);
            if (exists) return old.map(t => (t.id === saved.id ? { ...t, ...saved } : t));
            return [...old, saved];
          });
        }
      }
    }

    if (monthsPayload.some(m => m.monthKey === currentMonth)) {
      await performSaveRef.current();
    }
  };

  const overrideWriteRef = useRef(Promise.resolve());

  const persistFixedOverride = async (itemName, nextFixed) => {
    const recordId = fixedOverrideIdsRef.current[itemName] || null;
    const saved = await saveRecord({
      entity: 'ExpenseFixedOverride',
      data: { item_name: itemName, is_fixed: nextFixed },
      recordId,
      scope: { clientUserId: userId, clientEmail: viewingClientEmail || undefined },
    });
    if (saved?.id) fixedOverrideIdsRef.current[itemName] = saved.id;
  };

  // Mark an expense as fixed (or back to variable) for this user/client.
  // The choice is personal and permanent until changed, and future months
  // inherit the item automatically once it is fixed.
  const handleToggleFixed = (itemName, nextFixed) => {
    // Reshape the stored amount: a fixed item holds one monthly number,
    // a variable item holds the 4-week breakdown.
    const current = trackingDataRef.current;
    const flat = { ...(current.fixed_expenses || {}) };
    if (flat[itemName] !== undefined) {
      const total = getItemMonthTotal(flat[itemName]);
      flat[itemName] = nextFixed ? total : { week1: total, week2: 0, week3: 0, week4: 0 };
      const newData = { ...current, fixed_expenses: flat };
      trackingDataRef.current = newData;
      setTrackingData(newData);
      performSave();
    }
    setFixedOverrides(prev => ({ ...prev, [itemName]: nextFixed }));
    overrideWriteRef.current = overrideWriteRef.current
      .then(() => persistFixedOverride(itemName, nextFixed))
      .catch(() => {});
  };

  // Persist the category a custom item was added in (the user's choice), so
  // the item keeps appearing under that category instead of falling into "שונות".
  const handleAddCustomItem = (catKey, name) => {
    if (!catKey || !name) return;
    const recordId = customItemIdsRef.current[name] || null;
    const save = async () => {
      const saved = await saveRecord({
        entity: 'CustomExpenseCategory',
        data: {
          name,
          expense_type: isItemFixed(name) ? 'fixed' : 'variable',
          category_key: catKey,
        },
        recordId,
        scope: { clientUserId: userId, clientEmail: viewingClientEmail || undefined },
      });
      if (saved?.id) {
        customItemIdsRef.current[name] = saved.id;
        queryClient.setQueryData(customItemsQueryKey, (old = []) => {
          const exists = old.find(r => r.id === saved.id);
          if (exists) return old.map(r => r.id === saved.id ? { ...r, ...saved } : r);
          return [...old, saved];
        });
      }
    };
    save().catch(() => {});
  };

  // Build the per-category view for the table from fixed_expenses,
  // preserving each item's week breakdown (legacy flat numbers are kept as-is).
  const getCategoryExpenses = () => {
    const catExpenses = {};
    EXPENSE_CATEGORIES.forEach(cat => { catExpenses[cat.key] = {}; });
    Object.entries(trackingData.fixed_expenses || {}).forEach(([item, entry]) => {
      let catKey = null;
      for (const cat of EXPENSE_CATEGORIES) {
        if (cat.items.includes(item)) { catKey = cat.key; break; }
      }
      // A custom item keeps the category the user added it in (persisted per
      // user); only unmapped items fall into "שונות".
      if (!catKey) {
        const mapped = customItemCategories[item];
        catKey = mapped && getCategoryByKey(mapped) ? mapped : 'misc';
      }
      if (!catExpenses[catKey]) catExpenses[catKey] = {};
      catExpenses[catKey][item] = entry;
    });
    return catExpenses;
  };

  // Credit payment logic
  const addCreditPayment = () => {
    if (!creditForm.category || !creditForm.total_amount || !creditForm.total_installments) return;
    const totalInstallments = parseInt(creditForm.total_installments) || 1;
    const paidInstallments = parseInt(creditForm.paid_installments) || 0;
    const totalAmount = parseFloat(creditForm.total_amount) || 0;
    const monthlyAmount = Math.round(totalAmount / totalInstallments);

    const newPayment = {
      id: Date.now().toString(),
      category: creditForm.category,
      total_amount: totalAmount,
      total_installments: totalInstallments,
      paid_installments: paidInstallments,
      monthly_amount: monthlyAmount,
    };

    const newPayments = [...(trackingDataRef.current.credit_payments || []), newPayment];
    const newData = { ...trackingDataRef.current, credit_payments: newPayments };
    trackingDataRef.current = newData;
    setTrackingData(newData);
    performSave();
    setCreditForm({ category: '', total_amount: '', total_installments: '', paid_installments: '' });
    setShowCreditDialog(false);
  };

  const removeCreditPayment = (id) => {
    const newPayments = (trackingDataRef.current.credit_payments || []).filter(p => p.id !== id);
    const newData = { ...trackingDataRef.current, credit_payments: newPayments };
    trackingDataRef.current = newData;
    setTrackingData(newData);
    performSave();
  };

  // Manual expense entry
  const addManualExpense = () => {
    if (!manualForm.catKey || !manualForm.item || !manualForm.amount) return;
    const amount = parseFloat(manualForm.amount) || 0;
    const newCatExpenses = { ...categoryExpenses };
    if (!newCatExpenses[manualForm.catKey]) newCatExpenses[manualForm.catKey] = {};
    const currentEntry = newCatExpenses[manualForm.catKey][manualForm.item];
    const currentWeekAmount = getItemWeekAmount(currentEntry, selectedWeek);
    newCatExpenses[manualForm.catKey][manualForm.item] = setItemWeekAmount(currentEntry, selectedWeek, currentWeekAmount + amount);
    handleExpenseTableChange(newCatExpenses);
    setManualForm({ catKey: '', item: '', amount: '' });
    setShowManualDialog(false);
  };

  // Totals
  const totalExpensesFromTable = Object.values(trackingData.fixed_expenses || {}).reduce((s, v) => s + getItemMonthTotal(v), 0);
  const totalVariableActual = Object.values(trackingData.variable_expenses || {}).reduce((s, v) => s + getItemMonthTotal(v), 0);
  const customTotal = (trackingData.custom_expenses || []).reduce((s, e) => s + (e.amount || 0), 0);
  const creditTotal = (trackingData.credit_payments || []).reduce((s, p) => {
    const remaining = (p.total_installments || 1) - (p.paid_installments || 0);
    return remaining > 0 ? s + (p.monthly_amount || 0) : s;
  }, 0);
  const totalActual = totalExpensesFromTable + totalVariableActual + customTotal + creditTotal;

  const plannedFixed = currentPlan?.fixed_expenses || 0;
  const plannedVariable = currentPlan?.variable_expenses || 0;
  const plannedTotal = plannedFixed + plannedVariable;

  const weeklyVariableBudget = plannedVariable / 4;
  const currentDay = new Date().getDate();
  const currentWeek = currentDay < 10 ? 4 : Math.min(4, Math.ceil((currentDay - 9) / 7));
  const expectedVariableSpent = weeklyVariableBudget * currentWeek;
  const isOnTrack = totalActual <= expectedVariableSpent + (plannedTotal - plannedVariable);

  // Actual variable (discretionary) spend from the tracking table, for the weekly tracker
  const actualVariableSpent = (() => {
    let total = 0;
    Object.entries(trackingData.fixed_expenses || {}).forEach(([item, amount]) => {
      if (!isItemFixed(item)) total += getItemMonthTotal(amount);
    });
    (trackingData.custom_expenses || []).forEach(exp => {
      if (exp.type === 'variable') total += (exp.amount || 0);
    });
    return total;
  })();

  // Actual fixed (committed) spend — only items marked as fixed, never mixed with
  // the variable tracking above.
  const actualFixedSpent = (() => {
    let total = 0;
    Object.entries(trackingData.fixed_expenses || {}).forEach(([item, amount]) => {
      if (isItemFixed(item)) total += getItemMonthTotal(amount);
    });
    (trackingData.custom_expenses || []).forEach(exp => {
      if (exp.type === 'fixed') total += (exp.amount || 0);
    });
    return total;
  })();

  // Per-week variable spending, computed directly from the week objects in fixed_expenses.
  // This is the accurate source for "how much was spent in week N" — no snapshots needed.
  const weeklyVariableTotals = (() => {
    const totals = { week1: 0, week2: 0, week3: 0, week4: 0 };
    Object.entries(trackingData.fixed_expenses || {}).forEach(([item, entry]) => {
      if (isItemFixed(item)) return;
      if (typeof entry === 'number') {
        totals.week1 += entry; // legacy flat number → week 1
      } else if (entry && typeof entry === 'object') {
        totals.week1 += entry.week1 || 0;
        totals.week2 += entry.week2 || 0;
        totals.week3 += entry.week3 || 0;
        totals.week4 += entry.week4 || 0;
      }
    });
    return totals;
  })();

  const updateWeeklySnapshot = (newWeeklySnapshots) => {
    const newData = { ...trackingDataRef.current, weekly_snapshots: newWeeklySnapshots };
    trackingDataRef.current = newData;
    setTrackingData(newData);
    performSave();
  };

  const getRecommendations = () => {
    if (plannedTotal === 0) return [];
    if (!isOnTrack) {
      const overspend = totalActual - (expectedVariableSpent + plannedFixed);
      return [{ type: 'warning', message: `חריגה מהקצב המומלץ ב-₪${Math.max(0, Math.round(overspend)).toLocaleString()}. יש להאט את קצב ההוצאות.` }];
    }
    return [{ type: 'success', message: 'אתה בקצב טוב! ממשיך בדרך הנכונה לעמוד בתכנון החודשי.' }];
  };
  const recommendations = getRecommendations();

  const categoryExpenses = getCategoryExpenses();

  return (
    <div className="space-y-6">
      {/* Month Navigation */}
      <Card className="border-0 shadow-lg">
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="icon" onClick={() => setCurrentDate(prev => addMonths(prev, 1))}>
              <ChevronRight className="w-5 h-5" />
            </Button>
            <div className="text-center">
              <h2 className="text-base md:text-xl font-bold text-[#105330]">
                מעקב הוצאות - {format(currentDate, 'MMMM yyyy', { locale: he })}
              </h2>
              <p className="text-[11px] md:text-xs text-slate-500 mt-0.5">
                מעגל חודשי: {cycleRangeText}
              </p>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setCurrentDate(prev => subMonths(prev, 1))}>
              <ChevronLeft className="w-5 h-5" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* WhatsApp Expense Bot */}
      <ExpenseTrackerBot />

      {/* Monthly cycle start day toggle + import actions — single row */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 order-2 sm:order-1 flex-wrap">
          <Button onClick={() => setShowCsvImportDialog(true)} variant="outline" size="sm" className="h-8 text-xs border-[#105330] text-[#105330] hover:bg-[#105330]/5 px-2.5">
            <ClipboardPaste className="w-3.5 h-3.5 ml-1" />ייבוא מטקסט
          </Button>
          <Button onClick={() => setShowManualDialog(true)} variant="outline" size="sm" className="h-8 text-xs border-green-500 text-green-700 hover:bg-green-50 px-2.5">
            <PenLine className="w-3.5 h-3.5 ml-1" />עדכון ידני
          </Button>
          <Button onClick={() => setShowImageImportDialog(true)} variant="outline" size="sm" className="h-8 text-xs border-purple-400 text-purple-600 hover:bg-purple-50 px-2.5">
            <Image className="w-3.5 h-3.5 ml-1" />ייבוא מתמונה
          </Button>
          <Button onClick={() => setShowPDFImportDialog(true)} variant="outline" size="sm" className="h-8 text-xs border-red-400 text-red-600 hover:bg-red-50 px-2.5">
            <FileText className="w-3.5 h-3.5 ml-1" />ייבוא מ-PDF
          </Button>
        </div>
        <div className="flex items-center gap-2 order-1 sm:order-2">
          <Label className="text-sm text-slate-600 whitespace-nowrap">תחילת מעקב חודשי:</Label>
          <ResponsiveSelect
            value={String(cycleStart)}
            onValueChange={(v) => handleCycleStartChange(v)}
            disabled={targetUser === undefined}
            title="תחילת מעקב חודשי"
            triggerClassName="w-36 text-sm"
            options={[
              { value: '10', label: 'ה-10 בחודש' },
              { value: '1', label: 'ה-1 בחודש' },
            ]}
          />
        </div>
      </div>

      {/* Weekly Variable Expense Tracker */}
      <WeeklyVariableTracker
        plannedVariable={plannedVariable}
        actualVariableSpent={actualVariableSpent}
        weeklyTotals={weeklyVariableTotals}
        selectedWeek={selectedWeek}
        onWeekChange={setSelectedWeek}
        cycleStart={cycleStart}
        displayDate={currentDate}
      />

      {/* Fixed (committed) expenses — separate card, never mixed with the variable tracker */}
      <FixedExpensesTracker plannedFixed={plannedFixed} actualFixedSpent={actualFixedSpent} />

      {/* Actual Income + Credit Payments — side by side on desktop */}
      <div className="grid md:grid-cols-2 gap-4">
      {/* Actual Income */}
      <Card className="border-2 border-green-300 bg-green-50/50">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base md:text-lg text-green-700">
            <Wallet className="w-5 h-5 text-green-600" />
            הכנסה בפועל
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-4">
            <FormattedNumberInput
              value={trackingData.actual_income}
              onChange={val => updateActualIncome(val)}
              onBlur={handleBlurSave}
              placeholder="הזן הכנסה בפועל"
              className="text-base md:text-lg font-medium flex-1"
            />
            {currentPlan?.expected_income && (
              <div className="text-sm text-gray-500">תכנון: ₪{currentPlan.expected_income.toLocaleString()}</div>
            )}
          </div>
          {trackingData.actual_income > 0 && currentPlan?.expected_income > 0 && (
            <div className={`mt-2 text-sm ${trackingData.actual_income >= currentPlan.expected_income ? 'text-green-600' : 'text-amber-600'}`}>
              {trackingData.actual_income >= currentPlan.expected_income
                ? `+₪${(trackingData.actual_income - currentPlan.expected_income).toLocaleString()} מעל התכנון`
                : `-₪${(currentPlan.expected_income - trackingData.actual_income).toLocaleString()} מתחת לתכנון`
              }
            </div>
          )}
        </CardContent>
      </Card>

      {/* Credit Payments Section */}
      <Card className="border-2 border-purple-200 bg-purple-50/30">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-purple-700">
              <CreditCard className="w-5 h-5 text-purple-600" />
              תשלומים באשראי
            </CardTitle>
            <Button size="sm" onClick={() => setShowCreditDialog(true)} className="bg-purple-600 hover:bg-purple-700 text-white">
              <Plus className="w-4 h-4 ml-1" />הוסף
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {(trackingData.credit_payments || []).length === 0 ? (
            <p className="text-slate-400 text-sm text-center py-2">אין תשלומים באשראי פעילים</p>
          ) : (
            <div className="space-y-2">
              {(trackingData.credit_payments || []).map(p => {
                const remaining = (p.total_installments || 1) - (p.paid_installments || 0);
                const isActive = remaining > 0;
                return (
                  <div key={p.id} className={`flex items-center justify-between rounded-lg border px-3 py-2 ${isActive ? 'bg-white border-purple-100' : 'bg-slate-50 border-slate-100 opacity-60'}`}>
                    <div>
                      <span className="font-medium text-slate-800 text-sm">{p.category}</span>
                      <span className="text-xs text-slate-400 mr-2">
                        תשלום {(p.paid_installments || 0) + 1} מתוך {p.total_installments}
                        {' '}&bull; נותרו {remaining} תשלומים
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-purple-700">₪{(p.monthly_amount || 0).toLocaleString()}/חודש</span>
                      <button onClick={() => removeCreditPayment(p.id)} className="text-slate-300 hover:text-red-500">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
              <div className="pt-2 border-t border-purple-100">
                <div className="flex justify-between text-sm font-semibold">
                  <span className="text-purple-700">סה"כ תשלומי אשראי חודשיים:</span>
                  <span className="text-purple-700">₪{creditTotal.toLocaleString()}</span>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      </div>

      {/* Summary Cards */}
      <div className="grid md:grid-cols-2 gap-4">
        <Card className="border-2 border-slate-300">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="font-medium text-slate-700">סה"כ הוצאות</span>
              <div className="flex items-center gap-2">
                <span className="font-bold text-orange-600">₪{totalActual.toLocaleString()}</span>
                {plannedTotal > 0 && <>
                  <span className="text-slate-400">/</span>
                  <span className="font-bold text-blue-600">₪{plannedTotal.toLocaleString()}</span>
                </>}
              </div>
            </div>
            {plannedTotal > 0 && (
              <>
                <Progress value={Math.min(100, Math.round((totalActual / plannedTotal) * 100))} className="h-2" />
                <div className="flex justify-between mt-1 text-sm">
                  <span className={totalActual > plannedTotal ? 'text-red-600' : 'text-slate-500'}>
                    {Math.round((totalActual / plannedTotal) * 100)}% נוצל
                  </span>
                  {totalActual > plannedTotal && <span className="text-red-600">חריגה!</span>}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="border-2 border-purple-200">
          <CardContent className="p-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-slate-500">מהוצאות</p>
                <p className="font-bold text-orange-600">₪{totalExpensesFromTable.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">תשלומי אשראי</p>
                <p className="font-bold text-purple-600">₪{creditTotal.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">הכנסה</p>
                <p className="font-bold text-green-600">₪{trackingData.actual_income.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">נשאר</p>
                <p className={`font-bold ${trackingData.actual_income - totalActual >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  ₪{(trackingData.actual_income - totalActual).toLocaleString()}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recommendations */}
      {recommendations.length > 0 && (
        <Card className="border-0 shadow-lg">
          <CardContent className="space-y-2 pt-4">
            {recommendations.map((rec, idx) => (
              <div key={idx} className={`p-3 rounded-xl flex items-start gap-3 ${rec.type === 'warning' ? 'bg-amber-50 border border-amber-200' : 'bg-green-50 border border-green-200'}`}>
                {rec.type === 'warning' && <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />}
                {rec.type === 'success' && <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />}
                <span className={`text-sm ${rec.type === 'warning' ? 'text-amber-700' : 'text-green-700'}`}>{rec.message}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Expense Table */}
      <ExpenseTrackingTable
        expenses={categoryExpenses}
        selectedWeek={selectedWeek}
        onChange={handleExpenseTableChange}
        isItemFixed={isItemFixed}
        onToggleFixed={handleToggleFixed}
        onAddCustomItem={handleAddCustomItem}
      />

      {/* Credit Payment Dialog */}
      <Dialog open={showCreditDialog} onOpenChange={setShowCreditDialog}>
        <DialogContent dir="rtl" className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-purple-600" />
              הוסף תשלום באשראי
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>קטגוריה / שם ההוצאה</Label>
              <div className="flex gap-2 mb-1">
                <button
                  type="button"
                  onClick={() => { setCreditNameMode('list'); setCreditForm(p => ({ ...p, category: '' })); }}
                  className={`flex-1 text-xs py-1.5 rounded-lg font-medium transition-colors ${creditNameMode === 'list' ? 'bg-purple-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  בחירה מרשימה
                </button>
                <button
                  type="button"
                  onClick={() => { setCreditNameMode('free'); setCreditForm(p => ({ ...p, category: '' })); }}
                  className={`flex-1 text-xs py-1.5 rounded-lg font-medium transition-colors ${creditNameMode === 'free' ? 'bg-purple-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  טקסט חופשי
                </button>
              </div>
              {creditNameMode === 'list' ? (
                <ResponsiveSelect
                  value={creditForm.category}
                  onValueChange={v => setCreditForm(p => ({ ...p, category: v }))}
                  placeholder="בחר קטגוריה"
                  title="קטגוריית הוצאה"
                  options={EXPENSE_CATEGORIES.flatMap(cat => [
                    { value: `__h_${cat.key}`, label: cat.label, disabled: true },
                    ...cat.items.map(item => ({ value: item, label: item })),
                  ])}
                />
              ) : (
                <Input
                  value={creditForm.category}
                  onChange={e => setCreditForm(p => ({ ...p, category: e.target.value }))}
                  placeholder="הקלד שם הוצאה..."
                  dir="rtl"
                />
              )}
            </div>
            <div className="space-y-2">
              <Label>סכום כולל של הרכישה (₪)</Label>
              <FormattedNumberInput value={creditForm.total_amount} onChange={val => setCreditForm(p => ({ ...p, total_amount: val }))} placeholder="0" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>סה"כ תשלומים</Label>
                <Input type="number" value={creditForm.total_installments} onChange={e => setCreditForm(p => ({ ...p, total_installments: e.target.value }))} placeholder="12" dir="ltr" />
              </div>
              <div className="space-y-2">
                <Label>תשלומים שירדו עד כה</Label>
                <Input type="number" value={creditForm.paid_installments} onChange={e => setCreditForm(p => ({ ...p, paid_installments: e.target.value }))} placeholder="0" dir="ltr" />
              </div>
            </div>
            {creditForm.total_amount && creditForm.total_installments && (
              <div className="bg-purple-50 rounded-lg p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-purple-700">תשלום חודשי:</span>
                  <span className="font-bold text-purple-800">₪{Math.round(parseFloat(creditForm.total_amount) / parseInt(creditForm.total_installments)).toLocaleString()}</span>
                </div>
                <div className="flex justify-between mt-1">
                  <span className="text-purple-700">תשלומים נותרים:</span>
                  <span className="font-bold text-purple-800">{Math.max(0, parseInt(creditForm.total_installments) - parseInt(creditForm.paid_installments || 0))}</span>
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowCreditDialog(false)}>ביטול</Button>
              <Button onClick={addCreditPayment} disabled={!creditForm.category || !creditForm.total_amount || !creditForm.total_installments} className="bg-purple-600 hover:bg-purple-700">
                הוסף תשלום
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Manual Expense Dialog */}
      <Dialog open={showManualDialog} onOpenChange={setShowManualDialog}>
        <DialogContent dir="rtl" className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PenLine className="w-5 h-5 text-green-600" />
              עדכון הוצאה ידנית
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>קטגוריה</Label>
              <ResponsiveSelect
                value={manualForm.catKey}
                onValueChange={v => setManualForm(p => ({ ...p, catKey: v, item: '' }))}
                placeholder="בחר קטגוריה"
                title="קטגוריה"
                options={EXPENSE_CATEGORIES.map(cat => ({ value: cat.key, label: cat.label }))}
              />
            </div>
            {manualForm.catKey && (
              <div className="space-y-2">
                <Label>סעיף</Label>
                <ResponsiveSelect
                  value={manualForm.item}
                  onValueChange={v => setManualForm(p => ({ ...p, item: v }))}
                  placeholder="בחר סעיף"
                  title="סעיף"
                  options={(EXPENSE_CATEGORIES.find(c => c.key === manualForm.catKey)?.items || []).map(item => ({ value: item, label: item }))}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label>סכום להוסיף (₪)</Label>
              <FormattedNumberInput
                value={manualForm.amount}
                onChange={val => setManualForm(p => ({ ...p, amount: val }))}
                placeholder="0"
              />
              {manualForm.item && getItemWeekAmount(categoryExpenses[manualForm.catKey]?.[manualForm.item], selectedWeek) > 0 && (
                <p className="text-xs text-slate-500">
                  סכום נוכחי בשבוע {selectedWeek}: ₪{getItemWeekAmount(categoryExpenses[manualForm.catKey]?.[manualForm.item], selectedWeek).toLocaleString()} — יתווסף לסכום הקיים
                </p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowManualDialog(false)}>ביטול</Button>
              <Button onClick={addManualExpense} disabled={!manualForm.catKey || !manualForm.item || !manualForm.amount} className="bg-green-600 hover:bg-green-700">
                הוסף הוצאה
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <ImageCreditImport
        open={showImageImportDialog}
        onOpenChange={setShowImageImportDialog}
        mode="tracking"
        onApply={(items) => {
          const newCatExpenses = { ...categoryExpenses };
          items.forEach(item => {
            let catKey = 'misc';
            for (const cat of EXPENSE_CATEGORIES) {
              if (cat.items.includes(item.category)) { catKey = cat.key; break; }
            }
            if (!newCatExpenses[catKey]) newCatExpenses[catKey] = {};
            const currentEntry = newCatExpenses[catKey][item.category];
            const currentWeekAmount = getItemWeekAmount(currentEntry, selectedWeek);
            newCatExpenses[catKey][item.category] = setItemWeekAmount(currentEntry, selectedWeek, currentWeekAmount + item.amount);
          });
          handleExpenseTableChange(newCatExpenses);
        }}
      />

      <PDFExpenseImport
        open={showPDFImportDialog}
        onOpenChange={setShowPDFImportDialog}
        onApply={(items) => {
          const newCatExpenses = { ...categoryExpenses };
          items.forEach(item => {
            let catKey = 'misc';
            for (const cat of EXPENSE_CATEGORIES) {
              if (cat.items.includes(item.category)) { catKey = cat.key; break; }
            }
            if (!newCatExpenses[catKey]) newCatExpenses[catKey] = {};
            const currentEntry = newCatExpenses[catKey][item.category];
            const currentWeekAmount = getItemWeekAmount(currentEntry, selectedWeek);
            newCatExpenses[catKey][item.category] = setItemWeekAmount(currentEntry, selectedWeek, currentWeekAmount + item.amount);
          });
          handleExpenseTableChange(newCatExpenses);
        }}
      />

      <CsvTrackingImport
        open={showCsvImportDialog}
        onOpenChange={setShowCsvImportDialog}
        cycleStart={cycleStart}
        onApply={applyTrackingImport}
      />
    </div>
  );
}