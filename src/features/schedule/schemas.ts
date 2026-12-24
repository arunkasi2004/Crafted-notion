import { z } from 'zod';

export const TASK_STATUSES = ['To do', 'Doing', 'Done'] as const;
export const TASK_KINDS = ['task', 'install', 'meeting'] as const;
export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
export const PUNCH_STATUSES = ['Open', 'Fixed', 'Verified'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskKind = (typeof TASK_KINDS)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type PunchStatus = (typeof PUNCH_STATUSES)[number];

export interface TaskChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export const taskFormSchema = z.object({
  title: z.string().trim().min(2, 'Task title is required'),
  kind: z.enum(TASK_KINDS).default('task'),
  priority: z.enum(TASK_PRIORITIES).default('Medium'),
  project_id: z.string().optional().or(z.literal('')),
  room_id: z.string().optional().or(z.literal('')),
  assignee_profile_id: z.string().optional().or(z.literal('')),
  contractor_id: z.string().optional().or(z.literal('')),
  due_at: z.string().optional().or(z.literal('')),
  scheduled_start: z.string().optional().or(z.literal('')),
  scheduled_end: z.string().optional().or(z.literal('')),
  description: z.string().trim().optional().or(z.literal('')),
});

export type TaskFormInput = z.infer<typeof taskFormSchema>;

export const punchFormSchema = z.object({
  title: z.string().trim().min(2, 'Punch item title is required'),
  room_id: z.string().optional().or(z.literal('')),
  assignee_profile_id: z.string().optional().or(z.literal('')),
  contractor_id: z.string().optional().or(z.literal('')),
  description: z.string().trim().optional().or(z.literal('')),
});

export type PunchFormInput = z.infer<typeof punchFormSchema>;

export interface TaskRow {
  id: string;
  project_id: string | null;
  room_id: string | null;
  site_visit_id: string | null;
  title: string;
  description: string | null;
  kind: TaskKind;
  priority: TaskPriority;
  assignee_profile_id: string | null;
  assignee_employee_id: string | null;
  contractor_id: string | null;
  assigned_by: string | null;
  assigned_at: string | null;
  due_at: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  started_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  completion_notes: string | null;
  checklist: TaskChecklistItem[];
  status: TaskStatus;
  created_by: string | null;
  created_at: string;
  updated_at?: string;
}

export interface TimeEntryRow {
  id: string;
  task_id: string;
  project_id: string | null;
  user_id: string;
  started_at: string;
  stopped_at: string | null;
  duration_seconds: number | null;
  hourly_rate: number;
  labour_cost: number;
  notes: string | null;
}

export interface PunchItemRow {
  id: string;
  project_id: string;
  room_id: string | null;
  title: string;
  description: string | null;
  assignee_profile_id: string | null;
  contractor_id: string | null;
  status: PunchStatus;
  photo_path: string | null;
  created_at: string;
}

export function formatSecondsHms(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}
