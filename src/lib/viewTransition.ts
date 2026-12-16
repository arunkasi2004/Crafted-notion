import type { NavigateOptions, To } from 'react-router-dom';
import { flushSync } from 'react-dom';

type NavigateFn = (to: To, options?: NavigateOptions) => void;

type ViewTransitionDocument = Document & {
  startViewTransition?: (cb: () => void) => { finished: Promise<void> };
};

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Navigates using the native View Transitions API when available and motion is allowed,
 * falling back cleanly to normal React Router navigation otherwise.
 */
export function navigateWithTransition(
  navigate: NavigateFn,
  to: To,
  options?: NavigateOptions
): void {
  const doc = typeof document !== 'undefined' ? (document as ViewTransitionDocument) : null;
  if (!doc?.startViewTransition || prefersReducedMotion()) {
    navigate(to, options);
    return;
  }

  doc.startViewTransition(() => {
    flushSync(() => {
      navigate(to, options);
    });
  });
}
