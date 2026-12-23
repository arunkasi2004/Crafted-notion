import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, isSupabaseConfigured } from './env';

export type BuiltinUserRole =
  | 'owner'
  | 'manager'
  | 'designer'
  | 'site_engineer'
  | 'accountant'
  | 'hr';

export type UserRole = BuiltinUserRole | (string & {});

export function formatRoleLabel(role: string | null | undefined): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'manager':
      return 'Manager';
    case 'designer':
      return 'Designer';
    case 'site_engineer':
      return 'Site Engineer';
    case 'accountant':
      return 'Accountant';
    case 'hr':
      return 'HR';
    default:
      return role ? role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Member';
  }
}

export interface ProfileRow {
  id: string;
  full_name: string;
  role: UserRole;
  labour_rate_per_hour: number;
  active: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  archived_at: string | null;
}

const fallbackUrl = 'https://placeholder.supabase.co';
const fallbackAnonKey = 'placeholder-anon-key';

export const supabase: SupabaseClient = createClient(
  env.VITE_SUPABASE_URL ?? fallbackUrl,
  env.VITE_SUPABASE_ANON_KEY ?? fallbackAnonKey,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

export function assertSupabaseConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.'
    );
  }
}

let realtimeChannelSeq = 0;

/** Generate a unique per-subscription channel name so concurrent or StrictMode mounts never collide. */
export function nextRealtimeChannelName(prefix: string): string {
  realtimeChannelSeq += 1;
  return `${prefix}-${realtimeChannelSeq}`;
}
