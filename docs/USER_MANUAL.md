# Crafted Notion — Studio CRM User Manual

**Crafted Notion - Studio CRM** takes an interior design studio from first enquiry to handover in one responsive web and mobile app (PWA).

---

## 1. Quick Start & App Navigation

### Signing In & Installing on Mobile
1. Open the app URL and sign in with your email and password on `/login`.
   - **First studio account:** The very first user who registers via `/signup` automatically becomes **Owner**. Additional team members should be invited from **Settings → Team & Roles** rather than signing up separately.
2. **Install on Phone (Recommended for Site Visits):**
   - **Android (Chrome):** Open the browser menu (`⋮`) → **Install app** / **Add to Home screen**.
   - **iPhone / iPad (Safari):** Tap **Share** → **Add to Home Screen**.
3. **Theme (Light / Dark):**
   - **Desktop:** Click the **Moon / Sun** button in the top bar.
   - **Mobile:** Tap your **initial avatar** in the top-right header → **Appearance**.

### Navigation Layout
- **Desktop:** Collapsible left sidebar with up to 7 main sections (`Today`, `Leads`, `Projects`, `Clients`, `Orders`, `Reports`, `Settings`).
- **Mobile:** Bottom tab bar with active tab pill + top header showing your current screen, Search, Notifications, and Account sheet. Pull down on any screen to refresh data.
- **Global Search:** Press **`/`** or **`Ctrl + K`** (**`Cmd + K`** on Mac), or tap the search icon on mobile to search across Leads, Clients, Projects, Products, and Proposals.

---

## 2. Roles & Permissions (Who Sees What)

Security and visibility are enforced in the database:

| Role | Access Scope | Financial / Pricing Visibility |
| :--- | :--- | :--- |
| **Owner** | Full studio access (`Today`, `Leads`, `Projects`, `Clients`, `Orders`, `Reports`, `Settings`), team invites, audit log, backups/exports. | Full budgets, trade costs, margins, invoices, revenue. |
| **Manager** | Studio-wide `Today`, all `Leads` (can reassign), `Projects`, `Clients`, `Orders`, `Reports`. No `Settings`. | Full budgets, trade costs, margins, invoices, revenue. |
| **Designer** | `Today`, assigned/shared `Leads`, assigned `Projects` (`Overview`, `Rooms`, `Boards`, `Orders`, `Schedule`, `Changes`, `Files`), `Clients`, `Orders` (non-money specs), `Reports` (own conversion stats). | **Zero money access** (trade costs, retail prices, budgets, proposals, and invoices are hidden). |
| **Site Engineer** | `Today` (incl. due deliveries) and assigned `Projects` (`Overview`, `Rooms`, `Boards`, `Schedule`, `Changes` requests, `Files`). | **Zero money access** (`Proposals`, `Orders`, `Invoices`, budgets, and reports are hidden). |

---

## 3. Daily Workflow (`Today` Screen)

The **Today** screen (`/today`) is designed to run your workday in seconds:
- **View Toggle (Owner / Manager):** Switch between **My work** and **Studio-wide** in the top-right.
- **Summary Tiles:** Live counts for **New leads (7d)**, **Open pipeline**, **Active projects**, **Payments due**, and **Over 90% budget** (or **Open tasks** for Designers/Site Engineers).
- **Follow-ups Due & Overdue:** Every row gives 1-tap actions:
  - **Call** / **WhatsApp** — Opens phone/WhatsApp with your saved studio message template and logs an activity automatically.
  - **`+1d` / `+3d` / `Next Mon`** — Snoozes the next follow-up date (Monday defaults to 10:00 AM).
  - **Note** — Logs a quick follow-up note inline without leaving Today.
  - **Inspect** — Opens the **Lead Quick Drawer** (right panel on desktop, bottom sheet on mobile) to edit stage, size, follow-up, or timeline without losing your place.
- **Studio Calendar:** Click **Calendar** (**Studio calendar** on desktop) to view booked site visits, installations, and meetings in Month, Week, or Day views.

---

## 4. Leads Pipeline (`/leads`)

Every open lead **must** keep a next follow-up date so no enquiry goes cold.

### Adding Leads
- **Manual entry:** Click **New lead** and fill Name, Phone/Email, Source, Project Type, and Next Follow-up (extra fields live under **More details**).
- **CSV Import:** Click **Import CSV**, map your columns, and skip/detect duplicates by phone or email.
- **Public Enquiry Form:** Share `/enquiry/studio` (or copy the website embed snippet in **Settings**) — submissions arrive live on the board with round-robin designer assignment (when enabled).

### Using the Kanban Board & List View
- Switch between **Board** and **List** views, search by name/phone/email/city, and filter using **All**, **Open**, **Overdue**, or **Assigned to me** chips.
- Drag cards across the 7 pipeline stages (or use the stage dropdown on any card):
  1. `New enquiry`
  2. `Contacted`
  3. `Site visit booked`
  4. `Site visit done`
  5. `Proposal sent` *(Requires choosing **Project size**: `Small`, `Medium`, or `Large` first)*
  6. `Won` *(Locked once converted into a Project)*
  7. `Lost` *(Requires choosing a **Lost reason**; reopening a Lost lead asks for a reopen reason + follow-up date)*

---

## 5. Site Visits & Offline Measurements (`/visits/:id`)

1. Open a lead and click **Book visit** to pick date, time, address, and attendees (automatically adds to the studio calendar and moves the lead to `Site visit booked`).
2. On site (works **online or offline**):
   - Tap **Check in** to timestamp arrival.
   - Add rooms using feet-and-inches (e.g., `12 ft 6 in`) or decimals, plus **Deductions (sq ft)** for doors/windows. **Floor sq ft** and **Wall sq ft** calculate automatically. Toggle `sq ft` / `sq m` anytime.
   - Tap **Add photo** to snap/upload room photos — images are automatically compressed in the browser (`<= 1600 px` WebP) before upload or queued in IndexedDB while offline (check the **Synced / Waiting to sync** badge).
3. Tap **Check out** and choose:
   - **Mark Done:** Updates the lead to `Site visit done` and totals all room sq ft onto the lead card.
   - **Needs revisit:** Records a reason if measurements are incomplete.

---

## 6. Clients 360° (`/clients` & `/clients/:id`)

- Browse or search all studio clients on `/clients` (tables automatically become cards on mobile).
- Click any client name to open their **Client 360°** page (`/clients/:id`):
  - **Quick Contact:** 1-tap Call, Email, WhatsApp, and GST **State** badge.
  - **Design Palette & Brief:** Comma-separated hex codes or finish names (e.g., `Warm oak, #D9232A, Travertine`) render visual colour swatches alongside autosaving **Style preferences**, **Addresses**, and **Studio notes**.
  - **Linked Records:** Jump directly to the client's **Projects**, **Leads**, and (for Owner/Manager) **Invoices**.

---

## 7. Converting a Lead & Running Projects (`/projects/:id`)

### Creating a Project
- From an open or `Won` lead on `LeadDetailPage`, click **Create Project** (`convert_lead` creates/links the Client, creates a Project in `Design`, moves all measured rooms, visits, and photos across, and marks the lead `Won`).
- You can also create a standalone project from **Projects → New project**.

### Project Page & 6-Stage Stepper
Every project tracks progress through **`Design → Approval → Procurement → Installation → Handover → Closed`**:
- Click any stage pill in the top stepper to update the project stage (logged with exact timestamps in history).
- **Target Date Badge** shows days remaining or overdue status; **Budget Bar** warns Owner/Manager when **Spent** reaches **90%+ of Budget**.

### Project Tabs
| Tab | What You Can Do |
| :--- | :--- |
| **Overview** | Edit project metadata, target date, budget (Owner/Manager), and notes (autosaved). |
| **Rooms** | Review site-visit rooms, add new rooms in feet/inches, and **Export CSV**. |
| **Proposals** | *(Owner & Manager)* Click **New proposal** to build line items (`Design fee`, `Products`, `Labour`, `Services`, `Delivery`), apply room sq ft with waste allowance, set deposit terms, download **PDF**, or **Send** (emails/copies the `/p/:token` signing link and freezes that version; editing creates `v2`, `v3`, etc.). When a client signs online via `/p/:token`, the project moves to `Procurement` and generates a deposit invoice. |
| **Boards** | Create per-room mood boards, upload inspiration photos, add hex colour swatches, link catalogue products, track selection status (`Proposed` → `Client approved` → `Ordered` → `Delivered` → `Installed`), and copy the `/a/:token` client approval link. |
| **Orders** | *(Owner, Manager & Designer)* View purchase order statuses linked to the project and open the **Material Estimator** to calculate rounded box/unit counts from room sq ft + waste %. |
| **Schedule** | Create room-linked tasks, assign team/trades, run **Start / Stop task timers** (adds labour hours to Spent for Owner/Manager), and manage the **Punch list** (`Open` → `Fixed` → `Verified`). |
| **Changes** | Raise **Change Orders** (timeline/scope requests; Owner & Manager see cost impact) and share `/a/:token` for client typed-name signature. Approved change orders increase the project Budget automatically; unapproved ones do not. |
| **Invoices** | *(Owner & Manager)* Generate invoices from proposal schedules or one-off line items with studio tax rules (`GST split` CGST+SGST/IGST or `Flat rate`), download **PDF**, and record manual part/full payments. |
| **Files** | View and upload compressed project photos, floor plans, and documents. |

---

## 8. Procurement, Catalogue & Deliveries (`/orders`)

Use `/orders` across four tabs (Owner, Manager, and Designer; Designers see catalogue specs and order statuses with zero pricing):
- **Purchase orders:** *(Owner & Manager)* Create POs for vendors, manage line items, export PO PDFs, update status (`Draft → Sent → Confirmed → Shipped → Delivered → Closed`), or delete/archive line items and draft POs. Designers see read-only order statuses.
- **Products:** Switch between **Table** and **Grid** views, upload product thumbnails, import via CSV (Owner/Manager), and keep dated trade cost / retail price history (Owner/Manager). Click **Material estimator** to calculate quantities (`area × (1 + waste%) ÷ coverage`, rounded up).
- **Vendors:** Maintain vendor contacts, default lead times, and payment terms.
- **Deliveries:** Track expected vs. actual arrival dates (deliveries due within 2 days surface on **Today**). Owners and Managers can mark deliveries received and log damage notes.

---

## 9. Reports (`/reports`)

Filter any metric by **From / To** dates or quick presets (**30d**, **90d**, **All time**) and click **CSV** on any card to export:
- **Lead conversion** by **Source** and by **Designer**
- **Enquiry response times by project size** (time to First contact, Site visit, Proposal sent, plus Avg days lead to signed)
- **Owner / Manager Financial Reports:** Monthly collected revenue, Pipeline value by stage, Average project value, and **Projects at or over 90% budget**

---

## 10. Deleting Items & 10-Second Undo

Crafted Notion never permanently destroys business history by accident:
- Clicking **Delete** / **Archive** on Leads, Clients, Projects, Products, Vendors, Purchase Orders, PO Line Items, Mood Boards, Swatches, or Selections displays a confirmation warning first.
- Confirming hides the record from active screens (`archived_at`) and shows a **10-second Undo** toast in the bottom corner to restore it in one tap.

---

## 11. Studio Settings & Backups (`/settings` — Owner Only)

- **Studio Profile & Lead Routing:** Set company name, GST state, currency, time zone, office hours, daily digest time, tax mode (`gst_split` or `flat`), measurement unit (`sqft` or `sqm`), **Small / Medium / Large** thresholds, round-robin assignment, and WhatsApp templates.
- **Public Enquiry Form:** Copy your shareable `/enquiry/studio` link or website `<script>` embed snippet.
- **Team & Roles:** Invite team members, change roles (`Owner`, `Manager`, `Designer`, `Site Engineer`), set hourly labour rates, and activate/deactivate accounts (the sole active Owner is protected against accidental lockout).
- **Proposal Templates, Dropdown Lists & Audit Log:** Customize default terms/deposits per size, manage editable sources/lost reasons/trades, and inspect the tamper-proof field-level **Audit Log**.
- **Storage/DB Meters & Exports:** Monitor Supabase free-tier database and storage limits (warns at 80% storage) and download full **CSV** studio exports.


---

## 12. Estimating, PDF.js Takeoff & BOQ (`Drawings`, `Estimates`, `BOQ`)

- **Rate Library & Assemblies (`/orders` → `Rates & Assemblies`):** Maintain reusable material, labour, equipment, and composite assemblies with dated cost history (cost rates remain strictly hidden from Designers and Site Engineers).
- **Drawing Takeoff (`Project → Drawings`):** Upload PDF/image plans (`<= 10 MB`), calibrate scale with two clicks before measuring polylines, polygons with cutouts, or counts, and push quantities into Estimates or BOQ.
- **BOQ & Running Bills (`Project → BOQ`):** Import/build hierarchical BOQ sections (`03.02.005`), let Site Engineers propose progress quantities, let Managers/Owners certify, and generate **Running Bills** with retention and advance recovery.

---

## 13. Tenders & Vendor RFQs (`/orders` → `Tenders & RFQs`, `/q/:token`)

- *(Owner & Manager only)* Package BOQ sections into RFQ packages, invite multiple vendors via expiring secret links (`/q/:token`), compare submitted unit rates side-by-side in the **Bid Matrix**, and **Award Package** to create a Draft PO automatically.

---

## 14. Critical-Path Schedule & Site Operations (`Schedule` & `Site Ops`)

- **CPM Schedule & Gantt (`Project → Schedule`):** Manage WBS phases, `FS`/`SS`/`FF`/`SF` dependencies + lag, baseline snapshots (up to 3), **2/6-week Trade Look-Ahead** (`order_by_date` alerts), S-Curve analytics, and MS Project XML/CSV import & export.
- **Site Operations (`Project → Site Ops`):** Offline-capable **Daily Reports** (up to 10 compressed photos), **Drawing Snag Pins** (`Open → Fixed → Verified`, with Designer/Manager verification gate), **RFIs & Submittals** (escalate RFIs to Draft Change Orders; approved submittals sync Board selections), **Site Inspections** (failed checks auto-create Open snags), **Meeting Minutes → Tasks**, quantity-only **GRN & Site Stock**, **Safety Log**, and PDF exports.

---

## 15. Double-Entry Accounting & Financial Statements (`/accounts` or `Reports → Accounts & Ledgers`)

- *(Owner & Manager only)* Starter Indian Interior Chart of Accounts (`seed_chart_of_accounts`), Tally-style balanced **Voucher Entry Grid**, Day/Cash/Bank Books, **3-Way Match Vendor Bills** (enforcing Creator ≠ Approver and Manager approval limit), Bank Statement CSV Reconciliation, Petty Cash, GST Input/Output summary, Party Ageing (`0–30 / 31–60 / 61–90 / 90+`), and Tally/Zoho CSV export.
- **Statements & Month/Year Close:** Live **Profit & Loss**, **Balance Sheet** (`Assets = Liabilities + Equity`), **Indirect Cash Flow**, SLM/WDV **Fixed Asset Depreciation**, Accrual & Unbilled WIP proposals, weighted-average **Stock Valuation**, and Owner-only period reopen / year-end close.

---

## 16. Client 360° Health, Status Portal (`/s/:token`) & Handover Survey (`/f/:token`)

- Open any **Client** (`/clients/:id`) to view their live **Health Badge** (`Good`, `Watch`, `At risk`), log **Touchpoints**, record **Collection Promises** (Owner/Manager), and copy/revoke client **Status Portal (`/s/:token`)** or **Handover Survey (`/f/:token`)** links.
- **Sales Targets & Weighted Forecast:** View target attainment and stage-weighted pipeline forecast on **Today** and **Reports** (plus account-driven Project Profitability for Owners/Managers).
