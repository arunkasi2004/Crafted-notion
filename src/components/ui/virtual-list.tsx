import { useRef, type ReactNode } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Button } from './button';

interface VirtualListProps<T> {
  items: T[];
  estimateSize: number;
  getItemKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  virtualizeThreshold?: number;
  maxHeightClassName?: string;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  onLoadMore?: () => void;
}

/**
 * Renders small lists naturally in the flow and automatically switches to @tanstack/react-virtual
 * above `virtualizeThreshold` rows so 50–5000+ item lists stay at 60 fps.
 */
export function VirtualList<T>({
  items,
  estimateSize,
  getItemKey,
  renderItem,
  virtualizeThreshold = 30,
  maxHeightClassName = 'h-[65vh]',
  hasNextPage,
  isFetchingNextPage,
  onLoadMore,
}: VirtualListProps<T>) {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const shouldVirtualize = items.length > virtualizeThreshold;

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan: 6,
    enabled: shouldVirtualize,
  });

  const footer =
    hasNextPage && onLoadMore ? (
      <div className="flex justify-center pt-3">
        <Button
          type="button"
          variant="outline"
          disabled={isFetchingNextPage}
          onClick={onLoadMore}
        >
          {isFetchingNextPage ? 'Loading more…' : 'Load 50 more'}
        </Button>
      </div>
    ) : null;

  if (!shouldVirtualize) {
    return (
      <div>
        <div className="space-y-3">
          {items.map((item, idx) => (
            <div key={getItemKey(item, idx)}>{renderItem(item, idx)}</div>
          ))}
        </div>
        {footer}
      </div>
    );
  }

  return (
    <div>
      <div
        ref={parentRef}
        className={`${maxHeightClassName} overflow-y-auto rounded-lg pr-1`}
      >
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: '100%',
            position: 'relative',
          }}
        >
          {virtualizer.getVirtualItems().map((vRow) => {
            const item = items[vRow.index];
            return (
              <div
                key={getItemKey(item, vRow.index)}
                data-index={vRow.index}
                ref={virtualizer.measureElement}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translate3d(0, ${vRow.start}px, 0)`,
                  paddingBottom: '12px',
                }}
              >
                {renderItem(item, vRow.index)}
              </div>
            );
          })}
        </div>
      </div>
      {footer}
    </div>
  );
}
