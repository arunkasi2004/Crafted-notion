import { z } from 'zod';
import type { UserRole } from '@/lib/supabase';

export const PERMISSION_ACTIONS = ['view', 'add', 'edit', 'approve', 'export'] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const RECORD_SCOPES = ['own', 'assigned', 'all'] as const;
export type RecordScope = (typeof RECORD_SCOPES)[number];

export const APPROVAL_DOC_KINDS = [
  'vendor_bill',
  'purchase_order',
  'discount',
  'expense_claim',
] as const;
export type ApprovalDocKind = (typeof APPROVAL_DOC_KINDS)[number];

export interface RoleRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  is_system: boolean;
  record_scope: RecordScope;
  can_see_cost_margin: boolean;
  can_see_salaries: boolean;
  can_see_bank_details: boolean;
  can_close_periods: boolean;
  can_manage_users: boolean;
  active: boolean;
}

export interface PermissionRow {
  id: string;
  area: string;
  action: PermissionAction;
  description: string;
  sort_order: number;
}

export interface RolePermissionRow {
  id: string;
  role_id: string;
  permission_id: string;
  allowed: boolean;
}

export interface UserRoleRow {
  id: string;
  user_id: string;
  role_id: string;
  expires_at: string | null;
}

export interface ApprovalLimitRow {
  id: string;
  role_id: string;
  doc_kind: ApprovalDocKind;
  max_amount: number | null;
}

export interface EffectivePermissionsPayload {
  user_id: string;
  full_name: string;
  legacy_role: UserRole;
  roles: Array<{
    id: string;
    slug: string;
    name: string;
    record_scope: RecordScope;
    expires_at: string | null;
  }>;
  flags: {
    can_see_cost_margin: boolean;
    can_see_salaries: boolean;
    can_see_bank_details: boolean;
    can_close_periods: boolean;
    can_manage_users: boolean;
    record_scope: string;
  };
  permissions: Record<string, boolean>;
  approval_limits: Partial<Record<ApprovalDocKind, number | null>>;
}

export interface V22Features {
  rbac_editor?: boolean;
  grouped_nav?: boolean;
  hr_module?: boolean;
  payroll_module?: boolean;
  tally_mode?: boolean;
  designer_workspace?: boolean;
}

export const V22_FEATURE_SWITCHES: Array<{
  key: keyof Required<V22Features>;
  label: string;
  description: string;
}> = [
  {
    key: 'rbac_editor',
    label: 'Flexible Role & Permission Matrix (Phase 15)',
    description: 'Enable custom roles, area-action grid, rupee approval limits, and View-As simulator.',
  },
  {
    key: 'grouped_nav',
    label: 'Grouped 7-Item App Menu (Section 26.1)',
    description:
      'Group navigation into Today, Sales, Projects, Purchases, Accounts, HR, and More (all existing links stay active).',
  },
  {
    key: 'hr_module',
    label: 'HR, Leave & Expense Claims (Phase 16)',
    description: 'Show HR people directory, leave balances, and expense claims once deployed.',
  },
  {
    key: 'payroll_module',
    label: 'Payroll & Statutory Runs (Phase 17)',
    description: 'Keep disabled until your studio accountant verifies statutory rates.',
  },
  {
    key: 'tally_mode',
    label: 'Tally Shortcuts & XML Export (Phase 18)',
    description: 'Enable F4–F9 voucher hotkeys, inline ledger creation, and Tally XML export.',
  },
  {
    key: 'designer_workspace',
    label: 'Room-First Designer Workspace (Phase 18)',
    description: 'Enable visual room-first workflow and mobile 4-button site kit.',
  },
];

export const customRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name is required').max(40),
  description: z.string().trim().max(160).optional(),
  record_scope: z.enum(RECORD_SCOPES),
});

export function slugifyRoleName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

/** Check whether an effective permission map allows `area.action`, falling back cleanly for legacy built-in roles. */
export function hasAreaPermission(
  effective: EffectivePermissionsPayload | null | undefined,
  legacyRole: UserRole | null | undefined,
  area: string,
  action: PermissionAction
): boolean {
  if (effective?.permissions && Object.keys(effective.permissions).length > 0) {
    return Boolean(effective.permissions[`${area}.${action}`]);
  }

  if (!legacyRole) return false;
  if (legacyRole === 'owner') return true;

  if (legacyRole === 'manager') {
    if (area === 'settings' || area === 'team_roles' || area === 'audit_log' || area === 'hr_payroll') {
      return false;
    }
    if (area === 'hr_employees') return action === 'view' || action === 'export';
    if (area === 'hr_attendance_leave' || area === 'hr_claims') {
      return action === 'view' || action === 'approve' || action === 'export';
    }
    return true;
  }

  if (legacyRole === 'designer') {
    if (
      [
        'today',
        'leads',
        'clients',
        'projects',
        'site_visits',
        'proposals',
        'boards',
        'schedule',
        'estimating_boq',
      ].includes(area)
    ) {
      return action !== 'approve';
    }
    if (area === 'site_ops') return true;
    if (['vendors_products', 'purchase_orders', 'deliveries', 'invoices_budgets'].includes(area)) {
      return action === 'view';
    }
    if (area === 'reports') return action === 'view' || action === 'export';
    if (area === 'hr_employees' || area === 'hr_payroll') return action === 'view';
    if (area === 'hr_attendance_leave') return action === 'view' || action === 'add';
    if (area === 'hr_claims') return action === 'view' || action === 'add' || action === 'edit';
    return false;
  }

  if (legacyRole === 'site_engineer') {
    if (area === 'today') return action === 'view' || action === 'add' || action === 'edit';
    if (['projects', 'boards', 'estimating_boq'].includes(area)) return action === 'view';
    if (['site_visits', 'deliveries', 'schedule', 'site_ops'].includes(area)) {
      return action === 'view' || action === 'add' || action === 'edit';
    }
    if (area === 'hr_employees' || area === 'hr_payroll') return action === 'view';
    if (area === 'hr_attendance_leave') return action === 'view' || action === 'add';
    if (area === 'hr_claims') return action === 'view' || action === 'add' || action === 'edit';
    return false;
  }

  if (legacyRole === 'accountant') {
    if (['today', 'accounts', 'invoices_budgets', 'costs_margins', 'reports'].includes(area)) return true;
    if (
      ['projects', 'vendors_products', 'purchase_orders', 'deliveries', 'estimating_boq', 'tenders'].includes(
        area
      )
    ) {
      return action === 'view' || action === 'export';
    }
    if (area === 'hr_employees' || area === 'hr_attendance_leave') return action === 'view';
    if (area === 'hr_payroll' || area === 'hr_claims') {
      return action === 'view' || action === 'approve' || action === 'export';
    }
    return false;
  }

  if (legacyRole === 'hr') {
    if (['today', 'hr_employees', 'hr_attendance_leave'].includes(area)) return true;
    if (area === 'hr_payroll' || area === 'hr_claims') return action !== 'approve';
    if (area === 'team_roles') return action === 'view' || action === 'add';
    return false;
  }

  return false;
}
