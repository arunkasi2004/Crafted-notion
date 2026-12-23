import { z } from 'zod';

export const REVIEW_STATUSES = ['Draft', 'Shared', 'Acknowledged'] as const;
export const OPENING_STATUSES = ['Open', 'Paused', 'Closed'] as const;
export const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern'] as const;
export const CANDIDATE_STAGES = [
  'Applied',
  'Portfolio Review',
  'Interview',
  'Trial Task',
  'Offer',
  'Hired',
  'Rejected',
] as const;

export interface ReviewRow {
  id: string;
  employee_id: string;
  reviewer_user_id: string | null;
  reviewer_name: string;
  cycle_label: string;
  period_start: string;
  period_end: string;
  rating: number;
  strengths: string | null;
  goals: string | null;
  comments: string | null;
  status: (typeof REVIEW_STATUSES)[number];
  acknowledged_at: string | null;
  created_at: string;
}

export interface JobOpeningRow {
  id: string;
  title: string;
  department: string;
  location: string;
  employment_type: (typeof EMPLOYMENT_TYPES)[number];
  target_headcount: number;
  status: (typeof OPENING_STATUSES)[number];
  description: string | null;
  created_at: string;
}

export interface CandidateRow {
  id: string;
  opening_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  portfolio_url: string | null;
  source: string;
  stage: (typeof CANDIDATE_STAGES)[number];
  rating: number | null;
  expected_ctc: number | null;
  interview_notes: string | null;
  converted_employee_id: string | null;
  created_at: string;
}

export const reviewSchema = z
  .object({
    employee_id: z.string().uuid('Select an employee'),
    cycle_label: z.string().trim().min(2, 'Cycle label required').max(60),
    period_start: z.string().min(1),
    period_end: z.string().min(1),
    rating: z.coerce.number().min(1, 'Rating must be between 1 and 5').max(5, 'Max rating is 5'),
    strengths: z.string().trim().optional(),
    goals: z.string().trim().optional(),
    comments: z.string().trim().optional(),
  })
  .refine((r) => r.period_end >= r.period_start, {
    message: 'Period end must be on or after start date',
    path: ['period_end'],
  });

export const jobOpeningSchema = z.object({
  title: z.string().trim().min(2, 'Role title required').max(100),
  department: z.string().trim().min(2).max(60),
  location: z.string().trim().min(2).max(80),
  employment_type: z.enum(EMPLOYMENT_TYPES),
  target_headcount: z.coerce.number().int().min(1),
  description: z.string().trim().optional(),
});

export const candidateSchema = z.object({
  opening_id: z.string().uuid('Select an opening'),
  full_name: z.string().trim().min(2, 'Candidate name required').max(100),
  email: z.string().trim().email('Enter valid email').optional().or(z.literal('')),
  phone: z.string().trim().optional(),
  portfolio_url: z.string().trim().optional(),
  source: z.string().trim().min(2),
  expected_ctc: z.coerce.number().min(0).optional(),
  interview_notes: z.string().trim().optional(),
});
