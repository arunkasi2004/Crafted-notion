# Crafted Notion - Studio CRM

An interior design CRM and project management SPA taking a studio from first enquiry to handover. Built with React 18, Vite, TypeScript, Tailwind CSS, shadcn/ui, Supabase (Postgres + Auth + RLS + Storage + Realtime + Edge Functions), and hosted on Vercel.

## Features (Phased Roadmap)

- **Phase 0 (Foundation)**: Branded SPA shell, email/password auth, first-user-becomes-Owner trigger, Postgres RLS + immutable `audit_log`, Vitest + Playwright + SQL RLS tests, Vercel hosting, and GitHub Actions guardrails.
- **Phases 1–14**: Complete studio platform covering Leads & Today, Site Visits & Offline Measurements, Proposals & Signing, Products & Purchase Orders, Schedule & Critical-Path Gantt, PDF.js Drawing Takeoff & BOQ, Tenders & Vendor RFQs (`/q/:token`), Site Operations (Daily Reports, Drawing Snag Pins, RFIs, Submittals, GRN/Site Stock, Safety Log), Double-Entry Accounting & Financial Statements (P&L, Balance Sheet, Cash Flow, Month/Year Close), Client 360 Health, Client Status Portal (`/s/:token`), and Handover Survey (`/f/:token`). See [/docs/PRD.md](./docs/PRD.md) and [/docs/USER_MANUAL.md](./docs/USER_MANUAL.md).

## Local Setup

### Prerequisites
- Node.js 20+ (tested on v22)
- npm 10+
- A Supabase project (or Docker + Supabase CLI for local Postgres)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env.local` and fill in your Supabase project credentials (**never** put the `service_role` key in any `VITE_*` variable):
```bash
cp .env.example .env.local
```

Required browser variables:
- `VITE_SUPABASE_URL` — Your Supabase Project URL
- `VITE_SUPABASE_ANON_KEY` — Your Supabase `anon` public key

### 3. Apply Database Migrations & Seed Data
Using Supabase CLI against a linked remote project (or local stack with Docker):
```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```
Then run `supabase/seed.sql` in the Supabase SQL Editor (or via `psql "$SUPABASE_DB_URL" -f supabase/seed.sql`) to create the default `Crafted Notion` settings row and initial lookup values.

To run the SQL RLS verification suites against Postgres:
```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_foundation.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase1.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase2.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase3.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase4.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase5.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase6.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase7.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase8_estimating_boq.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase9_tenders.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase10_schedule.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase11_site.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase12_accounts.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase13_statements.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase14_portal_health.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase15_rbac.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase16_hr_leave.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase17_payroll.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase18_tally_designer.sql
```

### 4. Run Locally
```bash
npm run dev
```

### 5. Run Tests & Checks
```bash
npm run typecheck
npm run lint
npm run test
npm run build
npm run budget:check
npx playwright test
```

## Deploying to Vercel

1. Connect the repository to Vercel (or use `.github/workflows/deploy.yml` with `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` secrets).
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Environment Variables.
3. `vercel.json` automatically configures SPA fallback rewrites (`/(.*) -> /index.html`).

## Free-Tier Guardrails & Unpausing Supabase

- **Keep-Alive**: `.github/workflows/keepalive.yml` pings Supabase REST every 3 days so the free-tier project does not pause after 7 days of inactivity.
- **If Supabase Pauses**: Open [app.supabase.com](https://app.supabase.com), select the project, and click **Restore project** (takes ~2 minutes; all data and RLS policies remain intact).
- **Daily Backup**: `.github/workflows/backup.yml` runs `pg_dump` + CSV table exports daily (`02:00 UTC`) using `SUPABASE_DB_URL`.
- **Edge Functions & Daily Jobs**: Deploy with:
  ```bash
  npx supabase functions deploy submit-enquiry --no-verify-jwt
  npx supabase functions deploy get-public-doc --no-verify-jwt
  npx supabase functions deploy sign-public-doc --no-verify-jwt
  npx supabase functions deploy get-rfq --no-verify-jwt
  npx supabase functions deploy submit-rfq-bid --no-verify-jwt
  npx supabase functions deploy get-portal --no-verify-jwt
  npx supabase functions deploy submit-survey --no-verify-jwt
  npx supabase functions deploy send-email --no-verify-jwt
  npx supabase functions deploy daily-job --no-verify-jwt
  npx supabase functions deploy invite-team-member
  ```
  Schedule `daily-job` each morning (`pg_cron` + `pg_net` calling `POST /functions/v1/daily-job`) to automatically transition past-due `Sent` invoices to `Overdue`, alert on `90%+` project budgets, and queue daily digest emails.
