-- Phase 0 Migration 2: Profiles table, role helpers, RLS, and first-user-becomes-Owner trigger

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) > 0),
  role text not null check (role in ('owner', 'designer', 'procurement', 'contractor')),
  labour_rate_per_hour numeric(12,2) not null default 0.00 check (labour_rate_per_hour >= 0),
  active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_profiles_role on public.profiles (role);
create index idx_profiles_active on public.profiles (active) where archived_at is null;

alter table public.profiles enable row level security;

-- Helper functions (SECURITY DEFINER so RLS policies avoid recursive lookups)
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.profiles
  where id = auth.uid()
    and active = true
    and archived_at is null
  limit 1;
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = 'owner', false);
$$;

revoke all on function public.current_user_role() from public;
grant execute on function public.current_user_role() to authenticated;

revoke all on function public.is_owner() from public;
grant execute on function public.is_owner() to authenticated;

-- RLS Policies for profiles (unauthenticated anon receives zero access)
create policy "profiles_select_authenticated"
  on public.profiles
  for select
  to authenticated
  using (
    public.is_owner()
    or id = auth.uid()
    or (active = true and archived_at is null)
  );

create policy "profiles_insert_owner_only"
  on public.profiles
  for insert
  to authenticated
  with check (public.is_owner());

create policy "profiles_update_owner_or_self"
  on public.profiles
  for update
  to authenticated
  using (public.is_owner() or id = auth.uid())
  with check (
    public.is_owner()
    or (
      id = auth.uid()
      and role = public.current_user_role()
    )
  );

-- Prevent non-owners from mutating privileged columns (role, active, labour_rate_per_hour, archived_at)
create or replace function public.guard_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_owner() then
    if new.role is distinct from old.role
      or new.active is distinct from old.active
      or new.labour_rate_per_hour is distinct from old.labour_rate_per_hour
      or new.archived_at is distinct from old.archived_at then
      raise exception 'Only an owner may modify role, active status, labour rate, or archive state';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_profiles_guard_privileged
  before update on public.profiles
  for each row
  execute function public.guard_profile_privileged_fields();

create trigger trg_profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- Automatically create a profile when an auth.users row is inserted.
-- The very first user becomes 'owner'; subsequent self-signups default to 'designer'.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_full_name text;
begin
  perform pg_advisory_xact_lock(hashtext('crafted_notion_first_owner_lock'));

  if not exists (select 1 from public.profiles) then
    v_role := 'owner';
  else
    v_role := 'designer';
  end if;

  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Studio Member'
  );

  insert into public.profiles (id, full_name, role, created_by)
  values (new.id, v_full_name, v_role, new.id);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();
