import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { useRbac } from '@/features/rbac/rbacContextDef';
import type { PermissionAction } from '@/features/rbac/schemas';
import type { UserRole } from '@/lib/supabase';
import { useAuth } from './authContext';

function RouteLoadingSkeleton() {
  return (
    <div className="min-h-screen bg-background p-6 md:p-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <Skeleton className="h-12 w-56" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <RouteLoadingSkeleton />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

export function RoleRoute({
  allowedRoles,
  area,
  action = 'view',
  children,
}: {
  allowedRoles: readonly UserRole[];
  area?: string;
  action?: PermissionAction;
  children: ReactNode;
}) {
  const { profile, loading } = useAuth();
  const { can, effectiveRole } = useRbac();

  if (loading) {
    return <RouteLoadingSkeleton />;
  }

  const activeRole = effectiveRole ?? profile?.role;
  const hasPermissionAccess = area ? can(area, action) : false;
  const hasLegacyAccess = activeRole ? allowedRoles.includes(activeRole) : false;

  if (!activeRole || (!hasPermissionAccess && !hasLegacyAccess)) {
    return <Navigate to="/today" replace />;
  }

  return <>{children}</>;
}
