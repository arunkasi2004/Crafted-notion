import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const signupSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Enter your full name (at least 2 characters)')
    .max(120, 'Name is too long'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be 72 characters or fewer'),
});

export type SignupInput = z.infer<typeof signupSchema>;

export const profileSchema = z.object({
  id: z.string().uuid(),
  full_name: z.string().trim().min(1),
  role: z.enum(['owner', 'designer', 'procurement', 'contractor']),
  labour_rate_per_hour: z.number().nonnegative(),
  active: z.boolean(),
});
