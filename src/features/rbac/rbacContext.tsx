import { useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '@/features/auth/authContext';
import { useEffectivePermissions } from './hooks';
import { RbacContext, type RbacContextValue } from './rbacContextDef';
import { hasAreaPermission } from './schemas';

export function RbacProvider({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const [viewAsUserId, setViewAsUserId] = useState<string | null>(null);
  const canSimulate = profile?.role === 'owner';
  const activeTargetId =
    canSimulate && viewAsUserId && viewAsUserId !== user?.id ? viewAsUserId : null;
  const { data: effective } = useEffectivePermissions(activeTargetId);

  const value = useMemo<RbacContextValue>(() => {
    const effectiveRole = effective?.legacy_role ?? profile?.role;
    const isViewingAs = Boolean(activeTargetId);
    return {
      effective,
      effectiveRole,
      viewAsUserId: activeTargetId,
      setViewAsUserId: (id) => {
        if (canSimulate) setViewAsUserId(id);
      },
      isViewingAs,
      can: (area, action) => {
        if (isViewingAs && action !== 'view') return false;
        return hasAreaPermission(effective, effectiveRole, area, action);
      },
    };
  }, [activeTargetId, canSimulate, effective, profile?.role]);

  return <RbacContext.Provider value={value}>{children}</RbacContext.Provider>;
}
