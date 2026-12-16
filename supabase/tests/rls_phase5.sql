-- Phase 5 Transactional SQL RLS, Change Order, Budget vs Spent, GST & Partial Payment Verification Suite
-- Run with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase5.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_other_designer_id uuid := gen_random_uuid();
  v_procurement_id uuid := gen_random_uuid();
  v_contractor_id uuid := gen_random_uuid();
  v_client_intra uuid;
  v_client_inter uuid;
  v_project_id uuid;
  v_project_inter uuid;
  v_vendor_id uuid;
  v_task_id uuid;
  v_co_draft uuid;
  v_co_sent uuid;
  v_co_token text;
  v_inv_intra uuid;
  v_inv_inter uuid;
  v_inv_num_1 text;
  v_inv_num_2 text;
  v_pf record;
  v_inv record;
  v_count integer;
  v_blocked boolean;
begin
  -- Create isolated test users
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_owner_id, 'p5-owner@craftednotion.local', '{"full_name":"P5 Owner"}'::jsonb),
    (v_designer_id, 'p5-designer@craftednotion.local', '{"full_name":"P5 Designer"}'::jsonb),
    (v_other_designer_id, 'p5-other-des@craftednotion.local', '{"full_name":"P5 Other Designer"}'::jsonb),
    (v_procurement_id, 'p5-proc@craftednotion.local', '{"full_name":"P5 Procurement"}'::jsonb),
    (v_contractor_id, 'p5-cont@craftednotion.local', '{"full_name":"P5 Contractor"}'::jsonb);

  update public.profiles set role = 'owner', labour_rate_per_hour = 2000.00 where id = v_owner_id;
  update public.profiles set role = 'designer', labour_rate_per_hour = 1000.00 where id = v_designer_id;
  update public.profiles set role = 'designer', labour_rate_per_hour = 1000.00 where id = v_other_designer_id;
  update public.profiles set role = 'procurement', labour_rate_per_hour = 800.00 where id = v_procurement_id;
  update public.profiles set role = 'contractor', labour_rate_per_hour = 600.00 where id = v_contractor_id;

  -- Ensure settings exist with known GST split & Karnataka state
  insert into public.settings (singleton, company_name, state, tax_mode, tax_rates, invoice_prefix)
  values (true, 'Crafted Notion', 'Karnataka', 'gst_split', '{"flat_percent":18,"cgst_percent":9,"sgst_percent":9,"igst_percent":18}'::jsonb, 'CN')
  on conflict (singleton) do update
    set state = 'Karnataka',
        tax_mode = 'gst_split',
        tax_rates = '{"flat_percent":18,"cgst_percent":9,"sgst_percent":9,"igst_percent":18}'::jsonb,
        invoice_prefix = 'CN';

  -- Act as Designer
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);

  insert into public.clients (name, state) values ('P5 Client Bengaluru', 'Karnataka') returning id into v_client_intra;
  insert into public.clients (name, state) values ('P5 Client Mumbai', 'Maharashtra') returning id into v_client_inter;

  insert into public.projects (name, client_id, owner_id, size, budget)
  values ('P5 Villa', v_client_intra, v_designer_id, 'Medium', 100000.00)
  returning id into v_project_id;

  insert into public.projects (name, client_id, owner_id, size, budget)
  values ('P5 Mumbai Loft', v_client_inter, v_designer_id, 'Small', 50000.00)
  returning id into v_project_inter;

  -- Create Draft CO (+20,000) and Sent CO (+20,000)
  insert into public.change_orders (project_id, co_number, title, description, cost_impact, time_impact_days, status)
  values (v_project_id, '', 'Extra Wardrobe Loft', 'Add loft storage in master bedroom', 20000.00, 4, 'Draft')
  returning id into v_co_draft;

  insert into public.change_orders (project_id, co_number, title, description, cost_impact, time_impact_days, status)
  values (v_project_id, '', 'Italian Marble Island', 'Upgrade kitchen counter to Statuario', 20000.00, 7, 'Sent')
  returning id, secret_token into v_co_sent, v_co_token;

  -- Verify unapproved (Draft + Sent) COs do NOT increase budget_total (should stay 100,000)
  select * into v_pf from public.project_financials where project_id = v_project_id;
  if v_pf.budget_total <> 100000.00 or v_pf.approved_change_orders_total <> 0.00 then
    raise exception 'Expected unapproved COs not to change budget_total (got %)', v_pf.budget_total;
  end if;

  -- Verify Designer cannot manually mark Draft CO as Approved without signature link
  v_blocked := false;
  begin
    update public.change_orders set status = 'Approved' where id = v_co_draft;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'Designer was allowed to bypass client approval link on Change Order';
  end if;

  -- Approve Sent CO via service_role / approve_change_order RPC
  reset role;
  perform public.approve_change_order(v_co_token, 'Rohan Verma', 'approved', 'Proceed with Statuario', '127.0.0.1', 'SQLTest');

  -- Budget must now be 120,000.00
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);

  select * into v_pf from public.project_financials where project_id = v_project_id;
  if v_pf.budget_total <> 120000.00 or v_pf.approved_change_orders_total <> 20000.00 then
    raise exception 'Approved CO did not increase budget_total to 120000.00 (got %)', v_pf.budget_total;
  end if;

  -- Add logged labour (2 hours at Rs 1000/hr = 2000) as Designer
  insert into public.tasks (project_id, title, kind, assignee_profile_id, status)
  values (v_project_id, 'Site supervision', 'task', v_designer_id, 'Doing')
  returning id into v_task_id;

  insert into public.time_entries (task_id, project_id, user_id, started_at, stopped_at)
  values (v_task_id, v_project_id, v_designer_id, timezone('utc', now()) - interval '2 hours', timezone('utc', now()));

  -- Switch to Procurement to create 1 Paid PO (106,000) + 1 Unpaid PO (10,000)
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_procurement_id::text, 'role', 'authenticated')::text, true);

  insert into public.vendors (name) values ('P5 Stone Vendor') returning id into v_vendor_id;

  insert into public.purchase_orders (project_id, vendor_id, po_number, status, total_cost, payment_status, paid_at)
  values (v_project_id, v_vendor_id, 'PO-P5-PAID', 'Delivered', 106000.00, 'Paid', current_date);

  insert into public.purchase_orders (project_id, vendor_id, po_number, status, total_cost, payment_status)
  values (v_project_id, v_vendor_id, 'PO-P5-UNPAID', 'Confirmed', 10000.00, 'Unpaid');

  -- Procurement MUST see 0 rows in project_financials, change_orders, and invoices
  select count(*) into v_count from public.project_financials where project_id = v_project_id;
  if v_count <> 0 then
    raise exception 'Procurement must not read project_financials';
  end if;
  select count(*) into v_count from public.change_orders where project_id = v_project_id;
  if v_count <> 0 then
    raise exception 'Procurement must not read change_orders';
  end if;
  select count(*) into v_count from public.invoices where project_id = v_project_id;
  if v_count <> 0 then
    raise exception 'Procurement must not read invoices';
  end if;

  -- Unassigned Designer must also see 0 rows
  perform set_config('request.jwt.claims', json_build_object('sub', v_other_designer_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.project_financials where project_id = v_project_id;
  if v_count <> 0 then
    raise exception 'Unassigned designer must not read project_financials';
  end if;

  -- Contractor must see 0 rows
  perform set_config('request.jwt.claims', json_build_object('sub', v_contractor_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.invoices where project_id = v_project_id;
  if v_count <> 0 then
    raise exception 'Contractor must not read invoices';
  end if;

  -- Assigned Designer checks spent = 106,000 + 2,000 = 108,000 (90.00% of 120,000 -> over_90_percent = true)
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  select * into v_pf from public.project_financials where project_id = v_project_id;
  if v_pf.spent_total <> 108000.00 or v_pf.remaining_amount <> 12000.00 or not v_pf.over_90_percent then
    raise exception 'Expected spent=108000, remaining=12000, over_90=true (got spent=%, over90=%)', v_pf.spent_total, v_pf.over_90_percent;
  end if;

  -- Test Intra-state GST split (Karnataka -> Karnataka: 9% CGST + 9% SGST) & FY invoice numbering
  insert into public.invoices (project_id, status, due_date)
  values (v_project_id, 'Sent', current_date - 2)
  returning id, invoice_number into v_inv_intra, v_inv_num_1;

  insert into public.invoice_items (invoice_id, description, quantity, unit_price, taxable)
  values (v_inv_intra, 'Design Milestone 1', 1, 10000.00, true);

  select * into v_inv from public.invoices where id = v_inv_intra;
  if v_inv_num_1 not like 'CN-%-%-%' then
    raise exception 'Invoice number % did not follow FY format', v_inv_num_1;
  end if;
  if v_inv.cgst_amount <> 900.00 or v_inv.sgst_amount <> 900.00 or v_inv.igst_amount <> 0.00 or v_inv.total_amount <> 11800.00 then
    raise exception 'Intra-state GST split failed (cgst=%, sgst=%, igst=%, total=%)', v_inv.cgst_amount, v_inv.sgst_amount, v_inv.igst_amount, v_inv.total_amount;
  end if;

  -- Test Inter-state IGST (Karnataka studio -> Maharashtra client: 18% IGST)
  insert into public.invoices (project_id, status, due_date)
  values (v_project_inter, 'Sent', current_date + 7)
  returning id, invoice_number into v_inv_inter, v_inv_num_2;

  insert into public.invoice_items (invoice_id, description, quantity, unit_price, taxable)
  values (v_inv_inter, 'Design Fee Inter-state', 1, 10000.00, true);

  select * into v_inv from public.invoices where id = v_inv_inter;
  if v_inv.cgst_amount <> 0.00 or v_inv.sgst_amount <> 0.00 or v_inv.igst_amount <> 1800.00 or v_inv.total_amount <> 11800.00 then
    raise exception 'Inter-state IGST failed (cgst=%, sgst=%, igst=%, total=%)', v_inv.cgst_amount, v_inv.sgst_amount, v_inv.igst_amount, v_inv.total_amount;
  end if;

  -- Test mark_overdue_invoices transitions past-due Sent invoice to Overdue
  perform public.mark_overdue_invoices();
  select * into v_inv from public.invoices where id = v_inv_intra;
  if v_inv.status <> 'Overdue' then
    raise exception 'Expected past-due invoice to become Overdue (got %)', v_inv.status;
  end if;

  -- Test Partial Payment (5,000) -> status remains Overdue, balance_due = 6,800
  insert into public.payments (invoice_id, amount, method, reference)
  values (v_inv_intra, 5000.00, 'UPI', 'UPI-PART-1');

  select * into v_inv from public.invoices where id = v_inv_intra;
  if v_inv.paid_amount <> 5000.00 or v_inv.balance_due <> 6800.00 or v_inv.status <> 'Overdue' then
    raise exception 'Partial payment check failed (paid=%, bal=%, status=%)', v_inv.paid_amount, v_inv.balance_due, v_inv.status;
  end if;

  -- Test Remaining Payment (6,800) -> auto transitions status to Paid with balance_due = 0.00
  insert into public.payments (invoice_id, amount, method, reference)
  values (v_inv_intra, 6800.00, 'Bank transfer', 'NEFT-FINAL-2');

  select * into v_inv from public.invoices where id = v_inv_intra;
  if v_inv.paid_amount <> 11800.00 or v_inv.balance_due <> 0.00 or v_inv.status <> 'Paid' then
    raise exception 'Full payment auto-Paid check failed (paid=%, bal=%, status=%)', v_inv.paid_amount, v_inv.balance_due, v_inv.status;
  end if;

  raise notice 'ALL PHASE 5 CHANGE ORDER, BUDGET, GST & PARTIAL PAYMENT ASSERTIONS PASSED';
end $$;

rollback;
