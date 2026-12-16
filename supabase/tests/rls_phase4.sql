-- Phase 4 Transactional SQL RLS & Labour Cost Verification Suite
-- Run with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase4.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_contractor_a uuid := gen_random_uuid();
  v_contractor_b uuid := gen_random_uuid();
  v_client_id uuid;
  v_project_id uuid;
  v_cont_a_row uuid;
  v_cont_b_row uuid;
  v_task_a uuid;
  v_task_b uuid;
  v_punch_a uuid;
  v_punch_b uuid;
  v_visit_a uuid;
  v_visit_b uuid;
  v_entry_id uuid;
  v_dur integer;
  v_cost numeric(12,2);
  v_count integer;
  v_blocked boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_owner_id, 'p4-owner@craftednotion.local', '{"full_name":"P4 Owner"}'::jsonb),
    (v_designer_id, 'p4-designer@craftednotion.local', '{"full_name":"P4 Designer"}'::jsonb),
    (v_contractor_a, 'p4-conta@craftednotion.local', '{"full_name":"Contractor A"}'::jsonb),
    (v_contractor_b, 'p4-contb@craftednotion.local', '{"full_name":"Contractor B"}'::jsonb);

  update public.profiles set role = 'owner', labour_rate_per_hour = 2000.00 where id = v_owner_id;
  update public.profiles set role = 'designer', labour_rate_per_hour = 1000.00 where id = v_designer_id;
  update public.profiles set role = 'contractor', labour_rate_per_hour = 600.00 where id = v_contractor_a;
  update public.profiles set role = 'contractor', labour_rate_per_hour = 600.00 where id = v_contractor_b;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);

  insert into public.clients (name) values ('P4 Client') returning id into v_client_id;
  insert into public.projects (name, client_id, owner_id, size)
  values ('P4 Site Work', v_client_id, v_designer_id, 'Medium')
  returning id into v_project_id;

  insert into public.contractors (name, trade, profile_id)
  values ('Ramesh Carpentry', 'Carpentry', v_contractor_a)
  returning id into v_cont_a_row;

  insert into public.contractors (name, trade, profile_id)
  values ('Suresh Electrical', 'Electrical', v_contractor_b)
  returning id into v_cont_b_row;

  -- Tasks assigned to A vs B
  insert into public.tasks (project_id, title, kind, contractor_id, due_at)
  values (v_project_id, 'Install wardrobe carcass', 'install', v_cont_a_row, timezone('utc', now()))
  returning id into v_task_a;

  insert into public.tasks (project_id, title, kind, contractor_id, due_at)
  values (v_project_id, 'Concealed lighting', 'install', v_cont_b_row, timezone('utc', now()))
  returning id into v_task_b;

  -- Punch items assigned to A vs B
  insert into public.punch_items (project_id, title, contractor_id)
  values (v_project_id, 'Adjust hinge alignment', v_cont_a_row)
  returning id into v_punch_a;

  insert into public.punch_items (project_id, title, contractor_id)
  values (v_project_id, 'Fix dimmer switch', v_cont_b_row)
  returning id into v_punch_b;

  -- Site visits assigned to A vs B
  insert into public.site_visits (project_id, scheduled_at, attendees)
  values (v_project_id, timezone('utc', now()), array[v_contractor_a])
  returning id into v_visit_a;

  insert into public.site_visits (project_id, scheduled_at, attendees)
  values (v_project_id, timezone('utc', now()), array[v_contractor_b])
  returning id into v_visit_b;

  -- 1. CONTRACTOR A SEES ONLY OWN ASSIGNED TASK, PUNCH ITEM, AND VISIT
  perform set_config('request.jwt.claims', json_build_object('sub', v_contractor_a::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.tasks;
  if v_count <> 1 then
    raise exception 'FAIL: Contractor A saw % tasks (expected 1)', v_count;
  end if;

  select count(*) into v_count from public.punch_items;
  if v_count <> 1 then
    raise exception 'FAIL: Contractor A saw % punch items (expected 1)', v_count;
  end if;

  select count(*) into v_count from public.site_visits;
  if v_count <> 1 then
    raise exception 'FAIL: Contractor A saw % site visits (expected 1)', v_count;
  end if;

  -- Contractor A sees 0 projects (no budgets leaked), 0 leads, 0 proposals
  select count(*) into v_count from public.projects;
  if v_count <> 0 then
    raise exception 'FAIL: Contractor A read projects table';
  end if;

  -- Contractor A can mark own punch item Fixed, CANNOT mark Verified
  update public.punch_items set status = 'Fixed' where id = v_punch_a;

  v_blocked := false;
  begin
    update public.punch_items set status = 'Verified' where id = v_punch_a;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: Contractor A was allowed to mark punch item Verified';
  end if;

  -- 2. TIMER & SQL LABOUR COST CALCULATION (2 hours @ 600/hr = 1200.00)
  insert into public.time_entries (task_id, project_id, user_id, started_at, stopped_at)
  values (
    v_task_a,
    v_project_id,
    v_contractor_a,
    timezone('utc', now()) - interval '2 hours',
    timezone('utc', now())
  )
  returning id, duration_seconds, labour_cost into v_entry_id, v_dur, v_cost;

  if v_dur <> 7200 or v_cost <> 1200.00 then
    raise exception 'FAIL: expected duration=7200 & cost=1200.00, got dur=%, cost=%', v_dur, v_cost;
  end if;

  raise notice 'ALL PHASE 4 CONTRACTOR RLS, PUNCH & LABOUR COST ASSERTIONS PASSED';
end;
$$;

rollback;
