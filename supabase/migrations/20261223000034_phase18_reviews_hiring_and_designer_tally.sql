-- Phase 18: Designer Room-First Workspace, Room Templates, Selection Flows, Reviews & Hiring Pipeline
-- Strictly additive migration preserving all existing tables, profiles.role, and URLs.

-- 1. Room Templates & Palettes (Designer Room-First Workspace)
create table if not exists public.room_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) > 0),
  room_type text not null default 'Living Room',
  style_notes text,
  palette_swatches jsonb not null default '[]'::jsonb,
  default_items jsonb not null default '[]'::jsonb,
  is_system boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.room_templates enable row level security;

drop trigger if exists trg_room_templates_set_updated_at on public.room_templates;
create trigger trg_room_templates_set_updated_at before update on public.room_templates for each row execute function public.set_updated_at();
drop trigger if exists trg_room_templates_audit on public.room_templates;
create trigger trg_room_templates_audit after insert or update or delete on public.room_templates for each row execute function public.log_audit();

drop policy if exists "room_templates_select" on public.room_templates;
create policy "room_templates_select"
  on public.room_templates for select to authenticated
  using (archived_at is null and public.has_permission('boards', 'view'));

drop policy if exists "room_templates_insert" on public.room_templates;
create policy "room_templates_insert"
  on public.room_templates for insert to authenticated
  with check (public.has_permission('boards', 'edit'));

drop policy if exists "room_templates_update" on public.room_templates;
create policy "room_templates_update"
  on public.room_templates for update to authenticated
  using (public.has_permission('boards', 'edit'))
  with check (public.has_permission('boards', 'edit'));

insert into public.room_templates (name, room_type, style_notes, palette_swatches, default_items, is_system)
values
  (
    'Warm Minimalist Living Room',
    'Living Room',
    'Calibrated linen neutrals, fluted teak accents, matte black hardware, and layered ambient cove lighting.',
    '[{"hex":"#F5F2EC","label":"Limewash Chalk"},{"hex":"#C8B6A2","label":"Raw Oak"},{"hex":"#262320","label":"Charcoal Iron"},{"hex":"#D9232A","label":"Signature Accent"}]'::jsonb,
    '["3-Seater Linen Sofa","Fluted Oak TV Console","Hand-Knotted Wool Rug","Brushed Brass Floor Lamp"]'::jsonb,
    true
  ),
  (
    'Contemporary Modular Kitchen',
    'Kitchen',
    'High-moisture BWR carcass, matte PU upper cabinetry, quartz waterfall counter, and soft-close tandem hardware.',
    '[{"hex":"#EAE7E1","label":"Alabaster PU"},{"hex":"#4F554B","label":"Sage Matte"},{"hex":"#D8D3CA","label":"Statuario Quartz"},{"hex":"#1F1F1F","label":"Profile Matte Black"}]'::jsonb,
    '["BWR Base & Tall Units","Quartz Countertop Slab","Anti-Skid Floor Tile","Under-Cabinet LED Strip"]'::jsonb,
    true
  ),
  (
    'Calm Master Bedroom Suite',
    'Bedroom',
    'Upholstered acoustic headboard, cane wardrobe shutters, warm 2700K bedside pendants, and engineered oak flooring.',
    '[{"hex":"#EFEAE2","label":"Warm Plaster"},{"hex":"#A88B6D","label":"Cane & Teak"},{"hex":"#6C737B","label":"Muted Slate"},{"hex":"#342B24","label":"Smoked Walnut"}]'::jsonb,
    '["King Upholstered Bed","Cane Sliding Wardrobe","Engineered Wood Flooring","Blackout Drapery"]'::jsonb,
    true
  ),
  (
    'Compact Studio / WFH Cabin',
    'Study',
    'Acoustic slatted backing, floating birch workstation, cable-managed credenza, and glare-free linear task light.',
    '[{"hex":"#F7F6F2","label":"Paper White"},{"hex":"#BFA888","label":"Birch Ply"},{"hex":"#3D4852","label":"Nordic Steel"},{"hex":"#111111","label":"Architectural Ink"}]'::jsonb,
    '["Floating Birch Desk","Acoustic Slat Panel","Ergonomic Task Chair","4000K Linear Pendant"]'::jsonb,
    true
  )
on conflict (name) do nothing;

-- 2. Zero-Retype Selection Conversion RPCs (Selections -> BOQ, Proposal, PO)
create or replace function public.push_selections_to_boq(
  p_project_id uuid,
  p_selection_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_boq_id uuid;
  v_next_ver integer;
  v_sort integer := 0;
  v_sel record;
begin
  if auth.uid() is not null then
    if not public.has_permission('estimating_boq', 'edit') or not public.can_access_project(p_project_id) then
      raise exception 'You do not have permission to push selections to BOQ.';
    end if;
  end if;

  if coalesce(array_length(p_selection_ids, 1), 0) = 0 then
    raise exception 'Select at least one board item to push to BOQ.';
  end if;

  select id into v_boq_id
  from public.boqs
  where project_id = p_project_id and status = 'Draft' and archived_at is null
  order by version desc, created_at desc
  limit 1;

  if v_boq_id is null then
    select coalesce(max(version), 0) + 1 into v_next_ver
    from public.boqs where project_id = p_project_id;

    insert into public.boqs (project_id, version, title, status, created_by)
    values (p_project_id, v_next_ver, 'Project BOQ v' || v_next_ver || ' — Room Selections', 'Draft', auth.uid())
    returning id into v_boq_id;
  end if;

  select coalesce(max(sort_order), 0) into v_sort from public.boq_items where boq_id = v_boq_id;

  for v_sel in
    select
      s.id as selection_id,
      s.room_id,
      greatest(s.quantity, 1.00) as qty,
      p.id as product_id,
      p.name as product_name,
      p.sku,
      p.price_unit,
      coalesce((
        select rp.unit_price
        from public.product_retail_prices rp
        where rp.product_id = p.id and rp.archived_at is null
        order by rp.effective_from desc, rp.created_at desc
        limit 1
      ), 0.00) as retail_price
    from public.selections s
    join public.products p on p.id = s.product_id
    where s.project_id = p_project_id
      and s.archived_at is null
      and s.id = any(p_selection_ids)
    order by s.created_at asc
  loop
    v_sort := v_sort + 1;
    insert into public.boq_items (
      boq_id, project_id, section_code, item_code, description,
      room_id, kind, source, unit, quantity, unit_rate, sort_order, created_by
    ) values (
      v_boq_id,
      p_project_id,
      '02',
      '02.' || lpad(v_sort::text, 2, '0'),
      v_sel.product_name || ' (' || v_sel.sku || ')',
      v_sel.room_id,
      'supply',
      'manual',
      v_sel.price_unit,
      v_sel.qty,
      v_sel.retail_price,
      v_sort,
      auth.uid()
    );
  end loop;

  if v_sort = 0 then
    raise exception 'No valid products found on selected board items.';
  end if;

  return v_boq_id;
end;
$$;

revoke all on function public.push_selections_to_boq(uuid, uuid[]) from public;
grant execute on function public.push_selections_to_boq(uuid, uuid[]) to authenticated;

create or replace function public.push_selections_to_proposal(
  p_project_id uuid,
  p_selection_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prop_id uuid;
  v_item_id uuid;
  v_next_ver integer;
  v_sort integer := 0;
  v_inserted integer := 0;
  v_sel record;
begin
  if auth.uid() is not null then
    if not public.has_permission('proposals', 'edit') or not public.can_access_project(p_project_id) then
      raise exception 'You do not have permission to push selections to a Proposal.';
    end if;
  end if;

  if coalesce(array_length(p_selection_ids, 1), 0) = 0 then
    raise exception 'Select at least one board item to push to Proposal.';
  end if;

  select id into v_prop_id
  from public.proposals
  where project_id = p_project_id and status = 'Draft' and archived_at is null
  order by version desc, created_at desc
  limit 1;

  if v_prop_id is null then
    select coalesce(max(version), 0) + 1 into v_next_ver
    from public.proposals where project_id = p_project_id;

    insert into public.proposals (project_id, version, title, status, created_by)
    values (p_project_id, v_next_ver, 'Room Selections Proposal v' || v_next_ver, 'Draft', auth.uid())
    returning id into v_prop_id;
  end if;

  select coalesce(max(sort_order), 0) into v_sort from public.proposal_items where proposal_id = v_prop_id;

  for v_sel in
    select
      s.room_id,
      greatest(s.quantity, 1.00) as qty,
      p.id as product_id,
      p.name as product_name,
      p.sku,
      p.price_unit,
      coalesce((
        select rp.unit_price
        from public.product_retail_prices rp
        where rp.product_id = p.id and rp.archived_at is null
        order by rp.effective_from desc, rp.created_at desc
        limit 1
      ), 0.00) as retail_price,
      coalesce((
        select tp.unit_cost
        from public.product_trade_prices tp
        where tp.product_id = p.id and tp.archived_at is null
        order by tp.effective_from desc, tp.created_at desc
        limit 1
      ), 0.00) as trade_cost
    from public.selections s
    join public.products p on p.id = s.product_id
    where s.project_id = p_project_id
      and s.archived_at is null
      and s.id = any(p_selection_ids)
    order by s.created_at asc
  loop
    v_sort := v_sort + 1;
    v_inserted := v_inserted + 1;
    insert into public.proposal_items (
      proposal_id, kind, room_id, product_id, description, quantity, unit, unit_price, markup_percent, taxable, sort_order, created_by
    ) values (
      v_prop_id,
      'product',
      v_sel.room_id,
      v_sel.product_id,
      v_sel.product_name || ' (' || v_sel.sku || ')',
      v_sel.qty,
      v_sel.price_unit,
      v_sel.retail_price,
      0.00,
      true,
      v_sort,
      auth.uid()
    ) returning id into v_item_id;

    insert into public.proposal_item_costs (proposal_item_id, unit_cost, created_by)
    values (v_item_id, v_sel.trade_cost, auth.uid())
    on conflict (proposal_item_id) do update set unit_cost = excluded.unit_cost;
  end loop;

  if v_inserted = 0 then
    raise exception 'No valid products found on selected board items.';
  end if;

  return v_prop_id;
end;
$$;

revoke all on function public.push_selections_to_proposal(uuid, uuid[]) from public;
grant execute on function public.push_selections_to_proposal(uuid, uuid[]) to authenticated;

create or replace function public.push_selections_to_po(
  p_project_id uuid,
  p_selection_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vendor_rec record;
  v_line record;
  v_po_id uuid;
  v_po_count integer := 0;
  v_total numeric(12,2);
begin
  if auth.uid() is not null then
    if not public.has_permission('purchase_orders', 'add') or not public.can_access_project(p_project_id) then
      raise exception 'You do not have permission to create Purchase Orders from selections.';
    end if;
  end if;

  if coalesce(array_length(p_selection_ids, 1), 0) = 0 then
    raise exception 'Select at least one board item to create a Purchase Order.';
  end if;

  for v_vendor_rec in
    select distinct p.vendor_id
    from public.selections s
    join public.products p on p.id = s.product_id
    where s.project_id = p_project_id
      and s.archived_at is null
      and s.id = any(p_selection_ids)
      and p.vendor_id is not null
  loop
    insert into public.purchase_orders (
      project_id, vendor_id, po_number, status, notes, created_by
    ) values (
      p_project_id,
      v_vendor_rec.vendor_id,
      'PO-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)),
      'Draft',
      'Created from project room selections',
      auth.uid()
    ) returning id into v_po_id;

    v_total := 0.00;
    for v_line in
      select
        s.id as selection_id,
        s.room_id,
        greatest(s.quantity, 1.00) as qty,
        p.id as product_id,
        p.name as product_name,
        p.sku,
        p.price_unit,
        coalesce((
          select tp.unit_cost
          from public.product_trade_prices tp
          where tp.product_id = p.id and tp.archived_at is null
          order by tp.effective_from desc, tp.created_at desc
          limit 1
        ), 0.00) as trade_cost
      from public.selections s
      join public.products p on p.id = s.product_id
      where s.project_id = p_project_id
        and s.archived_at is null
        and s.id = any(p_selection_ids)
        and p.vendor_id = v_vendor_rec.vendor_id
      order by s.created_at asc
    loop
      insert into public.po_lines (
        po_id, selection_id, product_id, room_id, description, quantity, unit, unit_cost, created_by
      ) values (
        v_po_id,
        v_line.selection_id,
        v_line.product_id,
        v_line.room_id,
        v_line.product_name || ' (' || v_line.sku || ')',
        v_line.qty,
        v_line.price_unit,
        v_line.trade_cost,
        auth.uid()
      );
      v_total := v_total + round(v_line.qty * v_line.trade_cost, 2);
    end loop;

    update public.purchase_orders set total_cost = v_total where id = v_po_id;
    v_po_count := v_po_count + 1;
  end loop;

  if v_po_count = 0 then
    raise exception 'Selected products must have a Vendor assigned before creating a Purchase Order.';
  end if;

  return v_po_count;
end;
$$;

revoke all on function public.push_selections_to_po(uuid, uuid[]) from public;
grant execute on function public.push_selections_to_po(uuid, uuid[]) to authenticated;

-- 3. Performance Reviews
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  reviewer_user_id uuid references auth.users(id),
  reviewer_name text not null default 'Reviewer',
  cycle_label text not null check (char_length(trim(cycle_label)) > 0),
  period_start date not null,
  period_end date not null,
  rating numeric(3,1) not null check (rating >= 1.0 and rating <= 5.0),
  strengths text,
  goals text,
  comments text,
  status text not null default 'Draft' check (status in ('Draft', 'Shared', 'Acknowledged')),
  acknowledged_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  check (period_end >= period_start)
);

create index if not exists idx_reviews_employee on public.reviews (employee_id, period_end desc) where archived_at is null;

alter table public.reviews enable row level security;

drop trigger if exists trg_reviews_set_updated_at on public.reviews;
create trigger trg_reviews_set_updated_at before update on public.reviews for each row execute function public.set_updated_at();
drop trigger if exists trg_reviews_audit on public.reviews;
create trigger trg_reviews_audit after insert or update or delete on public.reviews for each row execute function public.log_audit();

create or replace function public.guard_review_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp_user uuid;
begin
  select user_id into v_emp_user from public.employees where id = new.employee_id;

  if tg_op = 'INSERT' then
    if auth.uid() is not null and auth.uid() = v_emp_user then
      raise exception 'Self-review is not allowed.';
    end if;
    if new.reviewer_user_id is null then
      new.reviewer_user_id := auth.uid();
    end if;
    return new;
  end if;

  if old.status = 'Acknowledged' then
    raise exception 'Acknowledged reviews are sealed.';
  end if;

  if auth.uid() is not null and auth.uid() = v_emp_user then
    if not (old.status = 'Shared' and new.status = 'Acknowledged') then
      raise exception 'Employees may only acknowledge a Shared review.';
    end if;
    new.rating := old.rating;
    new.strengths := old.strengths;
    new.goals := old.goals;
    new.comments := old.comments;
    new.acknowledged_at := coalesce(new.acknowledged_at, timezone('utc', now()));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_reviews_guard on public.reviews;
create trigger trg_reviews_guard
  before insert or update on public.reviews
  for each row execute function public.guard_review_rules();

drop policy if exists "reviews_select" on public.reviews;
create policy "reviews_select"
  on public.reviews for select to authenticated
  using (
    archived_at is null
    and (
      public.has_permission('hr_employees', 'edit')
      or (status in ('Shared', 'Acknowledged') and employee_id = public.my_employee_id())
    )
  );

drop policy if exists "reviews_insert" on public.reviews;
create policy "reviews_insert"
  on public.reviews for insert to authenticated
  with check (public.has_permission('hr_employees', 'add'));

drop policy if exists "reviews_update" on public.reviews;
create policy "reviews_update"
  on public.reviews for update to authenticated
  using (
    archived_at is null
    and (
      public.has_permission('hr_employees', 'edit')
      or (status = 'Shared' and employee_id = public.my_employee_id())
    )
  )
  with check (
    public.has_permission('hr_employees', 'edit')
    or (status = 'Acknowledged' and employee_id = public.my_employee_id())
  );

-- 4. Hiring Pipeline (Job Openings & Candidates -> 1-click Onboarding Employee)
create table if not exists public.job_openings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) > 0),
  department text not null default 'Design',
  location text not null default 'Studio / Hybrid',
  employment_type text not null default 'Full-time' check (employment_type in ('Full-time', 'Part-time', 'Contract', 'Intern')),
  target_headcount integer not null default 1 check (target_headcount >= 1),
  status text not null default 'Open' check (status in ('Open', 'Paused', 'Closed')),
  description text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create table if not exists public.candidates (
  id uuid primary key default gen_random_uuid(),
  opening_id uuid not null references public.job_openings(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) > 0),
  email text,
  phone text,
  portfolio_url text,
  source text not null default 'Referral',
  stage text not null default 'Applied' check (
    stage in ('Applied', 'Portfolio Review', 'Interview', 'Trial Task', 'Offer', 'Hired', 'Rejected')
  ),
  rating numeric(3,1) check (rating is null or (rating >= 1.0 and rating <= 5.0)),
  expected_ctc numeric(12,2) check (expected_ctc is null or expected_ctc >= 0),
  interview_notes text,
  converted_employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_candidates_opening on public.candidates (opening_id, stage) where archived_at is null;

alter table public.job_openings enable row level security;
alter table public.candidates enable row level security;

drop trigger if exists trg_job_openings_set_updated_at on public.job_openings;
create trigger trg_job_openings_set_updated_at before update on public.job_openings for each row execute function public.set_updated_at();
drop trigger if exists trg_job_openings_audit on public.job_openings;
create trigger trg_job_openings_audit after insert or update or delete on public.job_openings for each row execute function public.log_audit();

drop trigger if exists trg_candidates_set_updated_at on public.candidates;
create trigger trg_candidates_set_updated_at before update on public.candidates for each row execute function public.set_updated_at();
drop trigger if exists trg_candidates_audit on public.candidates;
create trigger trg_candidates_audit after insert or update or delete on public.candidates for each row execute function public.log_audit();

drop policy if exists "job_openings_hr_select" on public.job_openings;
create policy "job_openings_hr_select"
  on public.job_openings for select to authenticated
  using (archived_at is null and public.has_permission('hr_employees', 'edit'));

drop policy if exists "job_openings_hr_write" on public.job_openings;
create policy "job_openings_hr_write"
  on public.job_openings for all to authenticated
  using (public.has_permission('hr_employees', 'edit'))
  with check (public.has_permission('hr_employees', 'edit'));

drop policy if exists "candidates_hr_select" on public.candidates;
create policy "candidates_hr_select"
  on public.candidates for select to authenticated
  using (archived_at is null and public.has_permission('hr_employees', 'edit'));

drop policy if exists "candidates_hr_insert" on public.candidates;
create policy "candidates_hr_insert"
  on public.candidates for insert to authenticated
  with check (public.has_permission('hr_employees', 'add'));

drop policy if exists "candidates_hr_update" on public.candidates;
create policy "candidates_hr_update"
  on public.candidates for update to authenticated
  using (public.has_permission('hr_employees', 'edit'))
  with check (public.has_permission('hr_employees', 'edit'));

create or replace function public.convert_candidate_to_employee(p_candidate_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cand public.candidates%rowtype;
  v_open public.job_openings%rowtype;
  v_emp_id uuid;
  v_code text;
begin
  if auth.uid() is not null and not public.has_permission('hr_employees', 'add') then
    raise exception 'You do not have permission to hire/onboard candidates.';
  end if;

  select * into v_cand from public.candidates where id = p_candidate_id and archived_at is null;
  if not found then raise exception 'Candidate not found.'; end if;
  if v_cand.converted_employee_id is not null then
    return v_cand.converted_employee_id;
  end if;

  select * into v_open from public.job_openings where id = v_cand.opening_id;

  v_code := 'EMP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.employees (
    employee_code, full_name, email, phone, department, designation, joined_on, employment_status, notes, created_by
  ) values (
    v_code,
    v_cand.full_name,
    v_cand.email,
    v_cand.phone,
    coalesce(v_open.department, 'Design'),
    coalesce(v_open.title, 'Junior Designer'),
    current_date,
    'Onboarding',
    coalesce(v_cand.interview_notes, 'Hired from ' || coalesce(v_open.title, 'Open role')),
    auth.uid()
  ) returning id into v_emp_id;

  update public.candidates
  set stage = 'Hired',
      converted_employee_id = v_emp_id
  where id = p_candidate_id;

  return v_emp_id;
end;
$$;

revoke all on function public.convert_candidate_to_employee(uuid) from public;
grant execute on function public.convert_candidate_to_employee(uuid) to authenticated;
