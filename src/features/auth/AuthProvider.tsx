import { useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase, type ProfileRow } from '@/lib/supabase';
import { AuthContext } from './authContext';

async function fetchProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw error;
  }
  return data as ProfileRow | null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(!isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setSessionReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setSessionReady(true);
      if (!nextSession) {
        queryClient.removeQueries({ queryKey: ['auth-profile'] });
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [queryClient]);

  const user = session?.user ?? null;

  const { data: profile = null, isLoading: profileLoading } = useQuery({
    queryKey: ['auth-profile', user?.id],
    queryFn: () => fetchProfile(user!.id),
    enabled: Boolean(user?.id && isSupabaseConfigured),
    staleTime: 5 * 60 * 1000,
  });

  const signOut = async () => {
    if (!isSupabaseConfigured) return;
    await supabase.auth.signOut();
    queryClient.clear();
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        loading: !sessionReady || (Boolean(user) && profileLoading),
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
