-- Phase 0 Migration 4: settings (single-row company config) and lookup_values

create table public.settings (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique check (singleton = true),
  company_name text not null default 'Crafted Notion',
  logo_path text,
  address text,
  phone text,
  email text,
  currency text not null default 'INR',
  tax_mode text not null default 'gst_split' check (tax_mode in ('flat', 'gst_split')),
  tax_rates jsonb not null default '{"flat_percent": 18, "cgst_percent": 9, "sgst_percent": 9, "igst_percent": 18}'::jsonb,
  state text not null default 'Karnataka',
  timezone text not null default 'Asia/Kolkata',
  date_format text not null default 'DD MMM YYYY',
  default_lead_time_days integer not null default 14 check (default_lead_time_days >= 0),
  round_robin_enabled boolean not null default true,
  size_thresholds jsonb not null default '{"small_max_sqft": 500, "medium_max_sqft": 1500}'::jsonb,
  invoice_prefix text not null default 'CN',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.settings enable row level security;

create policy "settings_select_authenticated"
  on public.settings
  for select
  to authenticated
  using (archived_at is null);

create policy "settings_insert_owner_only"
  on public.settings
  for insert
  to authenticated
  with check (public.is_owner());

create policy "settings_update_owner_only"
  on public.settings
  for update
  to authenticated
  using (public.is_owner())
  with check (public.is_owner());

create trigger trg_settings_set_updated_at
  before update on public.settings
  for each row
  execute function public.set_updated_at();

create trigger trg_settings_audit
  after insert or update or delete on public.settings
  for each row
  execute function public.log_audit();

create table public.lookup_values (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('source', 'lost_reason', 'project_stage', 'trade', 'product_category')),
  label text not null check (char_length(trim(label)) > 0),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (kind, label)
);

create index idx_lookup_values_kind_active on public.lookup_values (kind, active, sort_order) where archived_at is null;

alter table public.lookup_values enable row level security;

create policy "lookup_values_select_authenticated"
  on public.lookup_values
  for select
  to authenticated
  using (archived_at is null);

create policy "lookup_values_insert_owner_only"
  on public.lookup_values
  for insert
  to authenticated
  with check (public.is_owner());

create policy "lookup_values_update_owner_only"
  on public.lookup_values
  for update
  to authenticated
  using (public.is_owner())
  with check (public.is_owner());

create trigger trg_lookup_values_set_updated_at
  before update on public.lookup_values
  for each row
  execute function public.set_updated_at();

create trigger trg_lookup_values_audit
  after insert or update or delete on public.lookup_values
  for each row
  execute function public.log_audit();
