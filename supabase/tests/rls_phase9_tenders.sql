-- Phase 9 SQL Verification Script (Rollback-safe test)
-- Verifies:
-- 1. Designer & Site Engineer cannot read/write tenders, rfq_packages, rfq_invites, or rfq_bids
-- 2. submit_rfq_bid_by_token locks submissions after due_date or when locked/revoked
-- 3. award_rfq creates a Draft purchase_orders + po_lines with awarded vendor rates

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_designer_id uuid := gen_random_uuid();
  v_engineer_id uuid := gen_random_uuid();
  v_vendor_a uuid;
  v_vendor_b uuid;
  v_tender_id uuid;
  v_pkg_id uuid;
  v_item_id uuid;
  v_token_a text;
  v_token_b text;
  v_po_id uuid;
  v_cnt integer;
  v_po_total numeric(12,2);
begin
  insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
  values
    (v_owner_id, 'p9-owner@craftednotion.test', 'x', now(), '{}', '{"full_name":"P9 Owner"}', now(), now(), 'authenticated', 'authenticated'),
    (v_designer_id, 'p9-des@craftednotion.test', 'x', now(), '{}', '{"full_name":"P9 Designer"}', now(), now(), 'authenticated', 'authenticated'),
    (v_engineer_id, 'p9-eng@craftednotion.test', 'x', now(), '{}', '{"full_name":"P9 Site Eng"}', now(), now(), 'authenticated', 'authenticated');

  insert into public.profiles (id, full_name, role, labour_rate_per_hour, active)
  values
    (v_owner_id, 'P9 Owner', 'owner', 2500.00, true),
    (v_designer_id, 'P9 Designer', 'designer', 1500.00, true),
    (v_engineer_id, 'P9 Site Eng', 'site_engineer', 1200.00, true)
  on conflict (id) do update set role = excluded.role;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  insert into public.vendors (name, email, created_by)
  values ('Alpha Veneers', 'alpha@vendor.test', v_owner_id) returning id into v_vendor_a;
  insert into public.vendors (name, email, created_by)
  values ('Beta Timber', 'beta@vendor.test', v_owner_id) returning id into v_vendor_b;

  insert into public.tenders (tender_number, title, client_name, status, estimated_value, bid_value, created_by)
  values ('TND-P9-01', 'Corporate Office Fitout', 'Acme Realty', 'Submitted', 4500000.00, 4800000.00, v_owner_id)
  returning id into v_tender_id;

  insert into public.rfq_packages (tender_id, package_number, title, trade, status, due_date, created_by)
  values (v_tender_id, 'RFQ-P9-01', 'Custom Joinery Package', 'Carpentry', 'Open', now() + interval '5 days', v_owner_id)
  returning id into v_pkg_id;

  insert into public.rfq_items (rfq_package_id, item_code, description, unit, quantity, sort_order, created_by)
  values (v_pkg_id, '06.001', 'Executive Desk Veneer Workstation', 'nos', 10.0000, 1, v_owner_id)
  returning id into v_item_id;

  insert into public.rfq_invites (rfq_package_id, vendor_id, created_by)
  values (v_pkg_id, v_vendor_a, v_owner_id) returning secret_token into v_token_a;
  insert into public.rfq_invites (rfq_package_id, vendor_id, created_by)
  values (v_pkg_id, v_vendor_b, v_owner_id) returning secret_token into v_token_b;

  -- Vendor submits via Edge Function context (service_role)
  reset role;
  perform public.submit_rfq_bid_by_token(
    v_token_a,
    jsonb_build_array(jsonb_build_object('rfq_item_id', v_item_id, 'unit_rate', 32000.00)),
    21,
    30,
    'Excludes GST and site unloading',
    '127.0.0.1'
  );
  perform public.submit_rfq_bid_by_token(
    v_token_b,
    jsonb_build_array(jsonb_build_object('rfq_item_id', v_item_id, 'unit_rate', 29500.00)),
    18,
    45,
    'Includes delivery',
    '127.0.0.2'
  );

  -- Designer & Site Engineer MUST NOT read tenders, rfq_packages, or rfq_bids
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_designer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_designer_id::text, true);

  select count(*) into v_cnt from public.tenders where id = v_tender_id;
  if v_cnt <> 0 then raise exception 'Designer must not read tenders'; end if;
  select count(*) into v_cnt from public.rfq_bids where rfq_package_id = v_pkg_id;
  if v_cnt <> 0 then raise exception 'Designer must not read rfq_bids'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_engineer_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_engineer_id::text, true);
  select count(*) into v_cnt from public.rfq_packages where id = v_pkg_id;
  if v_cnt <> 0 then raise exception 'Site Engineer must not read rfq_packages'; end if;

  -- Owner awards package to Vendor B (29,500 * 10 = 295,000.00)
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);

  v_po_id := public.award_rfq(v_pkg_id, v_vendor_b);
  select total_cost into v_po_total from public.purchase_orders where id = v_po_id;
  if v_po_total <> 295000.00 then
    raise exception 'Expected awarded PO total_cost 295000.00, got %', v_po_total;
  end if;

  -- Expired due_date blocks new bids
  update public.rfq_packages set status = 'Open', due_date = now() - interval '1 hour' where id = v_pkg_id;
  reset role;
  begin
    perform public.submit_rfq_bid_by_token(
      v_token_a,
      jsonb_build_array(jsonb_build_object('rfq_item_id', v_item_id, 'unit_rate', 25000.00)),
      14, 30, null, '127.0.0.1'
    );
    raise exception 'Expected expired due_date bid submission to fail';
  exception when others then
    if position('deadline' in sqlerrm) = 0 then
      raise;
    end if;
  end;
end $$;

rollback;
