# CommitCheck — Supplier Commitment Intelligence Platform

> **"Know who delivers. Know who delays."**

---

## Product Overview

**CommitCheck** is a Supplier Commitment and Procurement Decision Intelligence web application built for the **Industries** vertical. It helps small and medium-sized manufacturing and industrial procurement teams monitor supplier purchase commitments, lock immutable original promised dates against silent revision drift, assess live risk on open orders, detect recurring delay patterns, and convert traceable historical evidence into clear, explainable procurement recommendations.

CommitCheck is **not** a generic ERP, inventory ledger, CRM, or chatbot. All core scores, risk classifications, integrity histories, and procurement recommendations are computed **deterministically** in TypeScript. Optional **Gemini AI** routes run strictly server-side to produce plain-language narrative explanations and executive briefs without ever modifying calculated scores or inventing missing data.

### Chosen Vertical

**Industries** — Industrial Procurement, Manufacturing Operations & Supply Chain Reliability.

### Problem Identified

SMB manufacturers and industrial businesses rely on external suppliers for machined parts, fasteners, polymers, hydraulics, electronics, packaging, and surface finishing. In spreadsheets and email threads:
- Original promised delivery dates get overwritten during mid-order schedule revisions, masking chronic slippage.
- Open purchase orders headed toward delay are caught only after production stalls on the receiving dock.
- Buyers evaluate whether to trust a vendor for the next purchase order using anecdotes instead of auditable, traceable delivery records.

### Target Audience & Persona

- **Target Organizations:** Small and medium-sized industrial manufacturers, machinery builders, electronics assemblers, fabricators, and wholesale distributors (10–250 employees).
- **Primary Persona — Procurement & Operations Lead (Operations Manager / Senior Buyer):** Issues 15–100 purchase commitments per month across 5–50 suppliers and needs transparent, PO-level evidence before placing new orders or leading supplier reviews.

### Proposed Solution

1. **Supplier Reliability Baseline (`src/engine/intelligence.ts`):** Tracks full, partial, and closed-short receipts, computing UTC calendar-day variances, weighted 0–100 reliability scores (default 60% OTD / 25% delay severity / 15% partial delivery), confidence tiers, consecutive late streaks, and split-window delivery trajectories (`improving`, `stable`, `worsening`, `insufficient`).
2. **Feature 1 — Commitment Risk Radar (`src/engine/commitmentRiskRadar.ts`):** Evaluates active, open commitments qualitatively before they stall operations.
3. **Feature 2 — Promise Integrity Engine (`src/engine/promiseIntegrity.ts`):** Preserves immutable original promised dates and every subsequent schedule revision in an auditable timeline, scored separately from Supplier Reliability.
4. **Feature 3 — Procurement Decision Intelligence (`src/engine/procurementDecision.ts`):** Synthesizes Supplier Reliability, Risk Radar, and Promise Integrity into transparent, action-oriented recommendations answering *"Should I trust this supplier with my next purchase commitment, and why?"*

---

## The Three Intelligence Features

### Feature 1 — Commitment Risk Radar
- Evaluates **every open (undelivered or active-partial) commitment** using: supplier historical on-time rate, recent split-window delivery trend, average historical delay, consecutive late-delivery streak, partial delivery frequency, historical sample size, concurrent overdue backlog, and Promise Integrity revision signals.
- Classifies open POs qualitatively into **`Critical`**, **`Elevated`**, **`Watch`**, **`Low`**, or **`Insufficient Data`** (never hides an already-overdue order behind `Insufficient Data`, and **never fabricates numeric delay probabilities**).
- Outputs ordered severity-tagged evidence, confidence level, priority triage order, and a concrete recommended action (`Immediate`, `Near-Term`, or `Monitor`).

### Feature 2 — Promise Integrity Engine
- Locks **`originalPromisedDate`** and **`originalPromiseCreatedAt`** when a commitment is created so suppliers cannot erase original commitments via date revisions.
- Maintains a full sequential revision log (`previousDate`, `newDate`, `reason`, `recordedAt`, optional `recordedBy`), handling extensions, pull-ins, out-of-order entries, early/same-day/late deliveries, active partial receipts, and legacy records without inventing synthetic revisions.
- Calculates deterministic slippage metrics: original promise slippage, final revised variance, total revisions, total days extended, average extension per revision, largest single extension, revision frequency, original promise adherence rate, and revised promise adherence rate.
- Produces a **separate 0–100 Promise Integrity Score** (`High Integrity`, `Moderate Integrity`, `Low Integrity`, or `Insufficient Data`; default weights: 35% original adherence, 25% revision frequency, 20% extension severity, 20% revised-date consistency) — strictly separated from the Supplier Reliability Score.

### Feature 3 — Procurement Decision Intelligence
- Pure deterministic engine (`src/engine/procurementDecision.ts`, independent of React and Gemini) that strictly reuses existing Supplier Reliability, Promise Integrity, and Risk Radar outputs with zero duplicate score calculations.
- Assigns each supplier one of six mutually exclusive, precedence-ordered categories:
  1. **`INSUFFICIENT_EVIDENCE`** — Fewer completed orders than `minSampleSize` (default `3`); withholds reliable/unreliable labels while still surfacing active overdue POs.
  2. **`CONSIDER_ALTERNATIVE`** — Requires `>= max(minSampleSize, 5)` completed orders and multiple corroborated serious risk dimensions without an offsetting improving trend.
  3. **`LIMIT_EXPOSURE`** — Compounding delivery/integrity risk signals, repeated/heavy original-promise extensions (even if reliability looks strong on a `revised` baseline), or critical severe overdue exposure.
  4. **`REQUEST_CONFIRMATION`** — Single low score dimension, conflicting reliability vs. integrity signals, improving recovery on weak history, active overdue / Critical / Elevated open POs, or missing Promise Integrity paired with warnings.
  5. **`PROCEED_WITH_MONITORING`** — Moderate score tier, Watch open POs, low sample confidence, missed revised date, date-audit warnings, or missing/withheld Promise Integrity on an otherwise strong supplier.
  6. **`PROCEED`** — Low-risk Reliability, High Promise Integrity, Moderate/High confidence, and zero overdue, Watch/Elevated/Critical open POs, missed revised dates, or warnings.
- Every decision separates **historical track record** from **current open commitment risk**, cites traceable **Positive / Negative / Unavailable** evidence (linked directly to PO numbers), provides prioritized next actions and change conditions, and includes an expandable **"Why this recommendation?"** drawer with counterfactual *"Why not stronger / weaker?"* explanations.
- Treats schedule revisions neutrally as operational schedule updates (crediting honored revised dates) rather than accusations of dishonesty.

### Core Reliability Scoring Model (Configurable)

Default Supplier Reliability weights (configurable in **Settings**, validated to sum to `100%`):

| Component | Default Weight | Formula | Purpose |
| :--- | :---: | :--- | :--- |
| **On-Time Delivery Rate (OTD)** | `60%` | `(onTimeOrders / completedOrders) × 100` | Share of completed deliveries within `graceWindowDays` of the baseline date. |
| **Delay Severity (DS)** | `25%` | `max(0, 100 × (1 − avgExcessDelay / maxDelayCapDays))` | Non-negative excess delay beyond grace window so early arrivals never mask late disruptions. |
| **Partial Delivery Performance (PD)** | `15%` | `max(0, 100 − partialFrequencyPct)` | Share of delivered or active-partial commitments affected by split shipments or short closes. |

Default risk thresholds: `Low Risk` (`>= 82`), `Moderate Risk` (`65–81.9`), `High Risk` (`< 65`), `Insufficient Data` (`< 3` completed deliveries). Confidence tiers: `High` (`>= 8`), `Moderate` (`5–7`), `Low` (`3–4`), `Insufficient` (`< minSampleSize`).

---

## How It Works (Application Modules)

1. **Dashboard** — Portfolio KPI strip, monthly OTD & delay charts, supplier reliability bar chart, overdue/delayed attention queue, activity feed, **Commitment Risk Radar** overview, **Promise Integrity** summary, and compact **Procurement Decisions** breakdown table.
2. **Suppliers & Supplier Detail Page** — Searchable, sortable supplier directory with compact **Recommendation** column plus an inline **`Compare decisions`** toggle (filterable comparison table and 2–4 supplier side-by-side matrix). Opening a supplier shows its **Procurement Recommendation** card (with optional Gemini plain-language brief), KPI strip, separate Reliability and Promise Integrity breakdowns, variance chart, risk patterns, contact info, and full PO ledger.
3. **Commitments** — High-density ledger with status tabs (`All`, `Overdue`, `Pending`, `Partial`, `Delayed`, `On Time`), Create/Edit PO modal, **Record Delivery** modal (full, incremental partial, or closed-short receipts with live variance preview), **Revise Date** modal (appends to immutable history with reason & optional recorder), and **Commitment Audit Detail** modal showing the full Promise Integrity timeline.
4. **Risk Analysis** — Full **Commitment Risk Radar** table linked directly to each supplier's interactive **Procurement Decision** card, supplier comparison matrix, split-window delivery trajectory table, portfolio-wide Gemini risk briefing, and **Insufficient Data** watchlist.
5. **Reports** — Date- and supplier-filterable **Supplier Performance**, **Delivery History**, and **Delay Analysis** views, print-ready layout, and RFC 4180 **CSV export**.
6. **Settings** — Interactive weights and threshold editors for both **Supplier Reliability** and **Promise Integrity** (with live impact preview before saving), formula reference, **JSON backup export/import**, demo dataset restore, and clear-all action.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Recharts 3, Lucide React, Motion
- **Backend:** Node.js (v22+ with native TypeScript type-stripping for `node server.ts`), Express 4 (`server.ts`), `dotenv`
- **AI Integration (Optional):** `@google/genai` SDK (`gemini-4-hydrogen`, server-side only)
- **Persistence:** Browser `localStorage` (`commitcheck_workspace_v1`) with schema-validated JSON export/import
- **Testing & Tooling:** `node:test` via `tsx`, `tsc --noEmit`, `esbuild` (`^0.28.0`)

---

## Local Development Instructions

### Prerequisites
- **Node.js 22.6+** (tested on Node `v22.23.5`, required so `npm start` executes `node server.ts` natively; Node 20+ works with `npm run dev` via `tsx`)
- **npm 10+** or **Bun 1.4+** (`bun.lock` is included in the repository)
- **Optional:** A Gemini API key (`GEMINI_API_KEY`). All deterministic scoring, charts, Risk Radar, Promise Integrity timelines, Procurement Decisions, CSV exports, and JSON backups work fully without it.

### Install & Run with npm
```bash
# 1. Install dependencies
npm install

# 2. Create local environment file (never commit .env)
cp .env.example .env

# 3. Start full-stack development server (Express + Vite middleware on port 3000)
npm run dev
```

### Install & Run with Bun
```bash
# 1. Install dependencies using bun.lock
bun install

# 2. Create local environment file (never commit .env)
cp .env.example .env

# 3. Start full-stack development server
bun run dev
```

Open `http://localhost:3000` in your browser.

### Available Scripts (`package.json`)
| Script | Command | Purpose |
| :--- | :--- | :--- |
| `dev` | `tsx server.ts` | Start development server (Express + Vite middleware on port `3000`) |
| `build` | `vite build` | Build production frontend bundle into `dist/` |
| `start` | `node server.ts` | Start production Express server serving `dist/` and `/api/*` |
| `lint` | `tsc --noEmit` | Run strict TypeScript type-checking |
| `test` | `tsx --test src/engine/__tests__/*.test.ts` | Run Feature 1, Feature 2, and Feature 3 unit/integration tests |
| `preview` | `vite preview` | Preview static Vite build only (does not serve `/api/*` routes) |
| `clean` | `rm -rf dist server.js` | Remove compiled build output |

---

## Environment Variable Setup

Only the following environment variables are used by this application (see `.env.example`):

| Variable | Required | Default | Purpose |
| :--- | :---: | :---: | :--- |
| `GEMINI_API_KEY` | No (optional) | *unset* | Server-side API key used by `POST /api/ai/insights` and `POST /api/ai/decision-brief`. Placeholder `MY_GEMINI_API_KEY` is treated as unconfigured. |
| `PORT` | No | `3000` | Port bound by the Express server (`0.0.0.0:<PORT>`). |
| `NODE_ENV` | No | *unset* | Set to `production` to force serving static files from `dist/`. (`npm start` also automatically runs in production mode.) |
| `APP_URL` | No | *unset* | Optional public application URL reference documented in `.env.example`. |

Never commit `.env` files or API keys to source control. `.env` is ignored via `.gitignore`.

---

## Gemini API Configuration

All Gemini calls execute exclusively on the Express backend (`server.ts`) using model **`gemini-4-hydrogen`** (`ThinkingLevel.LOW`, structured JSON response schemas):

- **`POST /api/ai/insights`** — Accepts `{ scope: 'supplier' | 'portfolio', stats }` containing precomputed deterministic metrics and returns structured narrative commentary (`executiveSummary`, `keyFindings`, `riskInterpretation`, `recommendations`, `caveats`).
- **`POST /api/ai/decision-brief`** — Accepts `{ decision }` containing a sanitized, non-PII snapshot of an already-computed Feature 3 recommendation and returns a concise plain-language brief (`summary`, `keyTakeaways`, `buyerTalkTrack`, `caveat`).

**Graceful Degradation:** When `GEMINI_API_KEY` is unset or left at the placeholder `MY_GEMINI_API_KEY`, both AI endpoints return **HTTP `503`** with a clear JSON message explaining that AI explanations are unavailable while confirming all deterministic analytics remain operational. On Supplier Detail and Risk Analysis views, the deterministic recommendation card remains visible regardless of AI status.

---

## Production Deployment Instructions

```bash
# 1. Install dependencies
npm install          # or: bun install --frozen-lockfile

# 2. Verify tests and TypeScript types
npm test
npm run lint

# 3. Build the production frontend bundle into dist/
npm run build

# 4. Start the production Express server (serves dist/ + /api/* on the same origin)
NODE_ENV=production npm start
```

### Verify Health Endpoint
```bash
curl http://localhost:3000/api/health
```
Example response:
```json
{
  "status": "ok",
  "service": "commitcheck",
  "mode": "production",
  "uptimeSeconds": 4,
  "timestamp": "2026-12-07T00:00:00.000Z",
  "aiConfigured": false,
  "aiModel": "gemini-4-hydrogen",
  "frontendBuilt": true
}
```
- If `dist/index.html` is missing when started in production mode, `GET /api/health` reports `"status": "degraded"` and `"frontendBuilt": false`, and non-API routes return HTTP `503` prompting `npm run build`.
- In environments running Node.js `< 22.6`, use `NODE_ENV=production npx tsx server.ts` if native TypeScript stripping is unavailable.

---

## Data Persistence & Limitations

- **Browser-Local Storage Only:** Workspace records (suppliers, commitments, Promise Integrity revision histories, partial receipts, scoring configurations, activity feed, and cached AI insights) are persisted automatically in the current browser via **`window.localStorage`** under key **`commitcheck_workspace_v1`**.
- **No Automatic Sync:** Because no hosted database or user authentication is enabled in this release, workspace data is **not** automatically synchronised between different devices, browsers, browser profiles, or users.
- **Browser Data Clearing:** Clearing browser site storage or using private/incognito sessions erases unsaved local modifications once closed. Always export a JSON backup before clearing browser data or switching machines.
- **Storage Quota:** Standard browser `localStorage` limits (~5 MB) apply; if saving fails, the app displays a non-blocking error toast.
- **Ephemeral Decision Briefs:** Optional Feature 3 Gemini plain-language briefs are kept in client React memory for the current session only so the `WorkspaceState` JSON schema stays unchanged and backwards-compatible with legacy backups.
- **Other Modeling Assumptions:**
  - Delivery variance uses whole UTC calendar days rather than facility-specific holiday/business-day calendars.
  - Recommendations are **decision-support guidance**, not automated purchasing controls, blocks, or guarantees of future delivery performance.
  - Optional order values are denominated in USD; fill rates are computed per individual commitment unit.

---

## JSON Backup & Restore Instructions

### Exporting a Backup
1. Open **Settings** from the left navigation bar.
2. Scroll to **Workspace data & backup**.
3. Click **Export JSON backup** to download `commitcheck-backup-YYYY-MM-DD.json`.
   - Includes all suppliers, commitments, immutable `originalPromisedDate` and `originalPromiseCreatedAt` anchors, full `revisions` arrays (including `recordedBy`, `reason`, and timestamps), `receipts`, `scoringConfig`, `promiseIntegrityConfig`, and `activities`.

### Importing / Restoring a Backup
1. Open **Settings → Workspace data & backup**.
2. Click **Import JSON backup** and choose a `.json` backup file (maximum **5 MB**; up to 500 suppliers and 5,000 commitments).
3. CommitCheck validates the JSON schema via `validateWorkspaceImport` before replacing workspace state:
   - Invalid files are rejected cleanly with an error toast, leaving existing workspace data intact.
   - **Legacy v1 JSON backups** (exported before Feature 2 added `originalPromisedDate`, `recordedBy`, or `promiseIntegrityConfig`) are imported safely: missing `originalPromisedDate` fields are initialized from the earliest reliable anchor (`earliest revision previousDate` when earlier than `promisedDate`, otherwise `promisedDate`) without fabricating synthetic revision entries, and missing `promiseIntegrityConfig` falls back to defaults.
   - Ephemeral AI decision briefs are reset on import, demo restore, or clear-all so stale text is never shown against new records.

---

## Security Considerations

- **Server-Side API Key Isolation:** `GEMINI_API_KEY` is read strictly inside `server.ts` from `process.env` and is never exposed to client bundles, browser storage, health checks (`aiConfigured` is a boolean only), or API responses.
- **Rate Limiting:** Shared per-client IP rate limiter across `POST /api/ai/insights` and `POST /api/ai/decision-brief` (**15 requests per 60-second window**, with `X-RateLimit-*` and `Retry-After` headers, capped tracked-client map of 10,000 entries with automatic pruning).
- **Concurrency & Timeout Protection:** Caps active in-flight Gemini calls at **4 globally** and **2 per client** (releasing slots automatically on `finish`/`close`), and aborts slow upstream requests after **25 seconds** (`HTTP 504`).
- **Content-Type & Body Size Limits:** Requires `Content-Type: application/json` (`HTTP 415` otherwise); caps raw bodies at **64 KB** (`/api/ai/insights`) and **36 KB** (`/api/ai/decision-brief`), plus serialized sanitized payload caps at **40 KB** and **24 KB** (`HTTP 413` on overflow).
- **Strict Payload Validation & PII Filtering:** Both AI routes validate allowlisted object keys, types, numeric ranges, array lengths, and field character limits, strip control characters, block prototype-pollution keys (`__proto__`, `constructor`, `prototype`), and reject sensitive/personal keys (`contactName`, `contactEmail`, `contactPhone`, `email`, `phone`, `recordedBy`, `password`, `apiKey`, `token`, `secret`, `authorization`).
- **Safe Error Handling & Logging:** Express body-parser failures (`entity.too.large`, malformed JSON) and unexpected runtime errors return sanitized JSON responses without HTML or stack traces. Server error logs record only route name, HTTP status, and high-level error category — never API keys, request payloads, prompts, or raw stack traces.
- **HTTP Headers & Output Safety:** Disables `x-powered-by`, sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Cache-Control: no-store` on `/api/*`. React uses safe text bindings throughout (no `dangerouslySetInnerHTML`), and CSV exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`).
- **Scope Note:** This release does not include user accounts or server-side authentication because it operates as a single-browser local workspace; if deployed to a public URL with `GEMINI_API_KEY` configured, note that anonymous visitors can invoke the rate-limited Gemini endpoints up to the configured quota.

---

## Preloaded Demo Dataset

On first launch, CommitCheck seeds a 7-supplier industrial demo dataset (57 commitments — 48 completed, 9 open including 2 overdue — anchored relative to the current date):
- **Kestrel Precision Machining** — High Reliability / High Integrity (`PROCEED`)
- **Vanguard Fasteners & Alloys** — High Reliability / High Integrity (`PROCEED`)
- **Meridian Polymer Extrusions** — Moderate Reliability / Moderate–High Integrity with active open order risk (`REQUEST_CONFIRMATION`)
- **Atlas Industrial Hydraulics** — Low Reliability / Low Integrity, worsening trend, repeated schedule revisions (`PO-2026-1136`), overdue PO (`CONSIDER_ALTERNATIVE`)
- **Northstar Packaging Systems** — Low Reliability / Low Integrity, chronic partial/short deliveries, overdue partial PO (`CONSIDER_ALTERNATIVE`)
- **Redwood Circuit Assemblies** — Weak historical Reliability with active **improving trend** (`REQUEST_CONFIRMATION`)
- **Solstice Coating Services** — Only 2 completed trial deliveries (`INSUFFICIENT_EVIDENCE`)

You can edit, delete, clear all records, or restore the demo dataset anytime in **Settings**.

---

## Live Application Link

- **Shared App URL:** `https://ais-pre-jprp5ktqwugl7mwcvc6f74-610736511979.asia-northeast1.run.app`
