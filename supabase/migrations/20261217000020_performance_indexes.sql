-- Performance Pass Migration 20: Missing Foreign Key, Filter, Array, and Search Indexes
-- Adds only indexes; makes zero changes to features, data model, or RLS policies.

-- Foreign keys & hot list orderings
create index if not exists idx_leads_client_id on public.leads (client_id) where client_id is not null;
create index if not exists idx_leads_project_id on public.leads (project_id) where project_id is not null;
create index if not exists idx_leads_owner_updated on public.leads (owner_id, updated_at desc) where archived_at is null;
create index if not exists idx_leads_updated_active on public.leads (updated_at desc) where archived_at is null;

create index if not exists idx_clients_updated_active on public.clients (updated_at desc) where archived_at is null;

create index if not exists idx_projects_lead_id on public.projects (lead_id) where lead_id is not null;
create index if not exists idx_projects_updated_active on public.projects (updated_at desc) where archived_at is null;
create index if not exists idx_projects_member_ids_gin on public.projects using gin (member_ids);

create index if not exists idx_site_visits_attendees_gin on public.site_visits using gin (attendees);

create index if not exists idx_proposals_lead_id on public.proposals (lead_id) where lead_id is not null;
create index if not exists idx_proposals_status_updated on public.proposals (status, updated_at desc) where archived_at is null;

create index if not exists idx_proposal_items_room_id on public.proposal_items (room_id) where room_id is not null;
create index if not exists idx_proposal_items_product_id on public.proposal_items (product_id) where product_id is not null;
create index if not exists idx_proposal_item_costs_item_id on public.proposal_item_costs (proposal_item_id);

create index if not exists idx_invoices_proposal_id on public.invoices (proposal_id) where proposal_id is not null;
create index if not exists idx_invoice_items_invoice_id on public.invoice_items (invoice_id) where archived_at is null;
create index if not exists idx_payments_invoice_id on public.payments (invoice_id) where archived_at is null;
create index if not exists idx_payments_paid_at_active on public.payments (paid_at desc) where archived_at is null;

create index if not exists idx_selections_product_id on public.selections (product_id) where product_id is not null;
create index if not exists idx_selections_room_id on public.selections (room_id) where room_id is not null;

create index if not exists idx_po_lines_product_id on public.po_lines (product_id) where product_id is not null;
create index if not exists idx_po_lines_selection_id on public.po_lines (selection_id) where selection_id is not null;
create index if not exists idx_po_lines_room_id on public.po_lines (room_id) where room_id is not null;

create index if not exists idx_contractors_profile_active on public.contractors (profile_id) where profile_id is not null and archived_at is null;
create index if not exists idx_tasks_room_id on public.tasks (room_id) where room_id is not null;
create index if not exists idx_tasks_site_visit_id on public.tasks (site_visit_id) where site_visit_id is not null;
create index if not exists idx_punch_items_room_id on public.punch_items (room_id) where room_id is not null;

create index if not exists idx_email_queue_recipient_user on public.email_queue (recipient_user_id) where recipient_user_id is not null;

-- Optional trigram GIN indexes for instant ILIKE '%term%' global and list searches (if pg_trgm is available)
do $$
begin
  create index if not exists idx_leads_name_trgm on public.leads using gin (name extensions.gin_trgm_ops);
  create index if not exists idx_clients_name_trgm on public.clients using gin (name extensions.gin_trgm_ops);
  create index if not exists idx_projects_name_trgm on public.projects using gin (name extensions.gin_trgm_ops);
  create index if not exists idx_products_name_trgm on public.products using gin (name extensions.gin_trgm_ops);
  create index if not exists idx_products_sku_trgm on public.products using gin (sku extensions.gin_trgm_ops);
exception when others then
  -- Fallback cleanly if pg_trgm is in a different schema or unavailable
  null;
end $$;
