import { QueryClient } from '@tanstack/react-query';

export const QUERY_STALE = {
  /** Reference catalogs that rarely change mid-session (settings, lookups, team, vendors, products). */
  REFERENCE: 15 * 60_000,
  /** Operational workspace lists kept fresh by Realtime & optimistic writes. */
  OPERATIONAL: 30_000,
  /** High-churn live feeds (notifications, active proposals). */
  LIVE: 15_000,
} as const;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: QUERY_STALE.OPERATIONAL,
      gcTime: 15 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: 1,
    },
  },
});
