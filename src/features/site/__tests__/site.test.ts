import { describe, expect, it } from 'vitest';
import {
  MAX_DAILY_REPORT_PHOTOS,
  canAddDailyReportPhoto,
  dailyReportSchema,
  normalizePinCoordinate,
} from '../schemas';

describe('Phase 11 site helpers & schemas', () => {
  it('clamps normalized drawing snag pin coordinates between 0 and 1', () => {
    expect(normalizePinCoordinate(150, 300)).toBe(0.5);
    expect(normalizePinCoordinate(-25, 300)).toBe(0);
    expect(normalizePinCoordinate(450, 300)).toBe(1);
    expect(normalizePinCoordinate(100, 0)).toBe(0.5);
  });

  it('enforces the 10-photo cap on daily reports', () => {
    expect(MAX_DAILY_REPORT_PHOTOS).toBe(10);
    expect(canAddDailyReportPhoto(7, 3)).toBe(true);
    expect(canAddDailyReportPhoto(8, 3)).toBe(false);
  });

  it('validates daily report work summary and non-negative hours', () => {
    const valid = dailyReportSchema.safeParse({
      report_date: '2026-12-22',
      weather: 'Clear',
      work_summary: 'Completed electrical conduiting in Living Room',
      attendance_hours: 16,
    });
    expect(valid.success).toBe(true);

    const empty = dailyReportSchema.safeParse({
      report_date: '2026-12-22',
      work_summary: '   ',
      attendance_hours: 4,
    });
    expect(empty.success).toBe(false);
  });
});
