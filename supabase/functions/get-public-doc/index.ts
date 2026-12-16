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
    return jsonResponse({ error: 'Invalid or missing document token' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data: proposal, error: propErr } = await admin
    .from('proposals')
    .select(
      'id, project_id, version, status, title, sent_at, token_expires_at, token_revoked_at, deposit_type, deposit_value, payment_schedule, terms, subtotal, tax_amount, total_amount'
    )
    .eq('secret_token', token)
    .is('archived_at', null)
    .maybeSingle();

  if (propErr || !proposal) {
    return jsonResponse({ error: 'Document not found' }, 404);
  }

  if (proposal.token_revoked_at) {
    return jsonResponse({ error: 'This link has been revoked' }, 410);
  }

  if (proposal.token_expires_at && new Date(proposal.token_expires_at).getTime() < Date.now()) {
    return jsonResponse({ error: 'This link has expired' }, 410);
  }

  const [projectRes, itemsRes, signaturesRes, settingsRes] = await Promise.all([
    admin
      .from('projects')
      .select('id, name, site_address, project_type, size, client_id')
      .eq('id', proposal.project_id)
      .maybeSingle(),
    admin
      .from('proposal_items')
      .select('id, kind, room_id, description, quantity, unit, unit_price, markup_percent, taxable, line_total, sort_order')
      .eq('proposal_id', proposal.id)
      .is('archived_at', null)
      .order('sort_order', { ascending: true }),
    admin
      .from('signatures')
      .select('id, signer_name, decision, signed_at')
      .eq('entity_type', 'proposal')
      .eq('entity_id', proposal.id)
      .order('signed_at', { ascending: false })
      .limit(1),
    admin
      .from('settings')
      .select('company_name, address, phone, email, currency, timezone')
      .is('archived_at', null)
      .limit(1)
      .maybeSingle(),
  ]);

  let clientName: string | null = null;
  if (projectRes.data?.client_id) {
    const { data: client } = await admin
      .from('clients')
      .select('name')
      .eq('id', projectRes.data.client_id)
      .maybeSingle();
    clientName = client?.name ?? null;
  }

  return jsonResponse({
    kind: 'proposal',
    proposal,
    project: projectRes.data
      ? {
          name: projectRes.data.name,
          site_address: projectRes.data.site_address,
          project_type: projectRes.data.project_type,
          size: projectRes.data.size,
          client_name: clientName,
        }
      : null,
    items: itemsRes.data ?? [],
    signature: signaturesRes.data?.[0] ?? null,
    company: settingsRes.data ?? {
      company_name: 'Crafted Notion',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
    },
  });
});
