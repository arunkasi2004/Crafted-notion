import { describe, expect, it } from 'vitest';
import { candidateSchema, jobOpeningSchema, reviewSchema } from '../reviewsHiringSchemas';

describe('Phase 18 Performance Reviews & Hiring Schemas', () => {
  it('enforces 1-5 rating bounds and valid period dates on reviews', () => {
    const empId = '11111111-1111-4111-8111-111111111111';

    expect(
      reviewSchema.safeParse({
        employee_id: empId,
        cycle_label: 'Q4 2026',
        period_start: '2026-10-01',
        period_end: '2026-12-31',
        rating: 6,
      }).success
    ).toBe(false);

    expect(
      reviewSchema.safeParse({
        employee_id: empId,
        cycle_label: 'Q4 2026',
        period_start: '2026-12-31',
        period_end: '2026-10-01',
        rating: 4.5,
      }).success
    ).toBe(false);

    expect(
      reviewSchema.safeParse({
        employee_id: empId,
        cycle_label: 'Q4 2026',
        period_start: '2026-10-01',
        period_end: '2026-12-31',
        rating: 4.5,
        strengths: 'Clear client walkthroughs',
      }).success
    ).toBe(true);
  });

  it('validates job openings and hiring candidates', () => {
    const openId = '22222222-2222-4222-8222-222222222222';

    expect(
      jobOpeningSchema.safeParse({
        title: 'Senior Interior Designer',
        department: 'Design',
        location: 'Bengaluru',
        employment_type: 'Full-time',
        target_headcount: 2,
      }).success
    ).toBe(true);

    expect(
      candidateSchema.safeParse({
        opening_id: openId,
        full_name: 'Rhea Kapoor',
        email: 'rhea@example.com',
        source: 'Portfolio',
        expected_ctc: 750000,
      }).success
    ).toBe(true);
  });
});
