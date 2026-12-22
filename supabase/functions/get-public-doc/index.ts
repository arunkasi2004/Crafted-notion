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

  // 1. Check Proposals (/p/:token)
  const { data: proposal } = await admin
    .from('proposals')
    .select(
      'id, project_id, lead_id, version, status, title, sent_at, token_expires_at, token_revoked_at, deposit_type, deposit_value, payment_schedule, terms, subtotal, tax_amount, total_amount'
    )
    .eq('secret_token', token)
    .is('archived_at', null)
    .maybeSingle();

  if (proposal) {
    if (proposal.token_revoked_at) return jsonResponse({ error: 'This link has been revoked' }, 410);
    if (proposal.token_expires_at && new Date(proposal.token_expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'This link has expired' }, 410);
    }

    const [projectRes, leadRes, itemsRes, signaturesRes, settingsRes] = await Promise.all([
      proposal.project_id
        ? admin
            .from('projects')
            .select('id, name, site_address, project_type, size, client_id')
            .eq('id', proposal.project_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      proposal.lead_id
        ? admin
            .from('leads')
            .select('id, name, city, project_type, project_size')
            .eq('id', proposal.lead_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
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

    let clientName: string | null = leadRes.data?.name ?? null;
    if (projectRes.data?.client_id) {
      const { data: client } = await admin
        .from('clients')
        .select('name')
        .eq('id', projectRes.data.client_id)
        .maybeSingle();
      clientName = client?.name ?? clientName;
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
        : leadRes.data
          ? {
              name: `${leadRes.data.name} — ${leadRes.data.project_type}`,
              site_address: leadRes.data.city,
              project_type: leadRes.data.project_type,
              size: leadRes.data.project_size,
              client_name: leadRes.data.name,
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
  }

  // 2. Check Mood Boards (/a/:token)
  const { data: board } = await admin
    .from('boards')
    .select('id, project_id, room_id, title, notes, swatches, token_expires_at, token_revoked_at')
    .eq('secret_token', token)
    .is('archived_at', null)
    .maybeSingle();

  if (board) {
    if (board.token_revoked_at) return jsonResponse({ error: 'This link has been revoked' }, 410);
    if (board.token_expires_at && new Date(board.token_expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'This link has expired' }, 410);
    }

    const [projectRes, selectionsRes, attachmentsRes, signaturesRes, settingsRes] = await Promise.all([
      admin
        .from('projects')
        .select('id, name, site_address, client_id')
        .eq('id', board.project_id)
        .maybeSingle(),
      admin
        .from('selections')
        .select('id, quantity, status, change_rounds, client_comment, notes, products(name, sku, finish, dimensions, price_unit)')
        .eq('board_id', board.id)
        .is('archived_at', null)
        .order('created_at', { ascending: true }),
      admin
        .from('attachments')
        .select('id, storage_path, caption')
        .eq('entity_type', 'board')
        .eq('entity_id', board.id)
        .is('archived_at', null),
      admin
        .from('signatures')
        .select('id, signer_name, decision, signed_at')
        .eq('entity_type', 'selection')
        .eq('entity_id', board.id)
        .order('signed_at', { ascending: false })
        .limit(1),
      admin
        .from('settings')
        .select('company_name, currency, timezone')
        .is('archived_at', null)
        .limit(1)
        .maybeSingle(),
    ]);

    const images = await Promise.all(
      (attachmentsRes.data ?? []).map(async (att) => {
        const { data: signed } = await admin.storage
          .from('studio-files')
          .createSignedUrl(att.storage_path, 3600);
        return {
          id: att.id,
          caption: att.caption,
          url: signed?.signedUrl ?? null,
        };
      })
    );

    return jsonResponse({
      kind: 'board',
      board,
      project: projectRes.data,
      selections: selectionsRes.data ?? [],
      images: images.filter((img) => Boolean(img.url)),
      signature: signaturesRes.data?.[0] ?? null,
      company: settingsRes.data ?? {
        company_name: 'Crafted Notion',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      },
    });
  }

  // 3. Check Change Orders (/a/:token)
  const { data: changeOrder } = await admin
    .from('change_orders')
    .select(
      'id, project_id, co_number, title, description, reason, cost_impact, time_impact_days, status, sent_at, approved_at, token_expires_at, token_revoked_at'
    )
    .eq('secret_token', token)
    .is('archived_at', null)
    .maybeSingle();

  if (changeOrder) {
    if (changeOrder.token_revoked_at) return jsonResponse({ error: 'This link has been revoked' }, 410);
    if (changeOrder.token_expires_at && new Date(changeOrder.token_expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'This link has expired' }, 410);
    }

    const [projectRes, signaturesRes, settingsRes] = await Promise.all([
      admin
        .from('projects')
        .select('id, name, site_address, budget, client_id')
        .eq('id', changeOrder.project_id)
        .maybeSingle(),
      admin
        .from('signatures')
        .select('id, signer_name, decision, signed_at')
        .eq('entity_type', 'change_order')
        .eq('entity_id', changeOrder.id)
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
      kind: 'change_order',
      changeOrder,
      project: projectRes.data
        ? {
            name: projectRes.data.name,
            site_address: projectRes.data.site_address,
            budget: projectRes.data.budget,
            client_name: clientName,
          }
        : null,
      signature: signaturesRes.data?.[0] ?? null,
      company: settingsRes.data ?? {
        company_name: 'Crafted Notion',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      },
    });
  }

  return jsonResponse({ error: 'Document not found' }, 404);
});
