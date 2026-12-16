import { z } from 'zod';
import { parseFeetInches } from '@/lib/measurements';

export const bookVisitSchema = z.object({
  scheduled_at: z.string().trim().min(1, 'Pick visit date and time'),
  address: z.string().trim().min(2, 'Enter site address'),
  notes: z.string().trim().optional().or(z.literal('')),
});

export type BookVisitInput = z.infer<typeof bookVisitSchema>;

const feetInput = z
  .string()
  .trim()
  .refine((val) => parseFeetInches(val) !== null, 'Enter a valid measurement (e.g. 12 ft 6 in or 12.5)');

export const roomMeasurementSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required'),
  length: feetInput,
  width: feetInput,
  height: z
    .string()
    .trim()
    .optional()
    .or(z.literal(''))
    .refine((val) => !val || parseFeetInches(val) !== null, 'Invalid height'),
  deductions_sq_ft: z.coerce.number().min(0).default(0),
  notes: z.string().trim().optional().or(z.literal('')),
});

export type RoomMeasurementInput = z.infer<typeof roomMeasurementSchema>;

export interface SiteVisitRow {
  id: string;
  lead_id: string | null;
  project_id: string | null;
  scheduled_at: string;
  address: string | null;
  attendees: string[];
  status: 'Booked' | 'Done' | 'Needs revisit';
  revisit_reason: string | null;
  check_in_at: string | null;
  check_out_at: string | null;
  notes: string | null;
  updated_at: string;
}

export interface RoomRow {
  id: string;
  lead_id: string | null;
  project_id: string | null;
  site_visit_id: string | null;
  name: string;
  length_ft: number;
  width_ft: number;
  height_ft: number;
  deductions_sq_ft: number;
  floor_sq_ft: number;
  wall_sq_ft: number;
  measured_at: string;
  measured_by: string | null;
  notes: string | null;
}

export interface AttachmentRow {
  id: string;
  entity_type: string;
  entity_id: string;
  storage_path: string;
  kind: 'photo' | 'plan' | 'sketch' | 'file';
  caption: string | null;
  file_size_bytes: number | null;
  created_at: string;
}
