import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/features/settings/hooks';
import {
  V22_FEATURE_SWITCHES,
  hasAreaPermission,
  slugifyRoleName,
  type EffectivePermissionsPayload,
} from '../schemas';

describe('Phase 15 RBAC helpers & unified app defaults', () => {
  it('enables all studio modules by default without requiring manual Settings toggles', () => {
    const flags = DEFAULT_SETTINGS.v22_features;
    expect(flags).toBeDefined();
    for (const sw of V22_FEATURE_SWITCHES) {
      expect(flags?.[sw.key]).toBe(true);
    }
  });

  it('matches legacy permission parity across all built-in role templates', () => {
    expect(hasAreaPermission(null, 'owner', 'settings', 'edit')).toBe(true);
    expect(hasAreaPermission(null, 'manager', 'settings', 'edit')).toBe(false);
    expect(hasAreaPermission(null, 'manager', 'accounts', 'approve')).toBe(true);
    expect(hasAreaPermission(null, 'designer', 'costs_margins', 'view')).toBe(false);
    expect(hasAreaPermission(null, 'designer', 'leads', 'edit')).toBe(true);
    expect(hasAreaPermission(null, 'site_engineer', 'leads', 'view')).toBe(false);
    expect(hasAreaPermission(null, 'site_engineer', 'site_ops', 'edit')).toBe(true);
    expect(hasAreaPermission(null, 'site_engineer', 'site_ops', 'approve')).toBe(false);
    expect(hasAreaPermission(null, 'accountant', 'accounts', 'approve')).toBe(true);
    expect(hasAreaPermission(null, 'hr', 'hr_employees', 'edit')).toBe(true);
    expect(hasAreaPermission(null, 'hr', 'accounts', 'view')).toBe(false);
  });

  it('uses merged effective permissions payload when loaded', () => {
    const payload: EffectivePermissionsPayload = {
      user_id: 'u-1',
      full_name: 'Custom User',
      legacy_role: 'designer',
      roles: [
        { id: 'r-1', slug: 'custom_auditor', name: 'Auditor', record_scope: 'all', expires_at: null },
      ],
      flags: {
        can_see_cost_margin: false,
        can_see_salaries: false,
        can_see_bank_details: false,
        can_close_periods: false,
        can_manage_users: false,
        record_scope: '3-all',
      },
      permissions: { 'audit_log.view': true },
      approval_limits: {},
    };
    expect(hasAreaPermission(payload, 'designer', 'audit_log', 'view')).toBe(true);
    expect(hasAreaPermission(payload, 'designer', 'settings', 'edit')).toBe(false);
  });

  it('slugifies custom role names safely', () => {
    expect(slugifyRoleName('Junior Material Buyer!')).toBe('junior_material_buyer');
  });
});
