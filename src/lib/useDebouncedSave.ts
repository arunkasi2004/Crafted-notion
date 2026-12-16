import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Schedules a non-blocking autosave after `delayMs` (~400ms) of inactivity.
 * Never blocks typing and cancels stale timers cleanly on unmount.
 */
export function useDebouncedSave<T>(
  saveFn: (value: T) => Promise<unknown>,
  delayMs = 400
) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const saveFnRef = useRef(saveFn);
  saveFnRef.current = saveFn;

  const timerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const pendingValueRef = useRef<{ hasValue: boolean; value?: T }>({ hasValue: false });
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const execute = useCallback(async (val: T) => {
    if (!mountedRef.current) return;
    setStatus('saving');
    try {
      await saveFnRef.current(val);
      if (!mountedRef.current) return;
      setStatus('saved');
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setStatus('idle');
      }, 2200);
    } catch {
      if (!mountedRef.current) return;
      setStatus('error');
    }
  }, []);

  const scheduleSave = useCallback(
    (value: T) => {
      pendingValueRef.current = { hasValue: true, value };
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
      setStatus('saving');
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const pending = pendingValueRef.current;
        pendingValueRef.current = { hasValue: false };
        if (pending.hasValue) {
          void execute(pending.value as T);
        }
      }, delayMs);
    },
    [delayMs, execute]
  );

  const flushNow = useCallback(
    async (explicitValue?: T) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (explicitValue !== undefined) {
        pendingValueRef.current = { hasValue: false };
        await execute(explicitValue);
        return;
      }
      if (pendingValueRef.current.hasValue) {
        const val = pendingValueRef.current.value as T;
        pendingValueRef.current = { hasValue: false };
        await execute(val);
      }
    },
    [execute]
  );

  const resetStatus = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    pendingValueRef.current = { hasValue: false };
    setStatus('idle');
  }, []);

  return { status, scheduleSave, flushNow, resetStatus };
}
