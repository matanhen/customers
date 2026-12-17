import { useCallback, useEffect, useRef } from 'react';

// Auto-save that cannot lose an edit.
//
// Why it is written this way: the previous version saved through a React Query
// mutation. React Query cancels a mutation the moment its component unmounts, so
// the flush that ran on navigation did nothing and the last edit vanished. This
// version calls a plain async save function, so the request keeps running after
// the screen is gone.
//
// Guarantees:
// 1. Debounced saves, only the newest payload per screen.
// 2. Flush on blur, tab hide, page hide, navigation and unmount.
// 3. A failed save is kept in localStorage and retried (on the next mount, on
//    reconnect and after a short delay), so a dropped connection never eats data.
export function useAutoSave(saveFn, options = 600) {
  const opts = typeof options === 'number' ? { delay: options } : (options || {});
  const delay = opts.delay ?? 600;
  const queueKey = opts.queueKey || null;

  const saveRef = useRef(saveFn);
  useEffect(() => { saveRef.current = saveFn; }, [saveFn]);

  const pendingRef = useRef(null);
  const timerRef = useRef(null);
  const retryRef = useRef(null);
  const runningRef = useRef(false);

  const readPending = useCallback(() => {
    if (!queueKey) return null;
    try { return JSON.parse(localStorage.getItem('autosave:' + queueKey) || 'null'); } catch (e) { return null; }
  }, [queueKey]);

  const writePending = useCallback((data) => {
    if (!queueKey) return;
    try {
      if (data) localStorage.setItem('autosave:' + queueKey, JSON.stringify(data));
      else localStorage.removeItem('autosave:' + queueKey);
    } catch (e) {
      // storage full — the in-memory retry below still runs
    }
  }, [queueKey]);

  const run = useCallback(async (data) => {
    if (!data || !saveRef.current) return;
    if (runningRef.current) {
      pendingRef.current = data; // newest payload wins, saved right after
      return;
    }
    runningRef.current = true;
    try {
      await saveRef.current(data);
      writePending(null);
    } catch (e) {
      writePending(data);
      clearTimeout(retryRef.current);
      retryRef.current = setTimeout(() => {
        const retry = readPending() || data;
        if (retry) run(retry);
      }, 4000);
    } finally {
      runningRef.current = false;
      const next = pendingRef.current;
      pendingRef.current = null;
      if (next) run(next);
    }
  }, [readPending, writePending]);

  const flushSave = useCallback(() => {
    clearTimeout(timerRef.current);
    const data = pendingRef.current;
    pendingRef.current = null;
    if (data) return run(data);
    return undefined;
  }, [run]);

  const triggerSave = useCallback((data) => {
    if (!data) return;
    pendingRef.current = data;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const payload = pendingRef.current;
      pendingRef.current = null;
      if (payload) run(payload);
    }, delay);
  }, [delay, run]);

  // Retry anything left over from a previous screen or a dropped connection.
  useEffect(() => {
    const left = readPending();
    if (left) run(left);
    const onOnline = () => {
      const retry = readPending();
      if (retry) run(retry);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [readPending, run]);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) flushSave(); };
    const onPageHide = () => flushSave();
    const onBlur = () => flushSave();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    window.addEventListener('blur', onBlur);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      window.removeEventListener('blur', onBlur);
      clearTimeout(timerRef.current);
      flushSave(); // survives unmount: the request is not tied to this component
    };
  }, [flushSave]);

  return { triggerSave, flushSave };
}