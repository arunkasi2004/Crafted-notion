import type { UserRole } from './supabase';

export const ALL_ROLES: readonly UserRole[] = [
  'owner',
  'manager',
  'designer',
  'site_engineer',
];

export const STUDIO_ADMIN_ROLES: readonly UserRole[] = ['owner', 'manager', 'accountant'];
export const DESIGN_TEAM_ROLES: readonly UserRole[] = ['owner', 'manager', 'designer'];
export const ORDERS_TEAM_ROLES: readonly UserRole[] = ['owner', 'manager', 'designer', 'accountant'];
export const REPORTS_TEAM_ROLES: readonly UserRole[] = ['owner', 'manager', 'designer', 'accountant'];
export const OWNER_ONLY_ROLES: readonly UserRole[] = ['owner'];

export interface NavItemConfig {
  to: string;
  label: string;
  allowedRoles: readonly UserRole[];
}

export const SIDEBAR_NAV_RULES: readonly NavItemConfig[] = [
  { to: '/today', label: 'Today', allowedRoles: ALL_ROLES },
  { to: '/leads', label: 'Leads', allowedRoles: DESIGN_TEAM_ROLES },
  { to: '/projects', label: 'Projects', allowedRoles: ALL_ROLES },
  { to: '/clients', label: 'Clients', allowedRoles: DESIGN_TEAM_ROLES },
  { to: '/orders', label: 'Orders', allowedRoles: ORDERS_TEAM_ROLES },
  { to: '/reports', label: 'Reports', allowedRoles: REPORTS_TEAM_ROLES },
  { to: '/settings', label: 'Settings', allowedRoles: OWNER_ONLY_ROLES },
];

export function canAccessPath(role: UserRole | null | undefined, pathname: string): boolean {
  if (!role) return false;
  if (pathname === '/' || pathname.startsWith('/today')) return true;
  if (pathname.startsWith('/visits/')) return true;
  if (pathname.startsWith('/tasks')) return true;
  if (pathname.startsWith('/hr')) return true;
  if (pathname.startsWith('/proposals/')) {
    return STUDIO_ADMIN_ROLES.includes(role);
  }
  if (pathname.startsWith('/projects/') && pathname.includes('/proposals/')) {
    return STUDIO_ADMIN_ROLES.includes(role);
  }
  if (pathname.startsWith('/projects')) return true;
  if (pathname.startsWith('/leads')) return DESIGN_TEAM_ROLES.includes(role);
  if (pathname.startsWith('/clients')) return DESIGN_TEAM_ROLES.includes(role);
  if (pathname.startsWith('/orders')) return ORDERS_TEAM_ROLES.includes(role);
  if (pathname.startsWith('/reports')) return REPORTS_TEAM_ROLES.includes(role);
  if (pathname.startsWith('/accounts')) return STUDIO_ADMIN_ROLES.includes(role);
  if (pathname.startsWith('/settings')) return role === 'owner';
  return false;
}
