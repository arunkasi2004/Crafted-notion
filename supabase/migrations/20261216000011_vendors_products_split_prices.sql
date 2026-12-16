-- Phase 3 Migration 11: Vendors, Products, and strictly separated Trade vs Retail price tables

create or replace function public.is_owner_or_procurement()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() in ('owner', 'procurement'), false);
$$;

revoke all on function public.is_owner_or_procurement() from public;
grant execute on function public.is_owner_or_procurement() to authenticated;

-- Vendors
create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  contact_name text,
  email text,
  phone text,
  default_lead_time_days integer not null default 14 check (default_lead_time_days >= 0),
  payment_terms text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_vendors_name on public.vendors (name) where archived_at is null;

alter table public.vendors enable row level security;

create policy "vendors_select_staff"
  on public.vendors
  for select
  to authenticated
  using (public.current_user_role() in ('owner', 'designer', 'procurement') and archived_at is null);

create policy "vendors_write_owner_or_procurement"
  on public.vendors
  for all
  to authenticated
  using (public.is_owner_or_procurement())
  with check (public.is_owner_or_procurement());

create trigger trg_vendors_set_updated_at
  before update on public.vendors
  for each row
  execute function public.set_updated_at();

create trigger trg_vendors_audit
  after insert or update or delete on public.vendors
  for each row
  execute function public.log_audit();

-- Products catalogue (non-price specifications)
create table public.products (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.vendors(id) on delete set null,
  sku text not null unique,
  name text not null check (char_length(trim(name)) > 0),
  category text,
  image_path text,
  price_unit text not null default 'piece' check (
    price_unit in ('sq ft', 'box', 'piece', 'linear ft', 'roll', 'set')
  ),
  coverage_per_unit numeric(10,2) not null default 1.00 check (coverage_per_unit > 0),
  waste_percent numeric(6,2) not null default 10.00 check (waste_percent >= 0),
  lead_time_days integer not null default 14 check (lead_time_days >= 0),
  dimensions text,
  finish text,
  stock_qty numeric(10,2) not null default 0.00 check (stock_qty >= 0),
  low_stock_threshold numeric(10,2) not null default 0.00 check (low_stock_threshold >= 0),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_products_vendor on public.products (vendor_id);
create index idx_products_name on public.products (name) where archived_at is null;

alter table public.products enable row level security;

create policy "products_select_staff"
  on public.products
  for select
  to authenticated
  using (public.current_user_role() in ('owner', 'designer', 'procurement') and archived_at is null);

create policy "products_write_owner_or_procurement"
  on public.products
  for all
  to authenticated
  using (public.is_owner_or_procurement())
  with check (public.is_owner_or_procurement());

create trigger trg_products_set_updated_at
  before update on public.products
  for each row
  execute function public.set_updated_at();

create trigger trg_products_audit
  after insert or update or delete on public.products
  for each row
  execute function public.log_audit();

-- Split Trade Prices: OWNER & PROCUREMENT ONLY (Designer CANNOT read or write)
create table public.product_trade_prices (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  effective_from timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_product_trade_prices_prod_date
  on public.product_trade_prices (product_id, effective_from desc)
  where archived_at is null;

alter table public.product_trade_prices enable row level security;

create policy "product_trade_prices_owner_or_procurement_only"
  on public.product_trade_prices
  for all
  to authenticated
  using (public.is_owner_or_procurement())
  with check (public.is_owner_or_procurement());

create trigger trg_product_trade_prices_set_updated_at
  before update on public.product_trade_prices
  for each row
  execute function public.set_updated_at();

create trigger trg_product_trade_prices_audit
  after insert or update or delete on public.product_trade_prices
  for each row
  execute function public.log_audit();

-- Split Retail Prices: OWNER & DESIGNER ONLY (Procurement CANNOT read or write)
create table public.product_retail_prices (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  unit_price numeric(12,2) not null check (unit_price >= 0),
  effective_from timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_product_retail_prices_prod_date
  on public.product_retail_prices (product_id, effective_from desc)
  where archived_at is null;

alter table public.product_retail_prices enable row level security;

create policy "product_retail_prices_owner_or_designer_only"
  on public.product_retail_prices
  for all
  to authenticated
  using (public.is_owner_or_designer())
  with check (public.is_owner_or_designer());

create trigger trg_product_retail_prices_set_updated_at
  before update on public.product_retail_prices
  for each row
  execute function public.set_updated_at();

create trigger trg_product_retail_prices_audit
  after insert or update or delete on public.product_retail_prices
  for each row
  execute function public.log_audit();

-- Latest effective-price views (security_invoker enforces caller RLS)
create or replace view public.current_product_trade_prices
with (security_invoker = true) as
select distinct on (product_id)
  product_id,
  unit_cost,
  effective_from
from public.product_trade_prices
where archived_at is null
  and effective_from <= timezone('utc', now())
order by product_id, effective_from desc, created_at desc;

create or replace view public.current_product_retail_prices
with (security_invoker = true) as
select distinct on (product_id)
  product_id,
  unit_price,
  effective_from
from public.product_retail_prices
where archived_at is null
  and effective_from <= timezone('utc', now())
order by product_id, effective_from desc, created_at desc;
