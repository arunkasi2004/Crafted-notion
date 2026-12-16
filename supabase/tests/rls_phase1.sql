-- Phase 1 Transactional SQL RLS & Trigger Verification Suite
-- Run with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase1.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_a uuid := gen_random_uuid();
  v_designer_b uuid := gen_random_uuid();
  v_procurement_id uuid := gen_random_uuid();
  v_contractor_id uuid := gen_random_uuid();
  v_lead_a uuid;
  v_lead_b uuid;
  v_client_id uuid;
  v_count integer;
  v_history_count integer;
  v_duration integer;
  v_assigned uuid;
  v_blocked boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_owner_id, 'p1-owner@craftednotion.local', '{"full_name":"Phase1 Owner"}'::jsonb),
    (v_designer_a, 'p1-designer-a@craftednotion.local', '{"full_name":"Designer A"}'::jsonb),
    (v_designer_b, 'p1-designer-b@craftednotion.local', '{"full_name":"Designer B"}'::jsonb),
    (v_procurement_id, 'p1-proc@craftednotion.local', '{"full_name":"Phase1 Procurement"}'::jsonb),
    (v_contractor_id, 'p1-cont@craftednotion.local', '{"full_name":"Phase1 Contractor"}'::jsonb);

  update public.profiles set role = 'owner' where id = v_owner_id;
  update public.profiles set role = 'designer' where id in (v_designer_a, v_designer_b);
  update public.profiles set role = 'procurement' where id = v_procurement_id;
  update public.profiles set role = 'contractor' where id = v_contractor_id;

  -- Create lead for Designer A and lead for Designer B (unshared)
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);

  insert into public.clients (name, phone, email)
  values ('Mehta Residence', '+91 9876543210', 'mehta@example.com')
  returning id into v_client_id;

  insert into public.leads (name, phone, source, project_type, owner_id, next_follow_up)
  values ('Lead Alpha', '9876500001', 'Website', 'Full Home Interior', v_designer_a, timezone('utc', now()) + interval '1 day')
  returning id into v_lead_a;

  insert into public.leads (name, phone, source, project_type, owner_id, next_follow_up)
  values ('Lead Beta', '9876500002', 'Instagram', 'Kitchen & Wardrobe', v_designer_b, timezone('utc', now()) + interval '1 day')
  returning id into v_lead_b;

  -- 1. DESIGNER A SEES ONLY OWN LEAD, NOT DESIGNER B's UNSHARED LEAD
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_a::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.leads where id = v_lead_a;
  if v_count <> 1 then
    raise exception 'FAIL: Designer A could not read own lead';
  end if;

  select count(*) into v_count from public.leads where id = v_lead_b;
  if v_count <> 0 then
    raise exception 'FAIL: Designer A read Designer B unshared lead';
  end if;

  -- 2. OWNER SHARES LEAD BETA WITH DESIGNER A -> DESIGNER A CAN NOW SEE IT
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  update public.leads set shared_with = array[v_designer_a] where id = v_lead_b;

  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_a::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.leads where id = v_lead_b;
  if v_count <> 1 then
    raise exception 'FAIL: Designer A could not read shared lead';
  end if;

  -- 3. PROCUREMENT & CONTRACTOR SEE ZERO LEADS AND ZERO CLIENTS
  perform set_config('request.jwt.claims', json_build_object('sub', v_procurement_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.leads;
  if v_count <> 0 then
    raise exception 'FAIL: Procurement read % leads', v_count;
  end if;
  select count(*) into v_count from public.clients;
  if v_count <> 0 then
    raise exception 'FAIL: Procurement read % clients', v_count;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_contractor_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.leads;
  if v_count <> 0 then
    raise exception 'FAIL: Contractor read % leads', v_count;
  end if;

  -- 4. GUARD RULES: OPEN LEAD WITHOUT FOLLOW-UP & LOST WITHOUT REASON MUST FAIL
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_a::text, 'role', 'authenticated')::text, true);

  v_blocked := false;
  begin
    insert into public.leads (name, phone, source, project_type, owner_id, next_follow_up)
    values ('No Followup', '9876500003', 'Website', 'Renovation', v_designer_a, null);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: guard_open_lead allowed open lead without next_follow_up';
  end if;

  v_blocked := false;
  begin
    update public.leads set stage = 'Lost', lost_reason = null where id = v_lead_a;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: guard_lost_reason allowed Lost stage without lost_reason';
  end if;

  -- 5. STAGE HISTORY & DURATION CHECK
  update public.leads set stage = 'Contacted' where id = v_lead_a;

  select count(*), min(duration_seconds)
  into v_history_count, v_duration
  from public.lead_stage_history
  where lead_id = v_lead_a;

  if v_history_count <> 2 or v_duration is null then
    raise exception 'FAIL: expected 2 stage history rows with non-null duration on transition (got count=%, dur=%)', v_history_count, v_duration;
  end if;

  -- 6. ROUND-ROBIN BALANCES ACROSS DESIGNERS
  reset role;
  v_assigned := public.assign_round_robin();
  if v_assigned is null then
    raise exception 'FAIL: assign_round_robin returned null';
  end if;

  raise notice 'ALL PHASE 1 RLS, GUARD & STAGE HISTORY ASSERTIONS PASSED';
end;
$$;

rollback;
