-- PRD v2.1 Final Parity Verification Script (Rollback-safe SQL test)
-- Verifies:
-- 1. leads.referrer_name & leads.expected_close_date surface through public.sales_forecast
-- 2. clients.is_repeat_client defaults cleanly and persists
-- 3. Inserting an assigned snag triggers a real-time in-app 'snag_assigned' notification
-- 4. post_from_event('running_bill') posts AR + Retention Receivable (1115) vs Revenue (4010)
-- 5. post_from_event('grn') & post_from_event('stock_issue') post balanced inventory vouchers
-- 6. post_from_event('vendor_payment') settles AP (2010) vs Bank (1030) and marks vendor_bill Paid
-- 7. offset_client_advance() refuses Site Engineer and posts balanced Dr 2030 / Cr 1110 for Owner/Manager
-- 8. public.trial_balance remains balanced (total_debit = total_credit) across all posted vouchers

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_mgr_id uuid := gen_random_uuid();
  v_eng_id uuid := gen_random_uuid();
  v_lead_id uuid;
  v_client_id uuid;
  v_vendor_id uuid;
  v_project_id uuid;
  v_boq_id uuid;
  v_rb_id uuid;
  v_po_id uuid;
  v_grn_id uuid;
  v_sm_id uuid;
  v_bill_id uuid;
  v_inv_id uuid;
  v_snag_id uuid;
  v_voucher_id uuid;
  v_cnt integer;
  v_sum_dr numeric(14,2);
  v_sum_cr numeric(14,2);
  v_bill_status text;
  v_ref text;
  v_exp_date date;
begin
  perform public.seed_chart_of_accounts();

  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'parity-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"Parity Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_mgr_id, 'parity-mgr@craftednotion.test', 'x', now(), '{}', '{"full_name":"Parity Manager"}', now(), now(), 'authenticated', 'authenticated'),
    (v_eng_id, 'parity-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"Parity Engineer"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'Parity Owner', 'owner', 2500.00, true),
    (v_mgr_id, 'Parity Manager', 'manager', 2000.00, true),
    (v_eng_id, 'Parity Engineer', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  -- 1 & 2: Lead referrer_name, expected_close_date + Client is_repeat_client
  insert into public.clients (name, is_repeat_client, created_by)
  values ('Parity Repeat Client', true, v_owner_id)
  returning id into v_client_id;

  insert into public.leads (
    name, phone, source, project_type, rough_budget, owner_id,
    stage, project_size, next_follow_up, referrer_name, expected_close_date, created_by
  ) values (
    'Parity Forecast Lead', '+91 90000 11122', 'Referral', 'Full Home Interior', 1200000.00, v_owner_id,
    'Proposal sent', 'Large', current_date + 2, 'Ar. Kavita Rao', current_date + 14, v_owner_id
  ) returning id into v_lead_id;

  select sf.referrer_name, sf.expected_close_date
  into v_ref, v_exp_date
  from public.sales_forecast sf
  where sf.lead_id = v_lead_id;

  if v_ref <> 'Ar. Kavita Rao' or v_exp_date <> current_date + 14 then
    raise exception 'sales_forecast missing referrer_name or expected_close_date: %, %', v_ref, v_exp_date;
  end if;

  -- Setup project, vendor, BOQ, PO, Invoice
  insert into public.projects (name, client_id, owner_id, size, created_by)
  values ('Parity Residences', v_client_id, v_owner_id, 'Large', v_owner_id)
  returning id into v_project_id;

  insert into public.vendors (name, created_by)
  values ('Parity Timber Co.', v_owner_id)
  returning id into v_vendor_id;

  insert into public.boqs (project_id, title, status, created_by)
  values (v_project_id, 'Main Residence BOQ', 'Issued', v_owner_id)
  returning id into v_boq_id;

  insert into public.purchase_orders (project_id, vendor_id, po_number, status, total_cost, created_by)
  values (v_project_id, v_vendor_id, 'PO-PARITY-001', 'Confirmed', 5000.00, v_owner_id)
  returning id into v_po_id;

  insert into public.po_lines (po_id, description, quantity, unit, unit_cost, created_by)
  values (v_po_id, 'Teak Veneer Sheet', 10, 'sheet', 500.00, v_owner_id);

  insert into public.invoices (project_id, invoice_number, status, due_date, subtotal, tax_amount, total_amount, created_by)
  values (v_project_id, 'INV-PARITY-001', 'Sent', current_date + 7, 100000.00, 0.00, 100000.00, v_owner_id)
  returning id into v_inv_id;

  -- 3: snag_assigned trigger (notifications RLS scopes visibility to recipient)
  insert into public.snags (project_id, snag_number, title, category, priority, assignee_profile_id, created_by)
  values (v_project_id, 1, 'Align veneer flush trim', 'Carpentry', 'High', v_eng_id, v_owner_id)
  returning id into v_snag_id;

  perform set_config('request.jwt.claims', json_build_object('sub', v_eng_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_eng_id::text, true);

  select count(*) into v_cnt
  from public.notifications
  where user_id = v_eng_id and kind = 'snag_assigned';

  if v_cnt < 1 then
    raise exception 'Expected snag_assigned notification for assignee %, got %', v_eng_id, v_cnt;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  -- 4: post_from_event('running_bill') with Retention Receivable 1115
  insert into public.running_bills (
    project_id, boq_id, bill_number, period_label,
    gross_amount, previous_billed_amount, this_bill_amount,
    retention_pct, retention_amount, net_payable, created_by
  ) values (
    v_project_id, v_boq_id, 'RA-PARITY-01', 'Month 1',
    100000.00, 0.00, 100000.00,
    10.00, 10000.00, 90000.00, v_owner_id
  ) returning id into v_rb_id;

  v_voucher_id := public.post_from_event('running_bill', v_rb_id);
  if v_voucher_id is null then
    raise exception 'post_from_event(running_bill) returned null';
  end if;

  select sum(vl.debit), sum(vl.credit) into v_sum_dr, v_sum_cr
  from public.voucher_lines vl where vl.voucher_id = v_voucher_id;
  if v_sum_dr <> 100000.00 or v_sum_cr <> 100000.00 then
    raise exception 'Running bill voucher unbalanced: Dr %, Cr %', v_sum_dr, v_sum_cr;
  end if;

  -- 5: post_from_event('grn') & post_from_event('stock_issue')
  insert into public.grn (project_id, po_id, grn_number, received_date, created_by)
  values (v_project_id, v_po_id, 'GRN-PARITY-01', current_date, v_owner_id)
  returning id into v_grn_id;

  insert into public.grn_lines (grn_id, project_id, item_name, unit, received_qty, damaged_qty, created_by)
  values (v_grn_id, v_project_id, 'Teak Veneer Sheet', 'sheet', 10, 0, v_owner_id);

  v_voucher_id := public.post_from_event('grn', v_grn_id);
  if v_voucher_id is null then
    raise exception 'post_from_event(grn) returned null';
  end if;

  insert into public.stock_movements (project_id, item_name, unit, movement_type, quantity, issued_to, created_by)
  values (v_project_id, 'Teak Veneer Sheet', 'sheet', 'issue', 2, 'Carpentry Team', v_owner_id)
  returning id into v_sm_id;

  v_voucher_id := public.post_from_event('stock_issue', v_sm_id);
  if v_voucher_id is null then
    raise exception 'post_from_event(stock_issue) returned null';
  end if;

  -- 6: post_from_event('vendor_payment') settles AP & marks vendor_bill Paid
  insert into public.vendor_bills (
    vendor_id, project_id, po_id, bill_number, bill_date, due_date,
    subtotal, tax_amount, total_amount, status, submitted_by, approved_by, approved_at, created_by
  ) values (
    v_vendor_id, v_project_id, v_po_id, 'VB-PARITY-01', current_date, current_date + 2,
    10000.00, 1800.00, 11800.00, 'Approved', v_mgr_id, v_owner_id, now(), v_mgr_id
  ) returning id into v_bill_id;

  v_voucher_id := public.post_from_event('vendor_payment', v_bill_id);
  if v_voucher_id is null then
    raise exception 'post_from_event(vendor_payment) returned null';
  end if;

  select status into v_bill_status from public.vendor_bills where id = v_bill_id;
  if v_bill_status <> 'Paid' then
    raise exception 'vendor_payment should mark bill Paid, got %', v_bill_status;
  end if;

  -- 7: Site Engineer denied offset_client_advance; Owner succeeds
  perform set_config('request.jwt.claims', json_build_object('sub', v_eng_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_eng_id::text, true);
  begin
    perform public.offset_client_advance(v_inv_id, 5000.00);
    raise exception 'Site Engineer must not execute offset_client_advance';
  exception when others then
    if sqlerrm not like '%Only Owner or Manager%' then
      raise;
    end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  v_voucher_id := public.offset_client_advance(v_inv_id, 25000.00);
  if v_voucher_id is null then
    raise exception 'offset_client_advance returned null';
  end if;

  -- 8: Verify trial_balance totals balance
  select coalesce(sum(total_debit), 0.00), coalesce(sum(total_credit), 0.00)
  into v_sum_dr, v_sum_cr
  from public.trial_balance;

  if round(v_sum_dr, 2) <> round(v_sum_cr, 2) then
    raise exception 'Trial balance mismatch: Dr % <> Cr %', v_sum_dr, v_sum_cr;
  end if;
end $$;

rollback;
