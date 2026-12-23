import { describe, expect, it } from 'vitest';
import {
  aadhaarLast4Schema,
  computeInclusiveLeaveDays,
  expenseClaimSchema,
  leaveRequestSchema,
} from '../schemas';

describe('Phase 16 HR, Leave & Expense Claims schemas', () => {
  it('computes inclusive leave days accurately and rejects inverted dates', () => {
    expect(computeInclusiveLeaveDays('2026-12-23', '2026-12-23')).toBe(1);
    expect(computeInclusiveLeaveDays('2026-12-23', '2026-12-25')).toBe(3);
    expect(computeInclusiveLeaveDays('2026-12-25', '2026-12-23')).toBe(0);

    const badLeave = leaveRequestSchema.safeParse({
      leave_type_id: '11111111-1111-1111-1111-111111111111',
      start_date: '2026-12-25',
      end_date: '2026-12-23',
      reason: 'Vacation',
    });
    expect(badLeave.success).toBe(false);
  });

  it('enforces storing only the last 4 digits of Aadhaar', () => {
    expect(aadhaarLast4Schema.safeParse('4812').success).toBe(true);
    expect(aadhaarLast4Schema.safeParse('').success).toBe(true);
    expect(aadhaarLast4Schema.safeParse('123456789012').success).toBe(false);
    expect(aadhaarLast4Schema.safeParse('12ab').success).toBe(false);
  });

  it('validates positive expense claim amounts', () => {
    expect(
      expenseClaimSchema.safeParse({
        claim_date: '2026-12-23',
        category: 'Travel',
        description: 'Site inspection travel',
        amount: 1450,
        payment_method: 'Bank',
      }).success
    ).toBe(true);

    expect(
      expenseClaimSchema.safeParse({
        claim_date: '2026-12-23',
        category: 'Travel',
        description: 'Zero claim',
        amount: 0,
        payment_method: 'Cash',
      }).success
    ).toBe(false);
  });
});
