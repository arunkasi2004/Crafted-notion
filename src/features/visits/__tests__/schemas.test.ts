import { describe, expect, it } from 'vitest';
import { roomMeasurementSchema } from '../schemas';

describe('Room Measurement Zod Schema', () => {
  it('accepts feet and inches strings', () => {
    const valid = roomMeasurementSchema.safeParse({
      name: 'Living Room',
      length: '14 ft 6 in',
      width: "12' 0\"",
      height: '10 ft',
      deductions_sq_ft: 24,
    });
    expect(valid.success).toBe(true);
  });

  it('rejects unparseable dimensions', () => {
    const invalid = roomMeasurementSchema.safeParse({
      name: 'Living Room',
      length: 'wide',
      width: '12 ft',
    });
    expect(invalid.success).toBe(false);
  });
});
