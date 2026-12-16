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
