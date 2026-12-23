import { z } from 'zod';

export const clientFormSchema = z.object({
  name: z.string().trim().min(2, 'Client name is required'),
  phone: z.string().trim().optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
  billing_address: z.string().trim().optional().or(z.literal('')),
  site_address: z.string().trim().optional().or(z.literal('')),
  state: z.string().trim().optional().or(z.literal('')),
  style_notes: z.string().trim().optional().or(z.literal('')),
  palette: z.string().trim().optional().or(z.literal('')),
  notes: z.string().trim().optional().or(z.literal('')),
  is_repeat_client: z.boolean().optional(),
});

export type ClientFormInput = z.infer<typeof clientFormSchema>;

export interface ClientRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  billing_address: string | null;
  site_address: string | null;
  state: string | null;
  style_notes: string | null;
  palette: string | null;
  notes: string | null;
  is_repeat_client?: boolean;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}
