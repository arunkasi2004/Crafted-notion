import { describe, expect, it } from 'vitest';
import { canAccessPath, SIDEBAR_NAV_RULES } from '../permissions';

describe('Role-based page & navigation permissions', () => {
  it('enforces exact page access for owner, manager, designer, and site_engineer', () => {
    expect(canAccessPath('owner', '/settings')).toBe(true);
    expect(canAccessPath('manager', '/settings')).toBe(false);
    expect(canAccessPath('designer', '/settings')).toBe(false);
    expect(canAccessPath('site_engineer', '/settings')).toBe(false);

    expect(canAccessPath('designer', '/leads')).toBe(true);
    expect(canAccessPath('designer', '/clients/c-1')).toBe(true);
    expect(canAccessPath('designer', '/orders')).toBe(true);
    expect(canAccessPath('designer', '/reports')).toBe(true);
    expect(canAccessPath('designer', '/projects/p1/proposals/pr1')).toBe(false);
    expect(canAccessPath('designer', '/proposals/pr1')).toBe(false);

    expect(canAccessPath('accountant', '/accounts')).toBe(true);
    expect(canAccessPath('accountant', '/reports')).toBe(true);
    expect(canAccessPath('accountant', '/orders')).toBe(true);
    expect(canAccessPath('accountant', '/settings')).toBe(false);

    expect(canAccessPath('site_engineer', '/today')).toBe(true);
    expect(canAccessPath('site_engineer', '/projects')).toBe(true);
    expect(canAccessPath('site_engineer', '/tasks')).toBe(true);
    expect(canAccessPath('designer', '/tasks')).toBe(true);
    expect(canAccessPath('site_engineer', '/projects/p1')).toBe(true);
    expect(canAccessPath('site_engineer', '/visits/v1')).toBe(true);
    expect(canAccessPath('site_engineer', '/leads')).toBe(false);
    expect(canAccessPath('site_engineer', '/clients')).toBe(false);
    expect(canAccessPath('site_engineer', '/clients/c-1')).toBe(false);
    expect(canAccessPath('site_engineer', '/orders')).toBe(false);
    expect(canAccessPath('site_engineer', '/reports')).toBe(false);
    expect(canAccessPath('site_engineer', '/projects/p1/proposals/pr1')).toBe(false);
  });

  it('caps sidebar navigation items at 7 and filters by role', () => {
    expect(SIDEBAR_NAV_RULES.length).toBeLessThanOrEqual(7);
    const engineerNav = SIDEBAR_NAV_RULES.filter((n) => n.allowedRoles.includes('site_engineer'));
    expect(engineerNav.map((n) => n.to)).toEqual(['/today', '/projects']);
  });
});
