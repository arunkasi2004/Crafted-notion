import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Listens for service worker updates and displays a calm non-destructive toast
 * letting the user apply the update without losing in-progress edits.
 */
export function PwaUpdateToast() {
  const shownRef = useRef(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    if (!needRefresh || shownRef.current) return;
    shownRef.current = true;

    toast('App update available', {
      description: 'Refresh when ready to load the latest studio update.',
      duration: Infinity,
      action: {
        label: 'Refresh',
        onClick: () => {
          void updateServiceWorker(true);
        },
      },
    });
  }, [needRefresh, updateServiceWorker]);

  return null;
}
