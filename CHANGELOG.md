# Changelog

All notable changes to **Crafted Notion - Studio CRM** are documented in this file.

## [0.2.0] - Phase 1: Leads and Today

### Added
- Added SQL migrations (`20261216000005`–`20261216000007`) for `clients`, `leads`, `lead_stage_history`, `activities`, `notifications`, `notification_prefs`, `email_queue`, `enquiry_forms`, and `enquiry_rate_limits`, with role-scoped RLS, `guard_open_lead`, `guard_lost_reason`, `assign_round_robin()`, `log_lead_stage_change()`, `pipeline_by_stage`, `lead_response_times`, and Supabase Realtime.
- Added `submit-enquiry` (honeypot + IP rate limit + round-robin + email/notification queueing) and `invite-team-member` Supabase Edge Functions.
- Built **Today** command center (`My work` / `Studio-wide` toggle, follow-ups due & overdue, summary tiles), live **NotificationsBell**, and **Global Search** (`/` or `Ctrl+K`).
- Built **Leads** Kanban pipeline (`@dnd-kit` + Realtime), 30s quick-add modal, RFC-4180 CSV import with phone/email duplicate checks, Lost-reason modal, **Lead Detail** with automatic Call/Email/WhatsApp activity logging and second-accurate stage timeline, and mobile-first **Public Enquiry** (`/enquiry/:formId` + `public/enquiry-embed.js`).
- Built **Clients** directory and **Settings & Team** management (company profile, team invites/roles, editable lookup lists, WhatsApp templates, embed snippet).
- Added `supabase/tests/rls_phase1.sql`, Vitest unit tests (`csv`, `whatsapp`, `leads/schemas`), and Playwright E2E acceptance test (`phase1-leads-today.spec.ts`).

## [0.1.0] - Phase 0: Foundation

### Added
- Saved full product specification to `/docs/PRD.md` and workspace rules to `GEMINI.md`.
- Scaffolded Vite + React 18 + TypeScript + Tailwind CSS + shadcn/ui + PWA (`vite-plugin-pwa`) application branded as **Crafted Notion - Studio CRM** with light architectural theme and Crafted Red (`#D9232A`) accent.
- Added vector `CraftedNotionLogo` component and `public/brand-mark-dark.png` asset.
- Added Supabase SQL migrations (`20261216000001`–`20261216000004`) for `profiles`, `settings`, `lookup_values`, and immutable `audit_log`, with RLS policies, `set_updated_at()`, `log_audit()`, and `handle_new_user()` first-user-Owner trigger.
- Added idempotent `supabase/seed.sql` and transactional SQL RLS verification script `supabase/tests/rls_foundation.sql`.
- Built authentication (`LoginPage`, `SignupPage`, `AuthProvider`, `ProtectedRoute`) and responsive 7-item `AppShell` (desktop sidebar + mobile bottom bar).
- Added Vitest unit tests, Playwright Phase 0 acceptance tests, `vercel.json`, and GitHub Actions workflows (`ci.yml`, `deploy.yml`, `keepalive.yml`, `backup.yml`).
