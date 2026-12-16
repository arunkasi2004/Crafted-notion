import { describe, expect, it } from 'vitest';
import { formatSecondsHms, punchFormSchema, taskFormSchema } from '../schemas';

describe('Schedule, Task & Punch Zod Schemas', () => {
  it('validates task creation fields', () => {
    const valid = taskFormSchema.safeParse({
      title: 'Install bedroom wardrobe',
      kind: 'install',
    });
    expect(valid.success).toBe(true);
  });

  it('rejects empty punch item titles', () => {
    const invalid = punchFormSchema.safeParse({ title: ' ' });
    expect(invalid.success).toBe(false);
  });

  it('formats elapsed seconds as H MMm SSs', () => {
    expect(formatSecondsHms(0)).toBe('0h 00m 00s');
    expect(formatSecondsHms(3665)).toBe('1h 01m 05s');
  });
});
