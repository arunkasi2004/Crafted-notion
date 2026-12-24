import { z } from 'zod';

export const PROJECT_STAGES = [
  'Design',
  'Approval',
  'Procurement',
  'Installation',
  'Handover',
  'Closed',
] as const;

export type ProjectStage = (typeof PROJECT_STAGES)[number];

export const projectFormSchema = z.object({
  name: z.string().trim().min(2, 'Project name is required'),
  client_id: z.string().uuid('Select a client'),
  site_address: z.string().trim().optional().or(z.literal('')),
  project_type: z.string().trim().min(1, 'Project type is required'),
  size: z.enum(['Small', 'Medium', 'Large']),
  start_date: z.string().optional().or(z.literal('')),
  target_date: z.string().optional().or(z.literal('')),
  budget: z.coerce.number().min(0).default(0),
  owner_id: z.string().optional().or(z.literal('')),
  member_ids: z.array(z.string()).optional(),
  notes: z.string().trim().optional().or(z.literal('')),
});

export type ProjectFormInput = z.infer<typeof projectFormSchema>;

export interface ProjectRow {
  id: string;
  name: string;
  client_id: string | null;
  site_address: string | null;
  project_type: string;
  stage: ProjectStage;
  stage_entered_at: string;
  size: 'Small' | 'Medium' | 'Large' | null;
  start_date: string | null;
  target_date: string | null;
  budget: number;
  owner_id: string | null;
  member_ids: string[];
  lead_id: string | null;
  notes: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface ProposalSummaryRow {
  id: string;
  project_id: string;
  lead_id: string | null;
  version: number;
  status: 'Draft' | 'Sent' | 'Accepted' | 'Declined' | 'Superseded';
  title: string;
  secret_token: string;
  sent_at: string | null;
  deposit_type: 'percent' | 'flat';
  deposit_value: number;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  created_at: string;
  updated_at: string;
}

export interface InvoiceSummaryRow {
  id: string;
  project_id: string;
  proposal_id: string | null;
  invoice_number: string;
  status: 'Draft' | 'Sent' | 'Paid' | 'Overdue';
  due_date: string;
  total_amount: number;
  notes: string | null;
  created_at: string;
}
