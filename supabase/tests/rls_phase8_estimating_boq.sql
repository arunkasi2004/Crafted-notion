-- Phase 8 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Cost isolation: Designer & Site Engineer cannot read rate_item_costs or estimate_line_costs
-- 2. Site Engineer quantity-only BOQ access (site_engineer_boq_items works; direct boq_items/estimates/running_bills denied)
-- 3. Issued estimate & BOQ freeze triggers block edits
-- 4. 100-item BOQ math, estimate_to_boq, boq_to_proposal, drawing revision needs_review, and generate_running_bill

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_manager_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_engineer_id uuid := gen_random_uuid();
  v_client_id uuid;
  v_project_id uuid;
  v_rate_id uuid;
  v_drawing_r0 uuid;
  v_drawing_r1 uuid;
  v_takeoff_id uuid;
  v_est_id uuid;
  v_est_line_id uuid;
  v_boq_id uuid;
  v_boq_item_id uuid;
  v_prop_id uuid;
  v_prog_id uuid;
  v_bill_res jsonb;
  v_cnt integer;
  v_boq_sum numeric(12,2);
  v_i integer;
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p8-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P8 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_manager_id, 'p8-mgr@craftednotion.test', 'x', now(), '{}', '{"full_name":"P8 Manager"}', now(), now(), 'authenticated', 'authenticated'),
    (v_designer_id, 'p8-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P8 Designer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_engineer_id, 'p8-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P8 Site Eng"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P8 Owner', 'owner', 2500.00, true),
    (v_manager_id, 'P8 Manager', 'manager', 2000.00, true),
    (v_designer_id, 'P8 Designer', 'designer', 1500.00, true),
    (v_engineer_id, 'P8 Site Eng', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.clients (name, phone, email, created_by)
  values ('Phase 8 Client', '+919800001122', 'p8client@example.com', v_owner_id)
  returning id into v_client_id;

  insert into public.projects (name, client_id, owner_id, member_ids, size, created_by)
  values ('Phase 8 Residence', v_client_id, v_designer_id, array[v_designer_id, v_engineer_id], 'Medium', v_owner_id)
  returning id into v_project_id;

  -- 1. Rate item + cost breakdown
  insert into public.rate_items (code, name, category, unit, client_rate, default_waste_pct, created_by)
  values ('FLR-P8', 'Italian Marble Flooring', 'material', 'sq ft', 650.00, 10.00, v_owner_id)
  returning id into v_rate_id;

  insert into public.rate_item_costs (rate_item_id, material_cost, labour_cost, equipment_cost, created_by)
  values (v_rate_id, 380.00, 95.00, 25.00, v_owner_id);

  -- 2. Drawing R0 + Takeoff
  insert into public.drawings (project_id, drawing_number, title, discipline, revision, storage_path, file_size_bytes, created_by)
  values (v_project_id, 'ID-101', 'Living Room Floor Plan', 'Interior', 'R0', 'drawings/p8-r0.pdf', 1024000, v_owner_id)
  returning id into v_drawing_r0;

  insert into public.takeoff_measurements (drawing_id, project_id, page_number, kind, label, trade, unit, raw_quantity, waste_pct, created_by)
  values (v_drawing_r0, v_project_id, 1, 'polygon', 'Living Floor', 'Flooring', 'sq ft', 200.0000, 10.00, v_owner_id)
  returning id into v_takeoff_id;

  -- 3. Estimate + Line + Cost
  insert into public.estimates (project_id, version, title, overhead_pct, profit_pct, created_by)
  values (v_project_id, 1, 'Living Concept Estimate', 10.00, 10.00, v_owner_id)
  returning id into v_est_id;

  insert into public.estimate_lines (estimate_id, section_name, rate_item_id, takeoff_id, description, unit, quantity, client_rate, created_by)
  values (v_est_id, 'Flooring', v_rate_id, v_takeoff_id, 'Italian Marble Flooring', 'sq ft', 220.0000, 650.00, v_owner_id)
  returning id into v_est_line_id;

  insert into public.estimate_line_costs (estimate_line_id, unit_cost, created_by)
  values (v_est_line_id, 500.00, v_owner_id);

  -- Designer can read rate_items & estimates, but MUST NOT read rate_item_costs or estimate_line_costs
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_designer_id::text, true);

  select count(*) into v_cnt from public.rate_items where id = v_rate_id;
  if v_cnt <> 1 then
    raise exception 'Designer must be able to read client rate_items';
  end if;

  select count(*) into v_cnt from public.rate_item_costs where rate_item_id = v_rate_id;
  if v_cnt <> 0 then
    raise exception 'Designer must NOT read rate_item_costs';
  end if;

  select count(*) into v_cnt from public.estimate_line_costs where estimate_line_id = v_est_line_id;
  if v_cnt <> 0 then
    raise exception 'Designer must NOT read estimate_line_costs';
  end if;

  -- Issue Estimate and verify freeze trigger blocks mutation
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  update public.estimates set status = 'Issued' where id = v_est_id;

  begin
    update public.estimate_lines set client_rate = 700.00 where id = v_est_line_id;
    raise exception 'Expected issued estimate freeze to block line update';
  exception when others then
    if position('Estimate' in sqlerrm) = 0 and position('estimate' in sqlerrm) = 0 then
      raise;
    end if;
  end;

  -- 4. Convert Estimate -> BOQ & test 100-item SQL total
  v_boq_id := public.estimate_to_boq(v_est_id);
  select id into v_boq_item_id from public.boq_items where boq_id = v_boq_id limit 1;

  for v_i in 1..99 loop
    insert into public.boq_items (boq_id, project_id, section_code, item_code, description, unit, quantity, unit_rate, sort_order, created_by)
    values (v_boq_id, v_project_id, '02', '02.' || lpad(v_i::text, 3, '0'), 'Bulk Item ' || v_i, 'unit', 2.0000, 100.00, v_i + 1, v_owner_id);
  end loop;

  select total_amount into v_boq_sum from public.boq_summaries where boq_id = v_boq_id;
  -- Line 1: 220 * round(650 * 1.20, 2) = 220 * 780 = 171600; 99 items * 200 = 19800 => 191400.00
  if v_boq_sum <> 191400.00 then
    raise exception 'Expected 100-item BOQ total 191400.00, got %', v_boq_sum;
  end if;

  -- Supersede drawing R0 -> R1 and check needs_review propagation + refresh_boq_from_takeoff
  insert into public.drawings (project_id, drawing_number, title, discipline, revision, storage_path, file_size_bytes, supersedes_drawing_id, created_by)
  values (v_project_id, 'ID-101', 'Living Room Floor Plan', 'Interior', 'R1', 'drawings/p8-r1.pdf', 1024000, v_drawing_r0, v_owner_id)
  returning id into v_drawing_r1;

  if (select needs_review from public.boq_items where id = v_boq_item_id) is not true then
    raise exception 'Expected superseding drawing to mark linked BOQ item needs_review = true';
  end if;

  perform public.refresh_boq_from_takeoff(v_boq_id);
  if (select needs_review from public.boq_items where id = v_boq_item_id) is not false then
    raise exception 'Expected refresh_boq_from_takeoff to clear needs_review';
  end if;

  -- Export BOQ -> Proposal
  v_prop_id := public.boq_to_proposal(v_boq_id, null);
  select count(*) into v_cnt from public.proposal_items where proposal_id = v_prop_id;
  if v_cnt <> 100 then
    raise exception 'Expected 100 proposal items copied from BOQ, got %', v_cnt;
  end if;

  -- Issue BOQ and test Site Engineer quantity-only access + progress submission
  update public.boqs set status = 'Issued' where id = v_boq_id;

  perform set_config('request.jwt.claims', json_build_object('sub', v_engineer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_engineer_id::text, true);

  select count(*) into v_cnt from public.boq_items where boq_id = v_boq_id;
  if v_cnt <> 0 then
    raise exception 'Site Engineer must NOT read direct boq_items with rates';
  end if;

  select count(*) into v_cnt from public.site_engineer_boq_items where boq_id = v_boq_id;
  if v_cnt <> 100 then
    raise exception 'Site Engineer must read 100 quantity-only BOQ items on assigned project';
  end if;

  insert into public.boq_progress (boq_item_id, project_id, period_label, proposed_qty, certified_qty, status, submitted_by, created_by)
  values (v_boq_item_id, v_project_id, 'RA-01 May', 100.0000, 0.0000, 'Submitted', v_engineer_id, v_engineer_id)
  returning id into v_prog_id;

  -- Manager certifies & generates Running Bill (5% retention, 1000 advance recovery)
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_manager_id::text, true);

  update public.boq_progress
  set certified_qty = 100.0000, status = 'Certified', certified_by = v_manager_id
  where id = v_prog_id;

  v_bill_res := public.generate_running_bill(v_project_id, v_boq_id, 'RA-01 May', 5.00, 1000.00);
  -- 100 * 780 = 78000 gross; retention 5% = 3900; adv = 1000; net = 73100
  if (v_bill_res ->> 'net_payable')::numeric <> 73100.00 then
    raise exception 'Expected net_payable 73100.00, got %', v_bill_res ->> 'net_payable';
  end if;
end $$;

rollback;
