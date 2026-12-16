-- Phase 5 Migration 16: Change Orders, Financial-Year Invoice Numbering, GST/Flat Tax & Partial Payments,
-- project_financials Budget vs Spent View, Overdue Invoice & 90% Budget Daily Checks

-- 1. Track base_budget on projects so manually-created projects & accepted proposals both combine cleanly with Change Orders
alter table public.projects
  add column if not exists base_budget numeric(12,2) not null default 0.00;

update public.projects p
set base_budget = coalesce(
  (
    select pr.total_amount
    from public.proposals pr
    where pr.project_id = p.id
      and pr.status = 'Accepted'
      and pr.archived_at is null
    order by pr.version desc, pr.updated_at desc
    limit 1
  ),
  p.budget,
  0.00
);

create or replace function public.trg_projects_init_base_budget()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_approved_co numeric(12,2) := 0.00;
begin
  if coalesce(current_setting('app.syncing_project_budget', true), '') = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.base_budget = 0 and new.budget > 0 then
      new.base_budget := new.budget;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.budget is distinct from old.budget and new.base_budget is not distinct from old.base_budget then
      select coalesce(sum(cost_impact), 0.00)
      into v_approved_co
      from public.change_orders
      where project_id = new.id
        and status = 'Approved'
        and archived_at is null;
      new.base_budget := round(new.budget - v_approved_co, 2);
    end if;
  end if;

  return new;
end;
$$;

-- 2. Atomic Financial-Year Invoice Numbering (April-March series: <PREFIX>-<YYYY>-<YY>-<0001>)
create table if not exists public.invoice_sequences (
  fy_label text primary key,
  last_seq integer not null default 0 check (last_seq >= 0)
);

alter table public.invoice_sequences enable row level security;

create or replace function public.generate_invoice_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text;
  v_tz text;
  v_local_date date;
  v_yr integer;
  v_mo integer;
  v_fy_start integer;
  v_fy_end integer;
  v_fy_label text;
  v_existing_count integer;
  v_seq integer;
begin
  select coalesce(invoice_prefix, 'CN'), coalesce(timezone, 'Asia/Kolkata')
  into v_prefix, v_tz
  from public.settings
  where archived_at is null
  limit 1;

  v_prefix := coalesce(nullif(trim(v_prefix), ''), 'CN');
  v_local_date := (timezone(coalesce(v_tz, 'Asia/Kolkata'), timezone('utc', now())))::date;
  v_yr := extract(year from v_local_date)::integer;
  v_mo := extract(month from v_local_date)::integer;

  if v_mo >= 4 then
    v_fy_start := v_yr;
    v_fy_end := (v_yr + 1) % 100;
  else
    v_fy_start := v_yr - 1;
    v_fy_end := v_yr % 100;
  end if;

  v_fy_label := v_fy_start::text || '-' || lpad(v_fy_end::text, 2, '0');

  select count(*)
  into v_existing_count
  from public.invoices
  where invoice_number like v_prefix || '-' || v_fy_label || '-%';

  insert into public.invoice_sequences (fy_label, last_seq)
  values (v_fy_label, v_existing_count + 1)
  on conflict (fy_label) do update
    set last_seq = greatest(public.invoice_sequences.last_seq, v_existing_count) + 1
  returning last_seq into v_seq;

  return v_prefix || '-' || v_fy_label || '-' || lpad(v_seq::text, 4, '0');
end;
$$;

revoke all on function public.generate_invoice_number() from public;
grant execute on function public.generate_invoice_number() to authenticated, service_role;

-- 3. Change Orders table
create table public.change_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  co_number text not null check (char_length(trim(co_number)) > 0),
  title text not null check (char_length(trim(title)) > 0),
  description text not null check (char_length(trim(description)) > 0),
  reason text,
  cost_impact numeric(12,2) not null default 0.00,
  time_impact_days integer not null default 0,
  status text not null default 'Draft' check (status in ('Draft', 'Sent', 'Approved', 'Declined')),
  secret_token text not null unique default encode(gen_random_bytes(24), 'hex') check (char_length(secret_token) >= 32),
  token_expires_at timestamptz,
  token_revoked_at timestamptz,
  sent_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (project_id, co_number)
);

create index idx_change_orders_project on public.change_orders (project_id) where archived_at is null;
create index idx_change_orders_status on public.change_orders (status) where archived_at is null;
create index idx_change_orders_token on public.change_orders (secret_token) where archived_at is null;

alter table public.change_orders enable row level security;

create policy "change_orders_select_owner_or_designer"
  on public.change_orders
  for select
  to authenticated
  using (public.is_owner_or_designer() and public.can_access_project(project_id));

create policy "change_orders_write_owner_or_designer"
  on public.change_orders
  for all
  to authenticated
  using (public.is_owner_or_designer() and public.can_access_project(project_id))
  with check (public.is_owner_or_designer() and public.can_access_project(project_id));

create trigger trg_change_orders_set_updated_at
  before update on public.change_orders
  for each row
  execute function public.set_updated_at();

create trigger trg_change_orders_audit
  after insert or update or delete on public.change_orders
  for each row
  execute function public.log_audit();

-- Auto-populate co_number on insert when omitted
create or replace function public.trg_change_orders_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq integer;
begin
  if new.co_number is null or trim(new.co_number) = '' then
    select count(*) + 1 into v_seq
    from public.change_orders
    where project_id = new.project_id;
    new.co_number := 'CO-' || lpad(v_seq::text, 3, '0');
  end if;

  if new.status in ('Approved', 'Declined')
    and coalesce(current_setting('app.allow_co_lifecycle', true), '') <> 'on' then
    raise exception 'Change orders must be approved or declined through the client approval link';
  end if;

  if new.status = 'Sent' then
    new.sent_at := coalesce(new.sent_at, timezone('utc', now()));
    new.token_expires_at := coalesce(new.token_expires_at, timezone('utc', now()) + interval '30 days');
  end if;

  return new;
end;
$$;

create trigger trg_change_orders_before_insert
  before insert on public.change_orders
  for each row
  execute function public.trg_change_orders_before_insert();

-- Guard change order updates after Sent / Approved / Declined
create or replace function public.guard_change_order_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.allow_co_lifecycle', true), '') = 'on' then
    return new;
  end if;

  if old.status in ('Approved', 'Declined') then
    -- Allow soft archive toggle only if needed, block all content edits
    if new.archived_at is distinct from old.archived_at
      and new.status = old.status
      and new.cost_impact = old.cost_impact
      and new.title = old.title
      and new.description = old.description then
      return new;
    end if;
    raise exception 'Finalized change orders cannot be edited';
  end if;

  if old.status = 'Sent' then
    if new.title is distinct from old.title
      or new.description is distinct from old.description
      or new.reason is distinct from old.reason
      or new.cost_impact is distinct from old.cost_impact
      or new.time_impact_days is distinct from old.time_impact_days
      or new.status is distinct from old.status then
      raise exception 'Sent change orders are frozen until client response';
    end if;
  end if;

  if old.status = 'Draft' and new.status in ('Approved', 'Declined') then
    raise exception 'Change orders require client approval via the secure approval link';
  end if;

  if old.status = 'Draft' and new.status = 'Sent' then
    new.sent_at := coalesce(new.sent_at, timezone('utc', now()));
    new.token_expires_at := coalesce(new.token_expires_at, timezone('utc', now()) + interval '30 days');
  end if;

  return new;
end;
$$;

create trigger trg_change_orders_guard
  before update on public.change_orders
  for each row
  execute function public.guard_change_order_lifecycle();

-- Recalculate project.budget from approved proposal (or base_budget) + approved change orders
create or replace function public.sync_project_budget(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prop_total numeric(12,2);
  v_base numeric(12,2);
  v_co_total numeric(12,2);
begin
  select pr.total_amount
  into v_prop_total
  from public.proposals pr
  where pr.project_id = p_project_id
    and pr.status = 'Accepted'
    and pr.archived_at is null
  order by pr.version desc, pr.updated_at desc
  limit 1;

  select coalesce(v_prop_total, base_budget, 0.00)
  into v_base
  from public.projects
  where id = p_project_id;

  select coalesce(sum(cost_impact), 0.00)
  into v_co_total
  from public.change_orders
  where project_id = p_project_id
    and status = 'Approved'
    and archived_at is null;

  perform set_config('app.syncing_project_budget', 'on', true);
  update public.projects
  set
    base_budget = coalesce(v_base, 0.00),
    budget = round(greatest(0.00, coalesce(v_base, 0.00) + coalesce(v_co_total, 0.00)), 2)
  where id = p_project_id;
  perform set_config('app.syncing_project_budget', 'off', true);
end;
$$;

create trigger trg_projects_init_base_budget
  before insert or update on public.projects
  for each row
  execute function public.trg_projects_init_base_budget();

create or replace function public.trg_change_orders_sync_budget()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.sync_project_budget(coalesce(new.project_id, old.project_id));
  return coalesce(new, old);
end;
$$;

create trigger trg_change_orders_sync_budget
  after insert or update or delete on public.change_orders
  for each row
  execute function public.trg_change_orders_sync_budget();

-- Client online Change Order approval RPC (called by sign-public-doc Edge Function)
create or replace function public.approve_change_order(
  p_token text,
  p_signer_name text,
  p_decision text,
  p_comment text default null,
  p_ip text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_co public.change_orders%rowtype;
  v_proj public.projects%rowtype;
  v_new_status text;
  v_notif_kind text;
begin
  if p_decision not in ('approved', 'declined') then
    raise exception 'Decision must be approved or declined';
  end if;

  select *
  into v_co
  from public.change_orders
  where secret_token = trim(p_token)
    and archived_at is null
  limit 1;

  if not found then
    raise exception 'Change order not found';
  end if;

  if v_co.token_revoked_at is not null then
    raise exception 'This change order link has been revoked';
  end if;

  if v_co.token_expires_at is not null and v_co.token_expires_at < timezone('utc', now()) then
    raise exception 'This change order link has expired';
  end if;

  if v_co.status <> 'Sent' then
    raise exception 'This change order is no longer open for approval (status: %)', v_co.status;
  end if;

  v_new_status := case when p_decision = 'approved' then 'Approved' else 'Declined' end;
  v_notif_kind := case when p_decision = 'approved' then 'change_order_approved' else 'change_order_rejected' end;

  insert into public.signatures (entity_type, entity_id, signer_name, decision, ip_address, user_agent)
  values ('change_order', v_co.id, trim(p_signer_name), p_decision, p_ip, p_user_agent);

  perform set_config('app.allow_co_lifecycle', 'on', true);
  update public.change_orders
  set
    status = v_new_status,
    approved_at = case when p_decision = 'approved' then timezone('utc', now()) else null end
  where id = v_co.id;
  perform set_config('app.allow_co_lifecycle', 'off', true);

  perform public.sync_project_budget(v_co.project_id);

  select * into v_proj from public.projects where id = v_co.project_id;

  if v_proj.owner_id is not null then
    insert into public.notifications (user_id, kind, title, body, link_path, created_by)
    values (
      v_proj.owner_id,
      v_notif_kind,
      'Change Order ' || v_new_status || ': ' || v_co.co_number,
      trim(p_signer_name) || ' ' || lower(v_new_status) || ' ' || v_co.title
        || coalesce(' — ' || nullif(trim(p_comment), ''), '.'),
      '/projects/' || v_co.project_id,
      v_proj.owner_id
    );
  end if;

  insert into public.activities (entity_type, entity_id, kind, body, actor_id, created_by)
  values (
    'project',
    v_co.project_id,
    'system',
    'Change Order ' || v_co.co_number || ' ' || lower(v_new_status) || ' by ' || trim(p_signer_name),
    v_proj.owner_id,
    v_proj.owner_id
  );

  return jsonb_build_object(
    'status', v_new_status,
    'change_order_id', v_co.id,
    'project_id', v_co.project_id,
    'new_budget', v_proj.budget
  );
end;
$$;

revoke all on function public.approve_change_order(text, text, text, text, text, text) from public;
grant execute on function public.approve_change_order(text, text, text, text, text, text) to service_role;

-- 4. Extend Invoices, Invoice Items, and Payments (GST split, flat tax, FY series, partial payments)
alter table public.invoices
  add column if not exists issue_date date not null default current_date,
  add column if not exists tax_mode_snapshot text,
  add column if not exists paid_amount numeric(12,2) not null default 0.00,
  add column if not exists balance_due numeric(12,2) generated always as (greatest(0.00, round(total_amount - paid_amount, 2))) stored,
  add column if not exists paid_at timestamptz;

create or replace function public.trg_invoices_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.invoice_number is null or trim(new.invoice_number) = '' then
    new.invoice_number := public.generate_invoice_number();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_invoices_before_insert on public.invoices;
create trigger trg_invoices_before_insert
  before insert on public.invoices
  for each row
  execute function public.trg_invoices_before_insert();

-- Add missing audit/updated_at triggers on invoice_items and payments from Phase 2 base tables
drop trigger if exists trg_invoice_items_set_updated_at on public.invoice_items;
create trigger trg_invoice_items_set_updated_at
  before update on public.invoice_items
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_invoice_items_audit on public.invoice_items;
create trigger trg_invoice_items_audit
  after insert or update or delete on public.invoice_items
  for each row
  execute function public.log_audit();

drop trigger if exists trg_payments_set_updated_at on public.payments;
create trigger trg_payments_set_updated_at
  before update on public.payments
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_payments_audit on public.payments;
create trigger trg_payments_audit
  after insert or update or delete on public.payments
  for each row
  execute function public.log_audit();

-- Sync invoice paid_amount & status from non-archived payments
create or replace function public.sync_invoice_payment_status(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices%rowtype;
  v_paid numeric(12,2);
  v_tz text;
  v_local_today date;
  v_new_status text;
  v_paid_at timestamptz;
begin
  select * into v_inv from public.invoices where id = p_invoice_id;
  if not found then
    return;
  end if;

  select coalesce(timezone, 'Asia/Kolkata')
  into v_tz
  from public.settings
  where archived_at is null
  limit 1;

  v_local_today := (timezone(coalesce(v_tz, 'Asia/Kolkata'), timezone('utc', now())))::date;

  select coalesce(sum(amount), 0.00)
  into v_paid
  from public.payments
  where invoice_id = p_invoice_id
    and archived_at is null;

  if v_inv.total_amount > 0 and v_paid >= v_inv.total_amount then
    v_new_status := 'Paid';
    v_paid_at := coalesce(v_inv.paid_at, timezone('utc', now()));
  elsif v_inv.status = 'Paid' then
    v_new_status := case when v_inv.due_date < v_local_today then 'Overdue' else 'Sent' end;
    v_paid_at := null;
  else
    v_new_status := v_inv.status;
    v_paid_at := null;
  end if;

  update public.invoices
  set
    paid_amount = round(v_paid, 2),
    status = v_new_status,
    paid_at = v_paid_at
  where id = p_invoice_id;
end;
$$;

-- Recalculate invoice subtotal, CGST/SGST/IGST or flat tax, and total_amount in SQL
create or replace function public.recalculate_invoice_totals(p_invoice_id uuid)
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
  v_company_state text;
  v_client_state text;
  v_cgst numeric(12,2) := 0.00;
  v_sgst numeric(12,2) := 0.00;
  v_igst numeric(12,2) := 0.00;
  v_tax_amount numeric(12,2) := 0.00;
  v_flat_pct numeric(8,4);
  v_cgst_pct numeric(8,4);
  v_sgst_pct numeric(8,4);
  v_igst_pct numeric(8,4);
begin
  select
    coalesce(sum(line_total), 0.00),
    coalesce(sum(case when taxable then line_total else 0.00 end), 0.00)
  into v_subtotal, v_taxable_subtotal
  from public.invoice_items
  where invoice_id = p_invoice_id
    and archived_at is null;

  select tax_mode, tax_rates, state
  into v_tax_mode, v_tax_rates, v_company_state
  from public.settings
  where archived_at is null
  limit 1;

  select c.state
  into v_client_state
  from public.invoices i
  join public.projects p on p.id = i.project_id
  left join public.clients c on c.id = p.client_id
  where i.id = p_invoice_id;

  v_tax_mode := coalesce(v_tax_mode, 'gst_split');

  if v_tax_mode = 'flat' then
    v_flat_pct := coalesce((v_tax_rates ->> 'flat_percent')::numeric, 18);
    v_tax_amount := round(v_taxable_subtotal * (v_flat_pct / 100.0), 2);
  else
    v_cgst_pct := coalesce((v_tax_rates ->> 'cgst_percent')::numeric, 9);
    v_sgst_pct := coalesce((v_tax_rates ->> 'sgst_percent')::numeric, 9);
    v_igst_pct := coalesce((v_tax_rates ->> 'igst_percent')::numeric, 18);

    if v_client_state is null
      or trim(v_client_state) = ''
      or lower(trim(v_client_state)) = lower(trim(coalesce(v_company_state, ''))) then
      v_cgst := round(v_taxable_subtotal * (v_cgst_pct / 100.0), 2);
      v_sgst := round(v_taxable_subtotal * (v_sgst_pct / 100.0), 2);
      v_tax_amount := v_cgst + v_sgst;
    else
      v_igst := round(v_taxable_subtotal * (v_igst_pct / 100.0), 2);
      v_tax_amount := v_igst;
    end if;
  end if;

  update public.invoices
  set
    subtotal = round(v_subtotal, 2),
    cgst_amount = v_cgst,
    sgst_amount = v_sgst,
    igst_amount = v_igst,
    tax_amount = v_tax_amount,
    total_amount = round(v_subtotal + v_tax_amount, 2),
    tax_mode_snapshot = v_tax_mode
  where id = p_invoice_id;

  perform public.sync_invoice_payment_status(p_invoice_id);
end;
$$;

create or replace function public.trg_recalc_invoice_items()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.recalculate_invoice_totals(coalesce(new.invoice_id, old.invoice_id));
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_invoice_items_recalc on public.invoice_items;
create trigger trg_invoice_items_recalc
  after insert or update or delete on public.invoice_items
  for each row
  execute function public.trg_recalc_invoice_items();

create or replace function public.trg_sync_payments_invoice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.sync_invoice_payment_status(coalesce(new.invoice_id, old.invoice_id));
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_payments_sync_invoice on public.payments;
create trigger trg_payments_sync_invoice
  after insert or update or delete on public.payments
  for each row
  execute function public.trg_sync_payments_invoice();

-- Create invoice from a proposal payment milestone
create or replace function public.create_milestone_invoice(
  p_project_id uuid,
  p_proposal_id uuid,
  p_label text,
  p_amount numeric,
  p_due_date date default (current_date + 7),
  p_taxable boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv_id uuid;
  v_inv_num text;
begin
  if auth.uid() is not null and not (public.is_owner_or_designer() and public.can_access_project(p_project_id)) then
    raise exception 'Permission denied to create invoice for this project';
  end if;

  if p_amount <= 0 then
    raise exception 'Invoice milestone amount must be positive';
  end if;

  v_inv_num := public.generate_invoice_number();

  insert into public.invoices (
    project_id, proposal_id, invoice_number, status, due_date, notes, created_by
  )
  values (
    p_project_id,
    p_proposal_id,
    v_inv_num,
    'Draft',
    coalesce(p_due_date, current_date + 7),
    'Milestone: ' || trim(p_label),
    auth.uid()
  )
  returning id into v_inv_id;

  insert into public.invoice_items (
    invoice_id, description, quantity, unit_price, taxable, created_by
  )
  values (
    v_inv_id,
    trim(p_label),
    1,
    round(p_amount, 2),
    coalesce(p_taxable, true),
    auth.uid()
  );

  return v_inv_id;
end;
$$;

revoke all on function public.create_milestone_invoice(uuid, uuid, text, numeric, date, boolean) from public;
grant execute on function public.create_milestone_invoice(uuid, uuid, text, numeric, date, boolean) to authenticated;

-- Update accept_proposal to use FY invoice numbering and sync project base_budget cleanly
create or replace function public.accept_proposal(
  p_token text,
  p_signer_name text,
  p_decision text,
  p_ip text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prop public.proposals%rowtype;
  v_proj public.projects%rowtype;
  v_deposit_amount numeric(12,2);
  v_inv_number text;
  v_invoice_id uuid;
begin
  if p_decision not in ('accepted', 'declined') then
    raise exception 'Decision must be accepted or declined';
  end if;

  select *
  into v_prop
  from public.proposals
  where secret_token = trim(p_token)
    and archived_at is null
  limit 1;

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
      base_budget = v_prop.total_amount
    where id = v_prop.project_id;

    perform public.sync_project_budget(v_prop.project_id);

    if v_prop.lead_id is not null then
      update public.leads set stage = 'Won' where id = v_prop.lead_id;
    end if;

    if v_prop.deposit_type = 'percent' then
      v_deposit_amount := round(v_prop.total_amount * (v_prop.deposit_value / 100.0), 2);
    else
      v_deposit_amount := least(v_prop.total_amount, v_prop.deposit_value);
    end if;

    if v_deposit_amount > 0 then
      v_inv_number := public.generate_invoice_number();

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

-- 5. Authoritative SQL View: project_financials
-- Computes budget = approved proposal (or base_budget) + approved COs,
-- spent = paid POs + logged labour, remaining, percent_used, and over_90_percent flag.
-- Scoped directly via is_owner_or_designer() and can_access_project() so aggregate spend
-- never leaks individual PO trade costs or contractor rates to Designers or unauthorized users.
create or replace view public.project_financials as
select
  p.id as project_id,
  p.name as project_name,
  p.stage as project_stage,
  p.owner_id,
  coalesce(prop.approved_proposal_total, p.base_budget, 0.00)::numeric(12,2) as approved_proposal_total,
  coalesce(co_app.approved_co_total, 0.00)::numeric(12,2) as approved_change_orders_total,
  coalesce(co_pend.pending_co_total, 0.00)::numeric(12,2) as pending_change_orders_total,
  round(
    greatest(
      0.00,
      coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
    ),
    2
  )::numeric(12,2) as budget_total,
  coalesce(po_paid.paid_po_total, 0.00)::numeric(12,2) as paid_po_total,
  coalesce(labour.labour_cost_total, 0.00)::numeric(12,2) as labour_cost_total,
  round(coalesce(po_paid.paid_po_total, 0.00) + coalesce(labour.labour_cost_total, 0.00), 2)::numeric(12,2) as spent_total,
  round(
    greatest(
      0.00,
      coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
    ) - (coalesce(po_paid.paid_po_total, 0.00) + coalesce(labour.labour_cost_total, 0.00)),
    2
  )::numeric(12,2) as remaining_amount,
  case
    when round(
      greatest(
        0.00,
        coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
      ),
      2
    ) > 0 then
      round(
        ((coalesce(po_paid.paid_po_total, 0.00) + coalesce(labour.labour_cost_total, 0.00))
          / round(
              greatest(
                0.00,
                coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
              ),
              2
            )
        ) * 100.0,
        2
      )::numeric(7,2)
    else 0.00::numeric(7,2)
  end as percent_used,
  (
    round(
      greatest(
        0.00,
        coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
      ),
      2
    ) > 0
    and (
      (coalesce(po_paid.paid_po_total, 0.00) + coalesce(labour.labour_cost_total, 0.00))
      / round(
          greatest(
            0.00,
            coalesce(prop.approved_proposal_total, p.base_budget, 0.00) + coalesce(co_app.approved_co_total, 0.00)
          ),
          2
        )
    ) * 100.0 >= 90.0
  ) as over_90_percent
from public.projects p
left join lateral (
  select pr.total_amount as approved_proposal_total
  from public.proposals pr
  where pr.project_id = p.id
    and pr.status = 'Accepted'
    and pr.archived_at is null
  order by pr.version desc, pr.updated_at desc
  limit 1
) prop on true
left join lateral (
  select coalesce(sum(co.cost_impact), 0.00) as approved_co_total
  from public.change_orders co
  where co.project_id = p.id
    and co.status = 'Approved'
    and co.archived_at is null
) co_app on true
left join lateral (
  select coalesce(sum(co.cost_impact), 0.00) as pending_co_total
  from public.change_orders co
  where co.project_id = p.id
    and co.status in ('Draft', 'Sent')
    and co.archived_at is null
) co_pend on true
left join lateral (
  select coalesce(sum(po.total_cost), 0.00) as paid_po_total
  from public.purchase_orders po
  where po.project_id = p.id
    and po.payment_status = 'Paid'
    and po.archived_at is null
) po_paid on true
left join lateral (
  select coalesce(sum(te.labour_cost), 0.00) as labour_cost_total
  from public.time_entries te
  join public.tasks t on t.id = te.task_id
  where t.project_id = p.id
    and t.archived_at is null
    and te.archived_at is null
) labour on true
where p.archived_at is null
  and public.is_owner_or_designer()
  and public.can_access_project(p.id);

grant select on public.project_financials to authenticated;

-- 6. Daily Overdue Invoice & 90% Budget Alert Jobs (SQL + Edge Function callable)
create or replace function public.mark_overdue_invoices()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text;
  v_local_today date;
  v_updated integer := 0;
  v_inv record;
  v_owner_id uuid;
begin
  select coalesce(timezone, 'Asia/Kolkata')
  into v_tz
  from public.settings
  where archived_at is null
  limit 1;

  v_local_today := (timezone(coalesce(v_tz, 'Asia/Kolkata'), timezone('utc', now())))::date;

  for v_inv in
    select i.id, i.project_id, i.invoice_number, i.total_amount, i.paid_amount, p.owner_id, p.name as project_name
    from public.invoices i
    join public.projects p on p.id = i.project_id
    where i.status = 'Sent'
      and i.archived_at is null
      and (i.total_amount - i.paid_amount) > 0
      and i.due_date < v_local_today
      and (
        auth.uid() is null
        or (public.is_owner_or_designer() and public.can_access_project(i.project_id))
      )
  loop
    update public.invoices
    set status = 'Overdue'
    where id = v_inv.id;

    v_updated := v_updated + 1;

    v_owner_id := v_inv.owner_id;
    if v_owner_id is not null and not exists (
      select 1 from public.notifications n
      where n.user_id = v_owner_id
        and n.kind = 'invoice_overdue'
        and n.title = 'Invoice overdue: ' || v_inv.invoice_number
        and (timezone(coalesce(v_tz, 'Asia/Kolkata'), n.created_at))::date = v_local_today
    ) then
      insert into public.notifications (user_id, kind, title, body, link_path, created_by)
      values (
        v_owner_id,
        'invoice_overdue',
        'Invoice overdue: ' || v_inv.invoice_number,
        v_inv.project_name || ' has an unpaid balance due.',
        '/projects/' || v_inv.project_id,
        v_owner_id
      );
    end if;
  end loop;

  return v_updated;
end;
$$;

revoke all on function public.mark_overdue_invoices() from public;
grant execute on function public.mark_overdue_invoices() to authenticated, service_role;

create or replace function public.generate_daily_studio_digest()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz text;
  v_local_today date;
  v_overdue_invoices integer := 0;
  v_budget_alerts integer := 0;
  v_digest_queued integer := 0;
  v_proj record;
  v_user record;
  v_followups_cnt integer;
  v_deliveries_cnt integer;
  v_overdue_inv_cnt integer;
  v_over_budget_cnt integer;
  v_body text;
begin
  select coalesce(timezone, 'Asia/Kolkata')
  into v_tz
  from public.settings
  where archived_at is null
  limit 1;

  v_local_today := (timezone(coalesce(v_tz, 'Asia/Kolkata'), timezone('utc', now())))::date;

  -- 1) Transition past-due Sent invoices to Overdue
  v_overdue_invoices := public.mark_overdue_invoices();

  -- 2) Notify project owners when budget spend reaches >= 90%
  for v_proj in
    select
      p.id as project_id,
      p.name as project_name,
      p.owner_id,
      round(
        greatest(
          0.00,
          coalesce(
            (select pr.total_amount from public.proposals pr where pr.project_id = p.id and pr.status = 'Accepted' and pr.archived_at is null order by pr.version desc, pr.updated_at desc limit 1),
            p.base_budget,
            0.00
          )
          + coalesce((select sum(co.cost_impact) from public.change_orders co where co.project_id = p.id and co.status = 'Approved' and co.archived_at is null), 0.00)
        ),
        2
      ) as budget_total,
      round(
        coalesce((select sum(po.total_cost) from public.purchase_orders po where po.project_id = p.id and po.payment_status = 'Paid' and po.archived_at is null), 0.00)
        + coalesce((select sum(te.labour_cost) from public.time_entries te join public.tasks t on t.id = te.task_id where t.project_id = p.id and t.archived_at is null and te.archived_at is null), 0.00),
        2
      ) as spent_total
    from public.projects p
    where p.archived_at is null
      and p.stage <> 'Closed'
      and p.owner_id is not null
  loop
    if v_proj.budget_total > 0 and (v_proj.spent_total / v_proj.budget_total) * 100.0 >= 90.0 then
      if not exists (
        select 1 from public.notifications n
        where n.user_id = v_proj.owner_id
          and n.kind = 'budget_over_90'
          and n.link_path = '/projects/' || v_proj.project_id
          and (timezone(coalesce(v_tz, 'Asia/Kolkata'), n.created_at))::date = v_local_today
      ) then
        insert into public.notifications (user_id, kind, title, body, link_path, created_by)
        values (
          v_proj.owner_id,
          'budget_over_90',
          'Budget alert (90%+): ' || v_proj.project_name,
          'Spent ' || v_proj.spent_total || ' of ' || v_proj.budget_total || '.',
          '/projects/' || v_proj.project_id,
          v_proj.owner_id
        );
        v_budget_alerts := v_budget_alerts + 1;
      end if;
    end if;
  end loop;

  -- 3) Queue one daily digest email per active Owner / Designer / Procurement user
  for v_user in
    select pr.id, pr.full_name, pr.role, u.email
    from public.profiles pr
    join auth.users u on u.id = pr.id
    where pr.active = true
      and pr.archived_at is null
      and pr.role in ('owner', 'designer', 'procurement')
      and u.email is not null
  loop
    select count(*) into v_followups_cnt
    from public.leads l
    where l.archived_at is null
      and l.stage not in ('Won', 'Lost')
      and (v_user.role = 'owner' or l.owner_id = v_user.id)
      and l.next_follow_up is not null
      and (timezone(coalesce(v_tz, 'Asia/Kolkata'), l.next_follow_up))::date <= v_local_today;

    select count(*) into v_deliveries_cnt
    from public.deliveries d
    where d.archived_at is null
      and d.actual_date is null
      and d.expected_date between v_local_today and (v_local_today + 2);

    select count(*) into v_overdue_inv_cnt
    from public.invoices i
    join public.projects p on p.id = i.project_id
    where i.archived_at is null
      and i.status = 'Overdue'
      and (v_user.role = 'owner' or p.owner_id = v_user.id);

    select count(*) into v_over_budget_cnt
    from public.notifications n
    where n.user_id = v_user.id
      and n.kind = 'budget_over_90'
      and (timezone(coalesce(v_tz, 'Asia/Kolkata'), n.created_at))::date = v_local_today;

    if (v_followups_cnt + v_deliveries_cnt + v_overdue_inv_cnt + v_over_budget_cnt) > 0
      and not exists (
        select 1 from public.email_queue eq
        where eq.recipient_email = v_user.email
          and eq.subject like 'Crafted Notion Daily Digest%'
          and (timezone(coalesce(v_tz, 'Asia/Kolkata'), eq.created_at))::date = v_local_today
      ) then
      v_body := 'Hello ' || coalesce(v_user.full_name, 'Team') || E',\n\n'
        || 'Your daily studio summary (' || v_local_today::text || E'):\n'
        || '- Follow-ups due or overdue: ' || v_followups_cnt || E'\n'
        || '- Deliveries due within 2 days: ' || v_deliveries_cnt || E'\n'
        || '- Overdue invoices: ' || v_overdue_inv_cnt || E'\n'
        || '- Projects at 90%+ budget: ' || v_over_budget_cnt || E'\n';

      insert into public.email_queue (recipient_email, subject, body_html, body_text, status)
      values (
        v_user.email,
        'Crafted Notion Daily Digest — ' || v_local_today::text,
        '<pre style="font-family:sans-serif;font-size:15px;">' || v_body || '</pre>',
        v_body,
        'pending'
      );
      v_digest_queued := v_digest_queued + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'overdue_invoices', v_overdue_invoices,
    'budget_alerts', v_budget_alerts,
    'digest_queued', v_digest_queued
  );
end;
$$;

revoke all on function public.generate_daily_studio_digest() from public;
grant execute on function public.generate_daily_studio_digest() to service_role;
