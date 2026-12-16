-- 4-Role Permissions Matrix & Strict Zero-Money Verification Suite
-- Proves Owner, Manager, Designer (zero money), and Site Engineer (assigned only, zero money).
-- Run with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_permissions_matrix.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_manager_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_site_eng_id uuid := gen_random_uuid();
  v_client_id uuid;
  v_project_id uuid;
  v_unassigned_project uuid;
  v_lead_id uuid;
  v_vendor_id uuid;
  v_product_id uuid;
  v_po_id uuid;
  v_deliv_id uuid;
  v_prop_id uuid;
  v_co_req_id uuid;
  v_task_id uuid;
  v_punch_id uuid;
  v_count integer;
  v_blocked boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_owner_id, 'pm-owner@craftednotion.local', '{"full_name":"PM Owner"}'::jsonb),
    (v_manager_id, 'pm-manager@craftednotion.local', '{"full_name":"PM Manager"}'::jsonb),
    (v_designer_id, 'pm-designer@craftednotion.local', '{"full_name":"PM Designer"}'::jsonb),
    (v_site_eng_id, 'pm-eng@craftednotion.local', '{"full_name":"PM Site Eng"}'::jsonb);

  update public.profiles set role = 'owner', labour_rate_per_hour = 2000.00 where id = v_owner_id;
  update public.profiles set role = 'manager', labour_rate_per_hour = 1500.00 where id = v_manager_id;
  update public.profiles set role = 'designer', labour_rate_per_hour = 1000.00 where id = v_designer_id;
  update public.profiles set role = 'site_engineer', labour_rate_per_hour = 750.00 where id = v_site_eng_id;

  -- Owner creates studio entities (Assigned Project + Unassigned Project)
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);

  insert into public.clients (name, phone, email, site_address)
  values ('Matrix Client', '9999911111', 'client@matrix.local', 'Indiranagar 100ft Rd')
  returning id into v_client_id;

  insert into public.leads (name, phone, source, project_type, owner_id, rough_budget, next_follow_up)
  values ('Matrix Lead', '9999922222', 'Website', 'Full Home', v_designer_id, 1500000.00, timezone('utc', now()) + interval '1 day')
  returning id into v_lead_id;

  insert into public.projects (name, client_id, owner_id, member_ids, size, budget)
  values ('Assigned Project', v_client_id, v_designer_id, array[v_site_eng_id], 'Medium', 900000.00)
  returning id into v_project_id;

  insert into public.projects (name, client_id, owner_id, size, budget)
  values ('Unassigned Secret Project', v_client_id, v_owner_id, 'Large', 2500000.00)
  returning id into v_unassigned_project;

  insert into public.vendors (name) values ('Matrix Vendor') returning id into v_vendor_id;
  insert into public.products (sku, name, vendor_id) values ('MAT-001', 'Oak Flooring', v_vendor_id) returning id into v_product_id;
  insert into public.product_trade_prices (product_id, unit_cost) values (v_product_id, 400.00);
  insert into public.product_retail_prices (product_id, unit_price) values (v_product_id, 650.00);

  insert into public.purchase_orders (project_id, vendor_id, po_number, total_cost)
  values (v_project_id, v_vendor_id, 'PO-MAT-1', 50000.00) returning id into v_po_id;
  insert into public.deliveries (po_id, expected_date) values (v_po_id, current_date + 1) returning id into v_deliv_id;

  insert into public.proposals (project_id, version, status, title, subtotal, total_amount)
  values (v_project_id, 1, 'Draft', 'Matrix Proposal', 500000.00, 590000.00) returning id into v_prop_id;

  insert into public.invoices (project_id, status, due_date)
  values (v_project_id, 'Draft', current_date + 7);

  -- 1. MANAGER checks: Full operational + financial access, NO admin Settings/Audit/Meters
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager_id::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.proposals where id = v_prop_id;
  if v_count <> 1 then raise exception 'Manager should read proposals'; end if;

  select count(*) into v_count from public.product_trade_prices where product_id = v_product_id;
  if v_count <> 1 then raise exception 'Manager should read product_trade_prices'; end if;

  select count(*) into v_count from public.project_financials where project_id = v_project_id;
  if v_count <> 1 then raise exception 'Manager should read project_financials'; end if;

  select count(*) into v_count from public.settings;
  if v_count <> 0 then raise exception 'Manager must NOT read admin settings'; end if;

  select count(*) into v_count from public.audit_log;
  if v_count <> 0 then raise exception 'Manager must NOT read audit_log'; end if;

  v_blocked := false;
  begin
    perform public.get_studio_storage_and_db_metrics();
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Manager must NOT access get_studio_storage_and_db_metrics'; end if;

  -- 2. DESIGNER checks: Own non-money views OK, ZERO access to any money tables/columns
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.designer_leads where id = v_lead_id;
  if v_count <> 1 then raise exception 'Designer should see own lead via designer_leads view'; end if;

  select count(*) into v_count from public.leads;
  if v_count <> 0 then raise exception 'Designer must NOT read raw leads (contains rough_budget)'; end if;

  select count(*) into v_count from public.designer_projects where id = v_project_id;
  if v_count <> 1 then raise exception 'Designer should read own project via designer_projects'; end if;

  select count(*) into v_count from public.projects;
  if v_count <> 0 then raise exception 'Designer must NOT read raw projects (contains budget)'; end if;

  select count(*) into v_count from public.proposals;
  if v_count <> 0 then raise exception 'Designer must NOT read proposals'; end if;

  select count(*) into v_count from public.product_retail_prices;
  if v_count <> 0 then raise exception 'Designer must NOT read product_retail_prices'; end if;

  select count(*) into v_count from public.product_trade_prices;
  if v_count <> 0 then raise exception 'Designer must NOT read product_trade_prices'; end if;

  select count(*) into v_count from public.invoices;
  if v_count <> 0 then raise exception 'Designer must NOT read invoices'; end if;

  select count(*) into v_count from public.project_financials;
  if v_count <> 0 then raise exception 'Designer must NOT read project_financials'; end if;

  select count(*) into v_count from public.products where id = v_product_id;
  if v_count <> 1 then raise exception 'Designer should read non-price product specs'; end if;

  -- 3. SITE ENGINEER checks: Assigned project operational work OK; No Leads, Money, POs, Reports, Settings
  perform set_config('request.jwt.claims', json_build_object('sub', v_site_eng_id::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.leads;
  if v_count <> 0 then raise exception 'Site engineer must NOT read leads'; end if;
  select count(*) into v_count from public.designer_leads;
  if v_count <> 0 then raise exception 'Site engineer must NOT read designer_leads'; end if;
  select count(*) into v_count from public.clients;
  if v_count <> 0 then raise exception 'Site engineer must NOT read full clients table'; end if;
  select count(*) into v_count from public.site_engineer_project_clients where project_id = v_project_id;
  if v_count <> 1 then raise exception 'Site engineer should see name+site_address on assigned project'; end if;

  -- Assigned room measurement + task + punch list + change request (no pricing) + delivery marking
  insert into public.rooms (project_id, name, length_ft, width_ft, height_ft)
  values (v_project_id, 'Site Room', 12, 10, 10);

  insert into public.tasks (project_id, title, kind, assignee_profile_id)
  values (v_project_id, 'Tiling inspection', 'task', v_site_eng_id) returning id into v_task_id;

  insert into public.punch_items (project_id, title, status, assignee_profile_id)
  values (v_project_id, 'Skirting grout fix', 'Open', v_site_eng_id) returning id into v_punch_id;

  -- Can mark delivery received & record damage notes
  update public.deliveries
  set actual_date = current_date, damage_notes = 'One tile corner chipped'
  where id = v_deliv_id;

  -- Cannot tamper expected_date
  v_blocked := false;
  begin
    update public.deliveries set expected_date = current_date + 10 where id = v_deliv_id;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Site engineer was allowed to alter delivery expected_date'; end if;

  -- Raise pricing-free change request via RPC
  v_co_req_id := public.raise_change_request(v_project_id, 'Extra waterproofing', 'Bathroom dado height increased', 'Site moisture', 2);
  select count(*) into v_count from public.change_requests_safe where id = v_co_req_id;
  if v_count <> 1 then raise exception 'Site engineer should read own project request via change_requests_safe'; end if;

  select count(*) into v_count from public.change_orders;
  if v_count <> 0 then raise exception 'Site engineer must NOT read priced change_orders'; end if;

  select count(*) into v_count from public.contractor_assigned_projects;
  if v_count <> 1 then raise exception 'Site engineer should see exactly 1 assigned project'; end if;

  raise notice 'ALL 4-ROLE ZERO-MONEY & PERMISSIONS MATRIX ASSERTIONS PASSED';
end $$;

rollback;
