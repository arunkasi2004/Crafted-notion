# Changelog

All notable changes to **Crafted Notion - Studio CRM** are documented in this file.

## [0.1.0] - Phase 0: Foundation

### Added
- Saved full product specification to `/docs/PRD.md` and workspace rules to `GEMINI.md`.
- Scaffolded Vite + React 18 + TypeScript + Tailwind CSS + shadcn/ui + PWA (`vite-plugin-pwa`) application branded as **Crafted Notion - Studio CRM** with light architectural theme and Crafted Red (`#D9232A`) accent.
- Added vector `CraftedNotionLogo` component and `public/brand-mark-dark.png` asset.
- Added Supabase SQL migrations (`20261216000001`–`20261216000004`) for `profiles`, `settings`, `lookup_values`, and immutable `audit_log`, with RLS policies, `set_updated_at()`, `log_audit()`, and `handle_new_user()` first-user-Owner trigger.
- Added idempotent `supabase/seed.sql` and transactional SQL RLS verification script `supabase/tests/rls_foundation.sql`.
- Built authentication (`LoginPage`, `SignupPage`, `AuthProvider`, `ProtectedRoute`) and responsive 7-item `AppShell` (desktop sidebar + mobile bottom bar).
- Added Vitest unit tests, Playwright Phase 0 acceptance tests, `vercel.json`, and GitHub Actions workflows (`ci.yml`, `deploy.yml`, `keepalive.yml`, `backup.yml`).
