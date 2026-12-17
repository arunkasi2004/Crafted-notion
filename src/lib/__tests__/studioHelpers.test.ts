import { describe, expect, it } from 'vitest';
import { computeSnoozeFollowUp, daysUntilTarget, parseClientPalette } from '../studioHelpers';

describe('Studio CRM helper utilities', () => {
  it('computes +1d, +3d, and Next Monday 10:00 snooze timestamps', () => {
    // Thursday, Dec 17 2026 09:30 local
    const thu = new Date(2026, 11, 17, 9, 30, 0);

    const plus1 = new Date(computeSnoozeFollowUp('1d', thu));
    expect(plus1.getDate()).toBe(18);

    const plus3 = new Date(computeSnoozeFollowUp('3d', thu));
    expect(plus3.getDate()).toBe(20);

    const nextMon = new Date(computeSnoozeFollowUp('next_mon', thu));
    expect(nextMon.getDay()).toBe(1);
    expect(nextMon.getDate()).toBe(21);
    expect(nextMon.getHours()).toBe(10);
  });

  it('parses client palette tokens including hex codes and interior tones', () => {
    const swatches = parseClientPalette('Warm Oak, Travertine, #D9232A, Charcoal');
    expect(swatches).toEqual([
      { label: 'Warm Oak', hex: '#C29B6B' },
      { label: 'Travertine', hex: '#D6CBB8' },
      { label: '#D9232A', hex: '#D9232A' },
      { label: 'Charcoal', hex: '#3A3A3D' },
    ]);
  });

  it('calculates calendar days until target handover date', () => {
    const base = new Date(2026, 11, 17, 14, 0, 0);
    expect(daysUntilTarget('2026-12-20', base)).toBe(3);
    expect(daysUntilTarget('2026-12-15', base)).toBe(-2);
    expect(daysUntilTarget(null, base)).toBeNull();
  });
});
