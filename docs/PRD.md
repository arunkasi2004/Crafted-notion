# Studio Desk PRD v2: Free-Tier Build for Google Antigravity

Version 2.1 | Interior design CRM and project manager | Zero-cost stack, full feature set, fastest path to ship

## 0. How to use this document in Antigravity

- Put sections 1 to 3 (product, stack, build rules) into the workspace rules file so every agent session reads them. Save the whole document as `/docs/PRD.md` so agents can open it.
- Build one phase at a time (section 10). Each phase has a ready-to-paste prompt, a task list and an acceptance test. Do not start the next phase until the current one passes.
- For every phase, ask the agent to write a plan first, then tasks, then code. Read the plan before you approve it.
- After each phase: run the tests, commit, and deploy a preview.
- This version keeps every feature from the earlier Studio Desk PRD and adds what a free, fast build needs: a fixed stack, security rules, offline support, and free-tier guardrails.

## 1. Product summary

Studio Desk takes a small or mid-size interior design studio from first enquiry to handover in one responsive web app: lead capture and follow-up, site visits with measurements in sq ft, project size, proposals with online signing, design boards and selections, products and purchase orders, scheduling, change orders, budgets, invoices, reports, and a full audit trail. One company per deployment.

### Goals

- No lead goes cold. Every open lead has an owner, a source, a stage and a next follow-up date.
- A proposal can be built and sent in under 15 minutes.
- Every project shows budget versus spent at a glance.
- A designer can run the whole day from the Today screen.
- Total running cost is zero rupees, dollars or euros until the studio outgrows the free tiers (section 11).

### Non-goals for v1

Accounting ledger, payroll, 3D or CAD, AI image generation, native mobile apps, multi-company accounts, automatic card or UPI payment collection, WhatsApp Business API. Phones use the installable web app (PWA).

## 2. Stack and free-tier plan

The choice is a single-page app that talks straight to Supabase. Security lives in the database (row level security), so there is no custom server to write, host or pay for. This is the fewest moving parts and the fastest to ship.

| Layer | Choice | Notes |
| --- | --- | --- |
| Frontend | React 18, Vite, TypeScript, React Router, TanStack Query | SPA, no server rendering |
| UI | Tailwind CSS, shadcn/ui, lucide-react icons | Build an original look; copy no other product |
| Forms and validation | react-hook-form, zod | One zod schema per table, shared by form and API calls |
| Drag and drop, calendar, charts | dnd-kit, FullCalendar (free core views), Recharts | Pipeline board, schedule, reports |
| Database and auth | Supabase Postgres, Supabase Auth (email and password, optional TOTP) | Row level security on every table |
| Files | Supabase Storage, private buckets, signed URLs | Photos, floor plans, mood boards |
| Live updates | Supabase Realtime | Leads board, notifications |
| Server logic | Supabase Edge Functions (Deno), pg_cron, pg_net, SQL functions and triggers | Public links, email, daily jobs |
| Email | Resend free tier through an Edge Function | Check the current daily cap before launch; keep Brevo as a fallback |
| PDF | `@react-pdf/renderer` in the browser | No server cost |
| Offline | `vite-plugin-pwa`, Dexie (IndexedDB) | Site measurements and photos queue offline |
| Hosting | Cloudflare (Workers static assets, SPA mode), free tier | Commercial use allowed. Netlify free is an equal fallback |
| CI | GitHub Actions free | Tests, deploy, keep-alive ping, weekly backup |
| Tests | Vitest, Playwright, SQL tests for row level security | |

Do not host on Vercel Hobby: it is restricted to non-commercial personal use, and a studio's CRM is commercial.

### Free-tier limits and the guardrails that handle them

Check each provider's pricing page before launch, because limits change.

| Limit (Supabase free, as of late 2026) | Risk | Guardrail the app must include |
| --- | --- | --- |
| Project pauses after 7 days without activity | App is dead on Monday | GitHub Action pings the database every 3 days. Document how to unpause |
| 500 MB database | Fills with bloat | Store only text and numbers in Postgres. Never store files or base64 in tables. Show database size in Settings (owner only) |
| 1 GB file storage | Fills in a few projects | Compress every image in the browser to at most 1600 px and about 300 KB (WebP) before upload. Show a storage meter and warn at 80% |
| No automatic backups on the free plan | Data loss | Weekly GitHub Action runs `pg_dump` and CSV export to a private repo. One-click CSV and PDF export in Settings |
| 500k Edge Function calls and 5 GB bandwidth per month | Usually fine for one studio | Avoid polling. Use Realtime and cache queries |
| Two free projects only | No staging copy | Use one project for production. Use the local Supabase CLI for development |
| Email daily cap | Reminders lost | Send one daily digest per user instead of one email per event. Queue the rest in an `email_queue` table |

## 3. Build rules for the agent

1. Use only the stack in section 2. Add no paid service, no new framework and no extra database.
2. Write every schema change as a numbered SQL migration file in `/supabase/migrations`. Never edit the database by hand.
3. Turn on row level security for every table in the same migration that creates it. A table with no policy is unreadable. Write the policy from section 4, then a SQL test that proves each role sees only what it should.
4. Never expose the service role key to the browser. Public pages (enquiry form, proposal link, approval link) work only through Edge Functions that check a long random token.
5. Store all money as `numeric(12,2)`. Store all times as `timestamptz` in UTC. Show them in the company time zone, to the second.
6. Compute totals, budgets, areas and quantities in SQL (generated columns, views or functions), not in the browser, so every screen agrees.
7. Every table has `id uuid`, `created_at`, `updated_at`, `created_by`. Deleting is archiving: set `archived_at`. The interface offers undo for 10 seconds.
8. Follow the interface rules in section 7: seven sidebar items, three clicks, 16 px text, one accent colour, stacked cards on phones.
9. Keep a `CHANGELOG.md` and a `README.md` with setup steps (environment variables, how to run, how to deploy). Seed script creates demo data for every screen.
10. Finish a phase only when its tests pass and the acceptance test works in a browser. State what was not done.

## 4. Roles and permissions

The server enforces these with row level security. The interface only hides what the server already refuses.

- **Owner**: everything, including margins, profit, settings, team and audit log.
- **Designer**: own leads and projects, all retail product prices, proposals (client prices only), boards, schedule. Cannot see trade cost, margins, or other designers' leads unless the owner shares them.
- **Procurement**: vendors, products with trade prices, purchase orders, deliveries. Cannot see client prices, proposals or margins.
- **Contractor (optional)**: only the tasks, punch items and site visits assigned to them.
- **Client (no login)**: reaches only the one proposal, board or change order whose secret link they were sent.

To hide margins with row level security, split cost-side and client-side money into separate tables: `product_trade_prices` and `product_retail_prices`, and `proposal_items` (price) and `proposal_item_costs` (cost). Each table has its own policy. The owner reads margins through views.

## 5. Data model

Postgres, one company per project. Every table also has the standard columns from rule 7.

- `profiles`: user id, full name, role, labour rate per hour, active.
- `settings`: one row: company name, logo, address, phone, email, currency, tax mode, tax rates, state (for GST-style split), time zone, date format, default lead time, round robin on or off, size thresholds, invoice number prefix.
- `lookup_values`: kind (source, lost reason, project stage, trade, product category), label, sort order, active.
- `leads`: name, phone, email, source, project type, rough budget, city, owner, stage, stage entered at, next follow-up, project size, total sq ft (from rooms), lost reason, notes, client id, project id.
- `lead_stage_history`: lead, from stage, to stage, entered at, left at, user. Duration is computed.
- `site_visits`: lead, project, scheduled at, address, attendees, status (Booked, Done, Needs revisit), revisit reason, check-in time, check-out time, notes.
- `rooms`: lead, project, name, length ft, width ft, height ft, deductions sq ft, floor sq ft and wall sq ft (generated), measured at, measured by, notes.
- `attachments`: entity type, entity id, storage path, kind (photo, plan, sketch, file), caption.
- `clients`: name, phone, email, billing address, site address, style notes, palette, notes.
- `projects`: name, client, site address, type, stage, size, start, target date, budget, members.
- `proposals`: project, version, status (Draft, Sent, Accepted, Declined, Superseded), template, secret token, sent at, deposit type and value, payment schedule, terms. `proposal_items`: proposal, kind, room, product, description, quantity, unit, unit price, markup percent, tax flag. `proposal_item_costs`: item, unit cost.
- `signatures`: entity type (proposal, change order, selection), entity id, signer name, decision, IP address, user agent, signed at.
- `vendors`, `products`, `product_trade_prices`, `product_retail_prices`: products carry SKU, image, price unit (sq ft, box, piece, linear ft, roll, set), coverage per unit, waste percent, lead time, dimensions, finish. Each price row has an effective-from date, so history is kept.
- `boards`, `selections`: board per room with notes and swatches. Selection links a product, with status (Proposed, Client approved, Ordered, Delivered, Installed) and count of change rounds.
- `purchase_orders`, `po_lines`, `deliveries`.
- `tasks`, `time_entries`, `contractors`, `punch_items`.
- `change_orders`, `invoices`, `invoice_items`, `payments`.
- `activities`: entity, kind (call, email, WhatsApp, note, stage change, system), body, user, time.
- `audit_log`: table, record, field, old value, new value, user, time. Written only by database triggers. No role has update or delete rights on it.
- `notifications`, `notification_prefs`, `email_queue`, `enquiry_forms`.
- Views: `project_financials` (budget, spent, remaining, percent used), `lead_response_times`, `pipeline_by_stage`.

## 6. Features

### 6.1 Today (home)

- Task list for today: follow-ups due and overdue, site visits, meetings, deliveries due within 2 days, overdue invoices, punch items open.
- Summary tiles: new leads this week, open pipeline value, active projects, payments due, projects over 90% of budget.
- Bell icon with notifications, updating live. Global search box (press `/` or `Ctrl+K`) across leads, clients, projects, products and proposals.
- Acceptance: a designer sees only their own work. An owner sees a studio-wide toggle.

### 6.2 Leads

- Capture: add by hand in under 30 seconds (name, phone or email, source, project type). Public enquiry form that can be embedded on a website with one script tag and also shared as a plain link. CSV import with column mapping and duplicate check on phone and email.
- Spam control on the public form: hidden honeypot field, rate limit per IP in the Edge Function, and email format check.
- Fields: name, phone, email, source (editable list: Website, Instagram, Houzz, Referral, Walk-in, Phone, Other), project type, rough budget, city, assigned designer, next follow-up date, project size (set after the site visit), notes.
- Assignment: round robin across active designers, or assign by hand. The owner can switch round robin off.
- Pipeline board: New enquiry, Contacted, Site visit booked, Site visit done, Proposal sent, Won, Lost. Drag a card to move it. Moving to Lost asks for a reason from the editable list. Realtime: two users see the same board live.
- Follow-up: every open lead needs a next follow-up date. The app will not let a user save an open lead without one. Overdue follow-ups appear on Today and in the daily email digest.
- Quick actions on a lead: call link, email link, and a WhatsApp click-to-chat link with a saved message template. Using one logs an activity automatically.
- Timeline: calls, emails, WhatsApp, notes and stage changes, newest first.
- Convert: Create project turns a Won lead into a client and a project, copying contact details, notes and the measured rooms.
- Acceptance: a lead submitted through the public form appears on the board within 5 seconds, assigned, with a follow-up date set.

### 6.3 Site visits and measurements

- Book a visit from a lead: date, time, address, attendees. The client gets a confirmation email. It appears on the calendar and on Today.
- At the site (phone first): check in and check out with times. Add rooms with length, width and height. Type feet and inches as `12 ft 6 in` and the app converts it. The app calculates floor sq ft (length times width) and wall sq ft, and lets the designer subtract doors and windows. Totals show per room and for the project. Optional sq m display.
- Photos, a sketch and notes per room, taken with the phone camera.
- Works offline: measurements and compressed photos save on the phone and sync when the connection returns. Show a clear Synced or Waiting to sync label. Conflicts keep the newest edit and log the other in the audit history.
- Outcome: mark Done (lead moves to Site visit done and shows total sq ft) or Needs revisit with a reason.
- Acceptance: after a visit is marked Done, every room shows its sq ft and the lead card shows total project area.

### 6.4 Project size and the enquiry flow

Every step records date and time to the second and the user.

1. Enquiry received from any source. Lead starts at New enquiry.
2. Designer makes first contact. Stage moves to Contacted.
3. Designer books a site visit. Stage moves to Site visit booked.
4. Designer visits and records rooms in sq ft. Stage moves to Site visit done.
5. Designer sets the project size by hand: Small, Medium or Large. The app shows a suggested size from total sq ft but never sets it. Default thresholds, editable in Settings: Small under 500 sq ft, Medium 500 to 1,500, Large over 1,500.
6. Designer builds and sends the proposal for that size. Stage moves to Proposal sent.
7. Client accepts: lead becomes Won and a project is created. Client declines: lead becomes Lost with a reason.

Rules: only the designer sets size, and each change is logged. A proposal cannot be sent until size is set. Size picks the default template and splits reports.

- Acceptance: a lead with measurements shows total sq ft and suggested size, and cannot move to Proposal sent until a size is chosen.

### 6.5 Clients and projects

- Client record: name, phone, email, billing and site address, style preferences, colour palette, notes, files.
- Project record: name, client, site address, type, stage (Design, Approval, Procurement, Installation, Handover, Closed), size, start date, target date, team, budget.
- Rooms with dimensions, floor plans and measurement photos.
- Project page header: stage, budget, spent, remaining, next task. Tabs: Overview, Rooms, Proposals, Boards, Orders, Schedule, Changes, Invoices, Files.

### 6.6 Proposals and contracts

- Line items: design fee, products, labour, services, delivery. Each has quantity, unit, unit price, markup percent and a tax flag. Room sq ft fills in automatically, with a waste allowance for flooring, tile and paint.
- Design fee: flat, hourly, or a percentage of project cost. Installation and painting can be priced per sq ft.
- Templates and standard terms, one default per project size. Duplicate any proposal in one click.
- Send by email and WhatsApp link with a secure URL. The client views the proposal, accepts or declines, and types their full name to sign. The Edge Function records time and IP address.
- Deposit: amount or percentage. Marking it paid is manual in v1 (UPI, bank transfer, cash, cheque or card, with a reference).
- Versions: sending freezes the proposal (a database trigger blocks edits). Editing makes a new draft version. Old versions are read-only.
- PDF download of any version.
- Acceptance: when a client accepts online, the project moves to Procurement and a deposit invoice is created.

### 6.7 Boards and selections

- Mood board per room: upload images, add notes and colour swatches.
- Selections: each product on a board has a status of Proposed, Client approved, Ordered, Delivered or Installed.
- Client approval link: the client approves or asks for changes with a comment. Each round is counted and logged.

### 6.8 Products, vendors and orders

- Vendors: name, contact, email, phone, default lead time, payment terms, notes.
- Products: name, SKU, vendor, image, trade price, retail price, lead time, dimensions, finish, notes. Price unit, coverage per unit and waste allowance (default 10% for tile and flooring). Price changes keep dated history. Search by name, SKU or vendor. CSV import.
- Material estimate: choose a room and products. Quantity equals area times (1 plus waste) divided by coverage, rounded up to whole boxes or units. It shows trade cost, markup and client price, and adds lines to a proposal or purchase order. Implement as one tested SQL function.
- Purchase orders: from approved selections or blank. Statuses: Draft, Sent, Confirmed, Shipped, Delivered, Closed. PO as PDF and email to the vendor.
- Deliveries: expected date, actual date, received by, damage notes, photos.
- Inventory (v1.1): stock count and low-stock alert for items kept on hand.
- Acceptance: a PO appears on the project's Orders tab, and on Today when a delivery is due within 2 days.

### 6.9 Schedule and site work

- Calendar with day, week and month views for visits, installs and meetings. Filter by designer or project.
- Tasks: title, assignee, due date, status (To do, Doing, Done), linked room. Start and stop timers with duration per task.
- Trades: contractors by trade with contact details, assigned to tasks. Contractors with a login see only their own work.
- Punch list: item, room, assignee, status (Open, Fixed, Verified), photo.

### 6.10 Changes, budget and invoices

- Change orders: description, cost impact, time impact, reason. Sent to the client by secure link. The client approves by typing their name. Approved change orders add to the budget. Unapproved ones do not.
- Budget equals the approved proposal total plus approved change orders. Spent equals paid purchase orders plus logged labour (hours times rate). Show budget, spent, remaining. Warn when spent passes 90%.
- Invoices: from the proposal payment schedule or one-off. Line items, tax, due date, PDF. Status: Draft, Sent, Paid, Overdue (set automatically by the daily job). Payments recorded manually (date, amount, method, reference), including part payments.
- Tax: Settings choose either one flat rate, or a GST-style split (CGST plus SGST within the same state, IGST across states) based on company state and client state. Invoice numbers follow a configurable prefix and financial-year series.

### 6.11 Reports

- Lead conversion by source and by designer. Pipeline value by stage.
- Time from enquiry to first contact, site visit and proposal, in hours and minutes, split by project size.
- Average project value. Average days from lead to signed proposal. Revenue by month. Projects over budget.
- Every report has a date range filter and CSV export.

### 6.12 Time tracking and history

- Every record shows created and updated time and user, to the second, in the company time zone.
- Stage history on leads and projects: when each stage was entered and left and how long it lasted.
- Site visit check-in and out. Task timers. Labour priced at each person's rate.
- Audit history: field, old value, new value, user, time. Nobody can delete entries.
- Acceptance: opening any lead shows its full stage timeline with times to the second and time in each stage.

### 6.13 Settings

- Company profile, defaults (currency, tax, time zone, date format, lead time), team invites and roles, editable lists, proposal templates and terms, WhatsApp message templates, size thresholds, storage and database meters, full data export.

## 7. Screens, navigation and interface rules

- One left sidebar with seven items at most: Today, Leads, Projects, Clients, Orders, Reports, Settings. Products, vendors and trades live under Orders and Settings. On phones the sidebar becomes a bottom bar.
- Public pages without login: `/enquiry/:formId`, `/p/:token` (proposal), `/a/:token` (board approval or change order). They are mobile first and show company branding.
- Every core action is reachable in three clicks or fewer.
- Every list has a search box, filter chips and one main button named for what it creates, such as New lead.
- Status is a text label with a colour, never colour alone.
- Forms show only the fields needed now. Extra fields sit under a More details toggle.
- Changes save automatically. Explicit buttons only for Send proposal, Send change order and Place order.
- Empty screens show one sentence and one button. Loading screens show skeletons, not spinners.
- Body text 16 px minimum, light theme, one accent colour, generous white space. Tables become stacked cards on phones. Tap targets at least 44 px.
- Keyboard navigation, labelled fields, and text contrast that meets WCAG AA.
- Build an original look. Do not copy any other product's logo, colours, icons, layout or wording.

## 8. Backend logic

All of this runs inside Supabase, so it costs nothing extra.

### 8.1 Database triggers and functions

- `set_updated_at` on every table.
- `log_audit` on every business table: writes one `audit_log` row per changed field.
- `log_stage_change` on leads and projects: closes the previous history row (sets `left_at`) and opens a new one.
- `assign_round_robin(lead)`: picks the active designer with the fewest open leads, ties broken by least recent assignment.
- `freeze_sent_proposal`: blocks edits to a proposal and its items once status is Sent or later.
- `guard_proposal_send`: refuses to send when project size is empty.
- `guard_open_lead`: refuses to save an open lead with no follow-up date.
- `estimate_material(room, product)`: returns quantity, trade cost, markup and client price using the rounding rule in 6.8.
- `convert_lead(lead)`: creates client and project in one transaction and moves the rooms.
- `accept_proposal(token, name, ip)`: marks Accepted, moves the project to Procurement, creates the deposit invoice.
- `project_financials` view: budget, spent, remaining, percent used.

### 8.2 Edge Functions

- `submit-enquiry`: validates, rate limits, creates the lead, assigns it, queues the notification.
- `get-public-doc`: returns one proposal, board or change order for a valid token. Never lists anything.
- `sign-public-doc`: records the typed name, decision, time, IP (from the forwarded-for header) and user agent.
- `send-email`: sends from the `email_queue` table through Resend, with retries and a per-day counter so the free cap is never exceeded.
- `daily-job`: overdue follow-ups, deliveries due in 2 days, overdue invoices, over-budget warnings. Builds one digest email per user and creates in-app notifications.

### 8.3 Scheduled jobs

- `pg_cron` calls `daily-job` every morning in the company time zone, and `send-email` every 5 minutes.
- GitHub Action every 3 days: lightweight query to prevent the free project from pausing.
- GitHub Action every week: database dump and CSV export to a private repository.

### 8.4 Notifications

In-app and email, each type switchable per user: new lead assigned, follow-up due or overdue, proposal accepted or declined, change order approved or rejected, board approval or change request, delivery due in 2 days or arrived, invoice overdue, budget over 90%.

## 9. Non-functional requirements

- Works on current Chrome, Safari, Edge and Firefox. Installable as a PWA on Android and iOS.
- Pages load in under 2 seconds on a normal mobile connection. Use route-level code splitting, paginate lists at 50 rows, and index every foreign key and every filter column.
- Email and password sign-in, password reset, optional two-factor sign-in. Sessions expire after 30 days idle.
- Role checks on every request through row level security. Private storage buckets only.
- All times stored to the second in UTC and displayed in the company time zone.
- Full data export to CSV and PDF from Settings. Weekly automatic backup (section 3 and 8.3).
- Photos upload straight from the phone camera and are compressed before upload.
- Privacy: client data is never public. Secret links are 32 or more random characters, can be revoked, and can expire.
- Test coverage: unit tests for area, estimate, budget and tax maths; SQL tests for every role on every table; one Playwright test per phase acceptance line.

## 10. Build phases for Antigravity

Paste the phase prompt into the agent, review the plan it writes, then approve. Test each phase before moving on.

### Phase 0: Foundation (about half a day)

- Prompt: "Read `/docs/PRD.md` sections 1 to 5 and 7 to 9. Scaffold a Vite React TypeScript app with Tailwind and shadcn/ui, connect it to Supabase, create the migrations for profiles, settings, lookup_values, audit_log, with row level security and the audit and updated-at triggers. Set up Vitest, Playwright, GitHub Actions for test and deploy to Cloudflare, and the keep-alive and backup actions."
- Done when: sign-up and sign-in work, the first user becomes Owner, an unauthenticated request to any table is refused, and the app deploys to a public URL.

### Phase 1: Leads and Today

- Scope: company settings, team invites and roles, clients, leads (hand entry, CSV import, public enquiry form), round robin, pipeline board with stage history, activity timeline, follow-up rules, Today screen, global search, in-app notifications.
- Prompt: "Implement Phase 1 from section 10 using sections 4 to 6.2, 6.12 and 8. Write the migrations, the submit-enquiry Edge Function, the board with dnd-kit and Realtime, and the Today screen. Add SQL tests per role and a Playwright test for the lead acceptance line."
- Done when: a form submission appears on the board within 5 seconds, assigned with a follow-up date, and opening a lead shows its full stage timeline to the second.

### Phase 2: Site visits, size, projects, proposals

- Scope: site visit booking and check-in, rooms and sq ft maths, offline queue with Dexie, photo compression, project size rules, projects and rooms, proposal builder with versions and templates, public proposal link with typed-name signing, deposit invoice, PDF output, email sending.
- Prompt: "Implement Phase 2 using sections 6.3 to 6.6 and 8. Include the offline PWA queue, convert_lead, freeze_sent_proposal, guard_proposal_send, get-public-doc, sign-public-doc and send-email. Add tests for feet-and-inches parsing, area maths and the signing flow."
- Done when: a measured lead cannot move to Proposal sent without a size, a client signs on a phone, and the project moves to Procurement with a deposit invoice.

### Phase 3: Products, boards, orders

- Scope: vendors, products with price units and dated prices, trade versus retail price split, material estimates, boards and selections with the client approval link, purchase orders and deliveries.
- Prompt: "Implement Phase 3 using sections 6.7 and 6.8. Separate trade and retail prices into different tables with their own policies and prove with SQL tests that Designer cannot read trade prices and Procurement cannot read retail prices."
- Done when: a room's sq ft produces a rounded-up box count with waste, cost and client price, which can be added to a proposal or a PO.

### Phase 4: Schedule and site work

- Scope: calendar, tasks with timers, trades and contractor logins, punch list.
- Done when: a contractor logs in and sees only their own tasks, visits and punch items.

### Phase 5: Changes, budget, invoicing

- Scope: change orders with client approval, budget and spent calculation, invoices with tax modes and numbering, manual payments, overdue status.
- Done when: an approved change order raises the budget, an unapproved one does not, and a project at 90% of budget shows a warning on Today.

### Phase 6: Reports, notifications, polish

- Scope: all reports with CSV export, notification preferences, daily email digest, data export, storage and database meters, empty states, accessibility pass, demo seed data, README.
- Done when: every report filters by date range and exports, and the Lighthouse scores for performance and accessibility are 90 or higher on Today and Leads.

## 11. Free-tier guardrails and upgrade path

- A studio of 5 to 10 users with a few hundred leads a year fits comfortably in the free database. Photos are the first thing to fill up, so compression and the storage meter are not optional.
- Upgrade order when needed: Supabase Pro for no pausing, daily backups and more storage; then a paid email plan; the hosting stays free.
- Keep `pg_dump` backups working from day one, because the free plan has no automatic backups.
- Never put keys, tokens or client data in the repository. Use environment variables in Cloudflare and Supabase secrets for Edge Functions.
- Re-check free limits and terms of service every quarter.

## 12. Assumptions and open questions

Assumptions I made so the agent can start:

- Currency, tax mode and time zone are settings, not code. Defaults are chosen at first sign-in.
- Clients have no login. A secret link is enough in v1. A client portal can come later.
- Measurements are in feet and inches with sq ft totals. Metric display is a Settings toggle.
- Payments are recorded by hand. Card or UPI collection is v2.
- WhatsApp is a click-to-chat link only, with no paid API.

Questions to settle before Phase 2:

- Which tax rules apply at launch: one flat rate, or the GST-style split?
- Are the Small, Medium and Large thresholds right for this studio?
- Which payment provider takes online payments in v2?
- Should contractors get logins in v1, or only task emails?
- Should the daily email digest go out at a fixed time or per user?

---

## 13. Version 2.1: one platform from estimate to books

Version 2.1 extends the built Studio Desk (phases 0 to 6) into one platform for estimating, bill of quantities, scheduling, site management, accounts and client tracking, on the same Supabase database and the same free-tier stack. A number is typed once and flows to every later step. Where sections 13 to 25 overlap earlier sections, 13 to 25 win. New work is phases 7 to 14 (section 23).

### 13.1 Module map

| # | Module | Take these ideas from (inspiration only, copy no branding) | What Studio Desk builds |
| --- | --- | --- | --- |
| 1 | Estimating, takeoff, tenders | CostX and Candy: measure on drawings, rate libraries, estimate versions, cost plan against budget | Browser takeoff, rate library with assemblies, estimate versions, tender register, vendor quote comparison |
| 2 | Bill of quantities | CostX: quantities tied to measured drawings, revisions | Priced BOQ with sections, revisions, variations, progress measurement and running bills |
| 3 | Project scheduling | Microsoft Project and Primavera P6: WBS, links with lag, critical path, baselines, calendars | Gantt with dependencies, critical path, baselines, resources, look-ahead, delay log |
| 4 | Site management | Procore and snagging apps: daily logs, RFIs, submittals, inspections, pins on drawings | Daily reports, snags on drawings, RFIs, submittals, inspections, attendance, site stock, safety log |
| 5 | Accounts and ERP | Tally Prime: fast voucher entry, day book. Zoho Books: bank reconciliation, vendor bills. Odoo: one database for all modules, project cost centres. SAP: period locks, posting controls, approvals | Double-entry books, vouchers, ledgers, trial balance, adjustments, depreciation, financial statements, period close |
| 6 | Sales and client tracking | Existing CRM, extended | Targets, weighted forecast, client health, collections, status page, handover survey |

### 13.2 The data chain

Each step reads the one before it. Nothing is typed twice.
1. Lead and site visit rooms (built).
2. Drawing takeoff measurements.
3. Estimate lines: quantity times rate, plus overhead, profit and contingency.
4. BOQ items.
5. Proposal and contract value, then the project budget.
6. Schedule activities linked to BOQ items.
7. Site progress: daily reports, snags, inspections, certified work done.
8. Purchase orders, deliveries, site stock and vendor bills.
9. Invoices and payments.
10. Vouchers, ledgers and trial balance.
11. Financial statements and period close.

### 13.3 Unifying rules

- Every record in modules 1 to 5 carries a project id. In accounts the project is the cost centre.
- Only the accounts module writes ledgers. Other modules post through `post_from_event()` and never insert voucher lines themselves.
- Posted vouchers, issued estimates, issued BOQ versions, approved daily reports and locked periods are read-only. A correction is a new, reversing record.
- Cost-side and client-side money stay in separate tables, as in section 4.
- The build rules in section 3 still apply: no paid service, totals in SQL, one migration per change, row level security with a SQL test per role.

### 13.4 Permissions for the new modules

Full = create, read, update, archive. Own = records on projects the user belongs to. No = the server refuses it.

| Area | Owner | Manager | Designer | Site Engineer |
| --- | --- | --- | --- | --- |
| Estimates and takeoff (quantities, client rates) | Full | Full | Own | No |
| Cost rates, rate library costs, margins | Full | Full | No | No |
| Tenders, quote requests, bid comparison | Full | Full | No | No |
| BOQ with client rates | Full | Full | Own | No |
| BOQ quantities only | Full | Full | Own | Read on assigned |
| Schedule: view | Full | Full | Own | Assigned |
| Schedule: edit, baselines | Full | Full | Own | Update progress on assigned activities |
| Daily reports | Full | Read, approve | Read | Create and edit on assigned |
| Snags | Full | Full | Own: create, verify | Assigned: create, fix |
| RFIs and submittals | Full | Full | Own: create, answer | Assigned: create |
| Inspections and checklists | Full | Full | Read | Fill on assigned |
| Check in and check out (top bar) | Own; view and edit all | Own; view and edit all | Own | Own |
| Site stock receipts and issues (quantities only) | Full | Full | Read | Assigned |
| Vouchers, ledgers, bank, vendor bills | Full | Post and view; approve bills up to a limit | No | No |
| Trial balance, financial statements | Full | Read | No | No |
| Depreciation, accrual and unbilled revenue runs | Full | Prepare | No | No |
| Close or reopen a period | Full | No | No | No |
| Sales targets, forecast, collections | Full | Full | Own | No |

---

## 14. Corrections to the current software (Phase 7)

- **C1 — Password reveal on sign-in:** Every password field (sign in, sign up, reset, accept invite) has an eye button labelled Show password / Hide password, hidden by default and resetting to hidden on reload/leave.
- **C2 — Check-in and check-out in the top bar, for every role:** Top header bar Check-in/Check-out control with server time + device time (offline queue), work location (`Office`, `Project site`, `Client meeting`), optional non-blocking geolocation, single open check-in enforced, reused by site-visit check-ins, auto-closed by daily job when forgotten, editable by Manager & Owner with audit, plus Who-is-in & CSV attendance report.
- **C3 — Project management:** Stage changes logged to the second with user, project members managed by Owner/Manager, stage/designer/overdue filters, budget bar restricted to Owner & Manager, archived projects restorable, target date badge.
- **C4 — Notifications:** Realtime <= 5s, unread badge, mark one/all read, exact deep-link, no duplicates for same event, per-type user preferences, digest respects daily email cap, new v2.1 event types.

---

## 15. Estimating, takeoff and tenders

Module 1. An estimate turns measured quantities and rates into a priced scope. A tender turns that scope into a contract or a purchase.

### 15.1 Rate library
- Rate items: code, name, unit, trade and wastage percent, with dated material, labour and equipment rates. History is kept, as for product prices. Material rates can pull from the product catalogue trade price.
- Assemblies: a named bundle of rate items with quantities per unit. Editing an assembly changes draft estimates only, never issued ones.
- CSV import and export with column mapping and a duplicate check on code.
- Cost rates live in `rate_item_costs`. Designers see names and client rates only.

### 15.2 Drawing takeoff
- Upload PDF or image drawings per project with number, title, discipline and revision. Pages render in the browser with PDF.js. No server renders anything.
- Set the scale by clicking two points of a known length. Measuring is blocked until scale is set.
- Tools: length (polyline), area (polygon with cut-outs), count (markers). Site visit rooms appear as ready-made floor and wall quantities. Snap to points. Zoom and pan stay smooth on tablets and phones.
- Measurements are stored as coordinates and quantities in JSON (`<= 5,000` per drawing), never as images, to protect the 500 MB database (`<= 10 MB` drawings, warn `> 5 MB`). A new drawing revision marks measurements `Needs review`.

### 15.3 Estimates
- Belongs to a project or a lead. Adjustments: wastage, overhead %, profit %, contingency %, escalation and tax. Cost/margin view is Owner & Manager only.
- Versions: `Draft`, `Issued`, `Superseded` (trigger freezes issued versions). Side-by-side version comparison and 1-click convert to BOQ or Proposal lines.

### 15.4 Tenders and quote requests
- Tender register with bid/no-bid decision, addenda, and Won conversion to Project + BOQ.
- RFQ packages with secret vendor links (`/q/:token`), bid locking on due date, comparison matrix marking lowest rates, and 1-click `award_rfq()` creating a Draft Purchase Order.

## 16. Bill of quantities
Module 2. Hierarchical BOQ (`03.02.005`), takeoff quantity sync, revisions, change-order variations, Excel/CSV import, CSV/PDF export, Site Engineer progress proposals -> Manager certification, and Running Bills with retention & advance recovery.

## 17. Project scheduling
Module 3. WBS and up to ~500 activities per project, 4 dependency link types (`FS`, `SS`, `FF`, `SF`) + lag, cycle rejection, PL/pgSQL `recalc_schedule()` (`< 1s`), calendars & holidays, up to 3 baselines, SVG Gantt + mobile swipe list, S-curve, weekly resource overload warnings, 2/6-week trade look-ahead, delay log, procurement `order_by_date` alerts, and MS Project XML + CSV import/export.

## 18. Site management
Module 4. Offline-capable Daily Reports (1 per project/day, `Draft -> Submitted -> Approved` lock, up to 10 compressed photos, attendance hours & deliveries), Drawing-Pinned Snags (migrated from `punch_items`, `Open -> Fixed -> Verified`), RFIs (+ Change Order draft), Submittals (syncing Board selections), Inspections & Checklists (failed check -> auto Snag), Drawing Register, Meeting Minutes -> Tasks, Site Stock (GRN & issues), and Safety Log.

## 19. Accounts and ERP
Module 5. Double-entry accounting (`Owner`/`Manager` only):
- **19.1 Chart of accounts**: 5 groups, protected system accounts, project cost centres, April FY start.
- **19.2 Vouchers**: `Receipt`, `Payment`, `Journal`, `Contra`, `Sales`, `Purchase`, `Credit Note`, `Debit Note`, keyboard-first grid, balanced before post, immutable once Posted, Reverse with reason, Day/Cash/Bank books.
- **19.3 Automatic postings (`post_from_event`)**: invoices, running bills (with retention), client receipts, advance offsets, GRN receipts, vendor bills, vendor payments, stock issues.
- **19.4 Period-end adjustments**: accruals, SLM/WDV fixed asset depreciation, unearned client advances, certified unbilled WIP revenue (auto-reversed next period), weighted-average stock valuation + 90-day slow-moving report.
- **19.5–19.7 Ledgers, Statements & Close**: Account & Party ledgers with 0–30/31–60/61–90/90+ ageing, Trial Balance (`Dr = Cr`), GST Input vs Output summary, P&L, Balance Sheet (`Assets = Liabilities + Equity`), Indirect Cash Flow (PDF & CSV exports), month-end close checklist, Owner-only `reopen_period`, and `close_year` to Retained Earnings.
- **19.8–19.10 Bank, Vendor Bills & Controls**: Bank CSV reconciliation, petty cash, 3-way match Vendor Bills (`Creator != Approver`, Manager limit), deferred balance constraint trigger, and period-lock triggers.

## 20. Sales and client tracking
Module 6. Monthly/quarterly `sales_targets`, stage-weighted `sales_forecast` (`expected_close_date`), Client 360° timeline & touchpoints, `calc_client_health()` (`Good`, `Watch`, `At risk`), `collection_promises`, revocable Client Status Portal (`/s/:token`), Handover Survey (`/f/:token`), Referrals & Client Lifetime Value, and accounting-driven `project_profitability`.

## 21–25. Data model, Edge Functions, Build Phases (7–14) & Guardrails

- **Phase 7:** Corrections C1–C4, top-bar attendance, notifications upgrade, Lead-First proposals & Won handoff.
- **Phase 8:** Rate library, assemblies, PDF.js drawing takeoff (`<= 10 MB` drawings, `<= 5,000` measurements JSON), estimates, BOQ & running bills.
- **Phase 9:** Tenders & vendor RFQs (`/q/:token`, `get-rfq`, `submit-rfq-bid`, bid matrix, `award_rfq`).
- **Phase 10:** Project scheduling (`recalc_schedule` CPM in PL/pgSQL `< 1s` for `<= 500` activities, 4 dependency types, baselines, Gantt + mobile swipe list, MS Project XML).
- **Phase 11:** Site management (offline daily reports with `<= 10` photos, drawing snag pins + punch migration, RFIs, submittals, checklists, drawing register, meeting minutes, site stock/GRN, safety log).
- **Phase 12:** Accounts core (Chart of Accounts, Tally-style balanced vouchers, `post_from_event()`, day/cash/bank books, ledgers, trial balance, bank CSV reconciliation, 3-way match vendor bills).
- **Phase 13:** Period-end adjustments (accruals, depreciation, unearned advances, WIP unbilled revenue, weighted-avg stock valuation), P&L, Balance Sheet, Cash Flow, Month/Year-end close.
- **Phase 14:** Sales targets, weighted forecast, `calc_client_health`, collections & promises, Client Status (`/s/:token`), Handover Survey (`/f/:token`), accounting-driven profitability, Client LTV/Referrals, Lighthouse >= 90 & seed data.
- **Free-Tier Guardrails & Hosting Override (`GEMINI.md`)**: Daily `pg_dump` + CSV backup workflow once accounts are live, `<= 200 KB` gzipped first-route JS, WebP `<= 1600 px` compression, and **Vercel** hosting (while keeping portable `dist/` static assets).

---

## 26. Version 2.2: HR, flexible roles and one simple app

Studio Desk becomes one app for sales, design, site, purchases, accounts and HR, with one login and one record of each person, client and project. Where this section differs from earlier ones, this section wins (except user-approved workspace overrides in [GEMINI.md](file:///C:/Users/arun1/Downloads/Crafted%20Notion/GEMINI.md) for **Crafted Notion - Studio CRM** branding and **Vercel** hosting).

### 26.1 One app, one look
| Menu | What sits under it |
|---|---|
| Today | My tasks, follow-ups, approvals, check in and out |
| Sales | Leads, clients, site visits, estimates, proposals |
| Projects | Rooms, boards, BOQ, schedule, site, changes |
| Purchases | Products, vendors, quotes, purchase orders, stock |
| Accounts | Vouchers, day book, bills, invoices, bank, statements |
| HR | People, attendance, leave, payroll, expense claims |
| More | Reports, settings, roles, audit log |

- A menu appears only if the user may open something in it. All existing routes remain valid.
- Approvals (leave, claims, bills, POs, discounts) arrive in one inbox on Today.

### 26.2 Interior designer workspace
- Room-first workflow (`Overview`, `Rooms`, `Boards`, `Selections`, `BOQ`, `Timeline`, `Site`, `Files`; `Money` tab only with permission).
- Selected products flow to BOQ, proposal, and PO without retyping; visual grid, room templates/palettes, and 4 phone site buttons (`Photo`, `Measure`, `Snag`, `Note`).

### 26.3 Tally friendly
- Shortcuts (`F2` Date, `F4` Contra, `F5` Payment, `F6` Receipt, `F7` Journal, `F8` Sales, `F9` Purchase, `Alt+F5` Debit note, `Alt+F6` Credit note, `Alt+C` inline ledger, `Alt+G` Go to, `Ctrl+A` Accept & post, `Esc` back with unsaved warning) + on-screen buttons, Indian grouping (`12,34,567.00`), drill-down, Tally XML export & Excel opening-balance import.

### 26.4 HR
- Employee file, onboarding/exit checklists, attendance (reusing top-bar `attendance`), leave & holidays, payroll (`Draft -> Reviewed -> Approved -> Locked`, effective-dated statutory rules `PF / ESI / PT / TDS / LWF` in Settings, `salary_structures`, `employee_bank` w/ last 4 digits of Aadhaar only), expense claims (paid via `post_from_event`), performance reviews, and hiring pipeline.

### 26.5 Roles and permissions
- Replaces fixed role checks with editable permissions via `roles`, `permissions`, `role_permissions`, `user_roles` (with optional `expires_at`), `approval_limits`, and `has_permission(area, action, owner_id, project_id)` RLS enforcement.
- Starter templates: `Owner`, `Manager`, `Designer`, `Site Engineer`, `Accountant`, `HR` (plus copy/custom roles), Area x (`View`, `Add`, `Edit`, `Approve`, `Export`), record scope (`Own`, `Assigned`, `All`), specialized flags (`can_see_cost_margin`, `can_see_salaries`, `can_see_bank_details`, `can_close_periods`, `can_manage_users`), read-only `View as`, at-least-one-Owner safety, self-approval guard, and full `audit_log` tracking.

### 26.7–26.9 Upgrade Phases (15 to 18) & Safe Upgrade Rules
- **Phase 15**: Flexible roles, `has_permission()`, Role Editor, approval limits, `View as`, and feature-flagged grouped menu.
- **Phase 16**: People, onboarding/exit, shifts, leave, holidays, and expense claims.
- **Phase 17**: Salary structures, advances, effective-dated statutory rules, payroll runs, payslips, and bank sheet (behind Settings switch off by default).
- **Phase 18**: Room-first designer workspace, Tally hotkeys/XML/Excel import, performance reviews, and hiring.
- All upgrades are additive (`profiles.role` retained), feature-flagged **off** by default in `settings.v22_features`, and verified against baseline tests & trial balance before enabling.

