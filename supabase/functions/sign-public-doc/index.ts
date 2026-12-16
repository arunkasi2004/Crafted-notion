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
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is misconfigured' }, 500);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const kind = String(body.kind ?? 'proposal').trim();
  const token = String(body.token ?? '').trim();
  const signerName = String(body.signerName ?? '').trim();
  const decision = String(body.decision ?? '').trim();
  const comment = String(body.comment ?? '').trim();

  if (token.length < 32) {
    return jsonResponse({ error: 'Invalid document token' }, 400);
  }
  if (signerName.length < 2) {
    return jsonResponse({ error: 'Please type your full name to sign' }, 400);
  }

  const ipAddress =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';
  const userAgent = req.headers.get('user-agent') || 'unknown';

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  if (kind === 'board') {
    if (decision !== 'accepted' && decision !== 'changes_requested') {
      return jsonResponse({ error: 'Decision must be accepted or changes_requested' }, 400);
    }

    const { data, error } = await admin.rpc('approve_board', {
      p_token: token,
      p_signer_name: signerName,
      p_decision: decision,
      p_comment: comment,
      p_ip: ipAddress,
      p_user_agent: userAgent,
    });

    if (error) {
      return jsonResponse({ error: error.message }, 400);
    }

    return jsonResponse({ ok: true, result: data }, 200);
  }

  if (kind === 'change_order') {
    if (decision !== 'approved' && decision !== 'declined') {
      return jsonResponse({ error: 'Decision must be approved or declined' }, 400);
    }

    const { data, error } = await admin.rpc('approve_change_order', {
      p_token: token,
      p_signer_name: signerName,
      p_decision: decision,
      p_comment: comment,
      p_ip: ipAddress,
      p_user_agent: userAgent,
    });

    if (error) {
      return jsonResponse({ error: error.message }, 400);
    }

    return jsonResponse({ ok: true, result: data }, 200);
  }

  if (decision !== 'accepted' && decision !== 'declined') {
    return jsonResponse({ error: 'Decision must be accepted or declined' }, 400);
  }

  const { data, error } = await admin.rpc('accept_proposal', {
    p_token: token,
    p_signer_name: signerName,
    p_decision: decision,
    p_ip: ipAddress,
    p_user_agent: userAgent,
  });

  if (error) {
    return jsonResponse({ error: error.message }, 400);
  }

  return jsonResponse({ ok: true, result: data }, 200);
});
