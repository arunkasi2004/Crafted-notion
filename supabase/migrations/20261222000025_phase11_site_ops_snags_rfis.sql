-- Phase 11: Site Management, Offline Daily Reports, Drawing Snag Pins,
-- RFIs, Submittals, Inspections, Meeting Minutes, Site Stock/GRN & Safety Log (PRD v2.1 Sections 13.4, 18)

-- ============================================================================
-- 1. Daily Reports (Unique per project/date, <= 10 photos, lock on Approved)
-- ============================================================================
create table if not exists public.daily_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  report_date date not null default current_date,
  status text not null default 'Draft' check (status in ('Draft', 'Submitted', 'Approved')),
  weather text,
  work_summary text not null check (char_length(trim(work_summary)) > 0),
  attendance_hours numeric(8,2) not null default 0.00 check (attendance_hours >= 0),
  deliveries_summary text,
  photo_paths jsonb not null default '[]'::jsonb check (
    jsonb_typeof(photo_paths) = 'array' and jsonb_array_length(photo_paths) <= 10
  ),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create unique index if not exists uniq_daily_reports_project_date
  on public.daily_reports (project_id, report_date)
  where archived_at is null;

alter table public.daily_reports enable row level security;

drop policy if exists "daily_reports_select_assigned" on public.daily_reports;
create policy "daily_reports_select_assigned"
  on public.daily_reports
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "daily_reports_insert_site_or_admin" on public.daily_reports;
create policy "daily_reports_insert_site_or_admin"
  on public.daily_reports
  for insert
  to authenticated
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id) and status in ('Draft', 'Submitted'))
  );

drop policy if exists "daily_reports_update_scoped" on public.daily_reports;
create policy "daily_reports_update_scoped"
  on public.daily_reports
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id) and status <> 'Approved')
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id) and status in ('Draft', 'Submitted'))
  );

create or replace function public.lock_approved_daily_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'Approved' then
    if new.archived_at is distinct from old.archived_at and public.is_owner() then
      return new;
    end if;
    raise exception 'Approved daily report for % is locked and cannot be modified.', old.report_date;
  end if;
  if new.status = 'Approved' and old.status <> 'Approved' then
    new.approved_at := coalesce(new.approved_at, timezone('utc', now()));
    new.approved_by := coalesce(new.approved_by, auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_daily_reports_lock_approved on public.daily_reports;
create trigger trg_daily_reports_lock_approved
  before update on public.daily_reports
  for each row
  execute function public.lock_approved_daily_report();

drop trigger if exists trg_daily_reports_set_updated_at on public.daily_reports;
create trigger trg_daily_reports_set_updated_at
  before update on public.daily_reports
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_daily_reports_audit on public.daily_reports;
create trigger trg_daily_reports_audit
  after insert or update or delete on public.daily_reports
  for each row
  execute function public.log_audit();

create table if not exists public.report_manpower (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.daily_reports(id) on delete cascade,
  trade text not null check (char_length(trim(trade)) > 0),
  headcount integer not null default 1 check (headcount >= 0),
  hours_worked numeric(6,2) not null default 8.00 check (hours_worked >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.report_manpower enable row level security;

drop policy if exists "report_manpower_scoped" on public.report_manpower;
create policy "report_manpower_scoped"
  on public.report_manpower
  for all
  to authenticated
  using (
    exists (
      select 1 from public.daily_reports dr
      where dr.id = report_id and public.is_assigned_to_project(dr.project_id)
    )
  )
  with check (
    exists (
      select 1 from public.daily_reports dr
      where dr.id = report_id
        and dr.status <> 'Approved'
        and (
          public.is_owner_or_manager()
          or (public.is_site_engineer() and public.is_assigned_to_project(dr.project_id))
        )
    )
  );

drop trigger if exists trg_report_manpower_set_updated_at on public.report_manpower;
create trigger trg_report_manpower_set_updated_at
  before update on public.report_manpower
  for each row
  execute function public.set_updated_at();

create table if not exists public.report_equipment (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.daily_reports(id) on delete cascade,
  equipment_name text not null check (char_length(trim(equipment_name)) > 0),
  quantity integer not null default 1 check (quantity >= 0),
  hours_used numeric(6,2) not null default 0.00 check (hours_used >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.report_equipment enable row level security;

drop policy if exists "report_equipment_scoped" on public.report_equipment;
create policy "report_equipment_scoped"
  on public.report_equipment
  for all
  to authenticated
  using (
    exists (
      select 1 from public.daily_reports dr
      where dr.id = report_id and public.is_assigned_to_project(dr.project_id)
    )
  )
  with check (
    exists (
      select 1 from public.daily_reports dr
      where dr.id = report_id
        and dr.status <> 'Approved'
        and (
          public.is_owner_or_manager()
          or (public.is_site_engineer() and public.is_assigned_to_project(dr.project_id))
        )
    )
  );

drop trigger if exists trg_report_equipment_set_updated_at on public.report_equipment;
create trigger trg_report_equipment_set_updated_at
  before update on public.report_equipment
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 2. Drawing-Pinned Snags (Migrates existing punch_items cleanly)
-- ============================================================================
create table if not exists public.snags (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  drawing_id uuid references public.drawings(id) on delete set null,
  page_number integer not null default 1 check (page_number >= 1),
  pin_x numeric(6,4) check (pin_x is null or (pin_x >= 0 and pin_x <= 1)), -- normalized 0..1 drawing coords
  pin_y numeric(6,4) check (pin_y is null or (pin_y >= 0 and pin_y <= 1)),
  room_id uuid references public.rooms(id) on delete set null,
  snag_number integer not null default 1,
  title text not null check (char_length(trim(title)) > 0),
  description text,
  category text not null default 'Finishing' check (
    category in ('Civil', 'MEP', 'Carpentry', 'Painting', 'Tiling', 'Finishing', 'Safety', 'Other')
  ),
  priority text not null default 'Medium' check (priority in ('Low', 'Medium', 'High', 'Critical')),
  status text not null default 'Open' check (status in ('Open', 'Fixed', 'Verified')),
  assignee_profile_id uuid references public.profiles(id) on delete set null,
  contractor_id uuid references public.contractors(id) on delete set null,
  before_photo_path text,
  after_photo_path text,
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  source_punch_id uuid unique references public.punch_items(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_snags_project on public.snags (project_id, status) where archived_at is null;
create index if not exists idx_snags_drawing on public.snags (drawing_id, page_number) where archived_at is null;

alter table public.snags enable row level security;

drop policy if exists "snags_select_assigned" on public.snags;
create policy "snags_select_assigned"
  on public.snags
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "snags_insert_assigned" on public.snags;
create policy "snags_insert_assigned"
  on public.snags
  for insert
  to authenticated
  with check (public.is_assigned_to_project(project_id));

drop policy if exists "snags_update_assigned" on public.snags;
create policy "snags_update_assigned"
  on public.snags
  for update
  to authenticated
  using (public.is_assigned_to_project(project_id))
  with check (public.is_assigned_to_project(project_id));

create or replace function public.guard_snag_role_transition()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.is_site_engineer() then
    if new.status = 'Verified' and old.status is distinct from 'Verified' then
      raise exception 'Site Engineers cannot verify snags; Designer, Manager, or Owner verification is required.';
    end if;
    if new.archived_at is distinct from old.archived_at then
      raise exception 'Site Engineers cannot archive snags.';
    end if;
  end if;

  if new.status = 'Verified' and (tg_op = 'INSERT' or old.status is distinct from 'Verified') then
    new.verified_by := coalesce(new.verified_by, auth.uid());
    new.verified_at := coalesce(new.verified_at, timezone('utc', now()));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_snags_guard_role on public.snags;
create trigger trg_snags_guard_role
  before insert or update on public.snags
  for each row
  execute function public.guard_snag_role_transition();

drop trigger if exists trg_snags_set_updated_at on public.snags;
create trigger trg_snags_set_updated_at
  before update on public.snags
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_snags_audit on public.snags;
create trigger trg_snags_audit
  after insert or update or delete on public.snags
  for each row
  execute function public.log_audit();

-- Migrate existing punch_items cleanly into snags while preserving punch_items
insert into public.snags (
  project_id, room_id, snag_number, title, description, status,
  assignee_profile_id, contractor_id, before_photo_path, source_punch_id, created_at, updated_at, created_by, archived_at
)
select
  pi.project_id,
  pi.room_id,
  row_number() over (partition by pi.project_id order by pi.created_at),
  pi.title,
  pi.description,
  pi.status,
  pi.assignee_profile_id,
  pi.contractor_id,
  pi.photo_path,
  pi.id,
  pi.created_at,
  pi.updated_at,
  pi.created_by,
  pi.archived_at
from public.punch_items pi
on conflict (source_punch_id) do nothing;

-- ============================================================================
-- 3. RFIs (+ RFI -> Draft Change Order) & Submittals (+ Selection Sync)
-- ============================================================================
create table if not exists public.rfis (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  rfi_number text not null check (char_length(trim(rfi_number)) > 0),
  subject text not null check (char_length(trim(subject)) > 0),
  question text not null check (char_length(trim(question)) > 0),
  answer text,
  status text not null default 'Open' check (status in ('Open', 'Answered', 'Closed')),
  cost_impact boolean not null default false,
  time_impact boolean not null default false,
  due_date date,
  assigned_to uuid references auth.users(id),
  change_order_id uuid references public.change_orders(id) on delete set null,
  answered_by uuid references auth.users(id),
  answered_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_rfis_project on public.rfis (project_id, status) where archived_at is null;

alter table public.rfis enable row level security;

drop policy if exists "rfis_select_assigned" on public.rfis;
create policy "rfis_select_assigned"
  on public.rfis
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "rfis_insert_assigned" on public.rfis;
create policy "rfis_insert_assigned"
  on public.rfis
  for insert
  to authenticated
  with check (public.is_assigned_to_project(project_id));

drop policy if exists "rfis_update_studio" on public.rfis;
create policy "rfis_update_studio"
  on public.rfis
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_rfis_set_updated_at on public.rfis;
create trigger trg_rfis_set_updated_at
  before update on public.rfis
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_rfis_audit on public.rfis;
create trigger trg_rfis_audit
  after insert or update or delete on public.rfis
  for each row
  execute function public.log_audit();

create or replace function public.rfi_to_change_order(p_rfi_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rfi public.rfis%rowtype;
  v_co_id uuid;
  v_co_num text;
begin
  select * into v_rfi from public.rfis where id = p_rfi_id and archived_at is null;
  if not found then
    raise exception 'RFI not found';
  end if;

  if not (public.is_owner_or_manager() or (public.is_designer() and public.is_assigned_to_project(v_rfi.project_id))) then
    raise exception 'Permission denied to raise Change Order from RFI';
  end if;

  if v_rfi.change_order_id is not null then
    return v_rfi.change_order_id;
  end if;

  v_co_num := 'CO-' || to_char(timezone('utc', now()), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 4));

  insert into public.change_orders (
    project_id, co_number, title, description, reason, status, created_by
  ) values (
    v_rfi.project_id,
    v_co_num,
    'From ' || v_rfi.rfi_number || ': ' || v_rfi.subject,
    coalesce(v_rfi.answer, v_rfi.question),
    'Raised from RFI ' || v_rfi.rfi_number,
    'Draft',
    auth.uid()
  )
  returning id into v_co_id;

  update public.rfis set change_order_id = v_co_id where id = v_rfi.id;
  return v_co_id;
end;
$$;

revoke all on function public.rfi_to_change_order(uuid) from public;
grant execute on function public.rfi_to_change_order(uuid) to authenticated;

create table if not exists public.submittals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  selection_id uuid references public.selections(id) on delete set null,
  submittal_number text not null check (char_length(trim(submittal_number)) > 0),
  title text not null check (char_length(trim(title)) > 0),
  spec_section text,
  status text not null default 'Submitted' check (status in ('Submitted', 'Reviewed', 'Approved', 'Revise')),
  attachment_path text,
  reviewer_notes text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.submittals enable row level security;

drop policy if exists "submittals_select_assigned" on public.submittals;
create policy "submittals_select_assigned"
  on public.submittals
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "submittals_insert_assigned" on public.submittals;
create policy "submittals_insert_assigned"
  on public.submittals
  for insert
  to authenticated
  with check (public.is_assigned_to_project(project_id));

drop policy if exists "submittals_update_studio" on public.submittals;
create policy "submittals_update_studio"
  on public.submittals
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

create or replace function public.sync_submittal_to_selection()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'Approved' and new.selection_id is not null then
    update public.selections
    set status = 'Client approved'
    where id = new.selection_id
      and status = 'Proposed';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_submittals_sync_selection on public.submittals;
create trigger trg_submittals_sync_selection
  after insert or update on public.submittals
  for each row
  execute function public.sync_submittal_to_selection();

drop trigger if exists trg_submittals_set_updated_at on public.submittals;
create trigger trg_submittals_set_updated_at
  before update on public.submittals
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 4. Inspections & Checklists (Failed check auto-creates a Snag)
-- ============================================================================
create table if not exists public.inspection_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  trade text not null default 'General',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.inspection_templates enable row level security;

drop policy if exists "inspection_templates_select_auth" on public.inspection_templates;
create policy "inspection_templates_select_auth"
  on public.inspection_templates for select to authenticated using (true);

drop policy if exists "inspection_templates_write_admin" on public.inspection_templates;
create policy "inspection_templates_write_admin"
  on public.inspection_templates for all to authenticated
  using (public.is_owner_or_manager()) with check (public.is_owner_or_manager());

drop trigger if exists trg_inspection_templates_set_updated_at on public.inspection_templates;
create trigger trg_inspection_templates_set_updated_at
  before update on public.inspection_templates for each row execute function public.set_updated_at();

create table if not exists public.inspection_template_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.inspection_templates(id) on delete cascade,
  label text not null check (char_length(trim(label)) > 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.inspection_template_items enable row level security;

drop policy if exists "inspection_template_items_select_auth" on public.inspection_template_items;
create policy "inspection_template_items_select_auth"
  on public.inspection_template_items for select to authenticated using (true);

drop policy if exists "inspection_template_items_write_admin" on public.inspection_template_items;
create policy "inspection_template_items_write_admin"
  on public.inspection_template_items for all to authenticated
  using (public.is_owner_or_manager()) with check (public.is_owner_or_manager());

create table if not exists public.inspections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  template_id uuid references public.inspection_templates(id) on delete set null,
  title text not null check (char_length(trim(title)) > 0),
  inspected_at timestamptz not null default timezone('utc', now()),
  signed_by_name text,
  signed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.inspections enable row level security;

drop policy if exists "inspections_select_assigned" on public.inspections;
create policy "inspections_select_assigned"
  on public.inspections for select to authenticated using (public.is_assigned_to_project(project_id));

drop policy if exists "inspections_write_assigned" on public.inspections;
create policy "inspections_write_assigned"
  on public.inspections for all to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_inspections_set_updated_at on public.inspections;
create trigger trg_inspections_set_updated_at
  before update on public.inspections for each row execute function public.set_updated_at();

create table if not exists public.inspection_results (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  check_label text not null check (char_length(trim(check_label)) > 0),
  result text not null default 'Pass' check (result in ('Pass', 'Fail', 'N/A')),
  notes text,
  snag_id uuid references public.snags(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.inspection_results enable row level security;

drop policy if exists "inspection_results_select_assigned" on public.inspection_results;
create policy "inspection_results_select_assigned"
  on public.inspection_results for select to authenticated using (public.is_assigned_to_project(project_id));

drop policy if exists "inspection_results_write_assigned" on public.inspection_results;
create policy "inspection_results_write_assigned"
  on public.inspection_results for all to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  );

create or replace function public.auto_snag_on_failed_inspection()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_snag_id uuid;
begin
  if new.result = 'Fail' and new.snag_id is null then
    insert into public.snags (
      project_id, title, description, category, priority, status, created_by
    ) values (
      new.project_id,
      'Inspection Fail: ' || new.check_label,
      new.notes,
      'Finishing',
      'High',
      'Open',
      coalesce(new.created_by, auth.uid())
    )
    returning id into v_snag_id;

    new.snag_id := v_snag_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_inspection_results_auto_snag on public.inspection_results;
create trigger trg_inspection_results_auto_snag
  before insert or update on public.inspection_results
  for each row
  execute function public.auto_snag_on_failed_inspection();

drop trigger if exists trg_inspection_results_set_updated_at on public.inspection_results;
create trigger trg_inspection_results_set_updated_at
  before update on public.inspection_results for each row execute function public.set_updated_at();

-- ============================================================================
-- 5. Meeting Minutes & Action Items (Auto-creates Tasks)
-- ============================================================================
create table if not exists public.meeting_minutes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  meeting_date date not null default current_date,
  title text not null check (char_length(trim(title)) > 0),
  attendees text,
  summary text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.meeting_minutes enable row level security;

drop policy if exists "meeting_minutes_select_assigned" on public.meeting_minutes;
create policy "meeting_minutes_select_assigned"
  on public.meeting_minutes for select to authenticated using (public.is_assigned_to_project(project_id));

drop policy if exists "meeting_minutes_write_studio" on public.meeting_minutes;
create policy "meeting_minutes_write_studio"
  on public.meeting_minutes for all to authenticated
  using (public.is_assigned_to_project(project_id))
  with check (public.is_assigned_to_project(project_id));

drop trigger if exists trg_meeting_minutes_set_updated_at on public.meeting_minutes;
create trigger trg_meeting_minutes_set_updated_at
  before update on public.meeting_minutes for each row execute function public.set_updated_at();

create table if not exists public.action_items (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meeting_minutes(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  description text not null check (char_length(trim(description)) > 0),
  assignee_profile_id uuid references public.profiles(id) on delete set null,
  due_date date,
  task_id uuid references public.tasks(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.action_items enable row level security;

drop policy if exists "action_items_scoped" on public.action_items;
create policy "action_items_scoped"
  on public.action_items for all to authenticated
  using (public.is_assigned_to_project(project_id))
  with check (public.is_assigned_to_project(project_id));

create or replace function public.auto_task_from_action_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task_id uuid;
begin
  if new.task_id is null then
    insert into public.tasks (
      project_id, title, kind, assignee_profile_id, due_at, status, created_by
    ) values (
      new.project_id,
      new.description,
      'task',
      new.assignee_profile_id,
      case when new.due_date is not null then (new.due_date::timestamp + time '18:00') at time zone 'utc' else null end,
      'To do',
      coalesce(new.created_by, auth.uid())
    )
    returning id into v_task_id;
    new.task_id := v_task_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_action_items_auto_task on public.action_items;
create trigger trg_action_items_auto_task
  before insert on public.action_items
  for each row
  execute function public.auto_task_from_action_item();

drop trigger if exists trg_action_items_set_updated_at on public.action_items;
create trigger trg_action_items_set_updated_at
  before update on public.action_items for each row execute function public.set_updated_at();

-- ============================================================================
-- 6. GRN, Site Stock Ledger (Quantities Only) & Safety Log
-- ============================================================================
create table if not exists public.grn (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  po_id uuid references public.purchase_orders(id) on delete set null,
  grn_number text not null check (char_length(trim(grn_number)) > 0),
  received_date date not null default current_date,
  supplier_name text,
  challan_number text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.grn enable row level security;

drop policy if exists "grn_select_assigned" on public.grn;
create policy "grn_select_assigned"
  on public.grn for select to authenticated using (public.is_assigned_to_project(project_id));

drop policy if exists "grn_write_assigned" on public.grn;
create policy "grn_write_assigned"
  on public.grn for all to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_grn_set_updated_at on public.grn;
create trigger trg_grn_set_updated_at
  before update on public.grn for each row execute function public.set_updated_at();

create table if not exists public.grn_lines (
  id uuid primary key default gen_random_uuid(),
  grn_id uuid not null references public.grn(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  item_name text not null check (char_length(trim(item_name)) > 0),
  unit text not null default 'unit',
  received_qty numeric(12,3) not null default 0 check (received_qty >= 0),
  damaged_qty numeric(12,3) not null default 0 check (damaged_qty >= 0),
  accepted_qty numeric(12,3) generated always as (greatest(received_qty - damaged_qty, 0)) stored,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.grn_lines enable row level security;

drop policy if exists "grn_lines_select_assigned" on public.grn_lines;
create policy "grn_lines_select_assigned"
  on public.grn_lines for select to authenticated using (public.is_assigned_to_project(project_id));

drop policy if exists "grn_lines_write_assigned" on public.grn_lines;
create policy "grn_lines_write_assigned"
  on public.grn_lines for all to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_grn_lines_set_updated_at on public.grn_lines;
create trigger trg_grn_lines_set_updated_at
  before update on public.grn_lines for each row execute function public.set_updated_at();

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  grn_line_id uuid references public.grn_lines(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  item_name text not null check (char_length(trim(item_name)) > 0),
  unit text not null default 'unit',
  movement_type text not null check (movement_type in ('receipt', 'issue', 'return', 'adjustment')),
  quantity numeric(12,3) not null check (quantity >= 0),
  issued_to text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.stock_movements enable row level security;

drop policy if exists "stock_movements_select_assigned" on public.stock_movements;
create policy "stock_movements_select_assigned"
  on public.stock_movements for select to authenticated using (public.is_assigned_to_project(project_id));

drop policy if exists "stock_movements_write_assigned" on public.stock_movements;
create policy "stock_movements_write_assigned"
  on public.stock_movements for all to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_stock_movements_set_updated_at on public.stock_movements;
create trigger trg_stock_movements_set_updated_at
  before update on public.stock_movements for each row execute function public.set_updated_at();

create or replace function public.grn_line_to_stock_receipt()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.accepted_qty > 0 then
    insert into public.stock_movements (
      project_id, grn_line_id, product_id, item_name, unit, movement_type, quantity, notes, created_by
    ) values (
      new.project_id, new.id, new.product_id, new.item_name, new.unit, 'receipt', new.accepted_qty, 'GRN Receipt', new.created_by
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_grn_lines_to_stock on public.grn_lines;
create trigger trg_grn_lines_to_stock
  after insert on public.grn_lines
  for each row
  execute function public.grn_line_to_stock_receipt();

-- Quantity-only site stock summary view (no pricing/cost columns)
create or replace view public.project_site_stock
with (security_invoker = true) as
select
  project_id,
  lower(trim(item_name)) as item_key,
  max(item_name) as item_name,
  max(unit) as unit,
  coalesce(sum(case when movement_type in ('receipt', 'return') then quantity else 0 end), 0)::numeric(12,3) as total_in,
  coalesce(sum(case when movement_type = 'issue' then quantity else 0 end), 0)::numeric(12,3) as total_out,
  coalesce(sum(case
    when movement_type in ('receipt', 'return', 'adjustment') then quantity
    when movement_type = 'issue' then -quantity
    else 0
  end), 0)::numeric(12,3) as on_hand_qty
from public.stock_movements
where archived_at is null
group by project_id, lower(trim(item_name));

grant select on public.project_site_stock to authenticated;

create table if not exists public.safety_incidents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  incident_date date not null default current_date,
  kind text not null default 'Toolbox Talk' check (
    kind in ('Toolbox Talk', 'Near Miss', 'Minor Injury', 'Hazard', 'PPE Non-Compliance')
  ),
  severity text not null default 'Low' check (severity in ('Low', 'Medium', 'High')),
  description text not null check (char_length(trim(description)) > 0),
  corrective_action text,
  photo_path text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.safety_incidents enable row level security;

drop policy if exists "safety_incidents_select_assigned" on public.safety_incidents;
create policy "safety_incidents_select_assigned"
  on public.safety_incidents for select to authenticated using (public.is_assigned_to_project(project_id));

drop policy if exists "safety_incidents_write_assigned" on public.safety_incidents;
create policy "safety_incidents_write_assigned"
  on public.safety_incidents for all to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_site_engineer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_safety_incidents_set_updated_at on public.safety_incidents;
create trigger trg_safety_incidents_set_updated_at
  before update on public.safety_incidents for each row execute function public.set_updated_at();
