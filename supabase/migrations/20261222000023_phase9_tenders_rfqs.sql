-- Phase 9: Tenders, Tender Addenda, RFQ Packages, Vendor Invites (/q/:token),
-- Vendor Bid Comparison & Award to Purchase Order (PRD v2.1 Sections 13.4, 15.4)

-- ============================================================================
-- 1. Tenders & Tender Addenda (Owner & Manager ONLY)
-- ============================================================================
create table if not exists public.tenders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  tender_number text not null check (char_length(trim(tender_number)) > 0),
  title text not null check (char_length(trim(title)) > 0),
  client_name text,
  status text not null default 'Draft' check (
    status in ('Draft', 'Submitted', 'Won', 'Lost', 'Cancelled')
  ),
  due_at timestamptz,
  submitted_at timestamptz,
  estimated_value numeric(12,2) not null default 0.00 check (estimated_value >= 0),
  bid_value numeric(12,2) not null default 0.00 check (bid_value >= 0),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create unique index if not exists uniq_tenders_number_active
  on public.tenders (lower(tender_number))
  where archived_at is null;
create index if not exists idx_tenders_status_due on public.tenders (status, due_at) where archived_at is null;

alter table public.tenders enable row level security;

-- STRICT PERMISSIONS (Section 13.4): Owner & Manager ONLY; Designer & Site Engineer denied
drop policy if exists "tenders_admin_only" on public.tenders;
create policy "tenders_admin_only"
  on public.tenders
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_tenders_set_updated_at on public.tenders;
create trigger trg_tenders_set_updated_at
  before update on public.tenders
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_tenders_audit on public.tenders;
create trigger trg_tenders_audit
  after insert or update or delete on public.tenders
  for each row
  execute function public.log_audit();

create table if not exists public.tender_addenda (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  addendum_number text not null check (char_length(trim(addendum_number)) > 0),
  title text not null check (char_length(trim(title)) > 0),
  description text,
  issued_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_tender_addenda_parent on public.tender_addenda (tender_id, issued_at desc) where archived_at is null;

alter table public.tender_addenda enable row level security;

drop policy if exists "tender_addenda_admin_only" on public.tender_addenda;
create policy "tender_addenda_admin_only"
  on public.tender_addenda
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_tender_addenda_set_updated_at on public.tender_addenda;
create trigger trg_tender_addenda_set_updated_at
  before update on public.tender_addenda
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_tender_addenda_audit on public.tender_addenda;
create trigger trg_tender_addenda_audit
  after insert or update or delete on public.tender_addenda
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 2. RFQ Packages, Items, Tokenized Invites & Vendor Bids (Owner & Manager ONLY)
-- ============================================================================
create table if not exists public.rfq_packages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  tender_id uuid references public.tenders(id) on delete set null,
  boq_id uuid references public.boqs(id) on delete set null,
  package_number text not null check (char_length(trim(package_number)) > 0),
  title text not null check (char_length(trim(title)) > 0),
  trade text not null default 'General',
  status text not null default 'Open' check (
    status in ('Draft', 'Open', 'Locked', 'Awarded', 'Cancelled')
  ),
  due_date timestamptz,
  awarded_vendor_id uuid references public.vendors(id) on delete set null,
  awarded_po_id uuid references public.purchase_orders(id) on delete set null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create unique index if not exists uniq_rfq_packages_num_active
  on public.rfq_packages (lower(package_number))
  where archived_at is null;
create index if not exists idx_rfq_packages_project on public.rfq_packages (project_id) where archived_at is null;

alter table public.rfq_packages enable row level security;

drop policy if exists "rfq_packages_admin_only" on public.rfq_packages;
create policy "rfq_packages_admin_only"
  on public.rfq_packages
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_rfq_packages_set_updated_at on public.rfq_packages;
create trigger trg_rfq_packages_set_updated_at
  before update on public.rfq_packages
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_rfq_packages_audit on public.rfq_packages;
create trigger trg_rfq_packages_audit
  after insert or update or delete on public.rfq_packages
  for each row
  execute function public.log_audit();

create table if not exists public.rfq_items (
  id uuid primary key default gen_random_uuid(),
  rfq_package_id uuid not null references public.rfq_packages(id) on delete cascade,
  boq_item_id uuid references public.boq_items(id) on delete set null,
  item_code text not null default '01.001',
  description text not null check (char_length(trim(description)) > 0),
  unit text not null default 'unit',
  quantity numeric(14,4) not null default 1.0000 check (quantity > 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_rfq_items_package on public.rfq_items (rfq_package_id, sort_order) where archived_at is null;

alter table public.rfq_items enable row level security;

drop policy if exists "rfq_items_admin_only" on public.rfq_items;
create policy "rfq_items_admin_only"
  on public.rfq_items
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_rfq_items_set_updated_at on public.rfq_items;
create trigger trg_rfq_items_set_updated_at
  before update on public.rfq_items
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_rfq_items_audit on public.rfq_items;
create trigger trg_rfq_items_audit
  after insert or update or delete on public.rfq_items
  for each row
  execute function public.log_audit();

create table if not exists public.rfq_invites (
  id uuid primary key default gen_random_uuid(),
  rfq_package_id uuid not null references public.rfq_packages(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  secret_token text not null unique default encode(gen_random_bytes(24), 'hex') check (char_length(secret_token) >= 32),
  expires_at timestamptz not null default (timezone('utc', now()) + interval '30 days'),
  revoked_at timestamptz,
  locked_at timestamptz,
  invited_at timestamptz not null default timezone('utc', now()),
  last_viewed_at timestamptz,
  submitted_at timestamptz,
  submitted_ip text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (rfq_package_id, vendor_id)
);

create index if not exists idx_rfq_invites_token on public.rfq_invites (secret_token) where archived_at is null;

alter table public.rfq_invites enable row level security;

drop policy if exists "rfq_invites_admin_only" on public.rfq_invites;
create policy "rfq_invites_admin_only"
  on public.rfq_invites
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_rfq_invites_set_updated_at on public.rfq_invites;
create trigger trg_rfq_invites_set_updated_at
  before update on public.rfq_invites
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_rfq_invites_audit on public.rfq_invites;
create trigger trg_rfq_invites_audit
  after insert or update or delete on public.rfq_invites
  for each row
  execute function public.log_audit();

create table if not exists public.rfq_bids (
  id uuid primary key default gen_random_uuid(),
  rfq_package_id uuid not null references public.rfq_packages(id) on delete cascade,
  rfq_invite_id uuid not null references public.rfq_invites(id) on delete cascade,
  rfq_item_id uuid not null references public.rfq_items(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  unit_rate numeric(12,2) not null default 0.00 check (unit_rate >= 0),
  lead_time_days integer not null default 14 check (lead_time_days >= 0),
  validity_days integer not null default 30 check (validity_days >= 1),
  exclusions text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (rfq_invite_id, rfq_item_id)
);

create index if not exists idx_rfq_bids_package on public.rfq_bids (rfq_package_id, vendor_id) where archived_at is null;

alter table public.rfq_bids enable row level security;

drop policy if exists "rfq_bids_admin_only" on public.rfq_bids;
create policy "rfq_bids_admin_only"
  on public.rfq_bids
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_rfq_bids_set_updated_at on public.rfq_bids;
create trigger trg_rfq_bids_set_updated_at
  before update on public.rfq_bids
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_rfq_bids_audit on public.rfq_bids;
create trigger trg_rfq_bids_audit
  after insert or update or delete on public.rfq_bids
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 3. Public RFQ Token Functions (Called exclusively by Edge Functions)
-- ============================================================================
create or replace function public.get_rfq_by_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.rfq_invites%rowtype;
  v_pkg public.rfq_packages%rowtype;
  v_vendor public.vendors%rowtype;
  v_settings jsonb;
  v_items jsonb;
  v_bids jsonb;
  v_is_locked boolean := false;
begin
  select *
  into v_invite
  from public.rfq_invites
  where secret_token = trim(p_token)
    and archived_at is null
  limit 1;

  if not found then
    raise exception 'Quote request not found';
  end if;

  if v_invite.revoked_at is not null then
    raise exception 'This quote link has been revoked';
  end if;

  if v_invite.expires_at is not null and v_invite.expires_at < timezone('utc', now()) then
    raise exception 'This quote link has expired';
  end if;

  select * into v_pkg from public.rfq_packages where id = v_invite.rfq_package_id and archived_at is null;
  if not found then
    raise exception 'RFQ package not found';
  end if;

  select * into v_vendor from public.vendors where id = v_invite.vendor_id;

  update public.rfq_invites
  set last_viewed_at = timezone('utc', now())
  where id = v_invite.id;

  v_is_locked :=
    v_invite.locked_at is not null
    or v_pkg.status <> 'Open'
    or (v_pkg.due_date is not null and v_pkg.due_date < timezone('utc', now()));

  select jsonb_build_object(
    'company_name', company_name,
    'address', address,
    'phone', phone,
    'email', email,
    'currency', currency,
    'timezone', timezone
  )
  into v_settings
  from public.settings
  where archived_at is null
  limit 1;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', ri.id,
      'item_code', ri.item_code,
      'description', ri.description,
      'unit', ri.unit,
      'quantity', ri.quantity,
      'sort_order', ri.sort_order
    ) order by ri.sort_order, ri.created_at
  ), '[]'::jsonb)
  into v_items
  from public.rfq_items ri
  where ri.rfq_package_id = v_pkg.id
    and ri.archived_at is null;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'rfq_item_id', rb.rfq_item_id,
      'unit_rate', rb.unit_rate,
      'lead_time_days', rb.lead_time_days,
      'validity_days', rb.validity_days,
      'exclusions', rb.exclusions,
      'notes', rb.notes
    )
  ), '[]'::jsonb)
  into v_bids
  from public.rfq_bids rb
  where rb.rfq_invite_id = v_invite.id
    and rb.archived_at is null;

  return jsonb_build_object(
    'package', jsonb_build_object(
      'id', v_pkg.id,
      'package_number', v_pkg.package_number,
      'title', v_pkg.title,
      'trade', v_pkg.trade,
      'status', v_pkg.status,
      'due_date', v_pkg.due_date,
      'notes', v_pkg.notes
    ),
    'vendor', jsonb_build_object(
      'id', v_vendor.id,
      'name', v_vendor.name,
      'contact_name', v_vendor.contact_name,
      'email', v_vendor.email
    ),
    'invite', jsonb_build_object(
      'id', v_invite.id,
      'submitted_at', v_invite.submitted_at,
      'is_locked', v_is_locked
    ),
    'settings', coalesce(v_settings, '{}'::jsonb),
    'items', v_items,
    'bids', v_bids
  );
end;
$$;

revoke all on function public.get_rfq_by_token(text) from public;
grant execute on function public.get_rfq_by_token(text) to service_role;

create or replace function public.submit_rfq_bid_by_token(
  p_token text,
  p_bids jsonb,
  p_lead_time_days integer default 14,
  p_validity_days integer default 30,
  p_exclusions text default null,
  p_ip text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.rfq_invites%rowtype;
  v_pkg public.rfq_packages%rowtype;
  v_vendor_name text;
  v_entry jsonb;
  v_item_id uuid;
  v_rate numeric(12,2);
  v_notes text;
  v_count integer := 0;
  v_admin_id uuid;
begin
  select *
  into v_invite
  from public.rfq_invites
  where secret_token = trim(p_token)
    and archived_at is null
  limit 1;

  if not found then
    raise exception 'Quote request not found';
  end if;

  if v_invite.revoked_at is not null then
    raise exception 'This quote link has been revoked';
  end if;

  if v_invite.expires_at is not null and v_invite.expires_at < timezone('utc', now()) then
    raise exception 'This quote link has expired';
  end if;

  if v_invite.locked_at is not null then
    raise exception 'This quote submission is locked';
  end if;

  select * into v_pkg from public.rfq_packages where id = v_invite.rfq_package_id and archived_at is null;
  if not found or v_pkg.status <> 'Open' then
    raise exception 'This RFQ package is no longer accepting quotes';
  end if;

  if v_pkg.due_date is not null and v_pkg.due_date < timezone('utc', now()) then
    raise exception 'Submission deadline has passed — quote locked';
  end if;

  for v_entry in select * from jsonb_array_elements(coalesce(p_bids, '[]'::jsonb))
  loop
    v_item_id := (v_entry ->> 'rfq_item_id')::uuid;
    v_rate := round(greatest(coalesce((v_entry ->> 'unit_rate')::numeric, 0.00), 0.00), 2);
    v_notes := nullif(trim(coalesce(v_entry ->> 'notes', '')), '');

    if exists (
      select 1 from public.rfq_items ri
      where ri.id = v_item_id and ri.rfq_package_id = v_pkg.id and ri.archived_at is null
    ) then
      insert into public.rfq_bids (
        rfq_package_id, rfq_invite_id, rfq_item_id, vendor_id,
        unit_rate, lead_time_days, validity_days, exclusions, notes
      ) values (
        v_pkg.id, v_invite.id, v_item_id, v_invite.vendor_id,
        v_rate, greatest(coalesce(p_lead_time_days, 14), 0),
        greatest(coalesce(p_validity_days, 30), 1),
        nullif(trim(coalesce(p_exclusions, '')), ''), v_notes
      )
      on conflict (rfq_invite_id, rfq_item_id) do update set
        unit_rate = excluded.unit_rate,
        lead_time_days = excluded.lead_time_days,
        validity_days = excluded.validity_days,
        exclusions = excluded.exclusions,
        notes = excluded.notes,
        archived_at = null;
      v_count := v_count + 1;
    end if;
  end loop;

  update public.rfq_invites
  set submitted_at = timezone('utc', now()), submitted_ip = p_ip
  where id = v_invite.id;

  select name into v_vendor_name from public.vendors where id = v_invite.vendor_id;

  if v_pkg.project_id is not null then
    insert into public.activities (entity_type, entity_id, kind, body, created_by)
    values (
      'project',
      v_pkg.project_id,
      'system',
      'Vendor quote received for ' || v_pkg.package_number || ' from ' || coalesce(v_vendor_name, 'Vendor'),
      v_pkg.created_by
    );
  end if;

  for v_admin_id in
    select id from public.profiles where role in ('owner', 'manager') and active = true and archived_at is null
  loop
    perform public.emit_notification(
      v_admin_id,
      'rfq_bid_received',
      'Quote submitted: ' || v_pkg.package_number,
      coalesce(v_vendor_name, 'Vendor') || ' submitted pricing (' || v_count || ' line items).',
      '/orders',
      'rfq_bid_' || v_invite.id || '_' || v_count
    );
  end loop;

  return jsonb_build_object(
    'ok', true,
    'submitted_lines', v_count,
    'submitted_at', timezone('utc', now())
  );
end;
$$;

revoke all on function public.submit_rfq_bid_by_token(text, jsonb, integer, integer, text, text) from public;
grant execute on function public.submit_rfq_bid_by_token(text, jsonb, integer, integer, text, text) to service_role;

-- ============================================================================
-- 4. Award RFQ -> Draft Purchase Order & Won Tender -> Project Conversion
-- ============================================================================
create or replace function public.award_rfq(p_package_id uuid, p_vendor_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pkg public.rfq_packages%rowtype;
  v_po_number text;
  v_po_id uuid;
  v_total numeric(12,2) := 0.00;
  v_item record;
  v_rate numeric(12,2);
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can award RFQ packages';
  end if;

  select * into v_pkg from public.rfq_packages where id = p_package_id and archived_at is null;
  if not found then
    raise exception 'RFQ package not found';
  end if;

  v_po_number := 'PO-' || to_char(timezone('utc', now()), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 4));

  insert into public.purchase_orders (
    project_id, vendor_id, po_number, status, notes, created_by
  ) values (
    v_pkg.project_id,
    p_vendor_id,
    v_po_number,
    'Draft',
    'Awarded from RFQ ' || v_pkg.package_number || ' — ' || v_pkg.title,
    auth.uid()
  )
  returning id into v_po_id;

  for v_item in
    select ri.*
    from public.rfq_items ri
    where ri.rfq_package_id = v_pkg.id and ri.archived_at is null
    order by ri.sort_order, ri.created_at
  loop
    select coalesce(rb.unit_rate, 0.00)
    into v_rate
    from public.rfq_bids rb
    where rb.rfq_package_id = v_pkg.id
      and rb.rfq_item_id = v_item.id
      and rb.vendor_id = p_vendor_id
      and rb.archived_at is null
    limit 1;

    insert into public.po_lines (
      po_id, description, quantity, unit, unit_cost, created_by
    ) values (
      v_po_id,
      v_item.item_code || ' — ' || v_item.description,
      round(greatest(v_item.quantity, 0.01), 2),
      v_item.unit,
      coalesce(v_rate, 0.00),
      auth.uid()
    );

    v_total := v_total + round(round(greatest(v_item.quantity, 0.01), 2) * coalesce(v_rate, 0.00), 2);
  end loop;

  update public.purchase_orders set total_cost = round(v_total, 2) where id = v_po_id;

  update public.rfq_packages
  set
    status = 'Awarded',
    awarded_vendor_id = p_vendor_id,
    awarded_po_id = v_po_id
  where id = v_pkg.id;

  return v_po_id;
end;
$$;

revoke all on function public.award_rfq(uuid, uuid) from public;
grant execute on function public.award_rfq(uuid, uuid) to authenticated;

create or replace function public.convert_won_tender(p_tender_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t public.tenders%rowtype;
  v_client_id uuid;
  v_project_id uuid;
  v_boq_id uuid;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can convert tenders';
  end if;

  select * into v_t from public.tenders where id = p_tender_id and archived_at is null;
  if not found then
    raise exception 'Tender not found';
  end if;

  if v_t.project_id is not null then
    return v_t.project_id;
  end if;

  insert into public.clients (name, notes, created_by)
  values (coalesce(nullif(trim(v_t.client_name), ''), v_t.title || ' Client'), v_t.notes, auth.uid())
  returning id into v_client_id;

  insert into public.projects (
    name, client_id, project_type, stage, size, budget, base_budget, owner_id, lead_id, notes, created_by
  ) values (
    v_t.title,
    v_client_id,
    'Turnkey Tender',
    'Design',
    'Large',
    v_t.bid_value,
    v_t.bid_value,
    auth.uid(),
    v_t.lead_id,
    v_t.notes,
    auth.uid()
  )
  returning id into v_project_id;

  insert into public.boqs (project_id, version, title, status, created_by)
  values (v_project_id, 1, v_t.title || ' — Tender BOQ v1', 'Draft', auth.uid())
  returning id into v_boq_id;

  update public.tenders
  set status = 'Won', project_id = v_project_id
  where id = v_t.id;

  return v_project_id;
end;
$$;

revoke all on function public.convert_won_tender(uuid) from public;
grant execute on function public.convert_won_tender(uuid) to authenticated;
