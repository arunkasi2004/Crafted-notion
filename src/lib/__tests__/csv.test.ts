import { describe, expect, it } from 'vitest';
import { normalizeEmail, normalizePhone, parseCsv, toCsv } from '../csv';

describe('CSV utilities', () => {
  it('parses quoted fields and commas accurately', () => {
    const csv = 'Name,Phone,Notes\n"Rohan, Priya",9876543210,"3BHK, Indiranagar"\nAnanya,9988776655,"Kitchen"';
    const parsed = parseCsv(csv);
    expect(parsed.headers).toEqual(['Name', 'Phone', 'Notes']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual(['Rohan, Priya', '9876543210', '3BHK, Indiranagar']);
  });

  it('normalizes phone and email for duplicate checks', () => {
    expect(normalizePhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizeEmail('  Client@Example.COM ')).toBe('client@example.com');
  });

  it('serializes CSV escaping quotes and commas', () => {
    const out = toCsv(['Name', 'Note'], [['Meera', 'Living, Dining']]);
    expect(out).toBe('Name,Note\r\nMeera,"Living, Dining"');
  });
});
