import { describe, expect, it } from 'vitest';
import { loginSchema, profileSchema, signupSchema } from '../schemas';

describe('Auth & Profile Zod Schemas', () => {
  it('accepts valid login credentials', () => {
    const result = loginSchema.safeParse({
      email: 'owner@craftednotion.com',
      password: 'Password123!',
    });
    expect(result.success).toBe(true);
  });

  it('rejects short password on signup', () => {
    const result = signupSchema.safeParse({
      fullName: 'Ananya Rao',
      email: 'ananya@craftednotion.com',
      password: 'short',
    });
    expect(result.success).toBe(false);
  });

  it('validates allowed studio roles on profileSchema', () => {
    const valid = profileSchema.safeParse({
      id: '11111111-1111-4111-8111-111111111111',
      full_name: 'Ananya Rao',
      role: 'owner',
      labour_rate_per_hour: 1500,
      active: true,
    });
    expect(valid.success).toBe(true);

    const invalid = profileSchema.safeParse({
      id: '11111111-1111-4111-8111-111111111111',
      full_name: 'Ananya Rao',
      role: 'superadmin',
      labour_rate_per_hour: 1500,
      active: true,
    });
    expect(invalid.success).toBe(false);
  });
});
