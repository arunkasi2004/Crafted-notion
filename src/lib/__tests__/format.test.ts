import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDateTimeToSecond } from '../format';

describe('Format helpers', () => {
  it('formats UTC timestamps to company timezone with seconds', () => {
    const formatted = formatDateTimeToSecond('2026-12-16T06:30:45Z', 'Asia/Kolkata');
    expect(formatted).toContain('2026');
    expect(formatted).toContain('12:00:45');
  });

  it('returns fallback dash on invalid dates', () => {
    expect(formatDateTimeToSecond('not-a-date')).toBe('—');
  });

  it('formats INR currency with two decimal places', () => {
    const formatted = formatCurrency(125000.5, 'INR');
    expect(formatted).toContain('1,25,000.50');
  });
});
