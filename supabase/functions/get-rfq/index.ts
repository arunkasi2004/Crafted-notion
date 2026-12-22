import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is misconfigured' }, 500);
  }

  const url = new URL(req.url);
  const token = (url.searchParams.get('token') ?? '').trim();

  if (token.length < 32) {
    return jsonResponse({ error: 'Invalid or missing quote request token' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data, error } = await admin.rpc('get_rfq_by_token', { p_token: token });
  if (error) {
    const status = error.message.includes('not found')
      ? 404
      : error.message.includes('revoked') || error.message.includes('expired')
        ? 410
        : 400;
    return jsonResponse({ error: error.message }, status);
  }

  return jsonResponse(data, 200);
});
