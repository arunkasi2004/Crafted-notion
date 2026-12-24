import { describe, expect, it } from 'vitest';
import { formatSecondsHms, punchFormSchema, TASK_PRIORITIES, taskFormSchema } from '../schemas';

describe('Schedule, Task & Punch Zod Schemas', () => {
  it('validates task creation fields with priority and optional project', () => {
    const valid = taskFormSchema.safeParse({
      title: 'Install bedroom wardrobe',
      kind: 'install',
      priority: 'High',
      project_id: '',
      assignee_profile_id: '00000000-0000-0000-0000-000000000001',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.priority).toBe('High');
    }

    expect(TASK_PRIORITIES).toEqual(['Low', 'Medium', 'High', 'Urgent']);
  });

  it('rejects invalid task priority values', () => {
    const invalid = taskFormSchema.safeParse({
      title: 'Draft concept board',
      priority: 'Critical',
    });
    expect(invalid.success).toBe(false);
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
