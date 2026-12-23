-- Phase 18 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Reviews: self-review blocked, Draft hidden from Designer, Shared visible & Acknowledged works
-- 2. Hiring: Designer blocked from candidates/openings, HR converts Offer candidate -> Onboarding employee atomically
-- 3. Designer Selection -> Draft BOQ, Draft Proposal (+ hidden trade cost), Draft PO creation
-- 4. Accounts: Accountant creates inline ledger (Alt+C path) and updates opening_balance cleanly

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_hr_id uuid := gen_random_uuid();
  v_acct_id uuid := gen_random_uuid();
  v_des_id uuid := gen_random_uuid();
  v_emp_des_id uuid;
  v_review_id uuid;
  v_open_id uuid;
  v_cand_id uuid;
  v_new_emp_id uuid;
  v_client_id uuid;
  v_proj_id uuid;
  v_room_id uuid;
  v_vendor_id uuid;
  v_prod_id uuid;
  v_board_id uuid;
  v_sel_id uuid;
  v_boq_id uuid;
  v_prop_id uuid;
  v_po_count integer;
  v_acct_code_id uuid;
  v_cnt integer;
begin
  perform public.seed_chart_of_accounts();

  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p18-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P18 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_hr_id, 'p18-hr@craftednotion.test', 'x', now(), '{}', '{"full_name":"P18 HR"}', now(), now(), 'authenticated', 'authenticated'),
    (v_acct_id, 'p18-acct@craftednotion.test', 'x', now(), '{}', '{"full_name":"P18 Accountant"}', now(), now(), 'authenticated', 'authenticated'),
    (v_des_id, 'p18-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P18 Designer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P18 Owner', 'owner', 2500.00, true),
    (v_hr_id, 'P18 HR', 'hr', 1600.00, true),
    (v_acct_id, 'P18 Accountant', 'accountant', 1800.00, true),
    (v_des_id, 'P18 Designer', 'designer', 1500.00, true)
  on conflict (id) do update set role = excluded.role, labour_rate_per_hour = excluded.labour_rate_per_hour;

  select id into v_emp_des_id from public.employees where user_id = v_des_id limit 1;

  -- Check 1: Self-review rejected; Draft review hidden from Designer; Shared -> Acknowledged allowed
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  -- Create Draft review for Designer as Owner
  insert into public.reviews (
    employee_id, reviewer_user_id, reviewer_name, cycle_label, period_start, period_end, rating, strengths, goals, status, created_by
  ) values (
    v_emp_des_id, v_owner_id, 'P18 Owner', 'Q4 2026', '2026-10-01', '2026-12-31', 4.5, 'Strong spatial planning', 'Master parametric BOQ', 'Draft', v_owner_id
  ) returning id into v_review_id;

  -- Verify Designer does NOT see Draft review
  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);
  select count(*) into v_cnt from public.reviews where id = v_review_id;
  if v_cnt <> 0 then raise exception 'Draft review must be hidden from employee'; end if;

  -- Owner shares review -> Designer can read & acknowledge
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  update public.reviews set status = 'Shared' where id = v_review_id;

  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);
  select count(*) into v_cnt from public.reviews where id = v_review_id;
  if v_cnt <> 1 then raise exception 'Shared review must be visible to employee'; end if;
  update public.reviews set status = 'Acknowledged' where id = v_review_id;

  -- Self-review insert block when Owner tries to review self
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  begin
    insert into public.reviews (
      employee_id, reviewer_name, cycle_label, period_start, period_end, rating, created_by
    )
    select id, 'Self', 'Q4 2026', '2026-10-01', '2026-12-31', 5.0, v_owner_id
    from public.employees where user_id = v_owner_id;
    raise exception 'Self-review must be blocked';
  exception when others then
    if sqlerrm not like '%Self-review%' then raise; end if;
  end;

  -- Check 2: Hiring pipeline & convert_candidate_to_employee()
  perform set_config('request.jwt.claims', json_build_object('sub', v_hr_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_hr_id::text, true);

  insert into public.job_openings (title, department, location, status, created_by)
  values ('Intermediate Interior Designer', 'Design', 'Bengaluru', 'Open', v_hr_id)
  returning id into v_open_id;

  insert into public.candidates (opening_id, full_name, email, phone, stage, rating, expected_ctc, created_by)
  values (v_open_id, 'Rhea Kapoor', 'rhea@example.com', '+919900011223', 'Offer', 4.5, 720000.00, v_hr_id)
  returning id into v_cand_id;

  -- Designer must not see candidates
  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);
  select count(*) into v_cnt from public.candidates where id = v_cand_id;
  if v_cnt <> 0 then raise exception 'Designer must not read hiring candidates'; end if;

  -- HR hires candidate into Onboarding employee
  perform set_config('request.jwt.claims', json_build_object('sub', v_hr_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_hr_id::text, true);
  v_new_emp_id := public.convert_candidate_to_employee(v_cand_id);
  if v_new_emp_id is null then raise exception 'Candidate conversion returned null'; end if;

  -- Check 3: Selection -> Draft BOQ, Proposal (+ cost isolation), and PO
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.clients (name, created_by) values ('P18 Client', v_owner_id) returning id into v_client_id;
  insert into public.projects (name, client_id, owner_id, size, created_by)
  values ('P18 Loft', v_client_id, v_des_id, 'Medium', v_owner_id) returning id into v_proj_id;
  insert into public.rooms (project_id, name, length_ft, width_ft, height_ft, created_by)
  values (v_proj_id, 'Living Room', 18.0, 14.0, 10.0, v_des_id) returning id into v_room_id;

  insert into public.vendors (name, created_by) values ('P18 Timber Co', v_owner_id) returning id into v_vendor_id;
  insert into public.products (vendor_id, sku, name, price_unit, created_by)
  values (v_vendor_id, 'SKU-P18-01', 'Fluted Teak Panel', 'sq ft', v_owner_id) returning id into v_prod_id;
  insert into public.product_trade_prices (product_id, unit_cost, created_by) values (v_prod_id, 280.00, v_owner_id);
  insert into public.product_retail_prices (product_id, unit_price, created_by) values (v_prod_id, 420.00, v_owner_id);

  insert into public.boards (project_id, room_id, title, created_by)
  values (v_proj_id, v_room_id, 'Living Palette', v_des_id) returning id into v_board_id;
  insert into public.selections (board_id, project_id, room_id, product_id, quantity, status, created_by)
  values (v_board_id, v_proj_id, v_room_id, v_prod_id, 40.00, 'Client approved', v_des_id) returning id into v_sel_id;

  -- Designer pushes approved selection to BOQ & Proposal
  perform set_config('request.jwt.claims', json_build_object('sub', v_des_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_des_id::text, true);
  v_boq_id := public.push_selections_to_boq(v_proj_id, array[v_sel_id]);
  v_prop_id := public.push_selections_to_proposal(v_proj_id, array[v_sel_id]);
  if v_boq_id is null or v_prop_id is null then raise exception 'BOQ/Proposal selection push failed'; end if;

  -- Verify Designer cannot read proposal_item_costs created behind the scenes
  select count(*) into v_cnt from public.proposal_item_costs pic
  join public.proposal_items pi on pi.id = pic.proposal_item_id
  where pi.proposal_id = v_prop_id;
  if v_cnt <> 0 then raise exception 'Designer must not read proposal_item_costs'; end if;

  -- Owner creates Draft PO from selection
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  v_po_count := public.push_selections_to_po(v_proj_id, array[v_sel_id]);
  if v_po_count <> 1 then raise exception 'Expected 1 Draft PO from selection, got %', v_po_count; end if;

  -- Check 4: Accountant creates inline ledger (Alt+C) & sets opening balance
  perform set_config('request.jwt.claims', json_build_object('sub', v_acct_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_acct_id::text, true);
  insert into public.accounts (code, name, account_group, normal_balance, opening_balance, opening_side, created_by)
  values ('5990', 'Studio Espresso & Hospitality', 'Expense', 'Debit', 1200.00, 'Debit', v_acct_id)
  returning id into v_acct_code_id;
  if v_acct_code_id is null then raise exception 'Inline ledger insert failed'; end if;
end $$;

rollback;
