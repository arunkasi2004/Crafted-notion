import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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

  // GET: Return public metadata for a single active enquiry form
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const formId = (url.searchParams.get('formId') ?? 'studio').trim();

    const query = admin
      .from('enquiry_forms')
      .select('id, slug, title, description, default_project_type, thank_you_message, active')
      .is('archived_at', null)
      .eq('active', true);

    const { data: form, error: formError } = UUID_REGEX.test(formId)
      ? await query.eq('id', formId).maybeSingle()
      : await query.eq('slug', formId).maybeSingle();

    if (formError || !form) {
      return jsonResponse({ error: 'Enquiry form not found' }, 404);
    }

    const { data: settings } = await admin
      .from('settings')
      .select('company_name')
      .is('archived_at', null)
      .limit(1)
      .maybeSingle();

    return jsonResponse({
      form: {
        id: form.id,
        slug: form.slug,
        title: form.title,
        description: form.description,
        default_project_type: form.default_project_type,
        thank_you_message: form.thank_you_message,
      },
      company_name: settings?.company_name ?? 'Crafted Notion',
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const formId = String(payload.formId ?? 'studio').trim();
  const honeypot = String(payload.website_hp ?? '').trim();

  const formQuery = admin
    .from('enquiry_forms')
    .select('*')
    .is('archived_at', null)
    .eq('active', true);

  const { data: form, error: formErr } = UUID_REGEX.test(formId)
    ? await formQuery.eq('id', formId).maybeSingle()
    : await formQuery.eq('slug', formId).maybeSingle();

  if (formErr || !form) {
    return jsonResponse({ error: 'Enquiry form not found or inactive' }, 404);
  }

  // Silently accept honeypot submissions so bots cannot probe validation
  if (honeypot.length > 0) {
    return jsonResponse({ ok: true, message: form.thank_you_message }, 200);
  }

  // Rate limit per IP (max 5 submissions per 10 minutes)
  const rawIp =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';
  const ipHash = await sha256Hex(`${rawIp}:crafted-notion-enquiry`);
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  const { count: recentCount } = await admin
    .from('enquiry_rate_limits')
    .select('*', { count: 'exact', head: true })
    .eq('ip_hash', ipHash)
    .gte('created_at', tenMinAgo);

  if ((recentCount ?? 0) >= 5) {
    return jsonResponse(
      { error: 'Too many enquiries submitted from this IP. Please try again in a few minutes.' },
      429
    );
  }

  await admin.from('enquiry_rate_limits').insert({ ip_hash: ipHash });

  const name = String(payload.name ?? '').trim();
  const phone = String(payload.phone ?? '').trim() || null;
  const email = String(payload.email ?? '').trim() || null;
  const projectType = String(payload.projectType ?? form.default_project_type).trim();
  const city = String(payload.city ?? '').trim() || null;
  const notes = String(payload.notes ?? '').trim() || null;
  const roughBudgetRaw = payload.roughBudget;
  const roughBudget =
    roughBudgetRaw !== undefined && roughBudgetRaw !== null && String(roughBudgetRaw).trim() !== ''
      ? Number(roughBudgetRaw)
      : null;

  if (name.length < 2) {
    return jsonResponse({ error: 'Please enter your name' }, 400);
  }
  if (!phone && !email) {
    return jsonResponse({ error: 'Please provide a phone number or email address' }, 400);
  }
  if (email && !EMAIL_REGEX.test(email)) {
    return jsonResponse({ error: 'Please enter a valid email address' }, 400);
  }
  if (roughBudget !== null && (!Number.isFinite(roughBudget) || roughBudget < 0)) {
    return jsonResponse({ error: 'Rough budget must be a positive number' }, 400);
  }

  const { data: settings } = await admin
    .from('settings')
    .select('company_name, round_robin_enabled')
    .is('archived_at', null)
    .limit(1)
    .maybeSingle();

  let ownerId: string | null = null;
  if (settings?.round_robin_enabled ?? true) {
    const { data: rrId } = await admin.rpc('assign_round_robin');
    ownerId = (rrId as string | null) ?? null;
  }

  if (!ownerId) {
    const { data: fallbackOwner } = await admin
      .from('profiles')
      .select('id')
      .eq('role', 'owner')
      .eq('active', true)
      .is('archived_at', null)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    ownerId = fallbackOwner?.id ?? null;
  }

  const followUpDate = new Date(
    Date.now() + Math.max(0, form.default_follow_up_days ?? 1) * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: createdLead, error: leadErr } = await admin
    .from('leads')
    .insert({
      name,
      phone,
      email,
      source: form.default_source || 'Website',
      project_type: projectType || 'Full Home Interior',
      rough_budget: roughBudget,
      city,
      owner_id: ownerId,
      stage: 'New enquiry',
      next_follow_up: followUpDate,
      notes,
      enquiry_form_id: form.id,
      created_by: ownerId,
    })
    .select('id, name, owner_id, next_follow_up')
    .single();

  if (leadErr || !createdLead) {
    return jsonResponse({ error: leadErr?.message ?? 'Failed to save enquiry' }, 500);
  }

  if (ownerId) {
    await admin.from('notifications').insert({
      user_id: ownerId,
      kind: 'new_lead',
      title: `New enquiry: ${createdLead.name}`,
      body: `${projectType}${city ? ` in ${city}` : ''} assigned to you.`,
      link_path: `/leads/${createdLead.id}`,
      created_by: ownerId,
    });

    const { data: userLookup } = await admin.auth.admin.getUserById(ownerId);
    const recipientEmail = userLookup?.user?.email;
    if (recipientEmail) {
      await admin.from('email_queue').insert({
        recipient_email: recipientEmail,
        recipient_user_id: ownerId,
        subject: `[${settings?.company_name ?? 'Crafted Notion'}] New enquiry: ${createdLead.name}`,
        body_text: `New enquiry from ${createdLead.name} (${phone ?? email ?? ''}) for ${projectType}. Follow-up due: ${followUpDate}.`,
        body_html: `<p>New enquiry from <strong>${createdLead.name}</strong> (${phone ?? email ?? ''}) for <strong>${projectType}</strong>.</p>`,
      });
    }
  }

  return jsonResponse(
    {
      ok: true,
      leadId: createdLead.id,
      message: form.thank_you_message,
    },
    201
  );
});
