-- Phase 2 Migration 9: Projects, Proposal Templates, Proposals (split client prices & owner costs), Signatures, Base Invoices, Settings extensions

alter table public.settings
  add column if not exists office_hours jsonb not null default '{"start":"10:00","end":"19:00"}'::jsonb,
  add column if not exists digest_time text not null default '10:00',
  add column if not exists measurement_unit text not null default 'sqft' check (measurement_unit in ('sqft', 'sqm'));

-- Projects table
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  client_id uuid references public.clients(id),
  site_address text,
  project_type text not null default 'Full Home Interior',
  stage text not null default 'Design' check (
    stage in ('Design', 'Approval', 'Procurement', 'Installation', 'Handover', 'Closed')
  ),
  stage_entered_at timestamptz not null default timezone('utc', now()),
  size text check (size is null or size in ('Small', 'Medium', 'Large')),
  start_date date,
  target_date date,
  budget numeric(12,2) not null default 0.00 check (budget >= 0),
  owner_id uuid references public.profiles(id),
  member_ids uuid[] not null default '{}',
  lead_id uuid references public.leads(id),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_projects_client on public.projects (client_id);
create index idx_projects_owner on public.projects (owner_id);
create index idx_projects_stage on public.projects (stage) where archived_at is null;

alter table public.projects enable row level security;

-- Wire foreign keys back from Phase 1/2 tables
alter table public.leads
  add constraint fk_leads_project foreign key (project_id) references public.projects(id);

alter table public.site_visits
  add constraint fk_site_visits_project foreign key (project_id) references public.projects(id) on delete cascade;

alter table public.rooms
  add constraint fk_rooms_project foreign key (project_id) references public.projects(id) on delete cascade;

create or replace function public.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or exists (
      select 1
      from public.projects pr
      where pr.id = p_project_id
        and (
          (
            public.current_user_role() = 'designer'
            and (pr.owner_id = auth.uid() or auth.uid() = any(coalesce(pr.member_ids, '{}')))
          )
          or public.current_user_role() = 'procurement'
        )
    );
$$;

revoke all on function public.can_access_project(uuid) from public;
grant execute on function public.can_access_project(uuid) to authenticated;

create policy "projects_select_scoped"
  on public.projects
  for select
  to authenticated
  using (public.can_access_project(id));

create policy "projects_insert_owner_or_designer"
  on public.projects
  for insert
  to authenticated
  with check (public.is_owner_or_designer());

create policy "projects_update_owner_or_designer"
  on public.projects
  for update
  to authenticated
  using (
    public.is_owner()
    or (
      public.current_user_role() = 'designer'
      and (owner_id = auth.uid() or auth.uid() = any(coalesce(member_ids, '{}')))
    )
  )
  with check (public.is_owner_or_designer());

create trigger trg_projects_set_updated_at
  before update on public.projects
  for each row
  execute function public.set_updated_at();

create trigger trg_projects_audit
  after insert or update or delete on public.projects
  for each row
  execute function public.log_audit();

-- Project stage history
create table public.project_stage_history (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  entered_at timestamptz not null default timezone('utc', now()),
  left_at timestamptz,
  changed_by uuid references auth.users(id),
  duration_seconds integer generated always as (
    case
      when left_at is not null
        then greatest(0, extract(epoch from (left_at - entered_at))::integer)
      else null
    end
  ) stored,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.project_stage_history enable row level security;
revoke insert, update, delete on public.project_stage_history from anon, authenticated;

create policy "project_stage_history_select_scoped"
  on public.project_stage_history
  for select
  to authenticated
  using (public.can_access_project(project_id));

create or replace function public.log_project_stage_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
begin
  v_actor := coalesce(auth.uid(), new.created_by);

  if tg_op = 'INSERT' then
    insert into public.project_stage_history (project_id, from_stage, to_stage, entered_at, changed_by, created_by)
    values (new.id, null, new.stage, new.stage_entered_at, v_actor, v_actor);
    return new;
  elsif tg_op = 'UPDATE' and new.stage is distinct from old.stage then
    update public.project_stage_history
    set left_at = timezone('utc', now())
    where project_id = new.id
      and left_at is null;

    insert into public.project_stage_history (project_id, from_stage, to_stage, entered_at, changed_by, created_by)
    values (new.id, old.stage, new.stage, timezone('utc', now()), v_actor, v_actor);
    return new;
  end if;

  return new;
end;
$$;

create trigger trg_projects_stage_history
  after insert or update of stage on public.projects
  for each row
  execute function public.log_project_stage_change();

-- Proposal templates (one default per project size)
create table public.proposal_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  project_size text not null check (project_size in ('Small', 'Medium', 'Large')),
  default_terms text not null,
  default_payment_schedule jsonb not null default '[]'::jsonb,
  default_items jsonb not null default '[]'::jsonb,
  is_default boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.proposal_templates enable row level security;

create policy "proposal_templates_select_owner_or_designer"
  on public.proposal_templates
  for select
  to authenticated
  using (public.is_owner_or_designer() and archived_at is null);

create policy "proposal_templates_write_owner"
  on public.proposal_templates
  for all
  to authenticated
  using (public.is_owner())
  with check (public.is_owner());

create trigger trg_proposal_templates_set_updated_at
  before update on public.proposal_templates
  for each row
  execute function public.set_updated_at();

-- Proposals (client-facing header; secret_token >= 32 chars)
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  lead_id uuid references public.leads(id),
  version integer not null default 1 check (version >= 1),
  parent_proposal_id uuid references public.proposals(id),
  status text not null default 'Draft' check (
    status in ('Draft', 'Sent', 'Accepted', 'Declined', 'Superseded')
  ),
  template_id uuid references public.proposal_templates(id),
  title text not null check (char_length(trim(title)) > 0),
  secret_token text not null unique default encode(gen_random_bytes(24), 'hex') check (char_length(secret_token) >= 32),
  token_expires_at timestamptz,
  token_revoked_at timestamptz,
  sent_at timestamptz,
  deposit_type text not null default 'percent' check (deposit_type in ('percent', 'flat')),
  deposit_value numeric(12,2) not null default 50.00 check (deposit_value >= 0),
  payment_schedule jsonb not null default '[]'::jsonb,
  terms text,
  subtotal numeric(12,2) not null default 0.00,
  tax_amount numeric(12,2) not null default 0.00,
  total_amount numeric(12,2) not null default 0.00,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_proposals_project on public.proposals (project_id);
create index idx_proposals_token on public.proposals (secret_token);

alter table public.proposals enable row level security;

create policy "proposals_select_owner_or_designer"
  on public.proposals
  for select
  to authenticated
  using (public.is_owner_or_designer() and public.can_access_project(project_id));

create policy "proposals_insert_owner_or_designer"
  on public.proposals
  for insert
  to authenticated
  with check (public.is_owner_or_designer() and public.can_access_project(project_id));

create policy "proposals_update_owner_or_designer"
  on public.proposals
  for update
  to authenticated
  using (public.is_owner_or_designer() and public.can_access_project(project_id))
  with check (public.is_owner_or_designer() and public.can_access_project(project_id));

create trigger trg_proposals_set_updated_at
  before update on public.proposals
  for each row
  execute function public.set_updated_at();

create trigger trg_proposals_audit
  after insert or update or delete on public.proposals
  for each row
  execute function public.log_audit();

-- Proposal items (client-facing prices: Owner + Designer)
create table public.proposal_items (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  kind text not null default 'product' check (
    kind in ('design_fee', 'product', 'labour', 'service', 'delivery')
  ),
  room_id uuid references public.rooms(id) on delete set null,
  product_id uuid,
  description text not null check (char_length(trim(description)) > 0),
  quantity numeric(10,2) not null default 1.00 check (quantity >= 0),
  unit text not null default 'unit',
  unit_price numeric(12,2) not null default 0.00 check (unit_price >= 0),
  markup_percent numeric(6,2) not null default 0.00 check (markup_percent >= 0),
  taxable boolean not null default true,
  sort_order integer not null default 0,
  line_total numeric(12,2) generated always as (
    round(quantity * unit_price * (1 + (markup_percent / 100.0)), 2)
  ) stored,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_proposal_items_proposal on public.proposal_items (proposal_id, sort_order);

alter table public.proposal_items enable row level security;

create policy "proposal_items_select_owner_or_designer"
  on public.proposal_items
  for select
  to authenticated
  using (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.proposals p
      where p.id = proposal_id and public.can_access_project(p.project_id)
    )
  );

create policy "proposal_items_write_owner_or_designer"
  on public.proposal_items
  for all
  to authenticated
  using (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.proposals p
      where p.id = proposal_id and public.can_access_project(p.project_id)
    )
  )
  with check (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.proposals p
      where p.id = proposal_id and public.can_access_project(p.project_id)
    )
  );

create trigger trg_proposal_items_set_updated_at
  before update on public.proposal_items
  for each row
  execute function public.set_updated_at();

create trigger trg_proposal_items_audit
  after insert or update or delete on public.proposal_items
  for each row
  execute function public.log_audit();

-- Split trade costs table: OWNER ONLY per PRD Section 4
create table public.proposal_item_costs (
  id uuid primary key default gen_random_uuid(),
  proposal_item_id uuid not null unique references public.proposal_items(id) on delete cascade,
  unit_cost numeric(12,2) not null default 0.00 check (unit_cost >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.proposal_item_costs enable row level security;

create policy "proposal_item_costs_owner_only"
  on public.proposal_item_costs
  for all
  to authenticated
  using (public.is_owner())
  with check (public.is_owner());

create trigger trg_proposal_item_costs_set_updated_at
  before update on public.proposal_item_costs
  for each row
  execute function public.set_updated_at();

create trigger trg_proposal_item_costs_audit
  after insert or update or delete on public.proposal_item_costs
  for each row
  execute function public.log_audit();

-- Signatures (online typed-name signing)
create table public.signatures (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('proposal', 'change_order', 'selection')),
  entity_id uuid not null,
  signer_name text not null check (char_length(trim(signer_name)) >= 2),
  decision text not null check (decision in ('accepted', 'declined', 'changes_requested')),
  ip_address text,
  user_agent text,
  signed_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_signatures_entity on public.signatures (entity_type, entity_id);

alter table public.signatures enable row level security;

create policy "signatures_select_owner_or_designer"
  on public.signatures
  for select
  to authenticated
  using (public.is_owner_or_designer());

-- Base Invoices, Invoice Items, and Payments (deposit invoice created on proposal acceptance)
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  proposal_id uuid references public.proposals(id),
  invoice_number text not null unique,
  status text not null default 'Draft' check (status in ('Draft', 'Sent', 'Paid', 'Overdue')),
  due_date date not null,
  subtotal numeric(12,2) not null default 0.00,
  tax_amount numeric(12,2) not null default 0.00,
  total_amount numeric(12,2) not null default 0.00,
  cgst_amount numeric(12,2) not null default 0.00,
  sgst_amount numeric(12,2) not null default 0.00,
  igst_amount numeric(12,2) not null default 0.00,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_invoices_project on public.invoices (project_id);
create index idx_invoices_status_due on public.invoices (status, due_date) where archived_at is null;

alter table public.invoices enable row level security;

create policy "invoices_select_owner_or_designer"
  on public.invoices
  for select
  to authenticated
  using (public.is_owner_or_designer() and public.can_access_project(project_id));

create policy "invoices_write_owner_or_designer"
  on public.invoices
  for all
  to authenticated
  using (public.is_owner_or_designer() and public.can_access_project(project_id))
  with check (public.is_owner_or_designer() and public.can_access_project(project_id));

create trigger trg_invoices_set_updated_at
  before update on public.invoices
  for each row
  execute function public.set_updated_at();

create trigger trg_invoices_audit
  after insert or update or delete on public.invoices
  for each row
  execute function public.log_audit();

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  description text not null,
  quantity numeric(10,2) not null default 1.00,
  unit_price numeric(12,2) not null default 0.00,
  taxable boolean not null default true,
  line_total numeric(12,2) generated always as (round(quantity * unit_price, 2)) stored,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.invoice_items enable row level security;

create policy "invoice_items_select_owner_or_designer"
  on public.invoice_items
  for select
  to authenticated
  using (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.invoices i where i.id = invoice_id and public.can_access_project(i.project_id)
    )
  );

create policy "invoice_items_write_owner_or_designer"
  on public.invoice_items
  for all
  to authenticated
  using (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.invoices i where i.id = invoice_id and public.can_access_project(i.project_id)
    )
  )
  with check (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.invoices i where i.id = invoice_id and public.can_access_project(i.project_id)
    )
  );

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  paid_at date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('UPI', 'Bank transfer', 'Cash', 'Cheque', 'Card')),
  reference text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.payments enable row level security;

create policy "payments_select_owner_or_designer"
  on public.payments
  for select
  to authenticated
  using (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.invoices i where i.id = invoice_id and public.can_access_project(i.project_id)
    )
  );

create policy "payments_write_owner_or_designer"
  on public.payments
  for all
  to authenticated
  using (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.invoices i where i.id = invoice_id and public.can_access_project(i.project_id)
    )
  )
  with check (
    public.is_owner_or_designer()
    and exists (
      select 1 from public.invoices i where i.id = invoice_id and public.can_access_project(i.project_id)
    )
  );
