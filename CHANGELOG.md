# Changelog

All notable changes to **Crafted Notion - Studio CRM** are documented in this file.

## [0.22.4] - Employee Task Management & Project Team Member Controls

### Added
- **Migration 36 & RLS Tests (`20261224000036_task_management_and_project_members.sql`, `rls_task_management_and_members.sql`)**: Extended `public.tasks` with nullable `project_id` (supporting both project and general studio tasks), `priority` (`Low` / `Medium` / `High` / `Urgent`), `assigned_by`, `assigned_at`, `started_at`, `completed_at`, `completed_by`, `completion_notes`, `checklist`, and `assignee_employee_id`, added `sync_task_lifecycle()` + `notify_task_events()` (`task_assigned` / `task_completed` notifications), updated `is_assigned_to_project()` & `tasks` RLS so any assigned employee can work on and complete assigned tasks, and added `manage_project_members()` RPC with `project_member_added` notifications.
- **Employee Tasks Hub (`/tasks`) & Today Action Card (`TasksPage.tsx`, `TaskFormModal.tsx`, `CompleteTaskModal.tsx`, `TaskCard.tsx`, `TodayPage.tsx`, `ContractorTodayView.tsx`)**: Added `/tasks` under the **Projects** sidebar group with List/Board views, `My Tasks` / `Assigned by Me` / `All Studio Tasks` scopes, priority/project/employee filters, interactive checklists, live timers, completion notes, CSV export, and actionable `My assigned tasks` on Today.
- **Proper Project Team Add/Remove (`ProjectMembersCard.tsx`, `ProjectDetailPage.tsx`, `ProjectsPage.tsx`)**: Added structured **Project Team & Members** management with Lead selector, searchable employee Add Member picker, explicit Remove button with 10-second Undo, New Project team assignment, and member count badges.

## [0.22.3] - Security, RBAC, Accountant Parity & Bugfix Pass

### Fixed
- **SQL Security, RBAC & Accounting Fixes (`20261224000035_audit_bugfixes_rls_and_functions.sql`, `rls_audit_bugfixes.sql`)**:
  - Replaced nonexistent `project_members` lookup in `has_permission_for_user()` with project `owner_id`/`member_ids`/task/snag/visit checks and granted `EXECUTE` to `service_role` for delegated invites.
  - Added `guard_advances_self_service()` trigger + split `advances` RLS policies to block employee self-approval or tampering with advance amounts/recovery; added `payroll_runs_safe` view to protect studio-wide payroll totals from non-salary users.
  - Extended `accounts` permission parity to `accountant` across `fin_years`, `periods`, `parties`, `voucher_lines`, `bank_statement_lines`, `vendor_bill_lines`, `bill_approvals`, `petty_cash_entries`, `fixed_assets`, `depreciation_runs`, `period_adjustments`, `closing_runs`, `invoices`, `payments`, `purchase_orders`, `project_financials`, `project_profitability`, and Phase 12/13 RPCs, while keeping Designer/Site Engineer zero-money isolation intact.
  - Fixed `propose_unbilled_revenue()` (`bi.rate` -> `bi.unit_rate`), `convert_lead()` (`can_access_lead(v_lead.id)` for Manager), `contractors_select_scoped` (removed stale `'contractor'`/`'procurement'` role strings), `email_queue` pending `INSERT` policy for staff, and cross-project scoping on `attachments`, `activities`, and `studio-files` `storage.objects`.
- **Edge Functions, Embed Headers & CI Backups**: Added `CRON_SECRET`/auth checks to `daily-job` and `send-email`, honored `MAIL_FROM` in `send-email` Brevo fallback, replaced global `X-Frame-Options: DENY` with `/enquiry/*` `Content-Security-Policy: frame-ancestors *` in `vercel.json`, declared `verify_jwt = false` for public token Edge Functions in `supabase/config.toml`, and updated `.github/workflows/backup.yml` to cover Phases 15–18 tables and fail loudly on `psql` errors.
- **Frontend Bugs & RBAC Alignment**: Fixed `RoleRoute` + `App.tsx` + `accounts/hooks.ts` + `statements.ts` for `accountant` & custom RBAC roles, enforced read-only guards during `View As`, routed Designer CSV imports via `save_designer_lead`, fixed `ProjectSiteOpsTab` `duration_seconds`, `DesignerRoomWorkspace` `'Finishing'` category, `DrawingTakeoffPage` cutout invalidation, `OrdersPage` PO `notes` & `MaterialEstimatorModal` Manager cost sync, `GlobalSearchModal` client route, HR attendance modal permissions, `PayrollPanel` double-hook & statutory state sync, `SiteVisitPage` offline room rendering & error handling, `offlineDb` daily report sync fields, public portal `apikey` headers, added `invoice_prefix` + `tax_rates` editing and Phase 8–18 exports in Settings, and added inline Edit & soft-Archive (10s Undo) UI across Vendors, Products, PO headers, Project Rooms/Files, Tasks, Punch Items, Snags, and Draft Proposal line items.

## [0.22.2] - Advanced Analytics Studio & Interactive Report Builder

### Added
- **Twenty-Style Analytics Studio (`ReportsCharts.tsx`, `analytics.ts`, `ReportsPage.tsx`, `ReportsExecutivePdf.tsx`)**: Added Revenue Collected Area Chart, ordered Pipeline Conversion Funnel with step conversion percentages, Monthly Enquiries vs Wins Composed Chart, Lead Source & Size Mix Donut Chart, Project Budget vs Spent Utilization Bar Chart, a **Custom Report Builder** (`Leads` / `Projects` / `Payments` × `Group By` × `Count / Sum / Avg` × `Bar / Area / Donut` + instant CSV export), and lazy-loaded **Executive Analytics PDF** export (`@react-pdf/renderer`).

## [0.22.1] - Unified Sidebar Navigation & Always-On Studio Modules

### Changed
- **Removed Settings Feature Switches Card (`SettingsPage.tsx`, `hooks.ts`)**: Removed the manual v2.2 feature-switch panel so **Role & Permission Matrix**, **HR / Payroll / Reviews / Hiring**, **Tally Prime Mode**, and **Room-First Designer Workspace** are active by default and governed cleanly by RBAC permissions.
- **Unified 7-Group Sidebar & Mobile Directory (`AppShell.tsx`)**: Replaced the split feature-flagged navigation with one consistent 7-group sidebar (**Today**, **Sales** → *Leads*, *Clients*, **Projects**, **Purchases**, **Accounts**, **HR**, and **More** → *Reports*, *Settings*), `Alt+G` Go-To navigator, and a mobile **More** sheet for 1–2 tap access to every workspace.
- **Documentation (`docs/USER_MANUAL.md`)**: Updated the Studio User Manual for the unified sidebar, role templates, Tally shortcuts/XML, Designer Room Workspace, and full HR/Payroll suite.

## [0.22.0] - Phase 18: Designer Room-First Workspace, Tally Prime Mode, Performance Reviews & Hiring

### Added
- **Phase 18 Database Migration & RLS Tests (`20261223000034`, `rls_phase18_tally_designer.sql`)**: Added `room_templates` (with 4 starter interior design palette presets), zero-retype SQL RPCs (`push_selections_to_boq`, `push_selections_to_proposal`, `push_selections_to_po`), `reviews` (with `guard_review_rules()` blocking self-reviews and shielding `Draft` reviews from employees), `job_openings`, `candidates`, and atomic `convert_candidate_to_employee()`.
- **Tally Prime Experience** (`src/features/accounts/tally.ts`, `VoucherEntryGrid.tsx`, `AccountsWorkspace.tsx`, `AppShell.tsx`, `format.ts`): Added clickable & keyboard voucher shortcuts (`F2`, `F4`–`F9`, `Alt+F5`, `Alt+F6`, `Alt+C` inline ledger modal, `Alt+G` Go-To navigator, `Ctrl+A` post, `Esc` dirty draft guard), Tally `ENVELOPE` XML export, CSV/Excel opening-balance importer, and `formatIndianNumber()` (`12,34,567.00`), gated by `settings.v22_features.tally_mode`.
- **Room-First Interior Designer Workspace** (`DesignerRoomWorkspace.tsx`, `ProjectDetailPage.tsx`, `ProjectBoardsTab.tsx`): Added lazy-loaded 4-button mobile site kit (`Photo`, `Measure`, `Snag`, `Note`), visual room cards & 1-click palette templates, and zero-retype **Push to Draft BOQ / Proposal / PO**, gated by `settings.v22_features.designer_workspace`.
- **HR Performance Reviews & Hiring Pipeline** (`ReviewsAndHiringPanel.tsx`, `reviewsHiringSchemas.ts`, `HrPage.tsx`): Added lazy-loaded **Reviews** and **Hiring** tabs under `/hr` with self-review protection and 1-click **Hire → Onboard**, gated by `settings.v22_features.hr_module`.

## [0.21.0] - Phase 17: Salary Structures, Protected Bank Details, Statutory Rules & Payroll Runs

### Added
- **Phase 17 Payroll & Statutory Migration (`20261223000033`, `rls_phase17_payroll.sql`)**: Added control accounts (`1150 Employee Advances`, `2060 Accrued Labour Clearing`, `2065 Salaries & Wages Payable`, `2140 Statutory Payables (PF/ESI/PT/TDS)`), `has_sensitive_hr_flag()`, `my_employee_id()`, protected tables (`salary_structures`, `employee_bank` storing only `pan_last4`, effective-dated `statutory_settings` defaulting all deductions off until accountant confirmation, `advances`, `payroll_runs`, `payroll_lines`), `guard_payroll_run_lifecycle()`, `guard_payroll_line_lock()`, `calculate_payroll_run()`, and extended `post_from_event()` for `salary_advance`, `payroll_run` (clearing `2060` for absorbed project `time_entries`), and `payroll_payment`.
- **Payroll Workspace & Payslip PDF** (`src/features/payroll/`, `HrPage.tsx`): Added lazy-loaded **Payroll** tab under `/hr` gated behind `settings.v22_features.payroll_module` (off by default) with monthly run calculation, Maker-Checker status transitions (`Draft -> Reviewed -> Approved -> Locked`), Bank Payment Sheet CSV export, individual `@react-pdf/renderer` Payslip PDFs, salary structures, masked bank details, advances, and effective-dated statutory rules.

## [0.20.0] - Phase 16: People, Onboarding/Exit, Leave & Expense Claims

### Added
- **Phase 16 HR Migration & RLS Tests (`20261223000032`, `rls_phase16_hr_leave.sql`)**: Added `shifts`, `employees` (backfilled & auto-synced from `profiles`, supporting non-login staff + onboarding/exit checklists & issued assets), `employee_documents` (Storage path + 4-digit Aadhaar constraint), `holidays`, `leave_types` (`CL`, `SL`, `EL`, `LOP`), `leave_balances`, `leave_requests`, `expense_claims`, `hr_attendance_register` view reusing top-bar `attendance`, self-approval blocks (`guard_leave_self_approval`, `guard_claim_self_approval`), `approval_limits` check on claims, and `post_from_event('expense_claim')` posting balanced reimbursement vouchers.
- **HR Workspace & Today Approvals Inbox** (`src/features/hr/`, `HrPage.tsx`, `TodayApprovalsInbox.tsx`, `App.tsx`, `TodayPage.tsx`): Added lazy-loaded `/hr` tabs (**People & Checklists**, **Attendance & Shifts**, **Leave & Holidays**, **Expense Claims** with compressed receipt uploads and **Pay & Post Voucher**), gated behind `settings.v22_features.hr_module` (off by default), plus a unified **Approvals Inbox** on Today.

## [0.19.0] - Phase 15: Flexible Roles, Approval Limits, View As & Grouped Menu

### Added
- **Phase 15 Migration & RBAC Tests (`20261223000031`, `rls_phase15_rbac.sql`)**: Added `roles`, `permissions`, `role_permissions`, `user_roles` (with optional `expires_at`), `approval_limits`, `settings.v22_features` (all switches off by default), `studio_display_config.v22_features`, `sync_profile_to_user_roles()`, `guard_at_least_one_owner()`, `has_permission()`, `get_effective_permissions()`, dynamic `guard_vendor_bill_approval()` limits, and atomic `has_permission()` RLS swaps for `audit_log`, `settings`, `accounts`, `vouchers`, `bank_accounts`, `vendor_bills`, and `sales_targets`.
- **Role Editor, View As & Grouped Nav** (`src/features/rbac/`, `SettingsPage.tsx`, `AppShell.tsx`, `invite-team-member`): Added Owner **Feature Switches (v2.2)** card, lazy-loaded Role Matrix Editor (`Area x View/Add/Edit/Approve/Export`, record scope, sensitive switches, rupee approval limits, temporary role expiry grants, and read-only **View as** preview banner), and Settings-toggled grouped 7-item menu (`Today`, `Sales`, `Projects`, `Purchases`, `Accounts`, `HR`, `More`) preserving all existing routes.

## [0.18.1] - PRD v2.1 Final Parity Polish

### Added
- **Parity Migration & SQL Verification (`20261223000029`, `20261223000030`, `rls_prd_v2_1_parity.sql`, `seed.sql`)**: Added system account `1115` (`Retention Receivable`), completed `post_from_event()` (`running_bill`, `grn`, `stock_issue`, `vendor_payment`), added `offset_client_advance()`, added `notify_snag_assigned` trigger (`snag_assigned`) + expanded daily digest bell alerts, fixed `enforce_voucher_balance()` trigger table-branching on commit, added `leads.referrer_name`, `leads.expected_close_date`, and `clients.is_repeat_client` to `sales_forecast`, and seeded a balanced opening voucher pair.
- **Accounts & CRM Attribution UI** (`VendorBillsPanel.tsx`, `StatementsAndClosePanel.tsx`, `LeadDetailPage.tsx`, `ClientDetailPage.tsx`): Added **Mark Paid & Post Payment** on Approved vendor bills, **Offset Client Advance vs Invoice (2030 -> 1110)** under Period Close, `Expected close date` & `Referrer / Partner` on Leads, and `Repeat client` toggle/badge on Clients.

## [0.18.0] - Phase 14: Sales Targets, Client Health, Status Portal (/s/:token), Handover Survey (/f/:token) & Polish

### Added
- **Phase 14 Migration & RLS Tests (`20261223000028`, `rls_phase14_portal_health.sql`)**: Added `sales_targets` (Designer reads own, Owner/Manager full), `stage_probabilities`, `sales_forecast` view, `project_profitability` view (ledger-driven revenue & costs with operational fallback), `client_touchpoints`, `collection_promises`, `portal_links`, `handover_surveys`, `calc_client_health()`, `get_portal_by_token()`, `submit_survey_by_token()`, and expanded `generate_daily_studio_digest()` (overdue snags, bills due in 3d, promises due, day-3 month-end reminder).
- **Public Portals & Growth UI** (`get-portal` & `submit-survey` Edge Functions, `PublicPortalPage.tsx`, `PublicSurveyPage.tsx`, `Client360GrowthSection.tsx`, `GrowthReportsSection.tsx`, `TodayGrowthStrip.tsx`): Client Status Portal (`/s/:token`), Handover Survey (`/f/:token`), Client 360 Health badges & link controls, Sales Target Attainment, Weighted Pipeline Forecast, and daily `pg_dump` backup workflow (`.github/workflows/backup.yml`).

## [0.17.0] - Phase 13: Period-End Adjustments, Financial Statements & Close

### Added
- **Phase 13 Migration & RLS Tests (`20261223000027`, `rls_phase13_statements.sql`)**: Added control accounts (`1140` Unbilled Revenue, `1590` Accumulated Depreciation, `2040` Accrued Expenses, `5050` Depreciation Expense), `fixed_assets`, `depreciation_runs`, `period_adjustments`, `closing_runs`, `run_depreciation()` (SLM & WDV), `propose_accruals()`, `propose_unbilled_revenue()`, `post_period_adjustment()` (with next-period auto-reversal), `value_stock()` (weighted-average + 90-day slow-moving alert), `close_period()`, Owner-only `reopen_period()`, Owner-only `close_year()`, and live SQL views `profit_loss`, `balance_sheet`, and `cash_flow`.
- **Financial Statements & Period-End Workbench** (`StatementsAndClosePanel.tsx`, `StatementsPdfDocument.tsx`, `statements.ts`): Profit & Loss, Balance Sheet parity indicator (`Assets = Liabilities + Equity`), Indirect Cash Flow, Fixed Asset depreciation runs, Accrual/WIP adjustments, weighted-average Stock Valuation, Month/Year Close checklist, and lazy PDF/CSV statement exports.

## [0.16.0] - Phase 12: Double-Entry Accounting Core, Vouchers & Vendor Bills

### Added
- **Phase 12 Accounting Migration & RLS Tests (`20261222000026`, `rls_phase12_accounts.sql`)**: Added `fin_years`, `periods` (`Open` | `Locked`), `accounts` (Indian Interior & Fit-Out Chart of Accounts seeded via `seed_chart_of_accounts()` with `guard_system_account_delete()`), `parties`, `vouchers`, `voucher_lines` (deferred `enforce_voucher_balance()` trigger, `block_posted_edit()` period-lock & immutability guard), `save_balanced_voucher()`, `post_voucher()`, `reverse_voucher()`, `post_from_event()` (invoices, client payments, approved vendor bills, petty cash), `bank_accounts`, `bank_statement_lines`, 3-way match `vendor_bills` + `vendor_bill_lines` + `bill_approvals` (`guard_vendor_bill_approval()` enforcing Creator != Approver & Manager limit), `petty_cash_entries`, and views `trial_balance`, `account_ledger`, `party_ageing`, and `gst_summary` — strictly restricted to `Owner` & `Manager`.
- **Accounts Workspace & Voucher Grid** (`AccountsWorkspace.tsx`, `VoucherEntryGrid.tsx`, `VendorBillsPanel.tsx`, `AccountsPage.tsx`): Tally-style keyboard-first double-entry voucher entry, Day/Cash/Bank books, Trial Balance, GST Input/Output summary, Party Ageing (0–30 / 31–60 / 61–90 / 90+ days), 3-Way Match Vendor Bills, Bank CSV Reconciliation, Petty Cash, and Tally/Zoho CSV export, wired to `/accounts` (`STUDIO_ADMIN_ROLES`) and `Reports` (`Owner`/`Manager` only).

## [0.15.0] - Phase 11: Site Management, Offline Daily Reports & Snag Pins

### Added
- **Phase 11 Migration & RLS Tests (`20261222000025`, `rls_phase11_site.sql`)**: Added `daily_reports` (10-photo check & `lock_approved_daily_report` trigger), `report_manpower`, `report_equipment`, `snags` (drawing `(pin_x, pin_y)` coords, `punch_items` backfill, `guard_snag_role_transition` blocking Site Engineer verify/archive), `rfis` (+ `rfi_to_change_order`), `submittals` (`sync_submittal_to_selection`), `inspection_templates`, `inspections`, `inspection_results` (`auto_snag_on_failed_inspection`), `meeting_minutes`, `action_items` (`auto_task_from_action_item`), `grn`, `grn_lines`, `stock_movements`, quantity-only `project_site_stock` view, and `safety_incidents`.
- **Site Ops Tab, Drawing Snag Pins & PDF Export** (`ProjectSiteOpsTab.tsx`, `DrawingSnagPinViewer.tsx`, `SiteReportPdfDocument.tsx`, `offlineDb.ts`): Offline-queued Daily Reports (Dexie v3 + WebP `<= 1600px` photo compression), interactive normalized snag pin viewer, RFIs & Submittals workflow, Site Inspections & Meeting Minutes, GRN/Site Stock quantities ledger, Safety Log, and lazy `@react-pdf/renderer` Site Report export.

## [0.14.0] - Phase 10: Critical-Path Project Scheduling & Gantt

### Added
- **Phase 10 CPM Engine & Migration (`20261222000024`)**: Added `work_calendars`, `calendar_exceptions`, `wbs_nodes`, `schedule_activities` (`<= 500`/project), `activity_links` (`FS`, `SS`, `FF`, `SF` + lag), `schedule_baselines` (max `3`), `baseline_activities`, `activity_resources`, `delay_log`, `block_link_cycle()` trigger, `recalc_schedule()` topological forward/backward pass (`< 1s` for 500 activities), `save_baseline()`, and `rls_phase10_schedule.sql` stress & RLS tests.
- **Lazy Gantt, Mobile Swipe Cards & Analytics** (`ScheduleGanttView.tsx`, `ScheduleAnalyticsPanel.tsx`, `cpm.ts`, `cpmHooks.ts`, `ProjectScheduleTab.tsx`): Desktop SVG-linked Gantt (Day/Week/Month, baseline ghost bars, Crafted Red `Critical` highlighting), mobile progress cards, 2/6-week trade Look-Ahead with `order_by_date` alerts, weekly resource overload warnings, S-Curve chart, Delay Log, and MS Project XML + CSV import/export.

## [0.13.0] - Phase 9: Tenders & Vendor Quote Requests (`/q/:token`)

### Added
- **Phase 9 Migration & RLS Tests (`20261222000023`)**: Added `tenders`, `tender_addenda`, `rfq_packages`, `rfq_items`, `rfq_invites` (`>= 32`-char `secret_token`), `rfq_bids` (all locked to Owner/Manager only), `get_rfq_by_token`, `submit_rfq_bid_by_token` (due-date locking + notifications), `award_rfq` (creates Draft Purchase Order & `po_lines`), and `convert_won_tender`.
- **RFQ Edge Functions**: Added `get-rfq` and `submit-rfq-bid` (`--no-verify-jwt`, IP rate-limited).
- **Tenders, Bid Matrix & Vendor Portal** (`src/features/tenders/`, `OrdersPage.tsx`, `App.tsx`): Added lazy-loaded **Tenders & RFQs** workspace in Orders (Vendor invites, Bid Comparison Matrix highlighting `Lowest` line rates + exclusions + lead times, 1-click **Award Package**, and Won Tender -> Project conversion) plus mobile-first public `/q/:token` quote entry (`PublicRfqPage`).

## [0.12.0] - Phase 8: Rate Library, PDF.js Drawing Takeoff, Estimates & BOQ

### Added
- **Phase 8 SQL Schema & Functions (`20261222000022`)**: Added `rate_items`, `rate_item_costs` (Owner/Manager-only RLS), `assemblies`, `assembly_lines`, `drawings` (`<= 10 MB`), `takeoff_measurements`, `estimates`, `estimate_lines`, `estimate_line_costs` (Owner/Manager-only RLS), `boqs`, `boq_items`, `boq_progress`, `running_bills`, `site_engineer_boq_items` quantity-only view, `freeze_issued_estimate` / `freeze_issued_boq` / `propagate_drawing_revision` triggers, and SQL RPCs (`seed_takeoff_from_rooms`, `compare_estimates`, `estimate_to_boq`, `boq_to_proposal`, `refresh_boq_from_takeoff`, `generate_running_bill`).
- **Rate Library & Studio Assemblies** (`src/features/estimating/RateLibraryTab.tsx`, `OrdersPage.tsx`): Searchable catalog with client rates, Owner/Manager cost breakdown, CSV import/export, and composite Assemblies builder.
- **Lazy `PDF.js` Drawing Takeoff Canvas** (`ProjectDrawingsTab.tsx`, `DrawingTakeoffPage.tsx`, `src/features/estimating/math.ts`): Mandatory 2-point scale calibration gate, snap-to-point Polyline / Polygon-with-cutouts / Count pin tools, Ramer–Douglas–Peucker point simplification, Site Visit room auto-seeding, and superseded revision review flags.
- **Versioned Estimates, Hierarchical BOQ & Running Bills** (`ProjectEstimatesTab.tsx`, `ProjectBoqTab.tsx`, `ProjectDetailPage.tsx`): Overhead/profit/contingency/escalation controls, `compare_estimates` side-by-side version diff, 1-click Estimate -> BOQ -> Proposal flow, CSV BOQ import/export, Site Engineer quantity-only progress logging, Manager certification, and Running Bill invoice generation (retention + advance recovery).

## [0.11.0] - Phase 7: PRD v2.1 Corrections C1–C4, Attendance & Lead-First Proposals

### Added
- **PRD v2.1 Specification (`docs/PRD.md`) & Phase 7 Migration (`20261222000021`)**: Updated `docs/PRD.md` with Sections 13–25, added `attendance` table + `check_in_attendance` / `check_out_attendance` / `edit_attendance_times` / `auto_close_forgotten_checkouts`, notification deduplication (`emit_notification` + `dedupe_key`), nullable `proposals.project_id` for lead-first proposals, and daily digest role alignment (`owner`, `manager`, `designer`, `site_engineer`).
- **C1 Password Reveal, Reset & Optional TOTP 2FA** (`PasswordInput`, `ResetPasswordPage.tsx`, `MfaEnrollCard.tsx`, `LoginPage.tsx`, `SignupPage.tsx`): Show/hide eye toggles on every password field, `/reset-password` recovery flow, and optional TOTP MFA setup & verification.
- **C2 Top-Bar Workday Check-In / Check-Out** (`TopBarAttendanceControl.tsx`, `AttendanceReportModal.tsx`, `offlineDb.ts`): Always-accessible Check-in/Check-out timer across desktop and mobile headers for every role, work-location selector (`Office`, `Project site`, `Client meeting`), Dexie offline queueing, site-visit check-in reuse, Owner/Manager Who's In + edited-time audit + CSV export.
- **C3 Project Management & C4 Notifications Polish** (`ProjectsPage.tsx`, `ProjectDetailPage.tsx`, `StudioOpsSection.tsx`): Stage/designer/overdue/archived project filters + 1-click restore, team member assignment, to-the-second project stage timeline, v2.1 notification preferences, complete CSV exports, and lazy Studio Summary PDF export.
- **Lead-First Proposals & Kanban `Won` Auto-Convert** (`LeadDetailPage.tsx`, `ProposalBuilderPage.tsx`, `StageActionModals.tsx`, `LeadsPage.tsx`, `LeadQuickDrawer.tsx`, `get-public-doc`): Create/send proposals directly from a Lead before `Won`, Design Fee helper (`flat`/`hourly`/`%`), `"Mark Won & Create Project"` modal on `Won` stage moves, and site-visit client confirmation emails (`email_queue`).
- **Scheduled Daily Digest Workflow** (`.github/workflows/daily-digest.yml`): Daily cron running `daily-job` and `send-email` Edge Functions.

## [0.10.1] - Paged Cache Optimistic Update Fix

### Fixed
- Fixed `o.map is not a function` when updating lead fields (including `project_size`), stages, or project fields after loading paged `useInfiniteLeads` / `useInfiniteProjects` lists (`src/lib/queryCache.ts`, `src/features/leads/hooks.ts`, `src/features/projects/hooks.ts`), adding `patchListOrInfiniteCache` and unit coverage in `src/lib/__tests__/queryCache.test.ts`.

## [0.10.0] - Native Mobile App Experience, Interior Studio CRM Polish & Archive Controls

### Added
- **Native Mobile App Chrome & Sheets** (`index.html`, `src/index.css`, `AppShell.tsx`, `modal.tsx`, `LeadQuickDrawer.tsx`): Added `viewport-fit=cover` + iOS standalone PWA metadata, `overscroll-behavior-y: contain` + zero tap-highlight flash, a clean mobile top navigation header displaying the active screen title alongside a mobile Account/Appearance sheet, native capsule active icon indicators on the bottom tab bar with nested-route matching, and drag-handle `88dvh` bottom sheets on `< md` viewports.
- **Mobile-First Bento Grids, Horizontal Swipe Strips & Stacked Summary Cards** (`TodayPage.tsx`, `LeadsPage.tsx`, `ProjectsPage.tsx`, `ProjectDetailPage.tsx`, `ProjectStageStepper.tsx`, `ReportsPage.tsx`, `OrdersPage.tsx`, `motion.tsx`): Converted KPI strips to compact 2-column mobile grids, turned filter chips and Kanban columns into thumb-friendly horizontal snap strips (`snap-x snap-mandatory no-scrollbar`), and replaced dense report tables with native stacked mobile cards.
- **Today 1-click follow-ups & Lead Quick Drawer** (`LeadQuickDrawer.tsx`, `TodayPage.tsx`, `LeadsPage.tsx`): Call/WhatsApp links, 1-tap follow-up snooze presets (`+1d`, `+3d`, `Next Mon 10am`), inline activity notes, and a non-destructive right-hand slide-over inspector across Today and Leads Kanban/List.
- **Client 360° Profile Page** (`/clients/:id`, `ClientDetailPage.tsx`, `ClientsPage.tsx`): Dedicated view combining Call/Email/WhatsApp actions, GST state badge, billing & site addresses, parsed palette colour swatches (`parseClientPalette`), autosaved style notes, linked Leads & Projects, and Owner/Manager-scoped Invoices.
- **Visual Project Stepper, Target Countdown & Budget Bar** (`ProjectStageStepper.tsx`, `ProjectDetailPage.tsx`, `ProjectsPage.tsx`): Interactive 6-stage stepper, target handover countdown pills, and live budget-spent indicator (hidden from Designer/Site Engineer).
- **Product Thumbnails & Catalog Grid View** (`OrdersPage.tsx`): Compressed WebP product photo upload (`image_path`), `<StorageImage>` thumbnails, and `Table | Grid` view toggle on Products.
- **Complete Delete / Archive Warnings & 10-Second Undo** (`ConfirmArchiveModal` in `src/components/ui/confirm-archive-modal.tsx`): Added confirmed archive + 10s Undo toast + human-readable RLS error handling across Products, Vendors, Purchase Orders, PO Line Items, Clients, Projects, Mood Boards, Swatches, and Board Selections.

## [0.9.1] - Calendar Theme, Collapsible Nav, Lead Deletion/Stage Logic & DB Alignment

### Added
- Collapsible desktop sidebar navigation (`w-64` ↔ `w-[76px]`, persisted in `localStorage`) with tooltips and centered active pill states in `AppShell.tsx`.
- Studio Desk custom `<Select>` dropdown (`src/components/ui/select.tsx` + `select.test.tsx`) replacing native OS `<select>` menus across all forms and filters with portal-positioned listboxes, keyboard/typeahead navigation, auto-flipping, Crafted Red active indicators, and full `react-hook-form` support.
- Delete warning confirmation dialog (`ConfirmDeleteLeadModal`) on both Leads board/list and Lead Detail, keeping the 10-second Undo action.
- Plain-English lead pipeline transition rules (`evaluateLeadStageTransition` + `StageActionModals`): blocks moving converted `Won` leads backward with a direct link to the project, prompts for a reason + follow-up date when reopening `Won`/`Lost` leads (logged to timeline activities), and offers inline `Small`/`Medium`/`Large` selection before `Proposal sent`.
- Human-readable Postgres/RLS error translation helper (`src/lib/errors.ts`) across lead and CSV mutations, plus unit tests in `stageTransitions.test.ts`.

### Fixed
- Added FullCalendar v7 `monarchThemePlugin`, `@fullcalendar/react/skeleton.css`, `themes/monarch/theme.css`, and `themes/monarch/palettes/red.css` to `ScheduleCalendar.tsx` (fixing unstyled raw HTML calendar layout) and mapped `.cn-calendar` CSS custom properties (`--fc-monarch-*`) to Crafted Notion's palette (`#FFFFFF`, `#111111`, `#D9232A`), Fraunces headings, legend pills, event count badge, mobile `timeGridDay` view, and clean empty state.
- Routed Designer lead stage transitions in `useBookSiteVisit` and `SiteVisitPage.handleMarkDone` through `save_designer_lead` RPC and corrected `['lead']` / `['settings', role]` React Query cache invalidation keys.
- Hid `Rough Budget` target mapping in `CsvImportModal` for `designer` role so CSV imports comply with strict zero-money RLS.

- Portal-rendered `<Modal>` (`createPortal` to `document.body` at `z-[100]` with scroll-lock), `overflow-x-clip` shell with `md:sticky` collapsible desktop sidebar (`mx-auto h-11 w-11` collapsed pills), non-trapping `cn-page-enter` animations (`transform: none` end state), and outside-click/`Escape` dismissal on `NotificationsBell` so dialogs and popovers never clip under the sticky header on any page.
- Editorial split-screen `LoginPage` & `SignupPage` (`AuthEditorialShell.tsx`) featuring a custom architectural interior photograph (`public/images/studio-signin-hero.jpg`), interior design discipline pills, light/dark theme toggle, and Crafted Notion palette swatches.
- Distinct theme-matched navigation surface (`--nav` / `bg-nav`) on desktop sidebar, top bar, and mobile bottom bar with Crafted Red active navigation pills for clear visual hierarchy in both light and dark modes.
- Centralized role-based page & route gating (`src/lib/permissions.ts`, `<RoleRoute>` in `ProtectedRoute.tsx`, `App.tsx`, `AppShell.tsx`, and `GlobalSearchModal.tsx`) ensuring Owners, Managers, Designers, and Site Engineers only see and access routes permitted for their role.
- Last-owner lockout safeguard in `SettingsPage.tsx` preventing accidental demotion or deactivation of the studio's sole active Owner.
- Faithful `CraftedNotionLogo` (`src/components/brand/CraftedNotionLogo.tsx`) matching the shared red `t` vertical stem & open architectural brackets in `Inter`, plus `CraftedNotionMark` for collapsed/mobile headers.
- Dark & Light theme support (`src/lib/theme.tsx` + `.dark` CSS tokens + `.dark .cn-calendar`) using strictly the logo palette (`#0A0A0A` black, `#141414` charcoal cards, `#FFFFFF` white ink, `#D9232A` Crafted Red accent) across badges, lead stages, and FullCalendar.
- Aligned mobile top bar and bottom navigation bar (`AppShell.tsx`), rounded-full segmented controls on Today (`My work | Studio-wide`) and Leads (`Board | List`), and clean mobile action-bar wrapping.

## [0.9.0] - Performance & Smoothness Pass

### Added
- Self-hosted Latin WOFF2 font subsets (`Inter` + `Fraunces` in `public/fonts/`, `font-display: swap`, preloading weights `400` and `600`).
- Cross-platform bundle analysis (`npm run build:analyze`) and 200 KB gzipped first-route CI budget gate (`scripts/check-bundle-budget.mjs` wired into `.github/workflows/ci.yml`).
- Lazy-loaded `ReportsCharts` (Recharts), `GlobalSearchModal`, `CsvImportModal`, `NewLeadModal`, `LostReasonModal`, `MaterialEstimatorModal`, and inactive `ProjectDetailPage` tabs.
- Shared `queryClient` with reference/operational/live stale tiers, `keepPreviousData`, 150 ms debounced search (`useDebouncedValue`), and hover/focus/touchStart intent prefetching (`src/lib/prefetch.ts`).
- Added SQL migration (`20261217000020_performance_indexes.sql`) with missing FK, array GIN, and optional `pg_trgm` search indexes.
- Added optimistic mutations with snapshot rollback across Leads, Projects, Tasks, Punch Items, Timers, Deliveries, Activities, and Notifications, plus 400 ms debounced autosave (`useDebouncedSave` + `SaveIndicator`) and layout-matched skeletons.
- Added GPU-only motion tokens, View Transitions API navigation (`navigateWithTransition`), sliding tab indicators (`SlidingTabs`), summary tile count-up (`CountUpNumber`), and 60 fps Kanban `DragOverlay` with `React.memo`.
- Added 50-row server pagination + `@tanstack/react-virtual` (`VirtualList`) on Leads, Clients, Orders, and Audit Trail, plus 400 px thumbnail compression, cached signed URLs (`signedUrlCache`), and lazy `StorageImage` placeholders.
- Added mobile safe-area padding, bottom-tab scroll restoration, pull-to-refresh (`usePullToRefresh`), `inputMode` hints, `prompt`-mode PWA update toast (`PwaUpdateToast`), immutable Vercel asset caching headers, Playwright perf smoke test (`tests/e2e/perf-smoke.spec.ts`), and `CONTRIBUTING.md` UX rules.

## [0.8.0] - 4-Role Permissions Matrix, Strict Zero-Money Isolation & End-to-End CSV Exports

### Added
- Added SQL migration (`20261216000019`) migrating studio roles to `owner`, `manager`, `designer`, and `site_engineer` (`procurement` -> `manager`, `contractor` -> `site_engineer`).
- Enforced strict zero-money Postgres isolation for `designer` and `site_engineer` via `designer_leads`, `designer_projects`, `site_engineer_project_clients`, `time_entries_safe`, `change_requests_safe`, `contractor_assigned_projects`, `studio_display_config`, and `is_owner_or_manager()` policies on all pricing/cost/invoice/payment tables & views.
- Enabled `Manager` full operational & financial permissions (including trade/retail prices, margins, sending proposals, change orders, POs, invoices, and reports) while keeping Settings, Team/Roles, Audit Log, and Backups strictly `Owner`-only.
- Added role-safe CSV exports across Leads, Clients, Projects (all tabs: Rooms, Selections, Orders, Tasks, Punch List, Changes, Invoices), Orders/Products/Vendors/Deliveries, Reports, and 19-table Owner CSV backups with exact timestamps to the second.
- Added `supabase/tests/rls_permissions_matrix.sql` and Playwright `tests/e2e/permissions-matrix.spec.ts`.

## [0.7.0] - Phase 6: Reports, Notifications & Stitch UI Polish

### Added
- Added SQL migration (`20261216000018`) for `lead_response_times`, `pipeline_by_stage`, `get_studio_storage_and_db_metrics()` (Owner-only 500 MB DB & 1 GB Storage meter with 80% threshold), `is_notification_enabled()`, and `notification_prefs`-aware daily digest generation.
- Built `ReportsPage` (`/reports`) with Recharts monthly revenue & pipeline charts, conversion by source/designer, enquiry-to-contact/visit/proposal response times in `Xh Ym` split by project size, projects over budget (`90%+`), date-range filtering, and CSV exports on every report.
- Added `StudioOpsSection` in `SettingsPage`: per-user Notification Preferences toggles (`in_app` + `email`), Owner-only DB & Storage Free-Tier Meters with 80% warning, One-Click CSV backups across 8 tables, and Audit Trail viewer.
- Applied Studio Desk Stitch UI polish across `AppShell`, UI primitives (`Fraunces` headlines + `Inter` UI typography, sticky pill search bar, pill nav links, underlined tabs with counts, responsive desktop tables + mobile card stacks, and `150ms` smooth transitions) preserving Crafted Notion's light theme and Crafted Red (`#D9232A`) accent.
- Added `supabase/tests/rls_phase6.sql`, Vitest `reports.test.ts`, and Playwright `phase6-reports-polish.spec.ts`.

## [0.6.1] - Phase 5 Change Order Signature Hotfix

### Fixed
- Added SQL migration (`20261216000017`) mapping `approve_change_order()` decision values (`approved` / `accepted` / `declined`) to `signatures_decision_check` (`accepted` / `declined`) while setting `change_orders.status` to `Approved` / `Declined`.

## [0.6.0] - Phase 5: Changes, Budget & Invoicing

### Added
- Added SQL migration (`20261216000016`) for `change_orders`, `approve_change_order()`, April–March FY `invoice_sequences` + `generate_invoice_number()`, GST split (`CGST` + `SGST` intra-state vs `IGST` inter-state) & flat tax recalculation, partial-payment balance tracking with auto-`Paid` transitions, `project_financials` SQL view (`budget_total`, `spent_total`, `remaining_amount`, `percent_used`, `over_90_percent`), `mark_overdue_invoices()`, and `generate_daily_studio_digest()`.
- Extended `get-public-doc` and `sign-public-doc` Edge Functions for `/a/:token` Change Order approvals and added `daily-job` Edge Function.
- Built `ProjectChangesTab`, `ProjectInvoicesTab` (GST breakdown, milestone invoices, partial/manual payments with 10s undo, lazy-loaded `InvoicePdfDocument`), PO `Mark Paid` / `Mark Unpaid` toggle on `OrdersPage`, live `project_financials` header metrics, and `Over 90% budget` / `Invoices due & overdue` panels on `TodayPage`.
- Added `supabase/tests/rls_phase5.sql`, Vitest `finance.test.ts`, and Playwright `phase5-finance.spec.ts`.

## [0.5.1] - Phase 4 RLS Hotfix

### Fixed
- Added SQL migration (`20261216000015`) updating `projects_select_scoped` to evaluate `owner_id`, `member_ids`, and `created_by` directly on the row instead of self-querying `public.projects` via `can_access_project(id)`, fixing `INSERT ... RETURNING` failures for Designers in both `ProjectsPage` and `rls_phase4.sql`.

## [0.5.0] - Phase 4: Schedule & Site Work

### Added
- Added SQL migration (`20261216000014`) for `contractors`, `tasks`, `time_entries` (snapshot `hourly_rate` + generated `duration_seconds` and `labour_cost`), `punch_items`, `contractor_assigned_projects` minimal view, and strict Contractor-scoped RLS + update guards.
- Built `TradesSection` under `SettingsPage`, lazy-loaded `ScheduleCalendar` (`@fullcalendar/react` month/week/day views with designer & project filters), `ProjectScheduleTab` (tasks with live Start/Stop timers + punch list with WebP photo uploads), `ContractorTodayView`, and role-scoped `AppShell` navigation.
- Added `supabase/tests/rls_phase4.sql`, Vitest `schedule/schemas.test.ts`, and Playwright `phase4-schedule-work.spec.ts`.

## [0.4.0] - Phase 3: Products, Boards & Orders

### Added
- Added SQL migrations (`20261216000011`–`20261216000013`) for `vendors`, `products`, strictly separated `product_trade_prices` (Owner + Procurement only) and `product_retail_prices` (Owner + Designer only), `current_product_*` views, `boards`, `selections`, `purchase_orders`, `po_lines`, `deliveries`, and cost-free `project_order_summaries` view.
- Added SQL `estimate_material()` (rounded-up units with waste and role-scoped cost/price visibility) and `approve_board()` (mood board approval and change-round tracking).
- Extended `get-public-doc` and `sign-public-doc` Edge Functions for `/a/:token` board approvals.
- Built `OrdersPage` (`/orders`) with Purchase Orders, Deliveries, Products (CSV import + split dated prices), Vendors, `MaterialEstimatorModal` (1-click Add to Proposal / Add to PO), and lazy-loaded `PoPdfDocument`.
- Built `ProjectBoardsTab` (swatches, compressed images, selections, `/a/:token` link), `PublicApprovalPage` (`/a/:token`), Project `Orders` tab, Today 2-day delivery alerts, and Global Search for products.
- Added `supabase/tests/rls_phase3.sql`, Vitest `orders/schemas.test.ts`, and Playwright `phase3-products-orders.spec.ts`.

## [0.3.0] - Phase 2: Site Visits, Size, Projects & Proposals

### Added
- Added SQL migrations (`20261216000008`–`20261216000010`) for `site_visits`, `rooms` (generated `floor_sq_ft` and `wall_sq_ft`), `attachments`, private Storage bucket `studio-files`, `projects`, `project_stage_history`, `proposal_templates`, `proposals`, `proposal_items`, Owner-only `proposal_item_costs`, `signatures`, and base `invoices` / `invoice_items` / `payments`.
- Added SQL triggers & functions: `sync_lead_total_sq_ft()`, lead Size Gate in `guard_lead_rules()`, `guard_proposal_send()`, `freeze_sent_proposal()`, `recalculate_proposal_totals()`, `convert_lead()`, `create_proposal_version()`, and `accept_proposal()`.
- Added `get-public-doc`, `sign-public-doc`, and `send-email` Edge Functions.
- Built feet-and-inches measurement parser, browser WebP image compressor (`<= 1600px`, `~300 KB`), and Dexie IndexedDB offline queue with `Synced` / `Waiting to sync` indicators.
- Built `SiteVisitPage`, `BookVisitModal`, Lead Size Gate & `Create Project` action, 9-tab `ProjectDetailPage`, `ProposalBuilderPage` with `@react-pdf/renderer` PDF export, and mobile-first `PublicProposalPage` (`/p/:token`).
- Extended `SettingsPage` with editable tax mode (`gst_split` / `flat`), size thresholds, measurement unit (`sqft` / `sqm`), `10:00`–`19:00` office hours, and daily digest time.
- Added `supabase/tests/rls_phase2.sql`, Vitest unit tests (`measurements`, `visits/schemas`), and Playwright `phase2-visits-proposals.spec.ts`.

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
