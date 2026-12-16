-- Phase 0 Migration 3: Immutable audit_log table, RLS, and log_audit trigger function

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  record_id uuid not null,
  field_name text not null,
  old_value text,
  new_value text,
  changed_by uuid references auth.users(id),
  changed_at timestamptz not null default timezone('utc', now())
);

create index idx_audit_log_table_record on public.audit_log (table_name, record_id);
create index idx_audit_log_changed_at on public.audit_log (changed_at desc);

alter table public.audit_log enable row level security;

-- Strictly revoke direct writes from API roles; entries are written only by triggers
revoke insert, update, delete on public.audit_log from anon, authenticated;

-- Only Owner can read the audit trail
create policy "audit_log_owner_select"
  on public.audit_log
  for select
  to authenticated
  using (public.is_owner());

-- Trigger function: writes one audit_log row per changed field on UPDATE, and lifecycle row on INSERT/DELETE
create or replace function public.log_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_key text;
  v_actor uuid;
  v_record_id uuid;
begin
  v_actor := auth.uid();

  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_record_id := (v_new ->> 'id')::uuid;
    insert into public.audit_log (table_name, record_id, field_name, old_value, new_value, changed_by)
    values (tg_table_name, v_record_id, 'created', null, 'record created', coalesce(v_actor, (v_new ->> 'created_by')::uuid));
    return new;
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    v_record_id := (v_old ->> 'id')::uuid;
    insert into public.audit_log (table_name, record_id, field_name, old_value, new_value, changed_by)
    values (tg_table_name, v_record_id, 'deleted', 'record existed', null, v_actor);
    return old;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_record_id := (v_new ->> 'id')::uuid;

    for v_key in select jsonb_object_keys(v_new)
    loop
      if v_key in ('updated_at') then
        continue;
      end if;

      if (v_old -> v_key) is distinct from (v_new -> v_key) then
        insert into public.audit_log (table_name, record_id, field_name, old_value, new_value, changed_by)
        values (
          tg_table_name,
          v_record_id,
          v_key,
          v_old ->> v_key,
          v_new ->> v_key,
          v_actor
        );
      end if;
    end loop;

    return new;
  end if;

  return null;
end;
$$;

create trigger trg_profiles_audit
  after insert or update or delete on public.profiles
  for each row
  execute function public.log_audit();
