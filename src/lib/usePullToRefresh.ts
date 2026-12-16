import { useCallback, useRef, useState } from 'react';

interface PullToRefreshOptions {
  onRefresh: () => Promise<unknown> | void;
  thresholdPx?: number;
}

/**
 * Lightweight mobile pull-to-refresh gesture active only when scrolled to the top (scrollY <= 2).
 */
export function usePullToRefresh({ onRefresh, thresholdPx = 68 }: PullToRefreshOptions) {
  const startYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (refreshing || window.scrollY > 2 || e.touches.length !== 1) return;
      startYRef.current = e.touches[0].clientY;
    },
    [refreshing]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (startYRef.current === null || refreshing) return;
      const delta = e.touches[0].clientY - startYRef.current;
      if (delta > 0 && window.scrollY <= 2) {
        setPullDistance(Math.min(delta * 0.45, thresholdPx + 24));
      } else {
        setPullDistance(0);
      }
    },
    [refreshing, thresholdPx]
  );

  const onTouchEnd = useCallback(async () => {
    const dist = pullDistance;
    startYRef.current = null;
    if (dist >= thresholdPx && !refreshing) {
      setRefreshing(true);
      setPullDistance(44);
      try {
        await onRefresh();
      } finally {
        setRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  }, [pullDistance, thresholdPx, refreshing, onRefresh]);

  return {
    pullDistance,
    refreshing,
    readyToRelease: pullDistance >= thresholdPx,
    bind: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
    },
  };
}
