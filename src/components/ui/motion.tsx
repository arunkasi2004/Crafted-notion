import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { prefersReducedMotion } from '@/lib/viewTransition';
import { cn } from '@/lib/utils';

/** Subtle 8px fade-slide entrance for route views (transform + opacity only). */
export function PageTransition({
  routeKey,
  children,
  className,
}: {
  routeKey: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div key={routeKey} className={cn('cn-page-enter', className)}>
      {children}
    </div>
  );
}

/** Short one-shot count-up for summary tiles (~200ms). Skips immediately under reduced motion. */
export function CountUpNumber({
  value,
  formatter,
  durationMs = 200,
}: {
  value: number;
  formatter?: (n: number) => string;
  durationMs?: number;
}) {
  const [display, setDisplay] = useState(value);
  const animatedOnceRef = useRef(false);

  useEffect(() => {
    if (animatedOnceRef.current || prefersReducedMotion() || value === 0) {
      setDisplay(value);
      return;
    }
    animatedOnceRef.current = true;
    const start = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(value * eased);
      if (progress < 1) {
        raf = requestAnimationFrame(step);
      } else {
        setDisplay(value);
      }
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs]);

  const rounded = Number.isInteger(value) ? Math.round(display) : display;
  return <>{formatter ? formatter(rounded) : rounded}</>;
}

/** Accessible tablist with GPU transform-only sliding indicator bar. */
export function SlidingTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  onPrefetch,
  ariaLabel = 'Sections',
  getLabel,
}: {
  tabs: readonly T[];
  activeTab: T;
  onChange: (tab: T) => void;
  onPrefetch?: (tab: T) => void;
  ariaLabel?: string;
  getLabel?: (tab: T) => string;
}) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const btnRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const [indicator, setIndicator] = useState({ x: 0, w: 0, ready: false });

  useLayoutEffect(() => {
    const el = btnRefs.current.get(activeTab);
    const list = listRef.current;
    if (!el || !list) return;
    setIndicator({
      x: el.offsetLeft,
      w: el.offsetWidth,
      ready: true,
    });
  }, [activeTab, tabs]);

  return (
    <nav aria-label={ariaLabel} className="relative border-b border-border">
      <ul ref={listRef} className="no-scrollbar relative flex gap-4 overflow-x-auto snap-x sm:gap-6" role="tablist">
        {tabs.map((tab) => {
          const active = activeTab === tab;
          return (
            <li key={tab}>
              <button
                ref={(node) => {
                  if (node) btnRefs.current.set(tab, node);
                  else btnRefs.current.delete(tab);
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onMouseEnter={() => onPrefetch?.(tab)}
                onFocus={() => onPrefetch?.(tab)}
                onClick={() => onChange(tab)}
                className={cn(
                  'inline-flex min-h-[44px] whitespace-nowrap items-center px-1 py-2 text-base font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {getLabel ? getLabel(tab) : tab}
              </button>
            </li>
          );
        })}
        {indicator.ready && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-0.5 origin-left rounded-full bg-primary transition-transform duration-200 ease-out"
            style={{
              width: '1px',
              transform: `translate3d(${indicator.x}px, 0, 0) scaleX(${indicator.w})`,
            }}
          />
        )}
      </ul>
    </nav>
  );
}
