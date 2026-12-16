-- Phase 4 Migration 14: Contractors, Tasks, Time Entries (SQL labour cost), Punch List, and strict Contractor RLS

create table public.contractors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  trade text not null default 'Carpentry',
  phone text,
  email text,
  profile_id uuid unique references public.profiles(id) on delete set null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_contractors_trade on public.contractors (trade) where archived_at is null;

alter table public.contractors enable row level security;

create policy "contractors_select_scoped"
  on public.contractors
  for select
  to authenticated
  using (
    public.current_user_role() in ('owner', 'designer', 'procurement')
    or (public.current_user_role() = 'contractor' and profile_id = auth.uid())
  );

create policy "contractors_write_owner_or_designer"
  on public.contractors
  for all
  to authenticated
  using (public.is_owner_or_designer())
  with check (public.is_owner_or_designer());

create trigger trg_contractors_set_updated_at
  before update on public.contractors
  for each row
  execute function public.set_updated_at();

create trigger trg_contractors_audit
  after insert or update or delete on public.contractors
  for each row
  execute function public.log_audit();

-- Helper checking if a task or punch item is assigned directly to the caller or their linked contractor record
create or replace function public.is_assigned_to_me(p_profile_id uuid, p_contractor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_profile_id = auth.uid()
    or (
      p_contractor_id is not null
      and exists (
        select 1 from public.contractors c
        where c.id = p_contractor_id
          and c.profile_id = auth.uid()
          and c.archived_at is null
      )
    );
$$;

revoke all on function public.is_assigned_to_me(uuid, uuid) from public;
grant execute on function public.is_assigned_to_me(uuid, uuid) to authenticated;

-- Tasks (calendar events, installs, meetings, tasks)
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  site_visit_id uuid references public.site_visits(id) on delete set null,
  title text not null check (char_length(trim(title)) > 0),
  description text,
  kind text not null default 'task' check (kind in ('task', 'install', 'meeting')),
  assignee_profile_id uuid references public.profiles(id) on delete set null,
  contractor_id uuid references public.contractors(id) on delete set null,
  due_at timestamptz,
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  status text not null default 'To do' check (status in ('To do', 'Doing', 'Done')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_tasks_project on public.tasks (project_id) where archived_at is null;
create index idx_tasks_assignee on public.tasks (assignee_profile_id, contractor_id) where archived_at is null;
create index idx_tasks_due on public.tasks (due_at) where archived_at is null;

alter table public.tasks enable row level security;

create policy "tasks_select_scoped"
  on public.tasks
  for select
  to authenticated
  using (
    (public.is_owner_or_designer() and public.can_access_project(project_id))
    or (
      public.current_user_role() = 'contractor'
      and public.is_assigned_to_me(assignee_profile_id, contractor_id)
    )
  );

create policy "tasks_insert_owner_or_designer"
  on public.tasks
  for insert
  to authenticated
  with check (public.is_owner_or_designer() and public.can_access_project(project_id));

create policy "tasks_update_scoped"
  on public.tasks
  for update
  to authenticated
  using (
    (public.is_owner_or_designer() and public.can_access_project(project_id))
    or (
      public.current_user_role() = 'contractor'
      and public.is_assigned_to_me(assignee_profile_id, contractor_id)
    )
  )
  with check (
    (public.is_owner_or_designer() and public.can_access_project(project_id))
    or (
      public.current_user_role() = 'contractor'
      and public.is_assigned_to_me(assignee_profile_id, contractor_id)
    )
  );

create or replace function public.guard_contractor_task_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.current_user_role() = 'contractor' then
    if new.project_id is distinct from old.project_id
      or new.assignee_profile_id is distinct from old.assignee_profile_id
      or new.contractor_id is distinct from old.contractor_id
      or new.archived_at is distinct from old.archived_at then
      raise exception 'Contractors may only update task status';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_tasks_guard_contractor
  before update on public.tasks
  for each row
  execute function public.guard_contractor_task_update();

create trigger trg_tasks_set_updated_at
  before update on public.tasks
  for each row
  execute function public.set_updated_at();

create trigger trg_tasks_audit
  after insert or update or delete on public.tasks
  for each row
  execute function public.log_audit();

-- Time Entries (start/stop timers with SQL duration and labour cost at profile hourly rate)
create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  started_at timestamptz not null default timezone('utc', now()),
  stopped_at timestamptz,
  duration_seconds integer generated always as (
    case
      when stopped_at is not null
        then greatest(0, extract(epoch from (stopped_at - started_at))::integer)
      else null
    end
  ) stored,
  hourly_rate numeric(12,2) not null default 0.00 check (hourly_rate >= 0),
  labour_cost numeric(12,2) generated always as (
    case
      when stopped_at is not null
        then round((greatest(0, extract(epoch from (stopped_at - started_at))) / 3600.0) * hourly_rate, 2)
      else 0.00
    end
  ) stored,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_time_entries_task on public.time_entries (task_id);
create index idx_time_entries_project on public.time_entries (project_id) where archived_at is null;
create index idx_time_entries_user_open on public.time_entries (user_id) where stopped_at is null and archived_at is null;

alter table public.time_entries enable row level security;

create policy "time_entries_select_scoped"
  on public.time_entries
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or (public.is_owner_or_designer() and public.can_access_project(project_id))
  );

create policy "time_entries_insert_own"
  on public.time_entries
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.tasks t
      where t.id = task_id
        and t.project_id = project_id
    )
  );

create policy "time_entries_update_own_or_owner"
  on public.time_entries
  for update
  to authenticated
  using (user_id = auth.uid() or public.is_owner())
  with check (user_id = auth.uid() or public.is_owner());

create or replace function public.snapshot_time_entry_rate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rate numeric(12,2);
begin
  select labour_rate_per_hour into v_rate
  from public.profiles
  where id = new.user_id;
  new.hourly_rate := coalesce(v_rate, 0.00);
  return new;
end;
$$;

create trigger trg_time_entries_snapshot_rate
  before insert on public.time_entries
  for each row
  execute function public.snapshot_time_entry_rate();

create trigger trg_time_entries_set_updated_at
  before update on public.time_entries
  for each row
  execute function public.set_updated_at();

create trigger trg_time_entries_audit
  after insert or update or delete on public.time_entries
  for each row
  execute function public.log_audit();

-- Punch List items
create table public.punch_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  title text not null check (char_length(trim(title)) > 0),
  description text,
  assignee_profile_id uuid references public.profiles(id) on delete set null,
  contractor_id uuid references public.contractors(id) on delete set null,
  status text not null default 'Open' check (status in ('Open', 'Fixed', 'Verified')),
  photo_path text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_punch_items_project on public.punch_items (project_id, status) where archived_at is null;
create index idx_punch_items_assignee on public.punch_items (assignee_profile_id, contractor_id) where archived_at is null;

alter table public.punch_items enable row level security;

create policy "punch_items_select_scoped"
  on public.punch_items
  for select
  to authenticated
  using (
    (public.is_owner_or_designer() and public.can_access_project(project_id))
    or (
      public.current_user_role() = 'contractor'
      and public.is_assigned_to_me(assignee_profile_id, contractor_id)
    )
  );

create policy "punch_items_insert_owner_or_designer"
  on public.punch_items
  for insert
  to authenticated
  with check (public.is_owner_or_designer() and public.can_access_project(project_id));

create policy "punch_items_update_scoped"
  on public.punch_items
  for update
  to authenticated
  using (
    (public.is_owner_or_designer() and public.can_access_project(project_id))
    or (
      public.current_user_role() = 'contractor'
      and public.is_assigned_to_me(assignee_profile_id, contractor_id)
    )
  )
  with check (
    (public.is_owner_or_designer() and public.can_access_project(project_id))
    or (
      public.current_user_role() = 'contractor'
      and public.is_assigned_to_me(assignee_profile_id, contractor_id)
    )
  );

create or replace function public.guard_contractor_punch_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and public.current_user_role() = 'contractor' then
    if new.status = 'Verified' then
      raise exception 'Only a designer or owner may mark a punch item Verified';
    end if;
    if new.project_id is distinct from old.project_id
      or new.assignee_profile_id is distinct from old.assignee_profile_id
      or new.contractor_id is distinct from old.contractor_id
      or new.archived_at is distinct from old.archived_at then
      raise exception 'Contractors may only update punch item status or photo';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_punch_items_guard_contractor
  before update on public.punch_items
  for each row
  execute function public.guard_contractor_punch_update();

create trigger trg_punch_items_set_updated_at
  before update on public.punch_items
  for each row
  execute function public.set_updated_at();

create trigger trg_punch_items_audit
  after insert or update or delete on public.punch_items
  for each row
  execute function public.log_audit();

-- Minimal project name/address lookup view for Contractors without exposing budgets or client notes
create or replace view public.contractor_assigned_projects as
select
  p.id,
  p.name,
  p.site_address
from public.projects p
where p.archived_at is null
  and (
    public.can_access_project(p.id)
    or (
      public.current_user_role() = 'contractor'
      and (
        exists (
          select 1 from public.tasks t
          where t.project_id = p.id
            and t.archived_at is null
            and public.is_assigned_to_me(t.assignee_profile_id, t.contractor_id)
        )
        or exists (
          select 1 from public.punch_items pi
          where pi.project_id = p.id
            and pi.archived_at is null
            and public.is_assigned_to_me(pi.assignee_profile_id, pi.contractor_id)
        )
        or exists (
          select 1 from public.site_visits sv
          where sv.project_id = p.id
            and sv.archived_at is null
            and auth.uid() = any(sv.attendees)
        )
      )
    )
  );

revoke all on public.contractor_assigned_projects from anon;
grant select on public.contractor_assigned_projects to authenticated;
