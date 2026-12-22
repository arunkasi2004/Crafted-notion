-- Phase 8: Rate Library, Assemblies, PDF.js Drawing Takeoff, Versioned Estimates,
-- Hierarchical BOQ, Progress Certification & Running Bills (PRD v2.1 Sections 13.4, 15.1-15.3, 16)

-- ============================================================================
-- 1. Rate Library & Cost Breakdown (Cost table strictly Owner & Manager only)
-- ============================================================================
create table if not exists public.rate_items (
  id uuid primary key default gen_random_uuid(),
  code text not null check (char_length(trim(code)) > 0),
  name text not null check (char_length(trim(name)) > 0),
  category text not null default 'material' check (
    category in ('material', 'labour', 'equipment', 'subcontract', 'composite')
  ),
  unit text not null default 'sq ft' check (char_length(trim(unit)) > 0),
  client_rate numeric(12,2) not null default 0.00 check (client_rate >= 0),
  default_waste_pct numeric(5,2) not null default 0.00 check (default_waste_pct >= 0 and default_waste_pct <= 100),
  taxable boolean not null default true,
  effective_from date not null default current_date,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create unique index if not exists uniq_rate_items_code_active
  on public.rate_items (lower(code))
  where archived_at is null;
create index if not exists idx_rate_items_category on public.rate_items (category) where archived_at is null;

alter table public.rate_items enable row level security;

drop policy if exists "rate_items_select_staff" on public.rate_items;
create policy "rate_items_select_staff"
  on public.rate_items
  for select
  to authenticated
  using (public.is_studio_staff());

drop policy if exists "rate_items_write_admin" on public.rate_items;
create policy "rate_items_write_admin"
  on public.rate_items
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_rate_items_set_updated_at on public.rate_items;
create trigger trg_rate_items_set_updated_at
  before update on public.rate_items
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_rate_items_audit on public.rate_items;
create trigger trg_rate_items_audit
  after insert or update or delete on public.rate_items
  for each row
  execute function public.log_audit();

create table if not exists public.rate_item_costs (
  id uuid primary key default gen_random_uuid(),
  rate_item_id uuid not null references public.rate_items(id) on delete cascade,
  material_cost numeric(12,2) not null default 0.00 check (material_cost >= 0),
  labour_cost numeric(12,2) not null default 0.00 check (labour_cost >= 0),
  equipment_cost numeric(12,2) not null default 0.00 check (equipment_cost >= 0),
  total_cost numeric(12,2) generated always as (round(material_cost + labour_cost + equipment_cost, 2)) stored,
  effective_from date not null default current_date,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_rate_item_costs_item on public.rate_item_costs (rate_item_id, effective_from desc) where archived_at is null;

alter table public.rate_item_costs enable row level security;

-- STRICT COST ISOLATION: Designer & Site Engineer cannot read or write rate costs
drop policy if exists "rate_item_costs_admin_only" on public.rate_item_costs;
create policy "rate_item_costs_admin_only"
  on public.rate_item_costs
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_rate_item_costs_set_updated_at on public.rate_item_costs;
create trigger trg_rate_item_costs_set_updated_at
  before update on public.rate_item_costs
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_rate_item_costs_audit on public.rate_item_costs;
create trigger trg_rate_item_costs_audit
  after insert or update or delete on public.rate_item_costs
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 2. Assemblies (Reusable Composite Recipes)
-- ============================================================================
create table if not exists public.assemblies (
  id uuid primary key default gen_random_uuid(),
  code text not null check (char_length(trim(code)) > 0),
  name text not null check (char_length(trim(name)) > 0),
  category text not null default 'Interior Works',
  unit text not null default 'sq ft' check (char_length(trim(unit)) > 0),
  description text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create unique index if not exists uniq_assemblies_code_active
  on public.assemblies (lower(code))
  where archived_at is null;

alter table public.assemblies enable row level security;

drop policy if exists "assemblies_select_staff" on public.assemblies;
create policy "assemblies_select_staff"
  on public.assemblies
  for select
  to authenticated
  using (public.is_studio_staff());

drop policy if exists "assemblies_write_admin" on public.assemblies;
create policy "assemblies_write_admin"
  on public.assemblies
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_assemblies_set_updated_at on public.assemblies;
create trigger trg_assemblies_set_updated_at
  before update on public.assemblies
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_assemblies_audit on public.assemblies;
create trigger trg_assemblies_audit
  after insert or update or delete on public.assemblies
  for each row
  execute function public.log_audit();

create table if not exists public.assembly_lines (
  id uuid primary key default gen_random_uuid(),
  assembly_id uuid not null references public.assemblies(id) on delete cascade,
  rate_item_id uuid references public.rate_items(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  description text not null check (char_length(trim(description)) > 0),
  unit text not null default 'unit',
  quantity_per_unit numeric(12,4) not null default 1.0000 check (quantity_per_unit >= 0),
  waste_pct numeric(5,2) not null default 0.00 check (waste_pct >= 0 and waste_pct <= 100),
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_assembly_lines_parent on public.assembly_lines (assembly_id, sort_order) where archived_at is null;

alter table public.assembly_lines enable row level security;

drop policy if exists "assembly_lines_select_staff" on public.assembly_lines;
create policy "assembly_lines_select_staff"
  on public.assembly_lines
  for select
  to authenticated
  using (public.is_studio_staff());

drop policy if exists "assembly_lines_write_admin" on public.assembly_lines;
create policy "assembly_lines_write_admin"
  on public.assembly_lines
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_assembly_lines_set_updated_at on public.assembly_lines;
create trigger trg_assembly_lines_set_updated_at
  before update on public.assembly_lines
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_assembly_lines_audit on public.assembly_lines;
create trigger trg_assembly_lines_audit
  after insert or update or delete on public.assembly_lines
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 3. Drawings & PDF.js Browser Takeoff Measurements
-- ============================================================================
create table if not exists public.drawings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  drawing_number text not null check (char_length(trim(drawing_number)) > 0),
  title text not null check (char_length(trim(title)) > 0),
  discipline text not null default 'Interior' check (
    discipline in ('Architectural', 'Interior', 'MEP', 'Lighting', 'Joinery', 'Civil', 'Other')
  ),
  revision text not null default 'R0',
  status text not null default 'Active' check (status in ('Active', 'Superseded')),
  storage_path text not null,
  mime_type text not null default 'application/pdf',
  file_size_bytes integer not null default 0 check (file_size_bytes >= 0 and file_size_bytes <= 10485760),
  page_count integer not null default 1 check (page_count >= 1),
  calibration jsonb not null default '{}'::jsonb,
  supersedes_drawing_id uuid references public.drawings(id) on delete set null,
  superseded_by uuid references public.drawings(id) on delete set null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_drawings_project on public.drawings (project_id, drawing_number, revision) where archived_at is null;

alter table public.drawings enable row level security;

drop policy if exists "drawings_select_assigned" on public.drawings;
create policy "drawings_select_assigned"
  on public.drawings
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "drawings_write_studio" on public.drawings;
create policy "drawings_write_studio"
  on public.drawings
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_drawings_set_updated_at on public.drawings;
create trigger trg_drawings_set_updated_at
  before update on public.drawings
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_drawings_audit on public.drawings;
create trigger trg_drawings_audit
  after insert or update or delete on public.drawings
  for each row
  execute function public.log_audit();

create table if not exists public.takeoff_measurements (
  id uuid primary key default gen_random_uuid(),
  drawing_id uuid not null references public.drawings(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  page_number integer not null default 1 check (page_number >= 1),
  room_id uuid references public.rooms(id) on delete set null,
  kind text not null check (kind in ('polyline', 'polygon', 'count')),
  label text not null check (char_length(trim(label)) > 0),
  trade text not null default 'General',
  unit text not null default 'sq ft' check (char_length(trim(unit)) > 0),
  points_json jsonb not null default '[]'::jsonb check (octet_length(points_json::text) <= 131072),
  cutouts_json jsonb not null default '[]'::jsonb check (octet_length(cutouts_json::text) <= 65536),
  raw_quantity numeric(14,4) not null default 0.0000 check (raw_quantity >= 0),
  waste_pct numeric(5,2) not null default 0.00 check (waste_pct >= 0 and waste_pct <= 100),
  final_quantity numeric(14,3) generated always as (round(raw_quantity * (1 + coalesce(waste_pct, 0) / 100.0), 3)) stored,
  needs_review boolean not null default false,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_takeoff_drawing_page on public.takeoff_measurements (drawing_id, page_number) where archived_at is null;
create index if not exists idx_takeoff_project on public.takeoff_measurements (project_id) where archived_at is null;

alter table public.takeoff_measurements enable row level security;

drop policy if exists "takeoff_select_assigned" on public.takeoff_measurements;
create policy "takeoff_select_assigned"
  on public.takeoff_measurements
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "takeoff_write_studio" on public.takeoff_measurements;
create policy "takeoff_write_studio"
  on public.takeoff_measurements
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_takeoff_set_updated_at on public.takeoff_measurements;
create trigger trg_takeoff_set_updated_at
  before update on public.takeoff_measurements
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_takeoff_audit on public.takeoff_measurements;
create trigger trg_takeoff_audit
  after insert or update or delete on public.takeoff_measurements
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 4. Versioned Estimates & Line Costs (Cost table strictly Owner & Manager only)
-- ============================================================================
create table if not exists public.estimates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  version integer not null default 1 check (version >= 1),
  title text not null check (char_length(trim(title)) > 0),
  status text not null default 'Draft' check (status in ('Draft', 'Issued', 'Superseded')),
  overhead_pct numeric(5,2) not null default 0.00 check (overhead_pct >= 0 and overhead_pct <= 100),
  profit_pct numeric(5,2) not null default 0.00 check (profit_pct >= 0 and profit_pct <= 100),
  contingency_pct numeric(5,2) not null default 0.00 check (contingency_pct >= 0 and contingency_pct <= 100),
  escalation_pct numeric(5,2) not null default 0.00 check (escalation_pct >= 0 and escalation_pct <= 100),
  issued_at timestamptz,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_estimates_project on public.estimates (project_id, version desc) where archived_at is null;

alter table public.estimates enable row level security;

drop policy if exists "estimates_select_studio" on public.estimates;
create policy "estimates_select_studio"
  on public.estimates
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop policy if exists "estimates_write_studio" on public.estimates;
create policy "estimates_write_studio"
  on public.estimates
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_estimates_set_updated_at on public.estimates;
create trigger trg_estimates_set_updated_at
  before update on public.estimates
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_estimates_audit on public.estimates;
create trigger trg_estimates_audit
  after insert or update or delete on public.estimates
  for each row
  execute function public.log_audit();

create table if not exists public.estimate_lines (
  id uuid primary key default gen_random_uuid(),
  estimate_id uuid not null references public.estimates(id) on delete cascade,
  section_name text not null default 'General',
  room_id uuid references public.rooms(id) on delete set null,
  rate_item_id uuid references public.rate_items(id) on delete set null,
  assembly_id uuid references public.assemblies(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  takeoff_id uuid references public.takeoff_measurements(id) on delete set null,
  description text not null check (char_length(trim(description)) > 0),
  unit text not null default 'sq ft',
  quantity numeric(14,4) not null default 1.0000 check (quantity >= 0),
  client_rate numeric(12,2) not null default 0.00 check (client_rate >= 0),
  line_amount numeric(12,2) generated always as (round(quantity * client_rate, 2)) stored,
  taxable boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_estimate_lines_parent on public.estimate_lines (estimate_id, sort_order) where archived_at is null;

alter table public.estimate_lines enable row level security;

drop policy if exists "estimate_lines_select_studio" on public.estimate_lines;
create policy "estimate_lines_select_studio"
  on public.estimate_lines
  for select
  to authenticated
  using (
    exists (
      select 1 from public.estimates e
      where e.id = estimate_id
        and (
          public.is_owner_or_manager()
          or (public.is_designer() and public.is_assigned_to_project(e.project_id))
        )
    )
  );

drop policy if exists "estimate_lines_write_studio" on public.estimate_lines;
create policy "estimate_lines_write_studio"
  on public.estimate_lines
  for all
  to authenticated
  using (
    exists (
      select 1 from public.estimates e
      where e.id = estimate_id
        and (
          public.is_owner_or_manager()
          or (public.is_designer() and public.is_assigned_to_project(e.project_id))
        )
    )
  )
  with check (
    exists (
      select 1 from public.estimates e
      where e.id = estimate_id
        and (
          public.is_owner_or_manager()
          or (public.is_designer() and public.is_assigned_to_project(e.project_id))
        )
    )
  );

drop trigger if exists trg_estimate_lines_set_updated_at on public.estimate_lines;
create trigger trg_estimate_lines_set_updated_at
  before update on public.estimate_lines
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_estimate_lines_audit on public.estimate_lines;
create trigger trg_estimate_lines_audit
  after insert or update or delete on public.estimate_lines
  for each row
  execute function public.log_audit();

create table if not exists public.estimate_line_costs (
  id uuid primary key default gen_random_uuid(),
  estimate_line_id uuid not null unique references public.estimate_lines(id) on delete cascade,
  unit_cost numeric(12,2) not null default 0.00 check (unit_cost >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.estimate_line_costs enable row level security;

-- STRICT COST ISOLATION: Only Owner & Manager can read or write estimate line costs
drop policy if exists "estimate_line_costs_admin_only" on public.estimate_line_costs;
create policy "estimate_line_costs_admin_only"
  on public.estimate_line_costs
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_estimate_line_costs_set_updated_at on public.estimate_line_costs;
create trigger trg_estimate_line_costs_set_updated_at
  before update on public.estimate_line_costs
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_estimate_line_costs_audit on public.estimate_line_costs;
create trigger trg_estimate_line_costs_audit
  after insert or update or delete on public.estimate_line_costs
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 5. Hierarchical Bill of Quantities (BOQ), Progress & Running Bills
-- ============================================================================
create table if not exists public.boqs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  estimate_id uuid references public.estimates(id) on delete set null,
  version integer not null default 1 check (version >= 1),
  title text not null check (char_length(trim(title)) > 0),
  status text not null default 'Draft' check (status in ('Draft', 'Issued', 'Superseded')),
  issued_at timestamptz,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_boqs_project on public.boqs (project_id, version desc) where archived_at is null;

alter table public.boqs enable row level security;

drop policy if exists "boqs_select_studio" on public.boqs;
create policy "boqs_select_studio"
  on public.boqs
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop policy if exists "boqs_write_studio" on public.boqs;
create policy "boqs_write_studio"
  on public.boqs
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_boqs_set_updated_at on public.boqs;
create trigger trg_boqs_set_updated_at
  before update on public.boqs
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_boqs_audit on public.boqs;
create trigger trg_boqs_audit
  after insert or update or delete on public.boqs
  for each row
  execute function public.log_audit();

create table if not exists public.boq_items (
  id uuid primary key default gen_random_uuid(),
  boq_id uuid not null references public.boqs(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  section_code text not null default '01',
  item_code text not null default '01.01',
  description text not null check (char_length(trim(description)) > 0),
  room_id uuid references public.rooms(id) on delete set null,
  takeoff_id uuid references public.takeoff_measurements(id) on delete set null,
  kind text not null default 'work' check (kind in ('work', 'supply', 'lumpsum', 'provisional')),
  source text not null default 'manual' check (source in ('manual', 'estimate', 'takeoff', 'csv')),
  is_variation boolean not null default false,
  needs_review boolean not null default false,
  unit text not null default 'sq ft',
  quantity numeric(14,4) not null default 0.0000 check (quantity >= 0),
  unit_rate numeric(12,2) not null default 0.00 check (unit_rate >= 0),
  amount numeric(12,2) generated always as (round(quantity * unit_rate, 2)) stored,
  taxable boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_boq_items_parent on public.boq_items (boq_id, section_code, sort_order) where archived_at is null;
create index if not exists idx_boq_items_takeoff on public.boq_items (takeoff_id) where takeoff_id is not null and archived_at is null;

alter table public.boq_items enable row level security;

-- Site Engineer cannot read boq_items directly (uses zero-money site_engineer_boq_items view)
drop policy if exists "boq_items_select_studio" on public.boq_items;
create policy "boq_items_select_studio"
  on public.boq_items
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop policy if exists "boq_items_write_studio" on public.boq_items;
create policy "boq_items_write_studio"
  on public.boq_items
  for all
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  )
  with check (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop trigger if exists trg_boq_items_set_updated_at on public.boq_items;
create trigger trg_boq_items_set_updated_at
  before update on public.boq_items
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_boq_items_audit on public.boq_items;
create trigger trg_boq_items_audit
  after insert or update or delete on public.boq_items
  for each row
  execute function public.log_audit();

create table if not exists public.running_bills (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  boq_id uuid not null references public.boqs(id) on delete cascade,
  bill_number text not null,
  period_label text not null check (char_length(trim(period_label)) > 0),
  gross_amount numeric(12,2) not null default 0.00,
  previous_billed_amount numeric(12,2) not null default 0.00,
  this_bill_amount numeric(12,2) not null default 0.00,
  retention_pct numeric(5,2) not null default 0.00 check (retention_pct >= 0 and retention_pct <= 50),
  retention_amount numeric(12,2) not null default 0.00,
  advance_recovery_amount numeric(12,2) not null default 0.00 check (advance_recovery_amount >= 0),
  net_payable numeric(12,2) not null default 0.00,
  invoice_id uuid references public.invoices(id) on delete set null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_running_bills_project on public.running_bills (project_id, created_at desc) where archived_at is null;

alter table public.running_bills enable row level security;

drop policy if exists "running_bills_select_studio" on public.running_bills;
create policy "running_bills_select_studio"
  on public.running_bills
  for select
  to authenticated
  using (
    public.is_owner_or_manager()
    or (public.is_designer() and public.is_assigned_to_project(project_id))
  );

drop policy if exists "running_bills_write_admin" on public.running_bills;
create policy "running_bills_write_admin"
  on public.running_bills
  for all
  to authenticated
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop trigger if exists trg_running_bills_set_updated_at on public.running_bills;
create trigger trg_running_bills_set_updated_at
  before update on public.running_bills
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_running_bills_audit on public.running_bills;
create trigger trg_running_bills_audit
  after insert or update or delete on public.running_bills
  for each row
  execute function public.log_audit();

create table if not exists public.boq_progress (
  id uuid primary key default gen_random_uuid(),
  boq_item_id uuid not null references public.boq_items(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  period_label text not null check (char_length(trim(period_label)) > 0),
  period_date date not null default current_date,
  proposed_qty numeric(14,4) not null default 0.0000 check (proposed_qty >= 0),
  certified_qty numeric(14,4) not null default 0.0000 check (certified_qty >= 0),
  status text not null default 'Submitted' check (status in ('Submitted', 'Certified', 'Billed')),
  submitted_by uuid references auth.users(id),
  certified_by uuid references auth.users(id),
  running_bill_id uuid references public.running_bills(id) on delete set null,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index if not exists idx_boq_progress_item on public.boq_progress (boq_item_id, period_date desc) where archived_at is null;
create index if not exists idx_boq_progress_project on public.boq_progress (project_id, status) where archived_at is null;

alter table public.boq_progress enable row level security;

drop policy if exists "boq_progress_select_assigned" on public.boq_progress;
create policy "boq_progress_select_assigned"
  on public.boq_progress
  for select
  to authenticated
  using (public.is_assigned_to_project(project_id));

drop policy if exists "boq_progress_insert_site_or_admin" on public.boq_progress;
create policy "boq_progress_insert_site_or_admin"
  on public.boq_progress
  for insert
  to authenticated
  with check (
    public.is_owner_or_manager()
    or (
      (public.is_site_engineer() or public.is_designer())
      and public.is_assigned_to_project(project_id)
      and status = 'Submitted'
      and certified_qty = 0
    )
  );

drop policy if exists "boq_progress_update_admin_or_pending_submitter" on public.boq_progress;
create policy "boq_progress_update_admin_or_pending_submitter"
  on public.boq_progress
  for update
  to authenticated
  using (
    public.is_owner_or_manager()
    or (
      (public.is_site_engineer() or public.is_designer())
      and public.is_assigned_to_project(project_id)
      and status = 'Submitted'
    )
  )
  with check (
    public.is_owner_or_manager()
    or (
      (public.is_site_engineer() or public.is_designer())
      and public.is_assigned_to_project(project_id)
      and status = 'Submitted'
      and certified_qty = 0
    )
  );

drop trigger if exists trg_boq_progress_set_updated_at on public.boq_progress;
create trigger trg_boq_progress_set_updated_at
  before update on public.boq_progress
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_boq_progress_audit on public.boq_progress;
create trigger trg_boq_progress_audit
  after insert or update or delete on public.boq_progress
  for each row
  execute function public.log_audit();

-- ============================================================================
-- 6. Views (SQL Totals, Margins & Site-Engineer Zero-Money Quantities View)
-- ============================================================================
create or replace view public.estimate_client_summaries
with (security_invoker = true) as
select
  e.id as estimate_id,
  e.project_id,
  e.version,
  e.title,
  e.status,
  coalesce(sum(el.line_amount), 0.00)::numeric(12,2) as subtotal,
  round(coalesce(sum(el.line_amount), 0.00) * (e.overhead_pct / 100.0), 2)::numeric(12,2) as overhead_amount,
  round(coalesce(sum(el.line_amount), 0.00) * (e.profit_pct / 100.0), 2)::numeric(12,2) as profit_amount,
  round(coalesce(sum(el.line_amount), 0.00) * (e.contingency_pct / 100.0), 2)::numeric(12,2) as contingency_amount,
  round(coalesce(sum(el.line_amount), 0.00) * (e.escalation_pct / 100.0), 2)::numeric(12,2) as escalation_amount,
  round(
    coalesce(sum(el.line_amount), 0.00) * (
      1 + (e.overhead_pct + e.profit_pct + e.contingency_pct + e.escalation_pct) / 100.0
    ),
    2
  )::numeric(12,2) as grand_total,
  count(el.id) as line_count
from public.estimates e
left join public.estimate_lines el on el.estimate_id = e.id and el.archived_at is null
where e.archived_at is null
group by e.id;

grant select on public.estimate_client_summaries to authenticated;

-- Admin-only cost & margin view (zero leakage to Designer or Site Engineer)
create or replace view public.estimate_margin_summaries
with (security_invoker = true) as
select
  cs.estimate_id,
  cs.project_id,
  cs.subtotal,
  cs.grand_total,
  coalesce(sum(round(el.quantity * coalesce(elc.unit_cost, 0.00), 2)), 0.00)::numeric(12,2) as total_cost,
  (cs.grand_total - coalesce(sum(round(el.quantity * coalesce(elc.unit_cost, 0.00), 2)), 0.00))::numeric(12,2) as margin_amount,
  case
    when cs.grand_total > 0 then
      round(
        ((cs.grand_total - coalesce(sum(round(el.quantity * coalesce(elc.unit_cost, 0.00), 2)), 0.00)) / cs.grand_total) * 100.0,
        2
      )
    else 0.00
  end as margin_pct
from public.estimate_client_summaries cs
left join public.estimate_lines el on el.estimate_id = cs.estimate_id and el.archived_at is null
left join public.estimate_line_costs elc on elc.estimate_line_id = el.id and elc.archived_at is null
where public.is_owner_or_manager()
group by cs.estimate_id, cs.project_id, cs.subtotal, cs.grand_total;

grant select on public.estimate_margin_summaries to authenticated;

create or replace view public.boq_summaries
with (security_invoker = true) as
select
  b.id as boq_id,
  b.project_id,
  b.version,
  b.title,
  b.status,
  count(bi.id) as item_count,
  coalesce(sum(bi.amount), 0.00)::numeric(12,2) as total_amount,
  coalesce(sum(case when bi.is_variation then bi.amount else 0.00 end), 0.00)::numeric(12,2) as variation_amount,
  count(*) filter (where bi.needs_review) as needs_review_count
from public.boqs b
left join public.boq_items bi on bi.boq_id = b.id and bi.archived_at is null
where b.archived_at is null
group by b.id;

grant select on public.boq_summaries to authenticated;

-- Zero-money quantity-only BOQ view for Site Engineers (definer executes read, scoped by is_assigned_to_project)
create or replace view public.site_engineer_boq_items as
select
  bi.id,
  bi.boq_id,
  b.version as boq_version,
  b.title as boq_title,
  b.status as boq_status,
  bi.project_id,
  bi.section_code,
  bi.item_code,
  bi.description,
  bi.room_id,
  bi.kind,
  bi.source,
  bi.is_variation,
  bi.needs_review,
  bi.unit,
  bi.quantity,
  coalesce((
    select sum(bp.proposed_qty)
    from public.boq_progress bp
    where bp.boq_item_id = bi.id and bp.archived_at is null
  ), 0.0000)::numeric(14,4) as proposed_qty_total,
  coalesce((
    select sum(bp.certified_qty)
    from public.boq_progress bp
    where bp.boq_item_id = bi.id and bp.archived_at is null
  ), 0.0000)::numeric(14,4) as certified_qty_total,
  bi.sort_order
from public.boq_items bi
join public.boqs b on b.id = bi.boq_id
where bi.archived_at is null
  and b.archived_at is null
  and public.is_assigned_to_project(bi.project_id);

grant select on public.site_engineer_boq_items to authenticated;

-- ============================================================================
-- 7. Lifecycle Freeze, Revision Propagation & Business Logic Triggers
-- ============================================================================
create or replace function public.freeze_issued_estimate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if tg_table_name = 'estimates' then
    if old.status <> 'Draft' then
      -- Only allow archiving or marking Issued -> Superseded
      if new.status = 'Superseded' and old.status = 'Issued' and new.archived_at is not distinct from old.archived_at then
        return new;
      end if;
      if new.archived_at is distinct from old.archived_at then
        return new;
      end if;
      raise exception 'Estimate v% is % and cannot be edited; duplicate it as a new Draft version.', old.version, old.status;
    end if;
    if new.status = 'Issued' and old.status = 'Draft' then
      new.issued_at := coalesce(new.issued_at, timezone('utc', now()));
    end if;
    return new;
  end if;

  if tg_table_name = 'estimate_lines' then
    select status into v_status from public.estimates where id = coalesce(new.estimate_id, old.estimate_id);
  else
    select e.status
    into v_status
    from public.estimate_lines el
    join public.estimates e on e.id = el.estimate_id
    where el.id = coalesce(new.estimate_line_id, old.estimate_line_id);
  end if;

  if v_status is distinct from 'Draft' then
    raise exception 'Cannot modify lines of an % estimate; duplicate it as a new Draft version.', coalesce(v_status, 'locked');
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_estimates_freeze on public.estimates;
create trigger trg_estimates_freeze
  before update on public.estimates
  for each row
  execute function public.freeze_issued_estimate();

drop trigger if exists trg_estimate_lines_freeze on public.estimate_lines;
create trigger trg_estimate_lines_freeze
  before insert or update or delete on public.estimate_lines
  for each row
  execute function public.freeze_issued_estimate();

drop trigger if exists trg_estimate_line_costs_freeze on public.estimate_line_costs;
create trigger trg_estimate_line_costs_freeze
  before insert or update or delete on public.estimate_line_costs
  for each row
  execute function public.freeze_issued_estimate();

create or replace function public.freeze_issued_boq()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_allow_refresh text := current_setting('app.allow_takeoff_refresh', true);
begin
  if tg_table_name = 'boqs' then
    if old.status <> 'Draft' then
      if new.status = 'Superseded' and old.status = 'Issued' and new.archived_at is not distinct from old.archived_at then
        return new;
      end if;
      if new.archived_at is distinct from old.archived_at then
        return new;
      end if;
      raise exception 'BOQ v% is % and locked; add variation lines or create a new version.', old.version, old.status;
    end if;
    if new.status = 'Issued' and old.status = 'Draft' then
      new.issued_at := coalesce(new.issued_at, timezone('utc', now()));
    end if;
    return new;
  end if;

  select status into v_status from public.boqs where id = coalesce(new.boq_id, old.boq_id);
  if v_status = 'Draft' or coalesce(v_allow_refresh, 'off') = 'on' then
    return coalesce(new, old);
  end if;

  -- On Issued BOQs, allow adding/updating explicit Variation lines only
  if tg_op in ('INSERT', 'UPDATE') and coalesce(new.is_variation, false) = true then
    return new;
  end if;

  -- Allow marking/clearing needs_review via drawing superseding triggers
  if tg_op = 'UPDATE' and new.quantity = old.quantity and new.unit_rate = old.unit_rate and new.description = old.description then
    return new;
  end if;

  raise exception 'Issued BOQ items are locked; create a variation item or new BOQ version.';
end;
$$;

drop trigger if exists trg_boqs_freeze on public.boqs;
create trigger trg_boqs_freeze
  before update on public.boqs
  for each row
  execute function public.freeze_issued_boq();

drop trigger if exists trg_boq_items_freeze on public.boq_items;
create trigger trg_boq_items_freeze
  before insert or update or delete on public.boq_items
  for each row
  execute function public.freeze_issued_boq();

create or replace function public.propagate_drawing_revision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.supersedes_drawing_id is not null then
    update public.drawings
    set status = 'Superseded', superseded_by = new.id
    where id = new.supersedes_drawing_id;

    update public.takeoff_measurements
    set needs_review = true
    where drawing_id = new.supersedes_drawing_id
      and archived_at is null;

    update public.boq_items
    set needs_review = true
    where takeoff_id in (
      select id from public.takeoff_measurements where drawing_id = new.supersedes_drawing_id
    )
      and archived_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_drawings_propagate_revision on public.drawings;
create trigger trg_drawings_propagate_revision
  after insert on public.drawings
  for each row
  execute function public.propagate_drawing_revision();

-- ============================================================================
-- 8. RPC Functions (Seed Rooms, Diff, Estimate->BOQ->Proposal, Takeoff Refresh, Running Bills)
-- ============================================================================
create or replace function public.seed_takeoff_from_rooms(p_project_id uuid, p_drawing_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room record;
  v_inserted integer := 0;
begin
  if not (public.is_owner_or_manager() or (public.is_designer() and public.is_assigned_to_project(p_project_id))) then
    raise exception 'Permission denied to seed takeoff';
  end if;

  for v_room in
    select id, name, floor_sq_ft, wall_sq_ft
    from public.rooms
    where project_id = p_project_id
      and archived_at is null
  loop
    if not exists (
      select 1 from public.takeoff_measurements tm
      where tm.drawing_id = p_drawing_id
        and tm.room_id = v_room.id
        and tm.archived_at is null
    ) then
      insert into public.takeoff_measurements (
        drawing_id, project_id, page_number, room_id, kind, label, trade, unit, raw_quantity, waste_pct, notes, created_by
      ) values (
        p_drawing_id,
        p_project_id,
        1,
        v_room.id,
        'polygon',
        v_room.name || ' — Floor Area',
        'Flooring',
        'sq ft',
        coalesce(v_room.floor_sq_ft, 0),
        10.00,
        'Auto-seeded from Site Visit room measurement (Wall area: ' || coalesce(v_room.wall_sq_ft, 0) || ' sq ft)',
        auth.uid()
      );
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return v_inserted;
end;
$$;

revoke all on function public.seed_takeoff_from_rooms(uuid, uuid) from public;
grant execute on function public.seed_takeoff_from_rooms(uuid, uuid) to authenticated;

create or replace function public.compare_estimates(p_estimate_a uuid, p_estimate_b uuid)
returns table (
  section_name text,
  description text,
  unit text,
  diff_status text,
  qty_a numeric(14,4),
  qty_b numeric(14,4),
  rate_a numeric(12,2),
  rate_b numeric(12,2),
  amount_a numeric(12,2),
  amount_b numeric(12,2),
  delta_amount numeric(12,2)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_proj_a uuid;
  v_proj_b uuid;
begin
  select project_id into v_proj_a from public.estimates where id = p_estimate_a;
  select project_id into v_proj_b from public.estimates where id = p_estimate_b;

  if not (
    (public.is_owner_or_manager() or (public.is_designer() and public.is_assigned_to_project(v_proj_a)))
    and (public.is_owner_or_manager() or (public.is_designer() and public.is_assigned_to_project(v_proj_b)))
  ) then
    raise exception 'Permission denied to compare estimates';
  end if;

  return query
  with a_lines as (
    select
      el.section_name,
      el.description,
      el.unit,
      sum(el.quantity) as qty,
      max(el.client_rate) as rate,
      sum(el.line_amount) as amt
    from public.estimate_lines el
    where el.estimate_id = p_estimate_a and el.archived_at is null
    group by el.section_name, el.description, el.unit
  ),
  b_lines as (
    select
      el.section_name,
      el.description,
      el.unit,
      sum(el.quantity) as qty,
      max(el.client_rate) as rate,
      sum(el.line_amount) as amt
    from public.estimate_lines el
    where el.estimate_id = p_estimate_b and el.archived_at is null
    group by el.section_name, el.description, el.unit
  )
  select
    coalesce(b.section_name, a.section_name) as section_name,
    coalesce(b.description, a.description) as description,
    coalesce(b.unit, a.unit) as unit,
    case
      when a.description is null then 'added'
      when b.description is null then 'removed'
      when a.qty <> b.qty or a.rate <> b.rate then 'changed'
      else 'unchanged'
    end as diff_status,
    coalesce(a.qty, 0.0000)::numeric(14,4) as qty_a,
    coalesce(b.qty, 0.0000)::numeric(14,4) as qty_b,
    coalesce(a.rate, 0.00)::numeric(12,2) as rate_a,
    coalesce(b.rate, 0.00)::numeric(12,2) as rate_b,
    coalesce(a.amt, 0.00)::numeric(12,2) as amount_a,
    coalesce(b.amt, 0.00)::numeric(12,2) as amount_b,
    (coalesce(b.amt, 0.00) - coalesce(a.amt, 0.00))::numeric(12,2) as delta_amount
  from a_lines a
  full outer join b_lines b
    on lower(a.section_name) = lower(b.section_name)
   and lower(a.description) = lower(b.description)
   and lower(a.unit) = lower(b.unit)
  order by section_name, description;
end;
$$;

revoke all on function public.compare_estimates(uuid, uuid) from public;
grant execute on function public.compare_estimates(uuid, uuid) to authenticated;

create or replace function public.estimate_to_boq(p_estimate_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_est public.estimates%rowtype;
  v_next_ver integer;
  v_boq_id uuid;
  v_multiplier numeric(10,6);
  v_idx integer := 0;
  v_line record;
begin
  select * into v_est from public.estimates where id = p_estimate_id and archived_at is null;
  if not found then
    raise exception 'Estimate not found';
  end if;

  if not (public.is_owner_or_manager() or (public.is_designer() and public.is_assigned_to_project(v_est.project_id))) then
    raise exception 'Permission denied to convert estimate to BOQ';
  end if;

  select coalesce(max(version), 0) + 1 into v_next_ver
  from public.boqs
  where project_id = v_est.project_id and archived_at is null;

  insert into public.boqs (project_id, estimate_id, version, title, status, created_by)
  values (v_est.project_id, v_est.id, v_next_ver, v_est.title || ' — BOQ v' || v_next_ver, 'Draft', auth.uid())
  returning id into v_boq_id;

  v_multiplier := 1 + (v_est.overhead_pct + v_est.profit_pct + v_est.contingency_pct + v_est.escalation_pct) / 100.0;

  for v_line in
    select *
    from public.estimate_lines
    where estimate_id = v_est.id and archived_at is null
    order by sort_order, created_at
  loop
    v_idx := v_idx + 1;
    insert into public.boq_items (
      boq_id, project_id, section_code, item_code, description, room_id, takeoff_id,
      kind, source, is_variation, unit, quantity, unit_rate, taxable, sort_order, created_by
    ) values (
      v_boq_id,
      v_est.project_id,
      left(coalesce(nullif(trim(v_line.section_name), ''), '01'), 20),
      lpad(((v_idx - 1) / 100 + 1)::text, 2, '0') || '.' || lpad(v_idx::text, 3, '0'),
      v_line.description,
      v_line.room_id,
      v_line.takeoff_id,
      case when v_line.product_id is not null then 'supply' else 'work' end,
      'estimate',
      false,
      v_line.unit,
      v_line.quantity,
      round(v_line.client_rate * v_multiplier, 2),
      v_line.taxable,
      v_idx,
      auth.uid()
    );
  end loop;

  return v_boq_id;
end;
$$;

revoke all on function public.estimate_to_boq(uuid) from public;
grant execute on function public.estimate_to_boq(uuid) to authenticated;

create or replace function public.boq_to_proposal(p_boq_id uuid, p_proposal_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_boq public.boqs%rowtype;
  v_proj public.projects%rowtype;
  v_prop_id uuid := p_proposal_id;
  v_next_ver integer;
  v_item record;
  v_sort integer := 0;
begin
  select * into v_boq from public.boqs where id = p_boq_id and archived_at is null;
  if not found then
    raise exception 'BOQ not found';
  end if;

  if not (public.is_owner_or_manager() or (public.is_designer() and public.is_assigned_to_project(v_boq.project_id))) then
    raise exception 'Permission denied to export BOQ to proposal';
  end if;

  select * into v_proj from public.projects where id = v_boq.project_id;

  if v_prop_id is null then
    select coalesce(max(version), 0) + 1 into v_next_ver
    from public.proposals
    where project_id = v_boq.project_id and archived_at is null;

    insert into public.proposals (project_id, version, title, status, created_by)
    values (v_boq.project_id, v_next_ver, v_boq.title, 'Draft', auth.uid())
    returning id into v_prop_id;
  end if;

  for v_item in
    select *
    from public.boq_items
    where boq_id = v_boq.id and archived_at is null
    order by sort_order, created_at
  loop
    v_sort := v_sort + 1;
    insert into public.proposal_items (
      proposal_id, kind, room_id, description, quantity, unit, unit_price, markup_percent, taxable, sort_order, created_by
    ) values (
      v_prop_id,
      case when v_item.kind = 'supply' then 'product' else 'service' end,
      v_item.room_id,
      v_item.item_code || ' — ' || v_item.description,
      round(v_item.quantity, 2),
      v_item.unit,
      v_item.unit_rate,
      0.00,
      v_item.taxable,
      v_sort,
      auth.uid()
    );
  end loop;

  return v_prop_id;
end;
$$;

revoke all on function public.boq_to_proposal(uuid, uuid) from public;
grant execute on function public.boq_to_proposal(uuid, uuid) to authenticated;

create or replace function public.refresh_boq_from_takeoff(p_boq_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_boq public.boqs%rowtype;
  v_updated integer := 0;
begin
  select * into v_boq from public.boqs where id = p_boq_id and archived_at is null;
  if not found then
    raise exception 'BOQ not found';
  end if;

  if not (public.is_owner_or_manager() or (public.is_designer() and public.is_assigned_to_project(v_boq.project_id))) then
    raise exception 'Permission denied to refresh BOQ';
  end if;

  perform set_config('app.allow_takeoff_refresh', 'on', true);

  update public.boq_items bi
  set
    quantity = tm.final_quantity,
    needs_review = false
  from public.takeoff_measurements tm
  where bi.boq_id = p_boq_id
    and bi.takeoff_id = tm.id
    and bi.archived_at is null
    and tm.archived_at is null;

  get diagnostics v_updated = row_count;
  perform set_config('app.allow_takeoff_refresh', 'off', true);

  return v_updated;
end;
$$;

revoke all on function public.refresh_boq_from_takeoff(uuid) from public;
grant execute on function public.refresh_boq_from_takeoff(uuid) to authenticated;

create or replace function public.generate_running_bill(
  p_project_id uuid,
  p_boq_id uuid,
  p_period_label text,
  p_retention_pct numeric default 5.00,
  p_advance_recovery numeric default 0.00
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_gross numeric(12,2);
  v_prev_billed numeric(12,2);
  v_this_bill numeric(12,2);
  v_ret_amt numeric(12,2);
  v_adv numeric(12,2) := round(coalesce(p_advance_recovery, 0.00), 2);
  v_net numeric(12,2);
  v_next_seq integer;
  v_bill_num text;
  v_inv_num text;
  v_invoice_id uuid;
  v_bill_id uuid;
begin
  if not public.is_owner_or_manager() then
    raise exception 'Only Owner or Manager can generate Running Bills';
  end if;

  select coalesce(sum(round(bp.certified_qty * bi.unit_rate, 2)), 0.00)
  into v_gross
  from public.boq_progress bp
  join public.boq_items bi on bi.id = bp.boq_item_id
  where bp.project_id = p_project_id
    and bi.boq_id = p_boq_id
    and bp.archived_at is null
    and bi.archived_at is null
    and bp.status in ('Certified', 'Billed');

  select coalesce(sum(this_bill_amount), 0.00)
  into v_prev_billed
  from public.running_bills
  where project_id = p_project_id
    and boq_id = p_boq_id
    and archived_at is null;

  v_this_bill := round(greatest(v_gross - v_prev_billed, 0.00), 2);
  if v_this_bill <= 0 then
    raise exception 'No unbilled certified BOQ progress available for this Running Bill.';
  end if;

  v_ret_amt := round(v_this_bill * (coalesce(p_retention_pct, 0.00) / 100.0), 2);
  v_net := round(greatest(v_this_bill - v_ret_amt - v_adv, 0.00), 2);

  select count(*) + 1 into v_next_seq
  from public.running_bills
  where project_id = p_project_id;

  v_bill_num := 'RA-' || lpad(v_next_seq::text, 2, '0');
  v_inv_num := public.generate_invoice_number();

  insert into public.invoices (
    project_id, invoice_number, status, due_date, notes, created_by
  ) values (
    p_project_id,
    v_inv_num,
    'Draft',
    current_date + 14,
    'Running Bill ' || v_bill_num || ' (' || trim(p_period_label) || ')',
    auth.uid()
  )
  returning id into v_invoice_id;

  insert into public.invoice_items (
    invoice_id, description, quantity, unit_price, taxable, created_by
  ) values (
    v_invoice_id,
    'BOQ Certified Work — ' || v_bill_num || ' (' || trim(p_period_label) || ')',
    1.00,
    v_this_bill,
    true,
    auth.uid()
  );

  if v_ret_amt > 0 then
    insert into public.invoice_items (
      invoice_id, description, quantity, unit_price, taxable, created_by
    ) values (
      v_invoice_id,
      'Less: Retention (' || round(p_retention_pct, 2) || '%)',
      1.00,
      -v_ret_amt,
      false,
      auth.uid()
    );
  end if;

  if v_adv > 0 then
    insert into public.invoice_items (
      invoice_id, description, quantity, unit_price, taxable, created_by
    ) values (
      v_invoice_id,
      'Less: Advance Recovery',
      1.00,
      -v_adv,
      false,
      auth.uid()
    );
  end if;

  perform public.recalculate_invoice_totals(v_invoice_id);

  insert into public.running_bills (
    project_id, boq_id, bill_number, period_label,
    gross_amount, previous_billed_amount, this_bill_amount,
    retention_pct, retention_amount, advance_recovery_amount, net_payable,
    invoice_id, created_by
  ) values (
    p_project_id, p_boq_id, v_bill_num, trim(p_period_label),
    v_gross, v_prev_billed, v_this_bill,
    coalesce(p_retention_pct, 0.00), v_ret_amt, v_adv, v_net,
    v_invoice_id, auth.uid()
  )
  returning id into v_bill_id;

  update public.boq_progress bp
  set status = 'Billed', running_bill_id = v_bill_id
  from public.boq_items bi
  where bp.boq_item_id = bi.id
    and bp.project_id = p_project_id
    and bi.boq_id = p_boq_id
    and bp.status = 'Certified'
    and bp.archived_at is null;

  return jsonb_build_object(
    'running_bill_id', v_bill_id,
    'bill_number', v_bill_num,
    'invoice_id', v_invoice_id,
    'invoice_number', v_inv_num,
    'net_payable', v_net
  );
end;
$$;

revoke all on function public.generate_running_bill(uuid, uuid, text, numeric, numeric) from public;
grant execute on function public.generate_running_bill(uuid, uuid, text, numeric, numeric) to authenticated;
