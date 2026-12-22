-- Phase 10: Critical-Path Scheduling, WBS, Dependencies (FS/SS/FF/SF),
-- Working-Day Calendars, Cycle Detection, Baselines (max 3), Resources & Delay Log
-- Note: Uses public.schedule_activities to avoid colliding with CRM timeline public.activities.

-- ============================================================================
-- 1. Work Calendars & Calendar Exceptions
-- ============================================================================
create table if not exists public.work_calendars (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete cascade,
  name text not null default 'Studio Standard (Mon-Sat)',
  working_days integer[] not null default '{1,2,3,4,5,6}', -- ISO dow: 1=Mon .. 7=Sun
  hours_per_day numeric(4,2) not null default 8.00 check (hours_per_day > 0 and hours_per_day <= 24),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_work_calendars_project on public.work_calendars (project_id) where archived_at is null;

alter table public.work_calendars enable row level security;

drop policy if exists "work_calendars_select_assigned" on public.work_calendars;
create policy "work_calendars_select_assigned"
  on public.work_calendars
  for select
  to authenticated
  using (project_id is null or public.is_assigned_to_project(project_id));

drop policy if exists "work_calendars_write_studio" on public.work_calendars;
create policy "work_calendars_write_studio"
  on public.work_calendars
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (project_id is not null and public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (project_id is not null and public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_work_calendars_set_updated_at on public.work_calendars;
create trigger trg_work_calendars_set_updated_at
  before update on public.work_calendars
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_work_calendars_audit on public.work_calendars;
create trigger trg_work_calendars_audit
  after insert or update or delete on public.work_calendars
  for each row
  execute function public.log_audit();

create table if not exists public.calendar_exceptions (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.work_calendars(id) on delete cascade,
  exception_date date not null,
  is_working boolean not null default false,
  reason text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (calendar_id, exception_date)
);

alter table public.calendar_exceptions enable row level security;

drop policy if exists "calendar_exceptions_select_auth" on public.calendar_exceptions;
create policy "calendar_exceptions_select_auth"
  on public.calendar_exceptions
  for select
  to authenticated
  using (
    exists (
      select 1 from public.work_calendars wc
      where wc.id = calendar_id
        and (wc.project_id is null or public.is_assigned_to_project(wc.project_id))
    )
  );

drop policy if exists "calendar_exceptions_write_studio" on public.calendar_exceptions;
create policy "calendar_exceptions_write_studio"
  on public.calendar_exceptions
  for all
  to authenticated
  using (
    exists (
      select 1 from public.work_calendars wc
      where wc.id = calendar_id
        and (
          public.is_owner_or_manager()
          or (wc.project_id is not null and public.is_designer() and public.is_assigned_to_project(wc.project_id))
        )
    )
  )
  with check (
    exists (
      select 1 from public.work_calendars wc
      where wc.id = calendar_id
        and (
          public.is_owner_or_manager()
          or (wc.project_id is not null and public.is_designer() and public.is_assigned_to_project(wc.project_id))
        )
    )
  );

drop trigger if exists trg_calendar_exceptions_set_updated_at on public.calendar_exceptions;
create trigger trg_calendar_exceptions_set_updated_at
  before update on public.calendar_exceptions
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 2. WBS Nodes & Schedule Activities (<= 500 per project)
-- ============================================================================
create table if not exists public.wbs_nodes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  parent_id uuid references public.wbs_nodes(id) on delete cascade,
  code text not null default '01',
  name text not null check (char_length(trim(name)) > 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_wbs_nodes_project on public.wbs_nodes (project_id, sort_order) where archived_at is null;

alter table public.wbs_nodes enable row level security;

drop policy if exists "wbs_nodes_select_assigned" on public.wbs_nodes;
create policy "wbs_nodes_select_assigned"
  on public.wbs_nodes
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "wbs_nodes_write_studio" on public.wbs_nodes;
create policy "wbs_nodes_write_studio"
  on public.wbs_nodes
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_wbs_nodes_set_updated_at on public.wbs_nodes;
create trigger trg_wbs_nodes_set_updated_at
  before update on public.wbs_nodes
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_wbs_nodes_audit on public.wbs_nodes;
create trigger trg_wbs_nodes_audit
  after insert or update or delete on public.wbs_nodes
  for each row
  execute function public.log_audit();

create table if not exists public.schedule_activities (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  wbs_id uuid references public.wbs_nodes(id) on delete set null,
  calendar_id uuid references public.work_calendars(id) on delete set null,
  boq_item_id uuid references public.boq_items(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  code text not null default 'A-01',
  name text not null check (char_length(trim(name)) > 0),
  trade text not null default 'General',
  assignee_profile_id uuid references auth.users(id),
  contractor_id uuid references public.contractors(id) on delete set null,
  duration_days integer not null default 5 check (duration_days >= 0),
  constraint_type text not null default 'ASAP' check (constraint_type in ('ASAP', 'SNET', 'FNLT')),
  constraint_date date,
  early_start date,
  early_finish date,
  late_start date,
  late_finish date,
  total_float integer not null default 0,
  free_float integer not null default 0,
  is_critical boolean not null default false,
  percent_complete numeric(5,2) not null default 0.00 check (percent_complete >= 0 and percent_complete <= 100),
  actual_start date,
  actual_finish date,
  lead_time_days integer not null default 0 check (lead_time_days >= 0),
  order_by_date date,
  sort_order integer not null default 0,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_schedule_activities_project on public.schedule_activities (project_id, sort_order) where archived_at is null;
create index if not exists idx_schedule_activities_dates on public.schedule_activities (project_id, early_start, early_finish) where archived_at is null;

alter table public.schedule_activities enable row level security;

drop policy if exists "schedule_activities_select_assigned" on public.schedule_activities;
create policy "schedule_activities_select_assigned"
  on public.schedule_activities
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "schedule_activities_insert_studio" on public.schedule_activities;
create policy "schedule_activities_insert_studio"
  on public.schedule_activities
  for insert
  to authenticated
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop policy if exists "schedule_activities_update_scoped" on public.schedule_activities;
create policy "schedule_activities_update_scoped"
  on public.schedule_activities
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
    or (
      public.is_site_engineer()
      and public.is_assigned_to_project(project_id)
      and public.is_assigned_to_me(assignee_profile_id, contractor_id)
    )
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
    or (
      public.is_site_engineer()
      and public.is_assigned_to_project(project_id)
      and public.is_assigned_to_me(assignee_profile_id, contractor_id)
    )
  );

drop policy if exists "schedule_activities_delete_studio" on public.schedule_activities;
create policy "schedule_activities_delete_studio"
  on public.schedule_activities
  for delete
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

create or replace function public.enforce_project_activity_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cnt integer;
begin
  select count(*) into v_cnt
  from public.schedule_activities
  where project_id = new.project_id
    and archived_at is null;
  if v_cnt >= 500 then
    raise exception 'Schedule activity cap (500 per project) reached.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_schedule_activities_cap on public.schedule_activities;
create trigger trg_schedule_activities_cap
  before insert on public.schedule_activities
  for each row
  execute function public.enforce_project_activity_cap();

create or replace function public.guard_site_engineer_schedule_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.is_site_engineer() then
    if new.project_id is distinct from old.project_id
      or new.name is distinct from old.name
      or new.duration_days is distinct from old.duration_days
      or new.constraint_type is distinct from old.constraint_type
      or new.constraint_date is distinct from old.constraint_date
      or new.archived_at is distinct from old.archived_at then
      raise exception 'Site Engineers may only update progress and actual dates on assigned activities';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_schedule_activities_guard_se on public.schedule_activities;
create trigger trg_schedule_activities_guard_se
  before update on public.schedule_activities
  for each row
  execute function public.guard_site_engineer_schedule_update();

drop trigger if exists trg_schedule_activities_set_updated_at on public.schedule_activities;
create trigger trg_schedule_activities_set_updated_at
  before update on public.schedule_activities
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_schedule_activities_audit on public.schedule_activities;
create trigger trg_schedule_activities_audit
  after insert or update or delete on public.schedule_activities
  for each row
  when (current_setting('app.in_recalc_schedule', true) is distinct from 'on')
  execute function public.log_audit();

-- Optional link from existing To-Do tasks to Schedule Activities
alter table public.tasks
  add column if not exists schedule_activity_id uuid references public.schedule_activities(id) on delete set null;

-- ============================================================================
-- 3. Activity Dependencies & Cycle Detection Trigger
-- ============================================================================
create table if not exists public.activity_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  predecessor_id uuid not null references public.schedule_activities(id) on delete cascade,
  successor_id uuid not null references public.schedule_activities(id) on delete cascade,
  link_type text not null default 'FS' check (link_type in ('FS', 'SS', 'FF', 'SF')),
  lag_days integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (predecessor_id, successor_id, link_type)
);

create index if not exists idx_activity_links_project on public.activity_links (project_id) where archived_at is null;
create index if not exists idx_activity_links_pred on public.activity_links (predecessor_id) where archived_at is null;

alter table public.activity_links enable row level security;

drop policy if exists "activity_links_select_assigned" on public.activity_links;
create policy "activity_links_select_assigned"
  on public.activity_links
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "activity_links_write_studio" on public.activity_links;
create policy "activity_links_write_studio"
  on public.activity_links
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

create or replace function public.block_link_cycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_has_cycle boolean := false;
begin
  if new.archived_at is not null then
    return new;
  end if;

  if new.predecessor_id = new.successor_id then
    raise exception 'Cannot link an activity to itself.';
  end if;

  -- Check if predecessor_id is reachable from successor_id via active links
  with recursive walk(node_id, path) as (
    select new.successor_id, array[new.successor_id]
    union all
    select al.successor_id, w.path || al.successor_id
    from walk w
    join public.activity_links al
      on al.predecessor_id = w.node_id
     and al.project_id = new.project_id
     and al.archived_at is null
     and al.id is distinct from new.id
    where not (al.successor_id = any(w.path))
  )
  select exists (
    select 1 from walk where node_id = new.predecessor_id
  ) into v_has_cycle;

  if v_has_cycle then
    raise exception 'Cannot add dependency: circular schedule loop detected.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_activity_links_cycle_guard on public.activity_links;
create trigger trg_activity_links_cycle_guard
  before insert or update on public.activity_links
  for each row
  execute function public.block_link_cycle();

drop trigger if exists trg_activity_links_set_updated_at on public.activity_links;
create trigger trg_activity_links_set_updated_at
  before update on public.activity_links
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_activity_links_audit on public.activity_links;
create trigger trg_activity_links_audit
  after insert or update or delete on public.activity_links
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 4. Baselines (Max 3 per project), Resources & Delay Log
-- ============================================================================
create table if not exists public.schedule_baselines (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  baseline_number integer not null check (baseline_number between 1 and 3),
  label text not null check (char_length(trim(label)) > 0),
  saved_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (project_id, baseline_number)
);

alter table public.schedule_baselines enable row level security;

drop policy if exists "schedule_baselines_select_assigned" on public.schedule_baselines;
create policy "schedule_baselines_select_assigned"
  on public.schedule_baselines
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "schedule_baselines_write_studio" on public.schedule_baselines;
create policy "schedule_baselines_write_studio"
  on public.schedule_baselines
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_schedule_baselines_set_updated_at on public.schedule_baselines;
create trigger trg_schedule_baselines_set_updated_at
  before update on public.schedule_baselines
  for each row
  execute function public.set_updated_at();

create table if not exists public.baseline_activities (
  id uuid primary key default gen_random_uuid(),
  baseline_id uuid not null references public.schedule_baselines(id) on delete cascade,
  activity_id uuid not null references public.schedule_activities(id) on delete cascade,
  planned_start date,
  planned_finish date,
  duration_days integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (baseline_id, activity_id)
);

alter table public.baseline_activities enable row level security;

drop policy if exists "baseline_activities_select_assigned" on public.baseline_activities;
create policy "baseline_activities_select_assigned"
  on public.baseline_activities
  for select
  to authenticated
  using (
    exists (
      select 1 from public.schedule_baselines sb
      where sb.id = baseline_id and public.is_assigned_to_project(sb.project_id)
    )
  );

drop policy if exists "baseline_activities_write_studio" on public.baseline_activities;
create policy "baseline_activities_write_studio"
  on public.baseline_activities
  for all
  to authenticated
  using (
    exists (
      select 1 from public.schedule_baselines sb
      where sb.id = baseline_id
        and (
          public.is_owner_or_manager()
          or (public.is_designer() and public.is_assigned_to_project(sb.project_id))
        )
    )
  )
  with check (
    exists (
      select 1 from public.schedule_baselines sb
      where sb.id = baseline_id
        and (
          public.is_owner_or_manager()
          or (public.is_designer() and public.is_assigned_to_project(sb.project_id))
        )
    )
  );

drop trigger if exists trg_baseline_activities_set_updated_at on public.baseline_activities;
create trigger trg_baseline_activities_set_updated_at
  before update on public.baseline_activities
  for each row
  execute function public.set_updated_at();

create table if not exists public.activity_resources (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.schedule_activities(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  profile_id uuid references auth.users(id),
  contractor_id uuid references public.contractors(id) on delete set null,
  hours_per_day numeric(5,2) not null default 8.00 check (hours_per_day >= 0 and hours_per_day <= 24),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.activity_resources enable row level security;

drop policy if exists "activity_resources_select_assigned" on public.activity_resources;
create policy "activity_resources_select_assigned"
  on public.activity_resources
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "activity_resources_write_studio" on public.activity_resources;
create policy "activity_resources_write_studio"
  on public.activity_resources
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_activity_resources_set_updated_at on public.activity_resources;
create trigger trg_activity_resources_set_updated_at
  before update on public.activity_resources
  for each row
  execute function public.set_updated_at();

create table if not exists public.delay_log (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  activity_id uuid not null references public.schedule_activities(id) on delete cascade,
  delay_days integer not null default 1 check (delay_days >= 0),
  cause_category text not null default 'Material' check (
    cause_category in ('Client Decision', 'Material', 'Labour', 'Site Access', 'Weather', 'Design Change', 'Other')
  ),
  reason text not null check (char_length(trim(reason)) > 0),
  logged_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.delay_log enable row level security;

drop policy if exists "delay_log_select_assigned" on public.delay_log;
create policy "delay_log_select_assigned"
  on public.delay_log
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "delay_log_insert_assigned" on public.delay_log;
create policy "delay_log_insert_assigned"
  on public.delay_log
  for insert
  to authenticated
  with check (public.is_assigned_to_project(project_id));

drop trigger if exists trg_delay_log_set_updated_at on public.delay_log;
create trigger trg_delay_log_set_updated_at
  before update on public.delay_log
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_delay_log_audit on public.delay_log;
create trigger trg_delay_log_audit
  after insert or update or delete on public.delay_log
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 5. Working-Day Helpers & High-Speed PL/pgSQL CPM Engine (< 1s for 500 tasks)
-- ============================================================================
create or replace function public.add_working_days(
  p_start date,
  p_offset integer,
  p_working_days integer[] default '{1,2,3,4,5,6}',
  p_holidays date[] default '{}'
)
returns date
language plpgsql
immutable
as $$
declare
  v_cur date := p_start;
  v_rem integer := abs(p_offset);
  v_step integer := case when p_offset >= 0 then 1 else -1 end;
begin
  -- Snap start onto a working day if offset = 0
  if p_offset = 0 then
    while not (extract(isodow from v_cur)::integer = any(p_working_days))
      or (v_cur = any(p_holidays))
    loop
      v_cur := v_cur + 1;
    end loop;
    return v_cur;
  end if;

  while v_rem > 0 loop
    v_cur := v_cur + v_step;
    if (extract(isodow from v_cur)::integer = any(p_working_days))
      and not (v_cur = any(p_holidays))
    then
      v_rem := v_rem - 1;
    end if;
  end loop;

  return v_cur;
end;
$$;

create or replace function public.recalc_schedule(p_project_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_proj_start date;
  v_working_days integer[] := '{1,2,3,4,5,6}';
  v_holidays date[] := '{}';
  v_cal_id uuid;
  v_cal_dates date[];
  v_max_idx integer := 2200; -- ~7 years of working days
  v_d date;
  v_idx_map integer := 0;

  v_ids uuid[];
  v_n integer := 0;
  v_id_to_i jsonb := '{}'::jsonb;
  v_dur integer[];
  v_ctype text[];
  v_cdate date[];
  v_lead integer[];
  v_es integer[];
  v_ef integer[];
  v_ls integer[];
  v_lf integer[];
  v_tf integer[];
  v_ff integer[];
  v_indeg integer[];
  v_topo integer[];
  v_head integer := 1;
  v_tail integer := 0;

  v_pred_i integer[];
  v_succ_i integer[];
  v_ltype text[];
  v_llag integer[];
  v_edge_start integer[];
  v_edge_end integer[];
  v_m integer := 0;

  v_i integer;
  v_e integer;
  v_u integer;
  v_v integer;
  v_req_es integer;
  v_req_lf integer;
  v_cidx integer;
  v_proj_end integer := 0;
  v_min_slack integer;
  v_slack integer;
  v_has_succ boolean;
  v_b_id uuid;
  v_b_finish date;
  v_slip_count integer := 0;
begin
  if auth.uid() is not null and not (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(p_project_id))
    or (public.is_site_engineer() and public.is_assigned_to_project(p_project_id))
  ) then
    raise exception 'Permission denied to recalculate schedule';
  end if;

  select coalesce(start_date, current_date)
  into v_proj_start
  from public.projects
  where id = p_project_id;

  if not found then
    raise exception 'Project not found';
  end if;

  select id, working_days
  into v_cal_id, v_working_days
  from public.work_calendars
  where (project_id = p_project_id or project_id is null)
    and archived_at is null
  order by project_id nulls last
  limit 1;

  v_working_days := coalesce(nullif(v_working_days, '{}'), '{1,2,3,4,5,6}');

  if v_cal_id is not null then
    select coalesce(array_agg(exception_date), '{}')
    into v_holidays
    from public.calendar_exceptions
    where calendar_id = v_cal_id
      and is_working = false
      and archived_at is null;
  end if;

  -- Load active activities ordered deterministically
  select
    coalesce(array_agg(id order by sort_order, created_at), '{}'),
    coalesce(array_agg(duration_days order by sort_order, created_at), '{}'),
    coalesce(array_agg(constraint_type order by sort_order, created_at), '{}'),
    coalesce(array_agg(constraint_date order by sort_order, created_at), '{}'),
    coalesce(array_agg(lead_time_days order by sort_order, created_at), '{}')
  into v_ids, v_dur, v_ctype, v_cdate, v_lead
  from public.schedule_activities
  where project_id = p_project_id
    and archived_at is null;

  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n = 0 then
    return 0;
  end if;

  -- Build 1-based working-day calendar lookup array
  v_cal_dates := array_fill(v_proj_start, array[v_max_idx + 1]);
  v_d := v_proj_start;
  v_idx_map := 0;
  while v_idx_map <= v_max_idx loop
    if (extract(isodow from v_d)::integer = any(v_working_days))
      and not (v_d = any(v_holidays))
    then
      v_cal_dates[v_idx_map + 1] := v_d;
      v_idx_map := v_idx_map + 1;
    end if;
    v_d := v_d + 1;
  end loop;

  -- Map activity UUID -> 1..v_n index in one SQL pass
  select coalesce(jsonb_object_agg(x.id::text, x.ord), '{}'::jsonb)
  into v_id_to_i
  from unnest(v_ids) with ordinality as x(id, ord);

  v_es := array_fill(0, array[v_n]);
  v_ef := array_fill(0, array[v_n]);
  v_ls := array_fill(0, array[v_n]);
  v_lf := array_fill(0, array[v_n]);
  v_tf := array_fill(0, array[v_n]);
  v_ff := array_fill(0, array[v_n]);
  v_indeg := array_fill(0, array[v_n]);
  v_topo := array_fill(0, array[v_n]);

  -- Load active dependency edges sorted by predecessor index for O(V + E) CSR traversal
  with edge_rows as (
    select
      (v_id_to_i ->> predecessor_id::text)::integer as p_i,
      (v_id_to_i ->> successor_id::text)::integer as s_i,
      link_type,
      lag_days
    from public.activity_links
    where project_id = p_project_id
      and archived_at is null
      and (v_id_to_i ? predecessor_id::text)
      and (v_id_to_i ? successor_id::text)
    order by 1, 2
  )
  select
    coalesce(array_agg(p_i), '{}'),
    coalesce(array_agg(s_i), '{}'),
    coalesce(array_agg(link_type), '{}'),
    coalesce(array_agg(lag_days), '{}')
  into v_pred_i, v_succ_i, v_ltype, v_llag
  from edge_rows;

  v_m := coalesce(array_length(v_pred_i, 1), 0);
  v_edge_start := array_fill(1, array[v_n]);
  v_edge_end := array_fill(0, array[v_n]);

  if v_m > 0 then
    for v_e in 1..v_m loop
      v_u := v_pred_i[v_e];
      if v_edge_end[v_u] = 0 then
        v_edge_start[v_u] := v_e;
      end if;
      v_edge_end[v_u] := v_e;
      v_indeg[v_succ_i[v_e]] := v_indeg[v_succ_i[v_e]] + 1;
    end loop;
  end if;

  -- Apply initial SNET constraints before topological relaxation
  for v_i in 1..v_n loop
    if v_ctype[v_i] = 'SNET' and v_cdate[v_i] is not null then
      v_cidx := 0;
      while v_cidx < v_max_idx and v_cal_dates[v_cidx + 1] < v_cdate[v_i] loop
        v_cidx := v_cidx + 1;
      end loop;
      v_es[v_i] := v_cidx;
    end if;
    if v_indeg[v_i] = 0 then
      v_tail := v_tail + 1;
      v_topo[v_tail] := v_i;
    end if;
  end loop;

  -- Kahn's topological sort + Forward Pass O(V + E)
  while v_head <= v_tail loop
    v_u := v_topo[v_head];
    v_head := v_head + 1;
    v_ef[v_u] := v_es[v_u] + v_dur[v_u];
    if v_ef[v_u] > v_proj_end then
      v_proj_end := v_ef[v_u];
    end if;

    if v_edge_end[v_u] >= v_edge_start[v_u] then
      for v_e in v_edge_start[v_u]..v_edge_end[v_u] loop
        v_v := v_succ_i[v_e];
        if v_ltype[v_e] = 'FS' then
          v_req_es := v_ef[v_u] + v_llag[v_e];
        elsif v_ltype[v_e] = 'SS' then
          v_req_es := v_es[v_u] + v_llag[v_e];
        elsif v_ltype[v_e] = 'FF' then
          v_req_es := v_ef[v_u] + v_llag[v_e] - v_dur[v_v];
        else -- SF
          v_req_es := v_es[v_u] + v_llag[v_e] - v_dur[v_v];
        end if;

        if v_req_es > v_es[v_v] then
          v_es[v_v] := v_req_es;
        end if;

        v_indeg[v_v] := v_indeg[v_v] - 1;
        if v_indeg[v_v] = 0 then
          v_tail := v_tail + 1;
          v_topo[v_tail] := v_v;
        end if;
      end loop;
    end if;
  end loop;

  -- Backward Pass (initialize LF to project end or FNLT ceiling) O(V + E)
  for v_i in 1..v_n loop
    v_lf[v_i] := v_proj_end;
    if v_ctype[v_i] = 'FNLT' and v_cdate[v_i] is not null then
      v_cidx := 0;
      while v_cidx < v_max_idx and v_cal_dates[v_cidx + 1] <= v_cdate[v_i] loop
        v_cidx := v_cidx + 1;
      end loop;
      if v_cidx < v_lf[v_i] then
        v_lf[v_i] := v_cidx;
      end if;
    end if;
  end loop;

  for v_head in reverse v_tail..1 loop
    v_u := v_topo[v_head];
    if v_edge_end[v_u] >= v_edge_start[v_u] then
      for v_e in v_edge_start[v_u]..v_edge_end[v_u] loop
        v_v := v_succ_i[v_e];
        if v_ltype[v_e] = 'FS' then
          v_req_lf := v_ls[v_v] - v_llag[v_e];
        elsif v_ltype[v_e] = 'SS' then
          v_req_lf := v_ls[v_v] - v_llag[v_e] + v_dur[v_u];
        elsif v_ltype[v_e] = 'FF' then
          v_req_lf := v_lf[v_v] - v_llag[v_e];
        else -- SF
          v_req_lf := v_lf[v_v] - v_llag[v_e] + v_dur[v_u];
        end if;

        if v_req_lf < v_lf[v_u] then
          v_lf[v_u] := v_req_lf;
        end if;
      end loop;
    end if;
    v_ls[v_u] := v_lf[v_u] - v_dur[v_u];
    v_tf[v_u] := v_ls[v_u] - v_es[v_u];
  end loop;

  -- Compute Free Float per activity O(V + E)
  for v_u in 1..v_n loop
    v_has_succ := false;
    v_min_slack := v_tf[v_u];
    if v_edge_end[v_u] >= v_edge_start[v_u] then
      for v_e in v_edge_start[v_u]..v_edge_end[v_u] loop
        v_v := v_succ_i[v_e];
        if v_ltype[v_e] = 'FS' then
          v_slack := v_es[v_v] - (v_ef[v_u] + v_llag[v_e]);
        elsif v_ltype[v_e] = 'SS' then
          v_slack := v_es[v_v] - (v_es[v_u] + v_llag[v_e]);
        elsif v_ltype[v_e] = 'FF' then
          v_slack := v_ef[v_v] - (v_ef[v_u] + v_llag[v_e]);
        else -- SF
          v_slack := v_ef[v_v] - (v_es[v_u] + v_llag[v_e]);
        end if;
        if not v_has_succ or v_slack < v_min_slack then
          v_min_slack := v_slack;
          v_has_succ := true;
        end if;
      end loop;
    end if;
    v_ff[v_u] := greatest(v_min_slack, 0);
  end loop;

  -- Persist calculated dates & floats in a single bulk UPDATE (skipping audit spam for derived dates)
  perform set_config('app.in_recalc_schedule', 'on', true);
  update public.schedule_activities sa
  set
    early_start = v_cal_dates[least(greatest(u.es, 0), v_max_idx) + 1],
    early_finish = v_cal_dates[least(greatest(u.es + greatest(sa.duration_days - 1, 0), 0), v_max_idx) + 1],
    late_start = v_cal_dates[least(greatest(u.ls, 0), v_max_idx) + 1],
    late_finish = v_cal_dates[least(greatest(u.ls + greatest(sa.duration_days - 1, 0), 0), v_max_idx) + 1],
    total_float = u.tf,
    free_float = u.ff,
    is_critical = (u.tf <= 0),
    order_by_date = case
      when sa.lead_time_days > 0 then v_cal_dates[least(greatest(u.es, 0), v_max_idx) + 1] - sa.lead_time_days
      else null
    end
  from (
    select
      unnest(v_ids) as id,
      unnest(v_es) as es,
      unnest(v_ls) as ls,
      unnest(v_tf) as tf,
      unnest(v_ff) as ff
  ) u
  where sa.id = u.id;
  perform set_config('app.in_recalc_schedule', 'off', true);

  -- Check critical slippage against Baseline 1 if saved
  select id into v_b_id
  from public.schedule_baselines
  where project_id = p_project_id and baseline_number = 1 and archived_at is null
  limit 1;

  if v_b_id is not null then
    select count(*) into v_slip_count
    from public.schedule_activities sa
    join public.baseline_activities ba on ba.activity_id = sa.id and ba.baseline_id = v_b_id
    where sa.project_id = p_project_id
      and sa.archived_at is null
      and sa.is_critical = true
      and ba.planned_finish is not null
      and sa.early_finish > ba.planned_finish;

    if v_slip_count > 0 then
      select max(early_finish) into v_b_finish from public.schedule_activities where project_id = p_project_id and archived_at is null;
      perform public.emit_notification(
        pr.owner_id,
        'activity_slipping',
        'Schedule slippage detected',
        v_slip_count || ' critical activity(ies) slipped past Baseline 1 (projected finish ' || coalesce(v_b_finish::text, '') || ').',
        '/projects/' || p_project_id,
        'sched_slip_' || p_project_id || '_' || current_date::text
      )
      from public.projects pr where pr.id = p_project_id;
    end if;
  end if;

  return v_n;
end;
$$;

revoke all on function public.recalc_schedule(uuid) from public;
grant execute on function public.recalc_schedule(uuid) to authenticated;

create or replace function public.save_baseline(p_project_id uuid, p_label text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next_num integer;
  v_baseline_id uuid;
begin
  if not (public.is_owner_or_manager() or (public.is_designer() and public.is_assigned_to_project(p_project_id))) then
    raise exception 'Permission denied to save schedule baseline';
  end if;

  select count(*) + 1 into v_next_num
  from public.schedule_baselines
  where project_id = p_project_id
    and archived_at is null;

  if v_next_num > 3 then
    raise exception 'Maximum of 3 baselines reached for this project.';
  end if;

  perform public.recalc_schedule(p_project_id);

  insert into public.schedule_baselines (project_id, baseline_number, label, created_by)
  values (p_project_id, v_next_num, trim(p_label), auth.uid())
  returning id into v_baseline_id;

  insert into public.baseline_activities (baseline_id, activity_id, planned_start, planned_finish, duration_days, created_by)
  select v_baseline_id, id, early_start, early_finish, duration_days, auth.uid()
  from public.schedule_activities
  where project_id = p_project_id
    and archived_at is null;

  return v_baseline_id;
end;
$$;

revoke all on function public.save_baseline(uuid, text) from public;
grant execute on function public.save_baseline(uuid, text) to authenticated;
