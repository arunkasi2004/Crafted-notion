-- Phase 1 Migration 7: Notifications, preferences, email_queue, enquiry_forms, WhatsApp templates, Realtime

alter table public.settings
  add column if not exists whatsapp_templates jsonb not null default '{
    "first_response": "Hi {{name}}, thank you for reaching out to {{company_name}} regarding your {{project_type}}. When is a good time for a quick discovery call?",
    "follow_up": "Hi {{name}}, checking in from {{company_name}} on your {{project_type}}. Would you like to schedule a site visit this week?",
    "site_visit_confirm": "Hi {{name}}, your site visit with {{company_name}} is confirmed. Looking forward to meeting you!"
  }'::jsonb;

-- Notifications
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  link_path text,
  read_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_notifications_user_unread on public.notifications (user_id, read_at, created_at desc);

alter table public.notifications enable row level security;

create policy "notifications_select_own"
  on public.notifications
  for select
  to authenticated
  using (user_id = auth.uid());

create policy "notifications_insert_owner_or_self"
  on public.notifications
  for insert
  to authenticated
  with check (user_id = auth.uid() or public.is_owner());

create policy "notifications_update_own"
  on public.notifications
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create trigger trg_notifications_set_updated_at
  before update on public.notifications
  for each row
  execute function public.set_updated_at();

-- Notification preferences per user
create table public.notification_prefs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null,
  in_app boolean not null default true,
  email boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  unique (user_id, event_type)
);

alter table public.notification_prefs enable row level security;

create policy "notification_prefs_select_own_or_owner"
  on public.notification_prefs
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_owner());

create policy "notification_prefs_upsert_own"
  on public.notification_prefs
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy "notification_prefs_update_own"
  on public.notification_prefs
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create trigger trg_notification_prefs_set_updated_at
  before update on public.notification_prefs
  for each row
  execute function public.set_updated_at();

-- Email queue (respects free-tier daily email limits)
create table public.email_queue (
  id uuid primary key default gen_random_uuid(),
  recipient_email text not null,
  recipient_user_id uuid references auth.users(id),
  subject text not null,
  body_html text not null,
  body_text text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0,
  scheduled_for timestamptz not null default timezone('utc', now()),
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

create index idx_email_queue_status_sched on public.email_queue (status, scheduled_for);

alter table public.email_queue enable row level security;

create policy "email_queue_owner_select"
  on public.email_queue
  for select
  to authenticated
  using (public.is_owner());

create trigger trg_email_queue_set_updated_at
  before update on public.email_queue
  for each row
  execute function public.set_updated_at();

-- Public enquiry forms configuration
create table public.enquiry_forms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null default 'Start your interior design project',
  description text not null default 'Tell us a little about your space and timeline. A designer will follow up shortly.',
  default_source text not null default 'Website',
  default_project_type text not null default 'Full Home Interior',
  default_follow_up_days integer not null default 1 check (default_follow_up_days >= 0),
  thank_you_message text not null default 'Thank you! We received your enquiry and will connect with you shortly.',
  active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  created_by uuid references auth.users(id),
  archived_at timestamptz
);

alter table public.enquiry_forms enable row level security;

create policy "enquiry_forms_select_authenticated"
  on public.enquiry_forms
  for select
  to authenticated
  using (archived_at is null);

create policy "enquiry_forms_insert_owner_only"
  on public.enquiry_forms
  for insert
  to authenticated
  with check (public.is_owner());

create policy "enquiry_forms_update_owner_only"
  on public.enquiry_forms
  for update
  to authenticated
  using (public.is_owner())
  with check (public.is_owner());

create trigger trg_enquiry_forms_set_updated_at
  before update on public.enquiry_forms
  for each row
  execute function public.set_updated_at();

create trigger trg_enquiry_forms_audit
  after insert or update or delete on public.enquiry_forms
  for each row
  execute function public.log_audit();

-- Rate-limit log for submit-enquiry Edge Function (service_role only; zero API policies)
create table public.enquiry_rate_limits (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index idx_enquiry_rate_limits_ip_time on public.enquiry_rate_limits (ip_hash, created_at desc);

alter table public.enquiry_rate_limits enable row level security;

-- Enable Supabase Realtime for live Leads board and Notifications bell
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leads'
    ) then
      alter publication supabase_realtime add table public.leads;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end if;
end;
$$;
