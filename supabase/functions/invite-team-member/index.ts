import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

const BUILTIN_ROLES = new Set(['owner', 'manager', 'designer', 'site_engineer', 'accountant', 'hr']);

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

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is misconfigured' }, 500);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing authorization header' }, 401);
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });

  const {
    data: { user: caller },
    error: callerErr,
  } = await callerClient.auth.getUser();

  if (callerErr || !caller) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data: callerProfile } = await admin
    .from('profiles')
    .select('role, active')
    .eq('id', caller.id)
    .maybeSingle();

  const { data: managePerm } = await admin.rpc('has_permission_for_user', {
    p_user_id: caller.id,
    p_area: 'team_roles',
    p_action: 'add',
  });

  if (!callerProfile?.active || (callerProfile.role !== 'owner' && managePerm !== true)) {
    return jsonResponse({ error: 'Only an authorized user manager may invite team members' }, 403);
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const email = String(payload.email ?? '').trim().toLowerCase();
  const fullName = String(payload.fullName ?? '').trim();
  const role = String(payload.role ?? 'designer').trim();
  const labourRate = Number(payload.labourRatePerHour ?? 0);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: 'Valid email is required' }, 400);
  }
  if (fullName.length < 2) {
    return jsonResponse({ error: 'Full name must be at least 2 characters' }, 400);
  }
  let roleValid = BUILTIN_ROLES.has(role);
  if (!roleValid) {
    const { data: customRole } = await admin
      .from('roles')
      .select('id')
      .eq('slug', role)
      .eq('active', true)
      .is('archived_at', null)
      .maybeSingle();
    roleValid = Boolean(customRole?.id);
  }
  if (!roleValid) {
    return jsonResponse({ error: 'Invalid role' }, 400);
  }
  if (!Number.isFinite(labourRate) || labourRate < 0) {
    return jsonResponse({ error: 'Labour rate must be non-negative' }, 400);
  }

  const { data: invited, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
  });

  if (inviteErr || !invited.user) {
    return jsonResponse({ error: inviteErr?.message ?? 'Failed to invite user' }, 400);
  }

  const { error: profileErr } = await admin
    .from('profiles')
    .update({
      full_name: fullName,
      role,
      labour_rate_per_hour: labourRate,
      created_by: caller.id,
    })
    .eq('id', invited.user.id);

  if (profileErr) {
    return jsonResponse({ error: profileErr.message }, 500);
  }

  return jsonResponse({ ok: true, userId: invited.user.id }, 201);
});
