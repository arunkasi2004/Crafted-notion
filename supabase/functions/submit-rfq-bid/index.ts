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
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is misconfigured' }, 500);
  }

  const ipAddress =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';

  if (!checkIpRateLimit(ipAddress)) {
    return jsonResponse({ error: 'Too many submissions. Please wait a minute.' }, 429);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const token = String(body.token ?? '').trim();
  if (token.length < 32) {
    return jsonResponse({ error: 'Invalid quote request token' }, 400);
  }

  const bids = Array.isArray(body.bids) ? body.bids : [];
  if (bids.length === 0) {
    return jsonResponse({ error: 'Please enter at least one line item rate.' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data, error } = await admin.rpc('submit_rfq_bid_by_token', {
    p_token: token,
    p_bids: bids,
    p_lead_time_days: Number(body.lead_time_days ?? 14),
    p_validity_days: Number(body.validity_days ?? 30),
    p_exclusions: body.exclusions ? String(body.exclusions) : null,
    p_ip: ipAddress,
  });

  if (error) {
    return jsonResponse({ error: error.message }, 400);
  }

  return jsonResponse(data, 200);
});
