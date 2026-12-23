---
summary: Workspace rules for Crafted Notion - Studio CRM (PRD sections 1-3, phase gate, and project overrides)
---

# Crafted Notion - Studio CRM — Workspace Rules

Always read `/docs/PRD.md` for full feature specifications. Follow Sections 1–3, the Phase Gate, and Project Overrides below on every task.

## Project Overrides (User-Approved)

- **Product Name & Branding**: **Crafted Notion - Studio CRM** (`settings.company_name = 'Crafted Notion'`). Visual identity uses the light theme (`#FAFAFA` canvas, `#FFFFFF` cards, `#111111` architectural ink) with **Crafted Red (`#D9232A`)** as the single primary accent colour, matching `public/brand-mark-dark.png` and `src/components/brand/CraftedNotionLogo.tsx`.
- **Hosting**: Deploy to **Vercel** (`vercel.json` SPA rewrites + GitHub Action deploy) instead of Cloudflare. Note: keep the app free of hosting-specific lock-in so `dist/` stays portable.
- **Phase Gate**: Build one phase at a time from `/docs/PRD.md` Section 10. Do not start the next phase until the current phase's tests and browser acceptance pass.

## 1. Product summary

Crafted Notion - Studio CRM takes a small or mid-size interior design studio from first enquiry to handover in one responsive web app: lead capture and follow-up, site visits with measurements in sq ft, project size, proposals with online signing, design boards and selections, products and purchase orders, scheduling, change orders, budgets, invoices, reports, and a full audit trail. One company per deployment.

### Goals

- No lead goes cold. Every open lead has an owner, a source, a stage and a next follow-up date.
- A proposal can be built and sent in under 15 minutes.
- Every project shows budget versus spent at a glance.
- A designer can run the whole day from the Today screen.
- Total running cost is zero until the studio outgrows free tiers (Supabase free + GitHub Actions).

### Non-goals for v1

3D or CAD, AI image generation, native mobile apps, multi-company accounts, automatic card or UPI payment collection, WhatsApp Business API. Phones use the installable web app (PWA). *(Note: Accounting & Payroll/HR are added under PRD v2.1–v2.2 Phases 12–18 behind Settings feature switches, off by default until verified by the studio's accountant.)*

## 2. Stack and free-tier plan

Single-page app talking directly to Supabase. Security lives in Postgres Row Level Security (RLS), with no custom backend server.

- **Frontend**: React 18, Vite, TypeScript, React Router, TanStack Query (SPA, no SSR)
- **UI**: Tailwind CSS, shadcn/ui, lucide-react icons (original look; copy no other product)
- **Forms & validation**: react-hook-form, zod (one zod schema per table, shared by form and API calls)
- **Drag and drop, calendar, charts**: dnd-kit, FullCalendar (free core views), Recharts
- **Database & auth**: Supabase Postgres, Supabase Auth (email/password, optional TOTP), RLS on every table
- **Files**: Supabase Storage, private buckets, signed URLs
- **Live updates**: Supabase Realtime (leads board, notifications)
- **Server logic**: Supabase Edge Functions (Deno), `pg_cron`, `pg_net`, SQL functions and triggers
- **Email**: Resend free tier through an Edge Function (Brevo fallback; daily digest + `email_queue`)
- **PDF**: `@react-pdf/renderer` in the browser
- **Offline**: `vite-plugin-pwa`, Dexie (IndexedDB)
- **Hosting**: Vercel (`vercel.json` SPA mode, per user override; keep static `dist/` portable)
- **CI**: GitHub Actions free (tests, deploy, 3-day keep-alive ping, weekly backup)
- **Tests**: Vitest, Playwright, SQL tests for row level security

### Free-tier guardrails

- **Project pause (7 days)**: GitHub Action pings Supabase every 3 days; document how to unpause in `README.md`.
- **500 MB database**: Store only text and numbers in Postgres; never store files or base64 in tables. Show DB size in Settings (owner only).
- **1 GB storage**: Compress every image in the browser to `<= 1600 px` and `~300 KB` (WebP) before upload. Show storage meter and warn at 80%.
- **No auto-backups**: Weekly GitHub Action runs `pg_dump` and CSV export; one-click CSV/PDF export in Settings.
- **500k Edge Function calls / 5 GB bandwidth**: Avoid polling; use Realtime and TanStack Query caching.
- **Email daily cap**: Send one daily digest per user; queue remaining in `email_queue`.

## 3. Build rules for the agent

1. Use only the stack in section 2 (plus Vercel hosting override). Add no paid service, no new framework and no extra database.
2. Write every schema change as a numbered SQL migration file in `/supabase/migrations`. Never edit the database by hand.
3. Turn on row level security for every table in the same migration that creates it. Write the policy from section 4, then a SQL test that proves each role sees only what it should.
4. Never expose the service role key to the browser. Public pages (`/enquiry/:formId`, `/p/:token`, `/a/:token`) work only through Edge Functions that verify a long random token (`>= 32` chars).
5. Store all money as `numeric(12,2)`. Store all times as `timestamptz` in UTC. Display them in the company time zone, to the second.
6. Compute totals, budgets, areas and quantities in SQL (generated columns, views or functions), not in the browser, so every screen agrees.
7. Every table has `id uuid`, `created_at`, `updated_at`, `created_by`. Deleting is archiving: set `archived_at`. The interface offers undo for 10 seconds.
8. Follow section 7 interface rules: 7 sidebar items max, <= 3 clicks, `16 px` minimum body text, light theme, one accent colour (`#D9232A`), stacked cards on phones, `>= 44 px` tap targets.
9. Keep `CHANGELOG.md` and `README.md` updated (env vars, how to run, how to deploy). Seed script creates demo data.
10. Finish a phase only when its tests pass and the acceptance test works in a browser. State what was not done.

## 4. UX & Performance Rules (Follow in All Future Work)

Full checklist in [CONTRIBUTING.md](./CONTRIBUTING.md):
- **Budgets**: Initial first-route JS **<= 200 KB gzipped** (`npm run budget:check` enforced in CI), LCP < 2 s, INP < 200 ms, CLS < 0.05.
- **Perceived speed**: Optimistic mutations with rollback on failure, intent prefetching (`prefetchRoute`, `prefetchLeadDetail`, `prefetchProjectDetail`), `QUERY_STALE` caching + Realtime (no polling), 400 ms debounced autosave (`useDebouncedSave` + `<SaveIndicator />`), 150 ms debounced search, layout-matched skeletons.
- **Motion & lists**: Animate only `transform` and `opacity` (120–220 ms, `prefers-reduced-motion` compliant), View Transitions (`navigateWithTransition`), 50-row server pagination + `@tanstack/react-virtual` (`<VirtualList />`), compressed WebP + `<StorageImage />` lazy/cached thumbnails, self-hosted fonts, mobile `inputMode`s, safe-area insets, and prompt-mode PWA updates (`<PwaUpdateToast />`).
