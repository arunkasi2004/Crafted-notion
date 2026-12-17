import type { InfiniteData } from '@tanstack/react-query';

/**
 * Safely transforms either a flat array cache (`T[]`) or a TanStack Query
 * `InfiniteData<T[]>` paged cache without assuming `old.map` exists.
 */
export function patchListOrInfiniteCache<T>(
  old: unknown,
  updater: (items: T[]) => T[]
): unknown {
  if (old == null) return old;
  if (Array.isArray(old)) {
    return updater(old as T[]);
  }
  if (
    typeof old === 'object' &&
    'pages' in old &&
    Array.isArray((old as InfiniteData<T[]>).pages)
  ) {
    const inf = old as InfiniteData<T[]>;
    return {
      ...inf,
      pages: inf.pages.map((page) => (Array.isArray(page) ? updater(page) : page)),
    };
  }
  return old;
}
