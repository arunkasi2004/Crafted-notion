import { describe, expect, it } from 'vitest';
import { formatDurationTimer } from '../hooks';

describe('formatDurationTimer', () => {
  it('formats elapsed seconds as HH:MM:SS', () => {
    const start = '2026-12-22T09:00:00.000Z';
    const now = new Date('2026-12-22T10:05:09.000Z').getTime();
    expect(formatDurationTimer(start, now)).toBe('01:05:09');
  });

  it('clamps negative intervals safely to 00:00:00', () => {
    const start = '2026-12-22T09:00:00.000Z';
    const earlier = new Date('2026-12-22T08:55:00.000Z').getTime();
    expect(formatDurationTimer(start, earlier)).toBe('00:00:00');
  });
});
