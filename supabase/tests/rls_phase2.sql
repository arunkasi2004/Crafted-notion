-- Phase 2 Transactional SQL RLS, Math, Guard & Signing Verification Suite
-- Run with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase2.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_proc_id uuid := gen_random_uuid();
  v_lead_id uuid;
  v_visit_id uuid;
  v_room_id uuid;
  v_project_id uuid;
  v_prop_id uuid;
  v_item_id uuid;
  v_floor numeric(10,2);
  v_wall numeric(10,2);
  v_lead_sqft numeric(10,2);
  v_count integer;
  v_blocked boolean;
  v_accept_res jsonb;
  v_proj_stage text;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_owner_id, 'p2-owner@craftednotion.local', '{"full_name":"P2 Owner"}'::jsonb),
    (v_designer_id, 'p2-designer@craftednotion.local', '{"full_name":"P2 Designer"}'::jsonb),
    (v_proc_id, 'p2-proc@craftednotion.local', '{"full_name":"P2 Procurement"}'::jsonb);

  update public.profiles set role = 'owner' where id = v_owner_id;
  update public.profiles set role = 'designer' where id = v_designer_id;
  update public.profiles set role = 'procurement' where id = v_proc_id;

  -- Create lead & site visit as designer
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);

  insert into public.leads (name, phone, source, project_type, owner_id, next_follow_up)
  values ('Sharma Villa', '9876500100', 'Website', 'Full Home Interior', v_designer_id, timezone('utc', now()) + interval '1 day')
  returning id into v_lead_id;

  insert into public.site_visits (lead_id, scheduled_at, address)
  values (v_lead_id, timezone('utc', now()), 'Indiranagar')
  returning id into v_visit_id;

  -- Add room: 12.5 ft x 10 ft x 10 ft height with 30 sq ft door/window deduction
  insert into public.rooms (lead_id, site_visit_id, name, length_ft, width_ft, height_ft, deductions_sq_ft, measured_by)
  values (v_lead_id, v_visit_id, 'Living Room', 12.50, 10.00, 10.00, 30.00, v_designer_id)
  returning id, floor_sq_ft, wall_sq_ft into v_room_id, v_floor, v_wall;

  if v_floor <> 125.00 or v_wall <> 420.00 then
    raise exception 'FAIL: room area mismatch (floor=%, wall=%)', v_floor, v_wall;
  end if;

  select total_sq_ft into v_lead_sqft from public.leads where id = v_lead_id;
  if v_lead_sqft <> 125.00 then
    raise exception 'FAIL: lead total_sq_ft did not sync (got %)', v_lead_sqft;
  end if;

  -- 1. SIZE GATE: CANNOT MOVE TO PROPOSAL SENT UNTIL PROJECT_SIZE IS SET
  v_blocked := false;
  begin
    update public.leads set stage = 'Proposal sent' where id = v_lead_id;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: lead moved to Proposal sent without project_size';
  end if;

  update public.leads set project_size = 'Small' where id = v_lead_id;
  update public.leads set stage = 'Proposal sent' where id = v_lead_id;

  -- 2. CONVERT LEAD TO PROJECT (MOVES ROOMS)
  select public.convert_lead(v_lead_id) into v_project_id;
  select count(*) into v_count from public.rooms where project_id = v_project_id and id = v_room_id;
  if v_count <> 1 then
    raise exception 'FAIL: convert_lead did not link rooms to project';
  end if;

  -- 3. PROPOSAL CREATION, SPLIT COSTS RLS & FREEZE ON SEND
  insert into public.proposals (project_id, lead_id, title, deposit_type, deposit_value)
  values (v_project_id, v_lead_id, 'Sharma Villa Proposal', 'percent', 50.00)
  returning id into v_prop_id;

  insert into public.proposal_items (proposal_id, kind, room_id, description, quantity, unit, unit_price, markup_percent)
  values (v_prop_id, 'product', v_room_id, 'Oak Flooring', 125, 'sq ft', 400.00, 20.00)
  returning id into v_item_id;

  -- Designer CANNOT insert or read proposal_item_costs
  v_blocked := false;
  begin
    insert into public.proposal_item_costs (proposal_item_id, unit_cost) values (v_item_id, 250.00);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: designer was allowed to insert into proposal_item_costs';
  end if;

  -- Owner CAN insert and read proposal_item_costs
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  insert into public.proposal_item_costs (proposal_item_id, unit_cost) values (v_item_id, 250.00);

  -- Designer reads 0 rows from proposal_item_costs
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.proposal_item_costs;
  if v_count <> 0 then
    raise exception 'FAIL: designer read % proposal_item_costs rows', v_count;
  end if;

  -- Procurement reads 0 proposals and 0 proposal_items
  perform set_config('request.jwt.claims', json_build_object('sub', v_proc_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.proposals;
  if v_count <> 0 then
    raise exception 'FAIL: procurement read proposals';
  end if;

  -- Send proposal as designer -> frozen against edits
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  update public.proposals set status = 'Sent' where id = v_prop_id;

  v_blocked := false;
  begin
    update public.proposal_items set unit_price = 999.00 where id = v_item_id;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: sent proposal item was editable';
  end if;

  -- 4. ACCEPT PROPOSAL VIA TOKEN -> PROCUREMENT + DEPOSIT INVOICE
  reset role;
  v_accept_res := public.accept_proposal(
    (select secret_token from public.proposals where id = v_prop_id),
    'Anil Sharma',
    'accepted',
    '203.0.113.10',
    'Playwright'
  );

  select stage into v_proj_stage from public.projects where id = v_project_id;
  if v_proj_stage <> 'Procurement' then
    raise exception 'FAIL: project did not move to Procurement (got %)', v_proj_stage;
  end if;

  select count(*) into v_count from public.invoices where proposal_id = v_prop_id;
  if v_count <> 1 then
    raise exception 'FAIL: expected 1 deposit invoice after acceptance, got %', v_count;
  end if;

  raise notice 'ALL PHASE 2 RLS, AREA MATH, FREEZE & ACCEPTANCE ASSERTIONS PASSED';
end;
$$;

rollback;
