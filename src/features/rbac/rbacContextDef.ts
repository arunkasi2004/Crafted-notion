import { createContext, useContext } from 'react';
import type { UserRole } from '@/lib/supabase';
import type { EffectivePermissionsPayload, PermissionAction } from './schemas';

export interface RbacContextValue {
  effective: EffectivePermissionsPayload | null | undefined;
  effectiveRole: UserRole | null | undefined;
  viewAsUserId: string | null;
  setViewAsUserId: (userId: string | null) => void;
  isViewingAs: boolean;
  can: (area: string, action: PermissionAction) => boolean;
}

export const RbacContext = createContext<RbacContextValue>({
  effective: null,
  effectiveRole: null,
  viewAsUserId: null,
  setViewAsUserId: () => undefined,
  isViewingAs: false,
  can: () => false,
});

export function useRbac() {
  return useContext(RbacContext);
}
