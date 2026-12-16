-- Phase 3 Transactional SQL RLS & Material Estimator Verification Suite
-- Run with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase3.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_proc_id uuid := gen_random_uuid();
  v_vendor_id uuid;
  v_product_id uuid;
  v_client_id uuid;
  v_project_id uuid;
  v_room_id uuid;
  v_board_id uuid;
  v_sel_id uuid;
  v_po_id uuid;
  v_count integer;
  v_est jsonb;
  v_blocked boolean;
  v_rounds integer;
  v_sel_status text;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_owner_id, 'p3-owner@craftednotion.local', '{"full_name":"P3 Owner"}'::jsonb),
    (v_designer_id, 'p3-designer@craftednotion.local', '{"full_name":"P3 Designer"}'::jsonb),
    (v_proc_id, 'p3-proc@craftednotion.local', '{"full_name":"P3 Procurement"}'::jsonb);

  update public.profiles set role = 'owner' where id = v_owner_id;
  update public.profiles set role = 'designer' where id = v_designer_id;
  update public.profiles set role = 'procurement' where id = v_proc_id;

  -- Setup vendor, product, trade price (as owner) and retail price
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);

  insert into public.vendors (name) values ('Phase 3 Timber Co') returning id into v_vendor_id;
  insert into public.products (vendor_id, sku, name, price_unit, coverage_per_unit, waste_percent)
  values (v_vendor_id, 'P3-OAK-101', 'White Oak Plank', 'box', 20.00, 10.00)
  returning id into v_product_id;

  insert into public.product_trade_prices (product_id, unit_cost) values (v_product_id, 1800.00);
  insert into public.product_retail_prices (product_id, unit_price) values (v_product_id, 2600.00);

  insert into public.clients (name) values ('P3 Client') returning id into v_client_id;
  insert into public.projects (name, client_id, owner_id, size)
  values ('P3 Residence', v_client_id, v_designer_id, 'Medium')
  returning id into v_project_id;

  -- Room: 15 ft x 10 ft = 150 sq ft; with 10% waste = 165 sq ft / 20 = 8.25 -> ceil = 9 boxes
  insert into public.rooms (project_id, name, length_ft, width_ft, height_ft)
  values (v_project_id, 'Dining Room', 15.00, 10.00, 10.00)
  returning id into v_room_id;

  -- 1. DESIGNER CANNOT READ OR WRITE product_trade_prices OR po_lines
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.product_trade_prices where product_id = v_product_id;
  if v_count <> 0 then
    raise exception 'FAIL: Designer read % trade price rows', v_count;
  end if;

  select count(*) into v_count from public.current_product_trade_prices where product_id = v_product_id;
  if v_count <> 0 then
    raise exception 'FAIL: Designer read current_product_trade_prices';
  end if;

  v_blocked := false;
  begin
    insert into public.product_trade_prices (product_id, unit_cost) values (v_product_id, 100.00);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: Designer was allowed to insert into product_trade_prices';
  end if;

  -- Designer CAN read retail prices and run estimate_material (gets retail, NOT trade)
  select count(*) into v_count from public.product_retail_prices where product_id = v_product_id;
  if v_count <> 1 then
    raise exception 'FAIL: Designer could not read retail price';
  end if;

  v_est := public.estimate_material(v_room_id, v_product_id, 'floor', null);
  if (v_est ->> 'units_needed')::integer <> 9 then
    raise exception 'FAIL: expected 9 boxes, got %', v_est ->> 'units_needed';
  end if;
  if v_est ->> 'trade_unit_cost' is not null or v_est ->> 'markup_percent' is not null then
    raise exception 'FAIL: estimate_material leaked trade cost or markup to Designer';
  end if;
  if (v_est ->> 'retail_total')::numeric <> 23400.00 then
    raise exception 'FAIL: expected retail_total 23400.00, got %', v_est ->> 'retail_total';
  end if;

  -- 2. PROCUREMENT CANNOT READ OR WRITE product_retail_prices; CAN READ trade_prices & estimate trade
  perform set_config('request.jwt.claims', json_build_object('sub', v_proc_id::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.product_retail_prices where product_id = v_product_id;
  if v_count <> 0 then
    raise exception 'FAIL: Procurement read % retail price rows', v_count;
  end if;

  select count(*) into v_count from public.current_product_retail_prices where product_id = v_product_id;
  if v_count <> 0 then
    raise exception 'FAIL: Procurement read current_product_retail_prices';
  end if;

  v_blocked := false;
  begin
    insert into public.product_retail_prices (product_id, unit_price) values (v_product_id, 500.00);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: Procurement was allowed to insert into product_retail_prices';
  end if;

  v_est := public.estimate_material(v_room_id, v_product_id, 'floor', null);
  if v_est ->> 'retail_unit_price' is not null then
    raise exception 'FAIL: estimate_material leaked retail price to Procurement';
  end if;
  if (v_est ->> 'trade_total')::numeric <> 16200.00 then
    raise exception 'FAIL: expected trade_total 16200.00, got %', v_est ->> 'trade_total';
  end if;

  -- Procurement creates PO; Designer sees summary without cost
  insert into public.purchase_orders (project_id, vendor_id, po_number, status, expected_delivery_date)
  values (v_project_id, v_vendor_id, 'PO-TEST-999', 'Sent', current_date + 1)
  returning id into v_po_id;

  insert into public.po_lines (po_id, product_id, room_id, description, quantity, unit, unit_cost)
  values (v_po_id, v_product_id, v_room_id, 'White Oak Plank', 9, 'box', 1800.00);

  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.po_lines where po_id = v_po_id;
  if v_count <> 0 then
    raise exception 'FAIL: Designer read po_lines';
  end if;
  select count(*) into v_count from public.project_order_summaries where id = v_po_id;
  if v_count <> 1 then
    raise exception 'FAIL: Designer could not read project_order_summaries';
  end if;

  -- 3. MOOD BOARD & CLIENT APPROVAL ROUNDS
  insert into public.boards (project_id, room_id, title)
  values (v_project_id, v_room_id, 'Dining Mood Board')
  returning id into v_board_id;

  insert into public.selections (board_id, project_id, room_id, product_id, quantity)
  values (v_board_id, v_project_id, v_room_id, v_product_id, 9)
  returning id into v_sel_id;

  reset role;
  perform public.approve_board(
    (select secret_token from public.boards where id = v_board_id),
    'P3 Client',
    'changes_requested',
    'Prefer slightly lighter finish',
    '203.0.113.20',
    'Playwright'
  );

  select change_rounds, status into v_rounds, v_sel_status from public.selections where id = v_sel_id;
  if v_rounds <> 1 or v_sel_status <> 'Proposed' then
    raise exception 'FAIL: expected change_rounds=1 and status=Proposed, got rounds=%, status=%', v_rounds, v_sel_status;
  end if;

  perform public.approve_board(
    (select secret_token from public.boards where id = v_board_id),
    'P3 Client',
    'accepted',
    'Approved',
    '203.0.113.20',
    'Playwright'
  );

  select status into v_sel_status from public.selections where id = v_sel_id;
  if v_sel_status <> 'Client approved' then
    raise exception 'FAIL: expected Client approved, got %', v_sel_status;
  end if;

  raise notice 'ALL PHASE 3 SPLIT-PRICE RLS, ESTIMATE_MATERIAL & BOARD APPROVAL ASSERTIONS PASSED';
end;
$$;

rollback;
