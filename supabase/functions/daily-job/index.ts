import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is misconfigured' }, 500);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const reqCronSecret = req.headers.get('x-cron-secret') ?? '';
  let authorized = false;

  if (bearer && bearer === serviceRoleKey) {
    authorized = true;
  } else if (cronSecret && reqCronSecret && reqCronSecret === cronSecret) {
    authorized = true;
  } else if (!cronSecret && anonKey && bearer === anonKey) {
    authorized = true;
  } else if (bearer && anonKey) {
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${bearer}` } },
      auth: { persistSession: false },
    });
    const { data: userData } = await callerClient.auth.getUser();
    if (userData.user) {
      const checkAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false },
      });
      const { data: prof } = await checkAdmin
        .from('profiles')
        .select('role, active')
        .eq('id', userData.user.id)
        .maybeSingle();
      if (prof?.active && (prof.role === 'owner' || prof.role === 'manager')) {
        authorized = true;
      }
    }
  }

  if (!authorized) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data: digestResult, error } = await admin.rpc('generate_daily_studio_digest');
  if (error) {
    return jsonResponse({ error: error.message }, 500);
  }

  return jsonResponse({
    ok: true,
    result: digestResult,
  });
});
