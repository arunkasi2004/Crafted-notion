-- Phase 2 Migration 8: Site visits, rooms (sq ft generated math), attachments, private storage bucket, and lead size gate

create table public.site_visits (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete cascade,
  project_id uuid,
  scheduled_at timestamptz not null,
  address text,
  attendees uuid[] not null default '{}',
  status text not null default 'Booked' check (status in ('Booked', 'Done', 'Needs revisit')),
  revisit_reason text,
  check_in_at timestamptz,
  check_out_at timestamptz,
  notes text,
  client_updated_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_site_visits_lead on public.site_visits (lead_id);
create index idx_site_visits_project on public.site_visits (project_id);
create index idx_site_visits_scheduled_at on public.site_visits (scheduled_at) where archived_at is null;

alter table public.site_visits enable row level security;

create or replace function public.can_access_visit(p_lead_id uuid, p_attendees uuid[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or (
      public.current_user_role() = 'designer'
      and (
        p_lead_id is null
        or exists (
          select 1 from public.leads l
          where l.id = p_lead_id
            and public.can_access_lead(l.owner_id, l.shared_with)
        )
      )
    )
    or (
      public.current_user_role() = 'contractor'
      and auth.uid() = any(coalesce(p_attendees, '{}'))
    );
$$;

revoke all on function public.can_access_visit(uuid, uuid[]) from public;
grant execute on function public.can_access_visit(uuid, uuid[]) to authenticated;

create policy "site_visits_select_scoped"
  on public.site_visits
  for select
  to authenticated
  using (public.can_access_visit(lead_id, attendees));

create policy "site_visits_insert_owner_or_designer"
  on public.site_visits
  for insert
  to authenticated
  with check (public.is_owner_or_designer());

create policy "site_visits_update_scoped"
  on public.site_visits
  for update
  to authenticated
  using (public.can_access_visit(lead_id, attendees))
  with check (public.can_access_visit(lead_id, attendees));

create or replace function public.guard_site_visit_rules()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'Needs revisit' and nullif(trim(coalesce(new.revisit_reason, '')), '') is null then
    raise exception 'A revisit reason is required when marking Needs revisit';
  end if;
  return new;
end;
$$;

create trigger trg_site_visits_guard
  before insert or update on public.site_visits
  for each row
  execute function public.guard_site_visit_rules();

create trigger trg_site_visits_set_updated_at
  before update on public.site_visits
  for each row
  execute function public.set_updated_at();

create trigger trg_site_visits_audit
  after insert or update or delete on public.site_visits
  for each row
  execute function public.log_audit();

-- Rooms with SQL-computed floor_sq_ft and wall_sq_ft
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete cascade,
  project_id uuid,
  site_visit_id uuid references public.site_visits(id) on delete set null,
  name text not null check (char_length(trim(name)) > 0),
  length_ft numeric(8,2) not null check (length_ft >= 0),
  width_ft numeric(8,2) not null check (width_ft >= 0),
  height_ft numeric(8,2) not null default 0.00 check (height_ft >= 0),
  deductions_sq_ft numeric(8,2) not null default 0.00 check (deductions_sq_ft >= 0),
  floor_sq_ft numeric(10,2) generated always as (round(length_ft * width_ft, 2)) stored,
  wall_sq_ft numeric(10,2) generated always as (
    greatest(0, round((2 * (length_ft + width_ft) * height_ft) - deductions_sq_ft, 2))
  ) stored,
  measured_at timestamptz not null default timezone('utc', now()),
  measured_by uuid references auth.users(id),
  notes text,
  client_updated_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_rooms_lead on public.rooms (lead_id) where archived_at is null;
create index idx_rooms_project on public.rooms (project_id) where archived_at is null;
create index idx_rooms_visit on public.rooms (site_visit_id);

alter table public.rooms enable row level security;

create policy "rooms_select_owner_or_designer"
  on public.rooms
  for select
  to authenticated
  using (public.is_owner_or_designer());

create policy "rooms_insert_owner_or_designer"
  on public.rooms
  for insert
  to authenticated
  with check (public.is_owner_or_designer());

create policy "rooms_update_owner_or_designer"
  on public.rooms
  for update
  to authenticated
  using (public.is_owner_or_designer())
  with check (public.is_owner_or_designer());

-- Recompute lead total_sq_ft in SQL whenever rooms change
create or replace function public.sync_lead_total_sq_ft()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead_id uuid;
begin
  v_lead_id := coalesce(new.lead_id, old.lead_id);
  if v_lead_id is not null then
    update public.leads
    set total_sq_ft = coalesce((
      select sum(r.floor_sq_ft)
      from public.rooms r
      where r.lead_id = v_lead_id
        and r.archived_at is null
    ), 0.00)
    where id = v_lead_id;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger trg_rooms_sync_lead_area
  after insert or update or delete on public.rooms
  for each row
  execute function public.sync_lead_total_sq_ft();

create trigger trg_rooms_set_updated_at
  before update on public.rooms
  for each row
  execute function public.set_updated_at();

create trigger trg_rooms_audit
  after insert or update or delete on public.rooms
  for each row
  execute function public.log_audit();

-- Attachments metadata (files stored in private Supabase Storage bucket)
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (
    entity_type in ('lead', 'client', 'project', 'site_visit', 'room', 'board', 'delivery', 'punch_item')
  ),
  entity_id uuid not null,
  storage_path text not null,
  kind text not null default 'photo' check (kind in ('photo', 'plan', 'sketch', 'file')),
  caption text,
  file_size_bytes integer,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_attachments_entity on public.attachments (entity_type, entity_id) where archived_at is null;

alter table public.attachments enable row level security;

create policy "attachments_select_authenticated_staff"
  on public.attachments
  for select
  to authenticated
  using (public.current_user_role() is not null);

create policy "attachments_insert_authenticated_staff"
  on public.attachments
  for insert
  to authenticated
  with check (public.current_user_role() is not null);

create policy "attachments_update_owner_or_designer"
  on public.attachments
  for update
  to authenticated
  using (public.is_owner_or_designer())
  with check (public.is_owner_or_designer());

create trigger trg_attachments_set_updated_at
  before update on public.attachments
  for each row
  execute function public.set_updated_at();

create trigger trg_attachments_audit
  after insert or update or delete on public.attachments
  for each row
  execute function public.log_audit();

-- Private storage bucket for compressed site photos, plans, and sketches
insert into storage.buckets (id, name, public)
values ('studio-files', 'studio-files', false)
on conflict (id) do nothing;

create policy "studio_files_select_authenticated"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'studio-files' and public.current_user_role() is not null);

create policy "studio_files_insert_authenticated"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'studio-files' and public.current_user_role() is not null);

create policy "studio_files_update_owner_or_designer"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'studio-files' and public.is_owner_or_designer());

-- Enforce Project Size Gate on leads: cannot move to Proposal sent until project_size is set
create or replace function public.guard_lead_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.archived_at is null
    and new.stage not in ('Won', 'Lost')
    and new.next_follow_up is null then
    raise exception 'Every open lead requires a next follow-up date';
  end if;

  if new.stage = 'Lost'
    and nullif(trim(coalesce(new.lost_reason, '')), '') is null then
    raise exception 'A lost reason is required when moving a lead to Lost';
  end if;

  if new.stage = 'Proposal sent' and new.project_size is null then
    raise exception 'Project size (Small, Medium, or Large) must be chosen before moving to Proposal sent';
  end if;

  if tg_op = 'UPDATE' then
    if new.stage is distinct from old.stage then
      new.stage_entered_at := timezone('utc', now());
    end if;

    if auth.uid() is not null and not public.is_owner() then
      if new.owner_id is distinct from old.owner_id
        or new.shared_with is distinct from old.shared_with then
        raise exception 'Only an owner may reassign or share leads';
      end if;
    end if;
  end if;

  return new;
end;
$$;
