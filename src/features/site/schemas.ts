import { z } from 'zod';

export const SNAG_CATEGORIES = [
  'Civil',
  'MEP',
  'Carpentry',
  'Painting',
  'Tiling',
  'Finishing',
  'Safety',
  'Other',
] as const;

export const SNAG_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export const SNAG_STATUSES = ['Open', 'Fixed', 'Verified'] as const;
export const MAX_DAILY_REPORT_PHOTOS = 10;

export const dailyReportSchema = z.object({
  report_date: z.string().min(1),
  weather: z.string().optional(),
  work_summary: z.string().trim().min(1, 'Work summary is required'),
  attendance_hours: z.coerce.number().min(0).default(0),
  deliveries_summary: z.string().optional(),
});

export interface DailyReportRow {
  id: string;
  project_id: string;
  report_date: string;
  status: 'Draft' | 'Submitted' | 'Approved';
  weather: string | null;
  work_summary: string;
  attendance_hours: number;
  deliveries_summary: string | null;
  photo_paths: string[];
  approved_at: string | null;
  created_at: string;
}

export interface SnagRow {
  id: string;
  project_id: string;
  drawing_id: string | null;
  page_number: number;
  pin_x: number | null;
  pin_y: number | null;
  room_id: string | null;
  snag_number: number;
  title: string;
  description: string | null;
  category: (typeof SNAG_CATEGORIES)[number];
  priority: (typeof SNAG_PRIORITIES)[number];
  status: (typeof SNAG_STATUSES)[number];
  before_photo_path: string | null;
  after_photo_path: string | null;
  verified_at: string | null;
  created_at: string;
}

export interface RfiRow {
  id: string;
  project_id: string;
  rfi_number: string;
  subject: string;
  question: string;
  answer: string | null;
  status: 'Open' | 'Answered' | 'Closed';
  cost_impact: boolean;
  time_impact: boolean;
  due_date: string | null;
  change_order_id: string | null;
  created_at: string;
}

export interface SubmittalRow {
  id: string;
  project_id: string;
  selection_id: string | null;
  submittal_number: string;
  title: string;
  spec_section: string | null;
  status: 'Submitted' | 'Reviewed' | 'Approved' | 'Revise';
  reviewer_notes: string | null;
  created_at: string;
}

export interface InspectionRow {
  id: string;
  project_id: string;
  template_id: string | null;
  title: string;
  inspected_at: string;
  signed_by_name: string | null;
  signed_at: string | null;
  inspection_results?: Array<{
    id: string;
    check_label: string;
    result: 'Pass' | 'Fail' | 'N/A';
    notes: string | null;
    snag_id: string | null;
  }>;
}

export interface MeetingMinutesRow {
  id: string;
  project_id: string;
  meeting_date: string;
  title: string;
  attendees: string | null;
  summary: string | null;
  action_items?: Array<{
    id: string;
    description: string;
    due_date: string | null;
    task_id: string | null;
  }>;
}

export interface SiteStockRow {
  project_id: string;
  item_key: string;
  item_name: string;
  unit: string;
  total_in: number;
  total_out: number;
  on_hand_qty: number;
}

export interface SafetyIncidentRow {
  id: string;
  project_id: string;
  incident_date: string;
  kind: 'Toolbox Talk' | 'Near Miss' | 'Minor Injury' | 'Hazard' | 'PPE Non-Compliance';
  severity: 'Low' | 'Medium' | 'High';
  description: string;
  corrective_action: string | null;
  created_at: string;
}

/** Clamp normalized drawing snag coordinates into [0, 1]. */
export function normalizePinCoordinate(offsetPx: number, containerSizePx: number): number {
  if (!Number.isFinite(containerSizePx) || containerSizePx <= 0) return 0.5;
  return Number(Math.min(1, Math.max(0, offsetPx / containerSizePx)).toFixed(4));
}

/** Validate daily report photo list against the 10-photo free-tier limit. */
export function canAddDailyReportPhoto(currentCount: number, incomingCount = 1): boolean {
  return currentCount + incomingCount <= MAX_DAILY_REPORT_PHOTOS;
}
