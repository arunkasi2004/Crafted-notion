-- Idempotent seed script for Crafted Notion - Studio CRM (Phase 0)

insert into public.settings (
  singleton,
  company_name,
  currency,
  tax_mode,
  state,
  timezone,
  date_format,
  default_lead_time_days,
  round_robin_enabled,
  invoice_prefix
)
values (
  true,
  'Crafted Notion',
  'INR',
  'gst_split',
  'Karnataka',
  'Asia/Kolkata',
  'DD MMM YYYY',
  14,
  true,
  'CN'
)
on conflict (singleton) do nothing;

insert into public.lookup_values (kind, label, sort_order) values
  -- Lead sources
  ('source', 'Website', 10),
  ('source', 'Instagram', 20),
  ('source', 'Houzz', 30),
  ('source', 'Referral', 40),
  ('source', 'Walk-in', 50),
  ('source', 'Phone', 60),
  ('source', 'Other', 70),
  -- Lost reasons
  ('lost_reason', 'Budget mismatch', 10),
  ('lost_reason', 'Timeline too tight', 20),
  ('lost_reason', 'Went with competitor', 30),
  ('lost_reason', 'Project postponed', 40),
  ('lost_reason', 'Unresponsive', 50),
  -- Project stages
  ('project_stage', 'Design', 10),
  ('project_stage', 'Approval', 20),
  ('project_stage', 'Procurement', 30),
  ('project_stage', 'Installation', 40),
  ('project_stage', 'Handover', 50),
  ('project_stage', 'Closed', 60),
  -- Trades
  ('trade', 'Carpentry', 10),
  ('trade', 'Electrical', 20),
  ('trade', 'Plumbing', 30),
  ('trade', 'Painting', 40),
  ('trade', 'Civil & Flooring', 50),
  ('trade', 'False Ceiling', 60),
  -- Product categories
  ('product_category', 'Flooring & Tile', 10),
  ('product_category', 'Lighting', 20),
  ('product_category', 'Furniture', 30),
  ('product_category', 'Fabrics & Drapery', 40),
  ('product_category', 'Hardware & Fittings', 50),
  ('product_category', 'Paint & Wallcoverings', 60)
on conflict (kind, label) do nothing;

-- Default public enquiry form (Phase 1)
insert into public.enquiry_forms (
  slug,
  title,
  description,
  default_source,
  default_project_type,
  default_follow_up_days,
  thank_you_message
)
values (
  'studio',
  'Design your space with Crafted Notion',
  'Share your project details below and one of our designers will reach out within one business day.',
  'Website',
  'Full Home Interior',
  1,
  'Thank you! Your enquiry has been received by Crafted Notion. A designer will contact you shortly.'
)
on conflict (slug) do nothing;

-- Default proposal templates per project size (Phase 2)
insert into public.proposal_templates (name, project_size, default_terms, default_payment_schedule, default_items, is_default)
select * from (
  values
    (
      'Compact Studio / Room Refresh',
      'Small',
      '50% booking deposit to begin design & procurement, 40% prior to dispatch, 10% on handover. Prices valid for 15 days.',
      '[{"label":"Booking Deposit","percent":50},{"label":"Pre-Dispatch","percent":40},{"label":"Handover","percent":10}]'::jsonb,
      '[{"kind":"design_fee","description":"Concept & space planning fee","quantity":1,"unit":"lumpsum","unit_price":45000,"markup_percent":0,"taxable":true}]'::jsonb,
      true
    ),
    (
      'Standard Residence Interior',
      'Medium',
      '50% booking deposit upon acceptance, 30% on material sign-off, 15% on installation start, 5% on handover. Prices valid for 21 days.',
      '[{"label":"Booking Deposit","percent":50},{"label":"Material Sign-off","percent":30},{"label":"Installation","percent":15},{"label":"Handover","percent":5}]'::jsonb,
      '[{"kind":"design_fee","description":"Full interior design & 3D documentation fee","quantity":1,"unit":"lumpsum","unit_price":125000,"markup_percent":0,"taxable":true},{"kind":"service","description":"Site supervision & project coordination","quantity":1,"unit":"lumpsum","unit_price":35000,"markup_percent":0,"taxable":true}]'::jsonb,
      true
    ),
    (
      'Turnkey Villa / Full Commercial',
      'Large',
      '40% booking deposit upon signing, 30% at civil & procurement milestone, 20% prior to bespoke millwork install, 10% on handover.',
      '[{"label":"Booking Deposit","percent":40},{"label":"Procurement Milestone","percent":30},{"label":"Millwork Dispatch","percent":20},{"label":"Handover","percent":10}]'::jsonb,
      '[{"kind":"design_fee","description":"Turnkey architectural interior design & BOQ","quantity":1,"unit":"lumpsum","unit_price":280000,"markup_percent":0,"taxable":true},{"kind":"service","description":"Dedicated site project management","quantity":1,"unit":"lumpsum","unit_price":75000,"markup_percent":0,"taxable":true}]'::jsonb,
      true
    )
) as t(name, project_size, default_terms, default_payment_schedule, default_items, is_default)
where not exists (select 1 from public.proposal_templates);

-- Sample vendor & material product for Phase 3 estimator
with v_ins as (
  insert into public.vendors (name, contact_name, email, phone, default_lead_time_days, payment_terms)
  select 'Kajaria Architectural Surfaces', 'Vikram Sethi', 'orders@kajaria-demo.local', '+91 98111 22334', 10, '50% advance, 50% on dispatch'
  where not exists (select 1 from public.vendors where name = 'Kajaria Architectural Surfaces')
  returning id
),
v_ref as (
  select id from v_ins
  union all
  select id from public.vendors where name = 'Kajaria Architectural Surfaces' limit 1
),
p_ins as (
  insert into public.products (vendor_id, sku, name, category, price_unit, coverage_per_unit, waste_percent, lead_time_days, dimensions, finish)
  select v_ref.id, 'CN-FLR-001', 'Warm Travertine Porcelain Tile (600x1200)', 'Flooring & Tile', 'box', 15.50, 10.00, 10, '600 x 1200 mm', 'Matte Honed'
  from v_ref
  on conflict (sku) do nothing
  returning id
),
p_ref as (
  select id from p_ins
  union all
  select id from public.products where sku = 'CN-FLR-001' limit 1
)
insert into public.product_trade_prices (product_id, unit_cost)
select p_ref.id, 1450.00 from p_ref
where not exists (select 1 from public.product_trade_prices where product_id = p_ref.id);

insert into public.product_retail_prices (product_id, unit_price)
select id, 2100.00 from public.products where sku = 'CN-FLR-001'
  and not exists (select 1 from public.product_retail_prices where product_id = public.products.id);

-- Starter Indian Interior Chart of Accounts & Active FY Open Periods (Phase 12)
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'seed_chart_of_accounts'
  ) then
    perform public.seed_chart_of_accounts();
  end if;
end $$;

-- Starter Rate Library Items & Trade Cost History (Phase 8)
with r1 as (
  insert into public.rate_items (code, name, category, unit, client_rate, default_waste_pct, taxable)
  select 'MAT-TILE-01', 'Italian Porcelain Floor Tile Supply & Lay', 'composite', 'sq ft', 320.00, 10.00, true
  where not exists (select 1 from public.rate_items where code = 'MAT-TILE-01')
  returning id
),
r2 as (
  insert into public.rate_items (code, name, category, unit, client_rate, default_waste_pct, taxable)
  select 'LAB-GYP-01', 'Saint-Gobain Gypsum False Ceiling', 'composite', 'sq ft', 145.00, 5.00, true
  where not exists (select 1 from public.rate_items where code = 'LAB-GYP-01')
  returning id
)
insert into public.rate_item_costs (rate_item_id, material_cost, labour_cost, equipment_cost)
select id, 165.00, 65.00, 10.00 from r1
union all
select id, 55.00, 48.00, 4.00 from r2;

-- Default Studio Work Calendar (Phase 10)
insert into public.work_calendars (name, working_days, hours_per_day)
select 'Studio Standard (Mon-Sat)', '{1,2,3,4,5,6}', 8.00
where not exists (select 1 from public.work_calendars where project_id is null);

-- Default Site Inspection Checklist Template (Phase 11)
with tpl as (
  insert into public.inspection_templates (name, trade)
  select 'Pre-Handover Interior Snag Checklist', 'Finishing'
  where not exists (select 1 from public.inspection_templates where name = 'Pre-Handover Interior Snag Checklist')
  returning id
)
insert into public.inspection_template_items (template_id, label, sort_order)
select id, label, sort_order from tpl
cross join (
  values
    ('Tile level, lippage & grout joints checked', 10),
    ('Joinery shutters aligned & soft-close tested', 20),
    ('Electrical switches, DB labelling & fixtures tested', 30),
    ('Plumbing traps, pressure & silicone sealing verified', 40)
) as checks(label, sort_order);

-- Default Lead Stage Probabilities (Phase 14)
insert into public.stage_probabilities (stage, probability_pct, sort_order)
values
  ('New enquiry', 10, 10),
  ('Contacted', 20, 20),
  ('Site visit booked', 35, 30),
  ('Site visit done', 55, 40),
  ('Proposal sent', 75, 50),
  ('Won', 100, 60),
  ('Lost', 0, 70)
on conflict (stage) do nothing;

-- Balanced Demo Accounting Voucher Pair (Phase 12/13 Accounts Ledger)
do $$
declare
  v_bank uuid;
  v_capital uuid;
  v_overhead uuid;
  v_v1 uuid;
  v_v2 uuid;
begin
  perform public.seed_chart_of_accounts();

  if not exists (select 1 from public.vouchers where archived_at is null) then
    select id into v_bank from public.accounts where code = '1030' limit 1;
    select id into v_capital from public.accounts where code = '3010' limit 1;
    select id into v_overhead from public.accounts where code = '5040' limit 1;

    if v_bank is not null and v_capital is not null and v_overhead is not null then
      insert into public.vouchers (voucher_number, voucher_type, voucher_date, status, narration)
      values ('RCP-SEED-0001', 'Receipt', current_date, 'Draft', 'Initial studio working capital deposit')
      returning id into v_v1;

      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration)
      values
        (v_v1, v_bank, 500000.00, 0.00, 'Opening capital banked'),
        (v_v1, v_capital, 0.00, 500000.00, 'Owner capital contribution');

      update public.vouchers
      set status = 'Posted', posted_at = timezone('utc', now())
      where id = v_v1;

      insert into public.vouchers (voucher_number, voucher_type, voucher_date, status, narration)
      values ('PAY-SEED-0002', 'Payment', current_date, 'Draft', 'Studio workspace lease & software utilities')
      returning id into v_v2;

      insert into public.voucher_lines (voucher_id, account_id, debit, credit, line_narration)
      values
        (v_v2, v_overhead, 25000.00, 0.00, 'Monthly studio overhead'),
        (v_v2, v_bank, 0.00, 25000.00, 'Bank payment for studio overhead');

      update public.vouchers
      set status = 'Posted', posted_at = timezone('utc', now())
      where id = v_v2;
    end if;
  end if;
end $$;

