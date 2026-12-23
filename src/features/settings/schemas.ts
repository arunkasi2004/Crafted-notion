import { z } from 'zod';

export const whatsappTemplatesSchema = z.object({
  first_response: z.string().trim().min(1),
  follow_up: z.string().trim().min(1),
  site_visit_confirm: z.string().trim().min(1),
});

export const settingsSchema = z.object({
  id: z.string().uuid(),
  company_name: z.string().trim().min(1, 'Company name is required'),
  address: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  email: z.string().email('Enter a valid email').nullable().or(z.literal('')).optional(),
  currency: z.string().trim().min(3).max(3),
  tax_mode: z.enum(['flat', 'gst_split']),
  state: z.string().trim().min(1),
  timezone: z.string().trim().min(1),
  date_format: z.string().trim().min(1),
  default_lead_time_days: z.coerce.number().int().min(0),
  round_robin_enabled: z.boolean(),
  invoice_prefix: z.string().trim().min(1),
  whatsapp_templates: whatsappTemplatesSchema,
});

export type SettingsRow = z.infer<typeof settingsSchema> & {
  size_thresholds?: { small_max_sqft: number; medium_max_sqft: number };
  tax_rates?: {
    flat_percent: number;
    cgst_percent: number;
    sgst_percent: number;
    igst_percent: number;
  };
  office_hours?: { start: string; end: string };
  digest_time?: string;
  measurement_unit?: 'sqft' | 'sqm';
  v22_features?: {
    rbac_editor?: boolean;
    grouped_nav?: boolean;
    hr_module?: boolean;
    payroll_module?: boolean;
    tally_mode?: boolean;
    designer_workspace?: boolean;
  };
};

export const lookupKindSchema = z.enum([
  'source',
  'lost_reason',
  'project_stage',
  'trade',
  'product_category',
]);

export type LookupKind = z.infer<typeof lookupKindSchema>;

export const lookupValueSchema = z.object({
  kind: lookupKindSchema,
  label: z.string().trim().min(1, 'Label is required').max(80),
  sort_order: z.coerce.number().int().default(100),
});

export interface LookupValueRow {
  id: string;
  kind: LookupKind;
  label: string;
  sort_order: number;
  active: boolean;
  archived_at: string | null;
}

export const inviteMemberSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter full name'),
  email: z.string().trim().email('Enter a valid work email'),
  role: z.string().trim().min(2, 'Select a role'),
  labourRatePerHour: z.coerce.number().min(0, 'Rate must be 0 or higher'),
});

export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
