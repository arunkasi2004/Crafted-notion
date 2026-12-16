import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, isSupabaseConfigured } from './env';

export type UserRole = 'owner' | 'designer' | 'procurement' | 'contractor';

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
