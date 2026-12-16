import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDebouncedSave } from '../useDebouncedSave';

describe('useDebouncedSave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces rapid edits and transitions saving -> saved after 400ms', async () => {
    const saveFn = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useDebouncedSave(saveFn, 400));

    expect(result.current.status).toBe('idle');

    act(() => {
      result.current.scheduleSave('draft 1');
      result.current.scheduleSave('draft 2');
      result.current.scheduleSave('final draft');
    });

    expect(result.current.status).toBe('saving');
    expect(saveFn).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(saveFn).toHaveBeenCalledWith('final draft');
    expect(result.current.status).toBe('saved');

    act(() => {
      vi.advanceTimersByTime(2300);
    });
    expect(result.current.status).toBe('idle');
  });

  it('sets error status when autosave fails', async () => {
    const saveFn = vi.fn().mockRejectedValue(new Error('network down'));
    const { result } = renderHook(() => useDebouncedSave(saveFn, 400));

    await act(async () => {
      await result.current.flushNow('note');
    });

    expect(result.current.status).toBe('error');
  });
});
