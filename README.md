# ExamPrep Portal – Online Exam Assessment Platform

A commercial, public-facing online examination platform with a full Admin Portal, built
from the product specification in **[docs/PRD-SRS.md](docs/PRD-SRS.md)** (PRD + SRS, 56 sections).

* **Public site:** catalog with category tree, search, filters and sorting; exam details and instructions; registration with an emailed password-setup link (no OTP); login by email **or** mobile; forgot/reset password; contact; legal pages; public certificate verification.
* **Candidate portal:** dashboard (continue exam, stats, results), my exams, attempts and results, question-wise review with explanations, scorecard PDF, certificates (PDF and QR verification), purchases and invoices, profile, password and sessions.
* **Exam engine:**
  * Server-authoritative timer with warnings and automatic submission.
  * Five-state question palette and section tabs.
  * Mark for review; answers can be changed until submission.
  * Randomization stored per attempt; all 10 question types; LaTeX and media.
  * Auto-save to a local journal with sequence-numbered batch sync, offline mode and network recovery.
  * Single active window per attempt; idempotent submission; security deterrents (full screen, tab switching, copy/paste).
* **Admin portal (23 modules):**
  * Dashboard; users; configurable roles and permissions (RBAC); categories and subjects.
  * Exams: lifecycle (Draft → Review → Published → Active → Closed → Archived) with immutable versioning.
  * Sections and question mapping with mark overrides; candidate preview.
  * Versioned question bank with live preview.
  * CSV import with validation, row-level errors, preview, all-or-nothing or partial commit, history and error report.
  * Media library; attempt management (extend, force-submit, invalidate).
  * Results: publication, answer-key corrections and re-evaluation with revisions.
  * Certificates and templates; reports and analytics with CSV export.
  * Orders, payments, refunds, coupons and entitlements.
  * Email templates and outbox; audit logs; system configuration; contact inbox.
* **Commerce (Phase 3):**
  * Provider-agnostic payment adapter, with a built-in **mock gateway** for development and demos.
  * Orders with idempotency keys; HMAC-verified webhooks that are idempotent by event id.
  * Reconciliation job, entitlements, coupons, sequential invoices (PDF) and refunds.

## Tech stack

| Layer | Choice |
|---|---|
| API | Node.js 22, TypeScript, Express 5, Prisma 6, PostgreSQL 16, zod |
| Web | React 19, Vite, TailwindCSS, TanStack Query, React Router, react-markdown + KaTeX, Recharts |
| Email | Nodemailer via a transactional outbox (Mailpit in development) |
| PDFs | pdfkit and qrcode (certificates, scorecards, invoices) |
| Tests | Vitest + Supertest (unit and API integration), Playwright (end-to-end) |

The PRD's §53 explains the reasoning behind these choices. The API is a modular monolith. Each domain module (`auth`, `exams`, `questions`, `imports`, `attempts`, `scoring`, `results`, `commerce`, and so on) lives under `apps/api/src/modules`.

## Quick start (Docker – recommended)

Prerequisites: Docker with Compose v2. Nothing else is needed on the host.

```bash
docker compose up -d --build     # or: npm run docker:up
```

| Container | URL | Notes |
|---|---|---|
| `exam-web` (Vite dev server) | http://localhost:5173 | Hot reload; proxies `/api` to the API container |
| `exam-api` (Express) | http://localhost:4000 | Hot reload (`tsx watch`); runs migrations and the demo seed on start |
| `exam-mailpit` | http://localhost:8025 | Every email the app sends (setup links, results, receipts) |
| `exam-postgres` | localhost:5544 | user/password `exam`/`exam`, database `examdb` (tests use `exam_test`) |

Source code is bind-mounted, so edits under `apps/api` and `apps/web` reload automatically. The seed is skipped when demo data already exists. Useful commands:

```bash
docker compose logs -f api web          # follow logs           (npm run docker:logs)
docker compose exec api npm test        # API test suite        (npm run docker:test)
docker compose exec api npx prisma studio --port 5555 --browser none   # DB browser (also publish the port)
docker compose down                     # stop (data is kept in the pgdata volume)
```

### Without Docker for the app (optional)

Node 22+ is required. Run only the databases in Docker and the app on the host:

```bash
npm install
docker compose up -d postgres mailpit   # npm run services:up
npm run db:deploy && npm run db:seed
npm run dev                             # API :4000 + web :5173
```

### Demo accounts (seeded)

| Role | Email | Password |
|---|---|---|
| Super Admin | admin@examprep.local | Admin@12345 |
| Admin | ops@examprep.local | Staff@12345 |
| Exam Manager | examiner@examprep.local | Staff@12345 |
| Question/Content Manager | content@examprep.local | Staff@12345 |
| Report/Analytics Manager | reports@examprep.local | Staff@12345 |
| Finance Manager | finance@examprep.local | Staff@12345 |
| Candidate | candidate@examprep.local (mobile 9876543210) | Candidate@123 |
| Candidates | student1…student8@examprep.local | Candidate@123 |

The seed creates the six exams below, plus attempts, results and certificates generated through the real engine, and the coupons `WELCOME50` and `FREEPASS`.

| Exam | Demonstrates |
|---|---|
| SSC CGL Mock Test – 2025 Batch 1 | Active, 4 sections, randomization, certificates |
| IBPS PO Prelims Mock 1 | Paid (₹199) |
| RRB NTPC Practice Quiz | All 10 question types, partial marking |
| UPSC CSAT Practice Test 1 | Upcoming |
| SSC CHSL Mock Test 1 | Draft |
| Banking Awareness Weekly Quiz | Closed, manual result publication |

## Tests

```bash
docker compose exec api npm test # API: unit + integration (dedicated exam_test database; never touches examdb)
npm run test:e2e                 # Playwright smoke tests against the running stack (host, uses system Chrome)
E2E_BASE_URL=http://127.0.0.1:8080 MAILPIT_URL=http://127.0.0.1:8026 npm run test:e2e   # against the production stack
```

* **Unit tests** cover the scoring formulas for every type: partial marking, negative marking, rounding, floor at zero, answer-key corrections and randomization determinism.
* **Integration tests** cover these HTTP flows:
  * Registration, password setup and login (by email and mobile), lockout and reset; CSRF.
  * Exam lifecycle and versioning.
  * The attempt engine: answer changes, stale sequence numbers, client takeover, idempotent submit, max attempts, IDOR protection, server-side timer and auto-submit, CUT_OFF_AT_END and force-close.
  * Result visibility and certificates; corrections and re-evaluation.
  * CSV import validation and commit modes; RBAC.
  * Payments: webhooks, duplicates and forged signatures, coupons, refunds.
  * Reports.
* **End-to-end tests** cover these journeys:
  * Register through the real email, then log in.
  * Take the 10-type quiz with a page reload mid-exam, submit, and view the result and review.
  * Purchase a paid exam with a coupon through the mock gateway.
  * Walk through the admin portal.

## Production

The API and the web front end are separate images:

| Image | Dockerfile | Contents |
|---|---|---|
| API | `apps/api/Dockerfile` | Compiled Node API; runs `prisma migrate deploy` on start; uploads in the `/data/uploads` volume |
| Web | `apps/web/Dockerfile` | Built SPA served by nginx (SPA routing, immutable asset caching, security headers); proxies `/api/` to the API |

```bash
docker compose -f docker-compose.prod.yml up --build -d                  # http://localhost:8080 (npm run docker:prod)
docker compose -f docker-compose.prod.yml exec api npx tsx prisma/seed.ts   # optional demo data
```

Configure it with environment variables (shell or `.env` next to the compose file):

| Variable | Purpose |
|---|---|
| `PUBLIC_URL` | Public URL used in email links |
| `POSTGRES_PASSWORD` | Database password |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Real email provider |
| `PAYMENT_WEBHOOK_SECRET` | Webhook signing secret |
| `COOKIE_SECURE=true` | Required once served over HTTPS |

Terminate TLS in front of the `web` container. The API trusts one proxy hop (`TRUST_PROXY=1`), so client IPs are logged correctly.

Background jobs run inside the API process under PostgreSQL advisory locks, so the API can be scaled to several replicas safely. The jobs are: auto-submit of expired attempts, exam open/close transitions, email outbox, result notifications, evaluation retry, payment reconciliation and cleanup.

Production checklist:

* Configure backups (PRD §44.8).
* Replace the legal text in **Admin → System Configuration**.
* Implement a real payment provider by adding an adapter that implements `PaymentProvider` in `apps/api/src/modules/commerce/provider.ts` (see OD-22), then set `commerce.provider` accordingly.

## Repository layout

```
docs/PRD-SRS.md             Product requirements + software requirements specification
apps/api/prisma/            Schema (45 tables), migrations, seed
apps/api/src/modules/       Domain modules (routes + services)
apps/api/src/jobs/          Background jobs
apps/api/test/              Unit + integration tests
apps/web/src/pages/         public/, user/, exam/ (engine), admin/
apps/web/e2e/               Playwright smoke tests
apps/api/Dockerfile         Production API image
apps/web/Dockerfile         Production web image (nginx) + nginx*.conf
docker/Dockerfile.dev       Development image for the api and web containers
docker-compose.yml          Development stack (postgres, mailpit, api, web)
docker-compose.prod.yml     Production-style stack
```
