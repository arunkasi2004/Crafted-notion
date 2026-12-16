-- Phase 3 Migration 12: Mood boards, selections, purchase orders, PO lines, and deliveries

create table public.boards (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  title text not null check (char_length(trim(title)) > 0),
  notes text,
  swatches jsonb not null default '[]'::jsonb,
  secret_token text not null unique default encode(gen_random_bytes(24), 'hex') check (char_length(secret_token) >= 32),
  token_expires_at timestamptz,
  token_revoked_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_boards_project on public.boards (project_id) where archived_at is null;
create index idx_boards_token on public.boards (secret_token);

alter table public.boards enable row level security;

create policy "boards_owner_or_designer"
  on public.boards
  for all
  to authenticated
  using (public.is_owner_or_designer() and public.can_access_project(project_id))
  with check (public.is_owner_or_designer() and public.can_access_project(project_id));

create trigger trg_boards_set_updated_at
  before update on public.boards
  for each row
  execute function public.set_updated_at();

create trigger trg_boards_audit
  after insert or update or delete on public.boards
  for each row
  execute function public.log_audit();

-- Selections
create table public.selections (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  quantity numeric(10,2) not null default 1.00 check (quantity >= 0),
  status text not null default 'Proposed' check (
    status in ('Proposed', 'Client approved', 'Ordered', 'Delivered', 'Installed')
  ),
  change_rounds integer not null default 0 check (change_rounds >= 0),
  client_comment text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_selections_board on public.selections (board_id) where archived_at is null;
create index idx_selections_project on public.selections (project_id, status) where archived_at is null;

alter table public.selections enable row level security;

create policy "selections_select_scoped"
  on public.selections
  for select
  to authenticated
  using (
    (public.is_owner_or_designer() and public.can_access_project(project_id))
    or public.current_user_role() = 'procurement'
  );

create policy "selections_write_owner_or_designer"
  on public.selections
  for all
  to authenticated
  using (public.is_owner_or_designer() and public.can_access_project(project_id))
  with check (public.is_owner_or_designer() and public.can_access_project(project_id));

create policy "selections_update_procurement_status"
  on public.selections
  for update
  to authenticated
  using (public.current_user_role() = 'procurement')
  with check (public.current_user_role() = 'procurement');

create trigger trg_selections_set_updated_at
  before update on public.selections
  for each row
  execute function public.set_updated_at();

create trigger trg_selections_audit
  after insert or update or delete on public.selections
  for each row
  execute function public.log_audit();

-- Purchase Orders (trade costs restricted to Owner & Procurement)
create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  vendor_id uuid not null references public.vendors(id),
  po_number text not null unique,
  status text not null default 'Draft' check (
    status in ('Draft', 'Sent', 'Confirmed', 'Shipped', 'Delivered', 'Closed')
  ),
  expected_delivery_date date,
  total_cost numeric(12,2) not null default 0.00 check (total_cost >= 0),
  payment_status text not null default 'Unpaid' check (payment_status in ('Unpaid', 'Paid')),
  paid_at date,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_purchase_orders_project on public.purchase_orders (project_id) where archived_at is null;
create index idx_purchase_orders_delivery on public.purchase_orders (expected_delivery_date) where archived_at is null;

alter table public.purchase_orders enable row level security;

create policy "purchase_orders_owner_or_procurement"
  on public.purchase_orders
  for all
  to authenticated
  using (public.is_owner_or_procurement())
  with check (public.is_owner_or_procurement());

create trigger trg_purchase_orders_set_updated_at
  before update on public.purchase_orders
  for each row
  execute function public.set_updated_at();

create trigger trg_purchase_orders_audit
  after insert or update or delete on public.purchase_orders
  for each row
  execute function public.log_audit();

-- PO Lines (Owner & Procurement ONLY)
create table public.po_lines (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  selection_id uuid references public.selections(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  room_id uuid references public.rooms(id) on delete set null,
  description text not null check (char_length(trim(description)) > 0),
  quantity numeric(10,2) not null default 1.00 check (quantity > 0),
  unit text not null default 'piece',
  unit_cost numeric(12,2) not null default 0.00 check (unit_cost >= 0),
  line_total numeric(12,2) generated always as (round(quantity * unit_cost, 2)) stored,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_po_lines_po on public.po_lines (po_id) where archived_at is null;

alter table public.po_lines enable row level security;

create policy "po_lines_owner_or_procurement"
  on public.po_lines
  for all
  to authenticated
  using (public.is_owner_or_procurement())
  with check (public.is_owner_or_procurement());

create trigger trg_po_lines_set_updated_at
  before update on public.po_lines
  for each row
  execute function public.set_updated_at();

create trigger trg_po_lines_audit
  after insert or update or delete on public.po_lines
  for each row
  execute function public.log_audit();

-- Deliveries (visible to Owner, Procurement, and accessible Project Designers)
create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  expected_date date,
  actual_date date,
  received_by uuid references auth.users(id),
  damage_notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_deliveries_po on public.deliveries (po_id);
create index idx_deliveries_expected on public.deliveries (expected_date) where actual_date is null and archived_at is null;

alter table public.deliveries enable row level security;

create or replace function public.can_read_delivery(p_po_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner_or_procurement()
    or exists (
      select 1 from public.purchase_orders po
      where po.id = p_po_id
        and po.project_id is not null
        and public.can_access_project(po.project_id)
    );
$$;

revoke all on function public.can_read_delivery(uuid) from public;
grant execute on function public.can_read_delivery(uuid) to authenticated;

create policy "deliveries_select_scoped"
  on public.deliveries
  for select
  to authenticated
  using (public.can_read_delivery(po_id));

create policy "deliveries_write_owner_or_procurement"
  on public.deliveries
  for all
  to authenticated
  using (public.is_owner_or_procurement())
  with check (public.is_owner_or_procurement());

create trigger trg_deliveries_set_updated_at
  before update on public.deliveries
  for each row
  execute function public.set_updated_at();

create trigger trg_deliveries_audit
  after insert or update or delete on public.deliveries
  for each row
  execute function public.log_audit();

-- Cost-free summary view so Designers see PO statuses & due dates on Projects > Orders and Today without reading trade costs
create or replace view public.project_order_summaries as
select
  po.id,
  po.project_id,
  po.vendor_id,
  v.name as vendor_name,
  po.po_number,
  po.status,
  po.expected_delivery_date,
  (
    select count(*)::integer
    from public.po_lines pl
    where pl.po_id = po.id
      and pl.archived_at is null
  ) as item_count,
  po.created_at
from public.purchase_orders po
left join public.vendors v on v.id = po.vendor_id
where po.archived_at is null
  and (
    public.is_owner_or_procurement()
    or (po.project_id is not null and public.can_access_project(po.project_id))
  );

revoke all on public.project_order_summaries from anon;
grant select on public.project_order_summaries to authenticated;
