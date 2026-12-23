import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

const ipWindow = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ipWindow.get(ip);
  if (!entry || entry.resetAt < now) {
    ipWindow.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count += 1;
  return true;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is misconfigured' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const token = (url.searchParams.get('token') ?? '').trim();
    if (token.length < 32) {
      return jsonResponse({ error: 'Invalid or missing survey token' }, 400);
    }
    const { data, error } = await admin.rpc('get_portal_by_token', { p_token: token });
    if (error) {
      const status = error.message.includes('not found') ? 404 : 410;
      return jsonResponse({ error: error.message }, status);
    }
    return jsonResponse(data, 200);
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const ipAddress =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';

  if (!checkIpRateLimit(ipAddress)) {
    return jsonResponse({ error: 'Too many requests. Please wait a minute.' }, 429);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const token = String(body.token ?? '').trim();
  const rating = Number(body.rating ?? 0);
  const comment = body.comment ? String(body.comment) : null;

  if (token.length < 32) {
    return jsonResponse({ error: 'Invalid or missing survey token' }, 400);
  }

  const { data, error } = await admin.rpc('submit_survey_by_token', {
    p_token: token,
    p_rating: rating,
    p_comment: comment,
    p_ip: ipAddress,
  });

  if (error) {
    return jsonResponse({ error: error.message }, 400);
  }

  return jsonResponse({ ok: true, survey_id: data }, 200);
});
