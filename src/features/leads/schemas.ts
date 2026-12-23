import { z } from 'zod';

export const LEAD_STAGES = [
  'New enquiry',
  'Contacted',
  'Site visit booked',
  'Site visit done',
  'Proposal sent',
  'Won',
  'Lost',
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number];

export const STAGE_BADGE_STYLES: Record<LeadStage, string> = {
  'New enquiry': 'border-primary/40 bg-accent text-primary',
  Contacted: 'border-border bg-secondary text-foreground',
  'Site visit booked': 'border-foreground/25 bg-card text-foreground',
  'Site visit done': 'border-foreground/35 bg-secondary text-foreground',
  'Proposal sent': 'border-primary/50 bg-accent text-primary',
  Won: 'border-foreground bg-foreground text-background',
  Lost: 'border-border bg-muted text-muted-foreground',
};

export const quickLeadSchema = z
  .object({
    name: z.string().trim().min(2, 'Lead name is required'),
    phone: z.string().trim().optional().or(z.literal('')),
    email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
    source: z.string().trim().min(1, 'Select a source'),
    project_type: z.string().trim().min(1, 'Enter project type'),
    next_follow_up: z.string().trim().min(1, 'Next follow-up date is required'),
    owner_id: z.string().uuid().optional().or(z.literal('')),
    rough_budget: z.coerce.number().nonnegative().optional().or(z.literal('')),
    city: z.string().trim().optional().or(z.literal('')),
    notes: z.string().trim().optional().or(z.literal('')),
  })
  .refine((data) => Boolean(data.phone?.trim() || data.email?.trim()), {
    message: 'Provide at least a phone number or email address',
    path: ['phone'],
  });

export type QuickLeadInput = z.infer<typeof quickLeadSchema>;

export const publicEnquirySchema = z
  .object({
    name: z.string().trim().min(2, 'Please enter your name'),
    phone: z.string().trim().optional().or(z.literal('')),
    email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
    projectType: z.string().trim().min(1, 'Select a project type'),
    roughBudget: z.string().trim().optional().or(z.literal('')),
    city: z.string().trim().optional().or(z.literal('')),
    notes: z.string().trim().optional().or(z.literal('')),
    website_hp: z.string().optional(),
  })
  .refine((data) => Boolean(data.phone?.trim() || data.email?.trim()), {
    message: 'Please provide a phone number or email address',
    path: ['phone'],
  });

export type PublicEnquiryInput = z.infer<typeof publicEnquirySchema>;

export interface LeadRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  source: string;
  project_type: string;
  rough_budget: number | null;
  city: string | null;
  owner_id: string | null;
  shared_with: string[];
  stage: LeadStage;
  stage_entered_at: string;
  next_follow_up: string | null;
  project_size: 'Small' | 'Medium' | 'Large' | null;
  total_sq_ft: number;
  lost_reason: string | null;
  notes: string | null;
  client_id: string | null;
  project_id: string | null;
  referrer_name: string | null;
  expected_close_date: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  archived_at: string | null;
}

export interface LeadStageHistoryRow {
  id: string;
  lead_id: string;
  from_stage: string | null;
  to_stage: string;
  entered_at: string;
  left_at: string | null;
  changed_by: string | null;
  duration_seconds: number | null;
}

export interface ActivityRow {
  id: string;
  entity_type: 'lead' | 'client' | 'project';
  entity_id: string;
  kind: 'call' | 'email' | 'whatsapp' | 'note' | 'stage_change' | 'system';
  body: string;
  actor_id: string | null;
  occurred_at: string;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || seconds < 0) return 'In progress';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return `${hrs}h ${remMins}m`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return `${days}d ${remHrs}h`;
}
