-- Phase 6 Transactional SQL Verification Suite (Reports Views, Meters RPC, Notification Prefs)
-- Run with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase6.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_a uuid := gen_random_uuid();
  v_designer_b uuid := gen_random_uuid();
  v_procurement_id uuid := gen_random_uuid();
  v_lead_a uuid;
  v_lead_b uuid;
  v_metrics jsonb;
  v_count integer;
  v_blocked boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_owner_id, 'p6-owner@craftednotion.local', '{"full_name":"P6 Owner"}'::jsonb),
    (v_designer_a, 'p6-desa@craftednotion.local', '{"full_name":"P6 Designer A"}'::jsonb),
    (v_designer_b, 'p6-desb@craftednotion.local', '{"full_name":"P6 Designer B"}'::jsonb),
    (v_procurement_id, 'p6-proc@craftednotion.local', '{"full_name":"P6 Procurement"}'::jsonb);

  update public.profiles set role = 'owner' where id = v_owner_id;
  update public.profiles set role = 'designer' where id = v_designer_a;
  update public.profiles set role = 'designer' where id = v_designer_b;
  update public.profiles set role = 'procurement' where id = v_procurement_id;

  -- Owner creates two leads assigned to Designer A and Designer B
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);

  insert into public.leads (name, phone, source, project_type, stage, owner_id, next_follow_up, rough_budget)
  values ('Lead Alpha', '9999900001', 'Website', 'Full Home', 'New enquiry', v_designer_a, timezone('utc', now()) + interval '1 day', 800000.00)
  returning id into v_lead_a;

  insert into public.leads (name, phone, source, project_type, stage, owner_id, next_follow_up, rough_budget)
  values ('Lead Beta', '9999900002', 'Instagram', 'Kitchen', 'New enquiry', v_designer_b, timezone('utc', now()) + interval '1 day', 300000.00)
  returning id into v_lead_b;

  update public.leads set stage = 'Contacted' where id = v_lead_a;

  -- Owner reads both leads in lead_response_times and get_studio_storage_and_db_metrics() succeeds
  select count(*) into v_count from public.lead_response_times where lead_id in (v_lead_a, v_lead_b);
  if v_count <> 2 then
    raise exception 'Owner should read both test leads in lead_response_times (got %)', v_count;
  end if;

  v_metrics := public.get_studio_storage_and_db_metrics();
  if (v_metrics ->> 'db_limit_bytes')::bigint <> 524288000 or (v_metrics ->> 'storage_limit_bytes')::bigint <> 1073741824 then
    raise exception 'Unexpected limit bytes in studio metrics: %', v_metrics;
  end if;

  -- Designer A only sees Lead Alpha in lead_response_times, and cannot call get_studio_storage_and_db_metrics()
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_a::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.lead_response_times where lead_id in (v_lead_a, v_lead_b);
  if v_count <> 1 then
    raise exception 'Designer A should only see their own lead in lead_response_times (got %)', v_count;
  end if;

  v_blocked := false;
  begin
    v_metrics := public.get_studio_storage_and_db_metrics();
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'Non-owner Designer was allowed to read get_studio_storage_and_db_metrics()';
  end if;

  -- Designer A sets email preference off for follow_up_due
  insert into public.notification_prefs (user_id, event_type, in_app, email, created_by)
  values (v_designer_a, 'follow_up_due', true, false, v_designer_a);

  if public.is_notification_enabled(v_designer_a, 'follow_up_due', 'email') then
    raise exception 'Expected email preference false for Designer A follow_up_due';
  end if;
  if not public.is_notification_enabled(v_designer_a, 'follow_up_due', 'in_app') then
    raise exception 'Expected in_app preference true for Designer A follow_up_due';
  end if;

  -- Procurement sees 0 rows in pipeline_by_stage
  perform set_config('request.jwt.claims', json_build_object('sub', v_procurement_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.pipeline_by_stage;
  if v_count <> 0 then
    raise exception 'Procurement should see 0 rows in pipeline_by_stage';
  end if;

  raise notice 'ALL PHASE 6 REPORTS, METERS & NOTIFICATION PREF ASSERTIONS PASSED';
end $$;

rollback;
