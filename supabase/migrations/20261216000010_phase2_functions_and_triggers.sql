-- Phase 2 Migration 10: SQL functions & triggers for proposal totals, freeze/send guards, convert_lead, versioning, and accept_proposal

-- Recalculate proposal subtotal, tax_amount, and total_amount in SQL
create or replace function public.recalculate_proposal_totals(p_proposal_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_subtotal numeric(12,2);
  v_taxable_subtotal numeric(12,2);
  v_tax_mode text;
  v_tax_rates jsonb;
  v_tax_pct numeric(8,4);
  v_tax_amount numeric(12,2);
begin
  select
    coalesce(sum(line_total), 0.00),
    coalesce(sum(case when taxable then line_total else 0.00 end), 0.00)
  into v_subtotal, v_taxable_subtotal
  from public.proposal_items
  where proposal_id = p_proposal_id
    and archived_at is null;

  select tax_mode, tax_rates
  into v_tax_mode, v_tax_rates
  from public.settings
  where archived_at is null
  limit 1;

  if v_tax_mode = 'gst_split' then
    v_tax_pct := coalesce((v_tax_rates ->> 'cgst_percent')::numeric, 9)
      + coalesce((v_tax_rates ->> 'sgst_percent')::numeric, 9);
  else
    v_tax_pct := coalesce((v_tax_rates ->> 'flat_percent')::numeric, 18);
  end if;

  v_tax_amount := round(v_taxable_subtotal * (v_tax_pct / 100.0), 2);

  perform set_config('app.recalculating_proposal', 'on', true);
  update public.proposals
  set
    subtotal = v_subtotal,
    tax_amount = v_tax_amount,
    total_amount = round(v_subtotal + v_tax_amount, 2)
  where id = p_proposal_id;
  perform set_config('app.recalculating_proposal', 'off', true);
end;
$$;

create or replace function public.trg_recalc_proposal_items()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.recalculate_proposal_totals(coalesce(new.proposal_id, old.proposal_id));
  return coalesce(new, old);
end;
$$;

create trigger trg_proposal_items_recalc
  after insert or update or delete on public.proposal_items
  for each row
  execute function public.trg_recalc_proposal_items();

-- Guard proposal send: refuse to send when project size is empty
create or replace function public.guard_proposal_send()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project_size text;
  v_lead_size text;
begin
  if new.status = 'Sent' and old.status = 'Draft' then
    select size into v_project_size from public.projects where id = new.project_id;
    if new.lead_id is not null then
      select project_size into v_lead_size from public.leads where id = new.lead_id;
    end if;

    if coalesce(v_project_size, v_lead_size) is null then
      raise exception 'Project size must be set before sending a proposal';
    end if;

    new.sent_at := coalesce(new.sent_at, timezone('utc', now()));
    new.token_expires_at := coalesce(new.token_expires_at, timezone('utc', now()) + interval '30 days');
  end if;
  return new;
end;
$$;

create trigger trg_proposals_guard_send
  before update of status on public.proposals
  for each row
  execute function public.guard_proposal_send();

-- Freeze sent proposals (and their items & costs) against edits once status != 'Draft'
create or replace function public.freeze_sent_proposal()
returns trigger
language plpgsql
as $$
begin
  if current_setting('app.recalculating_proposal', true) = 'on'
    or current_setting('app.allow_proposal_lifecycle', true) = 'on' then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if old.status <> 'Draft' then
      raise exception 'Sent or finalized proposals cannot be deleted';
    end if;
    return old;
  end if;

  if old.status <> 'Draft' then
    -- Allow only superseding or revoking a token without modifying content/money
    if new.status = 'Superseded'
      and new.title = old.title
      and new.terms is not distinct from old.terms
      and new.subtotal = old.subtotal
      and new.tax_amount = old.tax_amount
      and new.total_amount = old.total_amount then
      return new;
    end if;

    if new.token_revoked_at is distinct from old.token_revoked_at
      and new.status = old.status
      and new.title = old.title
      and new.total_amount = old.total_amount then
      return new;
    end if;

    raise exception 'Proposal is frozen after sending; create a new draft version to edit';
  end if;

  return new;
end;
$$;

create trigger trg_proposals_freeze
  before update or delete on public.proposals
  for each row
  execute function public.freeze_sent_proposal();

create or replace function public.freeze_sent_proposal_children()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_proposal_id uuid;
  v_status text;
begin
  if tg_table_name = 'proposal_items' then
    v_proposal_id := coalesce(new.proposal_id, old.proposal_id);
  else
    select proposal_id into v_proposal_id
    from public.proposal_items
    where id = coalesce(new.proposal_item_id, old.proposal_item_id);
  end if;

  select status into v_status from public.proposals where id = v_proposal_id;

  if v_status is not null and v_status <> 'Draft' then
    raise exception 'Items on a sent proposal are frozen; create a new draft version to edit';
  end if;

  return coalesce(new, old);
end;
$$;

create trigger trg_proposal_items_freeze
  before insert or update or delete on public.proposal_items
  for each row
  execute function public.freeze_sent_proposal_children();

create trigger trg_proposal_item_costs_freeze
  before insert or update or delete on public.proposal_item_costs
  for each row
  execute function public.freeze_sent_proposal_children();

-- Atomic lead conversion: creates client (if needed) + project, moves rooms and attachments, sets lead Won
create or replace function public.convert_lead(p_lead_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead public.leads%rowtype;
  v_client_id uuid;
  v_project_id uuid;
  v_actor uuid := auth.uid();
begin
  select * into v_lead from public.leads where id = p_lead_id;
  if not found then
    raise exception 'Lead not found';
  end if;

  if not public.can_access_lead(v_lead.owner_id, v_lead.shared_with) then
    raise exception 'Access denied to lead';
  end if;

  if v_lead.project_id is not null then
    return v_lead.project_id;
  end if;

  if v_lead.client_id is not null then
    v_client_id := v_lead.client_id;
  else
    insert into public.clients (name, phone, email, site_address, notes, created_by)
    values (v_lead.name, v_lead.phone, v_lead.email, v_lead.city, v_lead.notes, v_actor)
    returning id into v_client_id;
  end if;

  insert into public.projects (
    name,
    client_id,
    site_address,
    project_type,
    stage,
    size,
    budget,
    owner_id,
    lead_id,
    notes,
    created_by
  )
  values (
    v_lead.name || ' — ' || v_lead.project_type,
    v_client_id,
    v_lead.city,
    v_lead.project_type,
    'Design',
    v_lead.project_size,
    coalesce(v_lead.rough_budget, 0.00),
    coalesce(v_lead.owner_id, v_actor),
    v_lead.id,
    v_lead.notes,
    v_actor
  )
  returning id into v_project_id;

  update public.rooms
  set project_id = v_project_id
  where lead_id = v_lead.id
    and project_id is null;

  update public.site_visits
  set project_id = v_project_id
  where lead_id = v_lead.id
    and project_id is null;

  update public.attachments
  set entity_type = 'project', entity_id = v_project_id
  where entity_type = 'lead'
    and entity_id = v_lead.id;

  update public.leads
  set
    client_id = v_client_id,
    project_id = v_project_id,
    stage = 'Won'
  where id = v_lead.id;

  insert into public.activities (entity_type, entity_id, kind, body, actor_id, created_by)
  values ('project', v_project_id, 'system', 'Project created from lead ' || v_lead.name, v_actor, v_actor);

  return v_project_id;
end;
$$;

revoke all on function public.convert_lead(uuid) from public;
grant execute on function public.convert_lead(uuid) to authenticated;

-- Create new draft version from a sent/declined proposal
create or replace function public.create_proposal_version(p_proposal_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.proposals%rowtype;
  v_new_id uuid;
  v_item record;
  v_new_item_id uuid;
  v_cost numeric(12,2);
  v_actor uuid := auth.uid();
begin
  select * into v_old from public.proposals where id = p_proposal_id;
  if not found then
    raise exception 'Proposal not found';
  end if;

  if not public.is_owner_or_designer() or not public.can_access_project(v_old.project_id) then
    raise exception 'Access denied';
  end if;

  if v_old.status = 'Sent' then
    perform set_config('app.allow_proposal_lifecycle', 'on', true);
    update public.proposals set status = 'Superseded' where id = v_old.id;
    perform set_config('app.allow_proposal_lifecycle', 'off', true);
  end if;

  insert into public.proposals (
    project_id, lead_id, version, parent_proposal_id, status, template_id,
    title, deposit_type, deposit_value, payment_schedule, terms, created_by
  )
  values (
    v_old.project_id,
    v_old.lead_id,
    v_old.version + 1,
    v_old.id,
    'Draft',
    v_old.template_id,
    v_old.title,
    v_old.deposit_type,
    v_old.deposit_value,
    v_old.payment_schedule,
    v_old.terms,
    v_actor
  )
  returning id into v_new_id;

  for v_item in
    select * from public.proposal_items
    where proposal_id = v_old.id and archived_at is null
    order by sort_order asc
  loop
    insert into public.proposal_items (
      proposal_id, kind, room_id, product_id, description, quantity, unit,
      unit_price, markup_percent, taxable, sort_order, created_by
    )
    values (
      v_new_id, v_item.kind, v_item.room_id, v_item.product_id, v_item.description,
      v_item.quantity, v_item.unit, v_item.unit_price, v_item.markup_percent,
      v_item.taxable, v_item.sort_order, v_actor
    )
    returning id into v_new_item_id;

    select unit_cost into v_cost
    from public.proposal_item_costs
    where proposal_item_id = v_item.id;

    if v_cost is not null then
      insert into public.proposal_item_costs (proposal_item_id, unit_cost, created_by)
      values (v_new_item_id, v_cost, v_actor);
    end if;
  end loop;

  perform public.recalculate_proposal_totals(v_new_id);
  return v_new_id;
end;
$$;

revoke all on function public.create_proposal_version(uuid) from public;
grant execute on function public.create_proposal_version(uuid) to authenticated;

-- Accept or decline a sent proposal via valid >=32-char token: moves project to Procurement + creates deposit invoice
create or replace function public.accept_proposal(
  p_token text,
  p_signer_name text,
  p_decision text,
  p_ip text,
  p_user_agent text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prop public.proposals%rowtype;
  v_proj public.projects%rowtype;
  v_prefix text;
  v_seq integer;
  v_inv_number text;
  v_deposit_amount numeric(12,2);
  v_invoice_id uuid;
begin
  if char_length(coalesce(p_token, '')) < 32 then
    raise exception 'Invalid proposal token';
  end if;

  if p_decision not in ('accepted', 'declined') then
    raise exception 'Invalid decision';
  end if;

  select * into v_prop
  from public.proposals
  where secret_token = p_token
    and archived_at is null;

  if not found then
    raise exception 'Proposal not found';
  end if;

  if v_prop.token_revoked_at is not null then
    raise exception 'This proposal link has been revoked';
  end if;

  if v_prop.token_expires_at is not null and v_prop.token_expires_at < timezone('utc', now()) then
    raise exception 'This proposal link has expired';
  end if;

  if v_prop.status <> 'Sent' then
    raise exception 'This proposal is no longer open for signing (status: %)', v_prop.status;
  end if;

  insert into public.signatures (entity_type, entity_id, signer_name, decision, ip_address, user_agent)
  values ('proposal', v_prop.id, trim(p_signer_name), p_decision, p_ip, p_user_agent);

  perform set_config('app.allow_proposal_lifecycle', 'on', true);
  update public.proposals
  set status = case when p_decision = 'accepted' then 'Accepted' else 'Declined' end
  where id = v_prop.id;
  perform set_config('app.allow_proposal_lifecycle', 'off', true);

  select * into v_proj from public.projects where id = v_prop.project_id;

  if p_decision = 'accepted' then
    update public.projects
    set
      stage = 'Procurement',
      budget = v_prop.total_amount
    where id = v_prop.project_id;

    if v_prop.lead_id is not null then
      update public.leads set stage = 'Won' where id = v_prop.lead_id;
    end if;

    -- Compute deposit amount
    if v_prop.deposit_type = 'percent' then
      v_deposit_amount := round(v_prop.total_amount * (v_prop.deposit_value / 100.0), 2);
    else
      v_deposit_amount := least(v_prop.total_amount, v_prop.deposit_value);
    end if;

    if v_deposit_amount > 0 then
      select coalesce(invoice_prefix, 'CN') into v_prefix from public.settings limit 1;
      select count(*) + 1 into v_seq from public.invoices;
      v_inv_number := v_prefix || '-' || to_char(timezone('utc', now()), 'YYYY') || '-' || lpad(v_seq::text, 4, '0');

      insert into public.invoices (
        project_id, proposal_id, invoice_number, status, due_date,
        subtotal, tax_amount, total_amount, notes, created_by
      )
      values (
        v_prop.project_id,
        v_prop.id,
        v_inv_number,
        'Sent',
        current_date + 7,
        v_deposit_amount,
        0.00,
        v_deposit_amount,
        'Booking deposit on acceptance of ' || v_prop.title || ' v' || v_prop.version,
        v_proj.owner_id
      )
      returning id into v_invoice_id;

      insert into public.invoice_items (invoice_id, description, quantity, unit_price, taxable, created_by)
      values (
        v_invoice_id,
        'Booking deposit (' || v_prop.title || ' v' || v_prop.version || ')',
        1,
        v_deposit_amount,
        false,
        v_proj.owner_id
      );
    end if;
  end if;

  if v_proj.owner_id is not null then
    insert into public.notifications (user_id, kind, title, body, link_path, created_by)
    values (
      v_proj.owner_id,
      'proposal_' || p_decision,
      'Proposal ' || p_decision || ': ' || v_prop.title,
      trim(p_signer_name) || ' ' || p_decision || ' v' || v_prop.version || '.',
      '/projects/' || v_prop.project_id,
      v_proj.owner_id
    );
  end if;

  insert into public.activities (entity_type, entity_id, kind, body, actor_id, created_by)
  values (
    'project',
    v_prop.project_id,
    'system',
    'Proposal v' || v_prop.version || ' ' || p_decision || ' online by ' || trim(p_signer_name),
    v_proj.owner_id,
    v_proj.owner_id
  );

  return jsonb_build_object(
    'status', p_decision,
    'project_id', v_prop.project_id,
    'invoice_id', v_invoice_id
  );
end;
$$;

revoke all on function public.accept_proposal(text, text, text, text, text) from public;
grant execute on function public.accept_proposal(text, text, text, text, text) to service_role;
