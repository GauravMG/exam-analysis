# Online Exam Assessment Platform
## Product Requirements Document (PRD) + Software Requirements Specification (SRS)

| Item | Value |
|---|---|
| Document version | 1.0 (Baseline) |
| Date | 2026-10-04 |
| Status | Baseline for Estimate → Design → Develop → Test → UAT → Deploy → Maintain |
| Product working name | "Exam Assessment Platform" (brand name is an **OPEN DECISION** – see OD-01; configurable via System Configuration `site.name`) |
| Audience | Founders, Product, Developers, UI/UX, QA, DevOps, Security reviewers |

---

## 0. How to Read This Document

### 0.1 Requirement Labels

Every requirement, rule or design choice carries one of three labels:

| Label | Meaning | Can the developer change it? |
|---|---|---|
| **[CONFIRMED]** | Explicitly stated by the product owner in the requirement brief. | No – change requires product owner approval. |
| **[RECOMMENDATION]** | Not stated in the brief; proposed by this document as a sensible, safe default. The reference implementation adopts it. | Yes, with product owner sign-off. Must remain configurable where noted. |
| **[OPEN DECISION]** | A business decision that the product owner must take. The document lists options, a recommended option and the default used until the decision is taken (see Section 48). | Default is used until decided. |

### 0.2 Phase Labels

| Phase | Meaning |
|---|---|
| **MVP** (Phase 1) | Minimum needed to launch a reliable public exam platform. |
| **P2** (Phase 2) | Advanced exam engine, security, analytics, question management. |
| **P3** (Phase 3) | Commercial: paid exams, payments, orders, entitlements, refunds, coupons, invoices, revenue. |
| **FUT** | Future / Optional – not committed. |

### 0.3 Priority Labels (MoSCoW)

| Priority | Meaning |
|---|---|
| **Must** | Release blocker for its phase. |
| **Should** | Important; may slip to next release of the phase with sign-off. |
| **Could** | Desirable; implement if capacity allows. |
| **Future** | Not planned for the current phases. |

### 0.4 Glossary

| Term | Definition |
|---|---|
| Candidate / User | A registered public user who attempts exams. |
| Staff / Admin user | A user holding one or more administrative roles. |
| Exam | A configured assessment (e.g. "SSC CGL Mock Test – 2025 Batch 1"). |
| Section | A division of an exam (e.g. "Quantitative Aptitude"); optionally linked to a Subject. |
| Subject | A reusable academic subject master (e.g. "English") used to tag questions and sections. |
| Question Bank | Reusable store of questions independent of exams. |
| Question Version | An immutable snapshot of a question's content, answer key and default marks. |
| Exam Version | An immutable snapshot of an exam's configuration, sections and question-version mapping, created on each publish. |
| Attempt | One sitting of one user for one exam version. |
| Attempt Question | A question as presented inside one attempt (stores display order, option order, effective marks, the user's response and its evaluation). |
| Result | Evaluated outcome of a submitted attempt. |
| Entitlement | A record granting a user the right to attempt a paid exam. |
| Deadline | Server-calculated instant at which an attempt ends (`deadline_at`). |
| Grace window | Short server-side tolerance (default 15 s) after the deadline for in-flight saves. |

### 0.5 Table of Contents

1. Product Overview
2. Product Phases
3. User Types, Roles and RBAC
4. Public Website
5. User Registration
6. Password Setup
7. Login
8. Forgot Password
9. User Dashboard
10. Exam Catalog
11. Exam Structure and Configuration Precedence
12. Exam Creation
13. Exam Lifecycle and Versioning
14. Question Types
15. Question Options
16. Question Marking
17. Exam Timer
18. Exam Navigation and Question States
19. Answer Modification
20. Question Randomization
21. Attempt Management
22. Auto-Save
23. Network Failure Handling
24. Exam Submission
25. Result Engine
26. Result Visibility
27. Question Explanations
28. Certificates
29. Admin Portal
30. CSV Question Import
31. Question Bank
32. Media Questions
33. Security
34. Free and Paid Exams
35. User Reports
36. Admin Reports
37. Audit Log
38. Database Design
39. API Requirements
40. Notifications
41. Edge-Case Matrix
42. End-to-End User Flows
43. UI Screen Inventory
44. Non-Functional Requirements
45. QA and Testing Strategy
46. Acceptance Criteria
47. Consolidated Business Rules
48. Open Decisions / Product Decisions Required
49. MVP Scope
50. Phase 2 Scope
51. Phase 3 – Commercialization
52. Future Roadmap
53. Development Recommendations
54. Requirement Traceability Matrix
55. Priority Summary
56. Appendices (CSV template, error codes, settings catalogue)

### 0.6 Module Specification Convention

Every major module in this document is described with the 15 required facets: Purpose, Actors, Functional Requirements, Business Rules, Fields, Validations, User Flow, Admin Flow, Error Handling, Edge Cases, API Requirements, Database Requirements, Acceptance Criteria, Phase, Priority. To avoid repeating the same requirement in several places, each module section opens with a **Module Card** that states Purpose, Actors, Phase and Priority and cross-references the dedicated sections for APIs (§39), Database (§38), Edge Cases (§41), Flows (§42), Screens (§43), Acceptance Criteria (§46) and Business Rules (§47).

---

## 1. Product Overview

### 1.1 Vision
A commercial, public-facing, multi-category online examination and assessment platform where anyone can discover exams and mock tests, register, attempt exams on a reliable timed exam engine, and receive detailed performance analysis and certificates; backed by an Admin Portal where staff create, manage, publish, evaluate and analyse exams. The platform is a **reusable product**, not a single-exam website: categories, exams, question types, scoring rules and roles are data, not code.

### 1.2 Core Capabilities [CONFIRMED]

| # | Capability | Phase |
|---|---|---|
| 1 | Anyone can visit the platform and browse exams | MVP |
| 2 | Public users can browse exams/mock tests | MVP |
| 3 | Registration/login required before attempting | MVP |
| 4 | Admin-configurable exam categories | MVP |
| 5 | Exams contain multiple subjects/sections | MVP |
| 6 | Exams contain multiple question types (10 types) | MVP (media A/V: MVP basic, advanced P2) |
| 7 | Bulk question import via CSV | MVP |
| 8 | Configurable scoring and exam rules | MVP |
| 9 | Online examination engine | MVP |
| 10 | Automatic evaluation of objective questions | MVP |
| 11 | Detailed performance reports | MVP (advanced analytics P2) |
| 12 | Free and paid exams | Free: MVP; Paid: P3 (data model ready in MVP) |
| 13 | Certificates | MVP basic; enhanced P2 |
| 14 | Responsive (desktop, tablet, mobile browsers) | MVP |
| 15 | Architecture supports commercial expansion | MVP architecture |

### 1.3 Reference Example [CONFIRMED]

**SSC CGL Mock Test – 2025 Batch 1** – Category SSC (subcategory SSC CGL), 60 minutes, sections General Intelligence / English / Quantitative Aptitude / General Awareness, multiple question types, free or paid, configurable scoring and negative marking, randomized questions/options, detailed result, certificate where applicable.

### 1.4 Out of Scope (current phases)
Live proctoring with webcam, native mobile apps, institution/tenant accounts, AI-generated content, subjective (descriptive/essay) question evaluation. See §52 Future Roadmap.

### 1.5 Success Metrics [RECOMMENDATION]

| Metric | Target (first 6 months) |
|---|---|
| Registration → activation (password set) conversion | ≥ 70 % |
| Exam start → submission completion rate | ≥ 85 % |
| Answer-save success rate (server-acknowledged) | ≥ 99.9 % |
| Attempts lost due to platform fault | 0 |
| p95 answer-save API latency | ≤ 300 ms |
| Support tickets per 1,000 attempts | ≤ 5 |

---

## 2. Product Phases

### 2.1 Phase Definitions

**Phase 1 – MVP.** Public website, registration with email password-setup, login (email or mobile), forgot password, user dashboard, exam catalog with categories/subcategories/subjects/tags, admin exam creation with sections, reusable question bank with versioning, all 10 question types (A/V basic playback), CSV import with validation/preview/history, exam engine (server-authoritative timer, navigation, palette, mark-for-review, answer change, auto-save, network recovery, manual/auto submission), scoring engine with per-question marks and negative marking, results with section/question analysis, configurable result & explanation visibility, basic certificates with verification, configurable RBAC with predefined roles, basic reports with CSV export, audit logs, email notifications with templates, basic security controls, responsive UI. Free exams only are sellable; the paid flag/price fields exist but purchase is disabled until P3.

**Phase 2 – Advanced Exam Features.** Answer-key correction & re-evaluation with result revisions, attempt time extension, advanced anti-cheating (full-screen enforcement policy, tab-switch thresholds with auto-submit, single-device enforcement policy), question difficulty analytics, discrimination index, advanced user analytics (time per question, topic weakness), sectional timers and section-locked navigation, multi-blank fill-in-the-blank refinements, playback limits for audio/video, option-level media, mathematical expressions (LaTeX), enhanced certificate templates, question review/approval workflow, question tagging analytics, bulk export of questions.

**Phase 3 – Commercial / Monetization.** Paid exam purchase, provider-agnostic payment adapter, orders, payments, webhooks, entitlements, refunds, coupons/discounts, invoices/receipts, revenue reports, purchase and payment history, commercial notifications; subscriptions and promotional campaigns designed but optional.

### 2.2 Feature Classification Summary

| Feature | Phase | Priority |
|---|---|---|
| Public website pages (Home, Listing, Categories, Search, Filters, Details, Instructions, Login, Register, Forgot, Password Setup, Contact, Terms, Privacy) | MVP | Must |
| Certificate public verification page | MVP | Must |
| Registration + password setup email | MVP | Must |
| Login via email or mobile | MVP | Must |
| Account lockout after failed attempts | MVP | Must |
| CAPTCHA-ready hook | MVP (hook) / P2 (enabled) | Should |
| User dashboard (all widgets except commercial) | MVP | Must |
| Purchase & payment history widgets | P3 | Must (in P3) |
| Categories (2 levels), Subjects, Tags, Difficulty, Language, Exam Type | MVP | Must |
| Search, filter, sort catalog | MVP | Must |
| Exam CRUD with sections | MVP | Must |
| Exam lifecycle + versioning | MVP | Must |
| Optional review step (configurable) | MVP | Should |
| 10 question types | MVP | Must (A/V: Should) |
| Partial marking (MCQ multi, match, fill blanks) | MVP (configurable, default off) | Should |
| Server-authoritative timer + warnings | MVP | Must |
| Sectional timers / section-locked navigation | P2 | Could |
| Randomization (questions, options) with stored order | MVP | Must |
| Auto-save + offline queue + recovery | MVP | Must |
| Manual / auto submission, idempotent | MVP | Must |
| Result engine + section/subject/question analysis | MVP | Must |
| Result visibility modes (4) | MVP | Must |
| Explanation visibility modes (4) | MVP | Must |
| Certificates (basic template, PDF, verification) | MVP | Must |
| Certificate template designer | P2 | Could |
| CSV import (validate, preview, row errors, history, error report) | MVP | Must |
| Question bank versioning & reuse | MVP | Must |
| Media: images | MVP | Must |
| Media: audio/video | MVP (basic) | Should |
| Admin roles (predefined + configurable) | MVP | Must |
| Audit log | MVP | Must |
| Basic reports + CSV export | MVP | Must |
| Advanced analytics (difficulty, discrimination, trends) | P2 | Should |
| Answer-key correction & re-evaluation | P2 | Should |
| Attempt time extension by admin | P2 | Should |
| Tab-switch / fullscreen deterrents + logging | MVP (log) / P2 (enforcement policies) | Should |
| Payments, orders, entitlements, webhooks | P3 | Must (in P3) |
| Refunds, coupons, invoices, revenue reports | P3 | Must/Should |
| Subscriptions, campaigns, referral | FUT | Future |
| Leaderboard, ranking, percentile | FUT | Future |
| Multi-language exams | FUT (data model has `language`) | Future |
| Institution / multi-tenant | FUT | Future |

---

## 3. User Types, Roles and RBAC

### 3.1 Module Card
- **Purpose:** Control who can do what across the public site, user portal and admin portal.
- **Actors:** Public user, Registered user, Super Admin, Admin, Exam Manager, Question/Content Manager, Report/Analytics Manager, Finance Manager (P3 recommendation), custom roles.
- **Phase / Priority:** MVP / Must. APIs §39.13; DB §38 (`users`, `roles`, `permissions`, `role_permissions`, `user_roles`); AC §46.21.

### 3.2 RBAC Model [CONFIRMED: role system must be configurable] [RECOMMENDATION: design below]

1. **Permissions** are fine-grained, code-defined capabilities (e.g. `exam.publish`). They are seeded by the application and cannot be created from the UI (because code must enforce them).
2. **Roles** are named, admin-configurable bundles of permissions. Roles flagged `is_system = true` cannot be deleted; the `SUPER_ADMIN` role's permissions cannot be reduced.
3. **Users** may hold **multiple roles**; effective permissions = union of all role permissions.
4. Every registered user implicitly holds the `CANDIDATE` role (assigned at registration). A user with at least one permission other than candidate permissions is "staff" and may access the Admin Portal (`admin.access`).
5. Authorization is enforced **on the server for every API call**; the UI only hides controls.
6. Ownership rules apply in addition to permissions: candidates can only read their own attempts, results, certificates, orders.
7. Guard rails: the last active Super Admin cannot be deactivated, demoted or deleted; a user cannot remove their own `role.manage` permission; role changes are audited and take effect at the next request (permissions are re-read per request / cached ≤ 60 s).

### 3.3 Role Definitions

| Role | Purpose |
|---|---|
| Public User (anonymous) | Browse home, catalog, exam details, instructions (read-only), static pages, certificate verification. Cannot attempt. |
| Registered User (`CANDIDATE`) | View/start/resume/submit exams, view results and history, download certificates, manage profile, change password; P3: purchase exams, view orders/payments/invoices. |
| Super Admin (`SUPER_ADMIN`) | Everything, including administrators, roles, permissions and system configuration. |
| Admin (`ADMIN`) | Operational administration: users, exams, questions, attempts, results, certificates, reports, notifications, payments (view/refund), audit read. Cannot manage roles or system configuration. |
| Exam Manager (`EXAM_MANAGER`) | Create/manage exams, sections, exam-question mapping, submit for review, publish/close/archive exams, manage attempts & result publication of exams. |
| Question/Content Manager (`CONTENT_MANAGER`) | Create, import, edit, version, retire questions; manage media, subjects, passages. |
| Report/Analytics Manager (`REPORT_MANAGER`) | Read-only access to reports, analytics, results and export. |
| Finance Manager (`FINANCE_MANAGER`) [RECOMMENDATION, P3] | Orders, payments, refunds, coupons, invoices, commercial reports. |

### 3.4 Permission Catalogue

| Module | Permission code | Description |
|---|---|---|
| Admin | `admin.access` | Access the Admin Portal |
| Users | `user.read` / `user.create` / `user.update` / `user.deactivate` / `user.assign_roles` | Manage users |
| Roles | `role.read` / `role.manage` | Manage roles & permission assignment |
| Catalog | `category.manage`, `subject.manage` | Manage categories/subcategories/subjects/tags |
| Exams | `exam.read`, `exam.create`, `exam.update`, `exam.delete`, `exam.submit_review`, `exam.publish`, `exam.close`, `exam.archive` | Exam lifecycle |
| Questions | `question.read`, `question.create`, `question.update`, `question.delete`, `question.import`, `question.export`, `question.approve` | Question bank |
| Media | `media.upload` | Upload media |
| Attempts | `attempt.read`, `attempt.manage` | View attempts; extend / force-submit / invalidate |
| Results | `result.read`, `result.publish`, `result.modify` | View, publish, re-evaluate / correct answer keys |
| Certificates | `certificate.read`, `certificate.manage` | View, revoke/restore, templates |
| Reports | `report.read`, `report.export` | Reports and exports |
| Commerce (P3) | `order.read`, `payment.read`, `payment.refund`, `coupon.manage`, `entitlement.manage` | Commercial operations |
| Notifications | `notification.manage` | Templates, outbox, announcements |
| Audit | `audit.read` | Audit logs |
| Support | `contact.read` | Contact messages |
| Settings | `settings.manage` | System configuration |

### 3.5 Role × Capability Matrix (default seeded roles)

Legend: ✔ allowed, — not allowed, (own) only own records.

| Capability | Public | Candidate | Super Admin | Admin | Exam Mgr | Content Mgr | Report Mgr | Finance Mgr (P3) |
|---|---|---|---|---|---|---|---|---|
| Purpose | Browse | Attempt | Full control | Operations | Exams | Questions | Insight | Money |
| Create | — | (own) attempts/orders | ✔ | ✔ | Exams, sections | Questions, media, subjects | — | Coupons |
| Read | Public catalog | (own) | ✔ | ✔ | Exams, attempts, results, questions (read) | Questions, exams (read) | Reports, results, exams | Orders, payments |
| Update | — | (own) profile | ✔ | ✔ | Exams | Questions | — | Coupons |
| Delete | — | — | ✔ | ✔ | Draft exams | Unused questions | — | — |
| Publish | — | — | ✔ | ✔ | ✔ | — | — | — |
| Import | — | — | ✔ | ✔ | — | ✔ | — | — |
| Export | — | (own) result | ✔ | ✔ | ✔ | ✔ (questions) | ✔ | ✔ (commercial) |
| Approve (review/question approval) | — | — | ✔ | ✔ | ✔ (exams) | ✔ (questions, P2) | — | Refunds |
| Manage users | — | — | ✔ (incl. staff) | ✔ (no role mgmt) | — | — | — | — |
| Manage roles/permissions | — | — | ✔ | — | — | — | — | — |
| Manage exams | — | — | ✔ | ✔ | ✔ | — | — | — |
| Manage questions | — | — | ✔ | ✔ | Read + map to exams | ✔ | — | — |
| Manage reports | — | — | ✔ | ✔ | Exam-scoped | — | ✔ | Commercial |
| System configuration | — | — | ✔ | — | — | — | — | — |

### 3.6 Default Permission Seeds

| Role | Permissions |
|---|---|
| SUPER_ADMIN | all |
| ADMIN | all except `role.manage`, `settings.manage` |
| EXAM_MANAGER | `admin.access, exam.*, question.read, category.manage, subject.manage, attempt.read, attempt.manage, result.read, result.publish, certificate.read, report.read, media.upload` |
| CONTENT_MANAGER | `admin.access, question.*, media.upload, subject.manage, category.manage, exam.read` |
| REPORT_MANAGER | `admin.access, report.read, report.export, exam.read, result.read, attempt.read, user.read, certificate.read` |
| FINANCE_MANAGER | `admin.access, order.read, payment.read, payment.refund, coupon.manage, entitlement.manage, report.read, report.export, user.read` |
| CANDIDATE | (no admin permissions; candidate capabilities are ownership-based) |

### 3.7 RBAC Business Rules
- RB-RBAC-01 [RECOMMENDATION] A role cannot be deleted while assigned to users; reassign first.
- RB-RBAC-02 [RECOMMENDATION] System roles may be renamed (display name) but not deleted; their `code` is immutable.
- RB-RBAC-03 [RECOMMENDATION] Permission changes take effect on the user's next API request (no re-login required).
- RB-RBAC-04 [RECOMMENDATION] Staff accounts are created by an admin (`user.create`) and receive a password-setup email; staff cannot self-register.
- RB-RBAC-05 [RECOMMENDATION] Every role/permission change is written to the audit log with previous and new permission sets.



## 4. Public Website

### 4.1 Module Card
- **Purpose:** Let anyone discover exams and convert visitors to registered candidates.
- **Actors:** Public user, Registered user.
- **Phase / Priority:** MVP / Must. Screens §43.1; APIs §39.2–39.3; AC §46.5.

### 4.2 Global Layout [RECOMMENDATION]
- Header: logo/site name, links (Exams, Categories, Verify Certificate, Contact), search box, Login / Register buttons (or avatar menu with Dashboard / Admin Portal (staff) / Logout when signed in).
- Footer: Terms, Privacy, Contact, copyright, support email.
- Optional maintenance/announcement banner (System Configuration `site.banner`).
- All pages responsive (§44.6). Every list page uses skeleton loaders during load.

### 4.3 Page Specifications

Common states (apply to every page unless overridden): **Loading** – skeleton placeholders; **Error** – inline error card with "Retry" button and a support link, HTTP 5xx shows "Something went wrong. Please try again."; **Not found** – friendly 404 with link to Exams.

| Page | Purpose | UI components & fields | Buttons | Validation | Empty state | Success state | Auth |
|---|---|---|---|---|---|---|---|
| **Home** `/` | Showcase platform, drive discovery | Hero with search box; category tiles (top-level active categories with exam counts); "Featured exams" (exams flagged `is_featured`); "Latest exams"; "How it works" (3 steps); trust stats (exams, questions) | Search, Browse All Exams, Register | Search text ≤ 100 chars, trimmed | If no exams: "New exams are coming soon." | — | None |
| **Exam Listing** `/exams` | Browse all visible exams | Exam cards: name, category › subcategory, question count, duration, negative marking (Yes/No), difficulty, language, Free/₹Price badge, availability badge (Upcoming / Open / Closed), attempts allowed; pagination (12/page) | View Details, Start Exam | Query params validated server-side; invalid values ignored | "No exams match your filters." + Clear Filters | — | None |
| **Exam Categories** `/categories` | Navigate by category tree | Category tiles with subcategories and exam counts | Category → listing filtered | — | "No categories yet." | — | None |
| **Exam Search** (header + listing) | Keyword search | Search box (name, code, description, tags) | Search, Clear | 2–100 chars; special chars escaped | "No results for “x”." | — | None |
| **Exam Filters** (listing sidebar / mobile drawer) | Narrow results | Category, Subcategory, Subject, Free/Paid, Difficulty (Easy/Medium/Hard/Mixed), Duration bucket (≤30, 31–60, 61–120, >120 min), Exam status (Open / Upcoming / Closed), Language, Exam type; Sort: Newest, Popular (attempt count), Duration ↑/↓, Price ↑/↓, Name A–Z | Apply (auto-apply on desktop), Clear all | Enumerated values only | as above | Result count "24 exams" | None |
| **Exam Details** `/exams/:slug` | Decide to attempt | Name, code, category path, description, sections (name, subject, #questions, marks), totals (questions, max marks, duration, passing marks), marking scheme summary, negative marking, attempts allowed and used (if logged in), schedule (start/end), language, difficulty, price/free, certificate availability & criteria, result visibility mode text, tags | **Start Exam** / Resume Exam / Buy Now (P3) / View Results | — | — | — | None to view |
| **Exam Instructions** `/exams/:slug/instructions` | Read rules before starting | General instructions (palette legend, navigation, timer, auto-submit), exam-specific instructions (rich text), section list, marking scheme, security notices (full-screen, tab-switch logging), declaration checkbox "I have read and understood the instructions" | Start Exam (enabled only when checkbox ticked), Back | Checkbox required | — | Redirect to exam engine | Login required to start; readable publicly |
| **Login** `/login` | Authenticate | Identifier (email or mobile), Password (show/hide), "Forgot password?", "Didn't get your setup email? Resend" | Login, Register link | Identifier required; password required | — | Redirect to `returnUrl` or Dashboard (staff → Dashboard with Admin link) | Guest only |
| **Registration** `/register` | Create account | First name*, Last name, Email*, Mobile*, Accept Terms & Privacy* | Register, Login link | §5.4 | — | "Account created. We've emailed a link to set your password to a***@d***.com." | Guest only |
| **Forgot Password** `/forgot-password` | Request reset link | Email* | Send Reset Link | Email format | — | Always: "If an account exists for this email, a reset link has been sent." | Guest |
| **Password Setup** `/set-password?token=` | Activate account | New password*, Confirm password*, live strength checklist | Set Password | §6.4 | — | "Password set. Your account is active." → Login | Token |
| **Reset Password** `/reset-password?token=` | Set new password | New password*, Confirm password* | Reset Password | §6.4 | — | "Password updated. Please log in." → Login | Token |
| **Contact / Support** `/contact` | Reach support | Name*, Email*, Subject*, Message* (20–2000 chars); support email and FAQ links | Send | Required, email format, lengths; rate-limited 5/hour/IP | — | "Thanks, we'll reply within 2 business days." | None (prefilled if logged in) |
| **Terms & Conditions** `/terms` | Legal | Admin-editable rich text (System Configuration `legal.terms`) | — | — | Placeholder text | — | None |
| **Privacy Policy** `/privacy` | Legal | Admin-editable rich text (`legal.privacy`) | — | — | Placeholder | — | None |
| **Certificate Verification** `/verify/:code?` | Third parties verify a certificate | Code input; result card: certificate no., candidate name, exam, score/percentage (if template shows), issue date, status (Valid / Revoked) | Verify | Code format `[A-Z0-9-]{6,40}` | "No certificate found for this code." | Valid card | None |

### 4.4 "Start Exam" Behaviour [CONFIRMED + RECOMMENDATION]
1. Not logged in → redirect to `/login?returnUrl=/exams/:slug/instructions` with a message "Please log in or register to start this exam." [CONFIRMED]
2. Logged in, exam not open (upcoming/closed) → button disabled with reason ("Opens on 12 Oct 2026, 10:00 IST" / "This exam has closed").
3. Logged in, paid and not purchased (P3) → "Buy Now" instead of Start.
4. Logged in, max attempts used → disabled "Attempt limit reached (2/2)" + "View Results".
5. Logged in, an attempt in progress → "Resume Exam".
6. Otherwise → Instructions page → Start.

---

## 5. User Registration

### 5.1 Module Card
- **Purpose:** Create candidate accounts without OTP, activated via email password setup.
- **Actors:** Public user. **Phase / Priority:** MVP / Must. APIs §39.1; DB `users`, `auth_tokens`; AC §46.1; Edge cases EC-01…EC-05.

### 5.2 Fields [CONFIRMED]

| Field | Required | Type | Rules |
|---|---|---|---|
| First Name | Yes | string | 1–50 chars after trim; letters, spaces, `.`, `'`, `-` (Unicode letters allowed) |
| Last Name | No | string | 0–50 chars; same character rules |
| Email Address | Yes | string | ≤ 254 chars; RFC 5322 practical format; stored lower-cased and trimmed; unique |
| Mobile Number | Yes | string | See 5.3; stored normalized E.164; unique |
| Accept Terms | Yes [RECOMMENDATION] | boolean | Must be true; timestamp stored in `terms_accepted_at` |

### 5.3 Mobile Validation [RECOMMENDATION + OPEN DECISION OD-05]
- Default country `+91` (configurable `auth.defaultCountryCode`).
- Accepted inputs: `9876543210`, `+91 98765 43210`, `+919876543210`, `09876543210` (spaces, hyphens stripped; leading 0 removed).
- Without `+`: must match `^[6-9]\d{9}$` (India) after normalization → stored as `+919876543210`.
- With `+`: must match E.164 `^\+[1-9]\d{7,14}$`.
- International-first validation (libphonenumber) is OD-05.

### 5.4 Validation & Messages

| Condition | HTTP | Code | Message |
|---|---|---|---|
| Missing first name | 422 | VALIDATION_ERROR | "First name is required." |
| Invalid email format | 422 | VALIDATION_ERROR | "Enter a valid email address." |
| Invalid mobile | 422 | VALIDATION_ERROR | "Enter a valid 10-digit mobile number." |
| Terms not accepted | 422 | VALIDATION_ERROR | "You must accept the Terms and Privacy Policy." |
| Duplicate email (active/inactive account) | 409 | EMAIL_TAKEN | "An account with this email already exists. Log in or reset your password." |
| Duplicate email (pending activation) | 409 | EMAIL_PENDING_ACTIVATION | "This email is registered but not activated. We can resend the password setup link." + [Resend link] |
| Duplicate mobile | 409 | MOBILE_TAKEN | "This mobile number is already registered." |
| Registration disabled (`auth.registrationOpen=false`) | 403 | REGISTRATION_CLOSED | "Registrations are temporarily closed." |
| Rate limit (10/hour/IP) | 429 | RATE_LIMITED | "Too many requests. Please try again later." |

> Note [RECOMMENDATION]: Explicit duplicate messages reveal account existence (account enumeration). This is accepted because the brief requires duplicate handling and registration UX depends on it; it is mitigated by rate limiting. Forgot-password, by contrast, never reveals existence.

### 5.5 Account States [RECOMMENDATION]

| State | Meaning | Can log in? | Entered by |
|---|---|---|---|
| `PENDING_ACTIVATION` | Registered, password not yet set | No | Registration / admin creation |
| `ACTIVE` | Password set | Yes | Password setup |
| `INACTIVE` | Deactivated by admin | No ("Your account has been deactivated. Contact support.") | Admin |
| Locked (overlay, not a state) | `locked_until > now()` due to failed logins | No until lock expires or admin unlocks | System |

### 5.6 Flow [CONFIRMED]
Register → Submit → Account created (`PENDING_ACTIVATION`, role CANDIDATE) → Password-setup email queued → User opens link → Creates password → Account `ACTIVE` → Login. No OTP. Registration and email-queueing happen in one DB transaction (outbox pattern) so an account never exists without its email being queued.

---

## 6. Password Setup

### 6.1 Module Card
- **Purpose:** Activate accounts securely via an emailed single-use link. **Phase:** MVP / Must. AC §46.2; EC-06.

### 6.2 Token Design [RECOMMENDATION]
| Aspect | Rule |
|---|---|
| Generation | 32 bytes from a CSPRNG, base64url encoded (256-bit entropy) |
| Storage | Only SHA-256 hash stored in `auth_tokens.token_hash`; raw token only in the email link |
| Type | `PASSWORD_SETUP` |
| Expiry | 48 hours (configurable `auth.setupTokenTtlHours`) |
| Single use | `used_at` set atomically when consumed; reuse rejected |
| Supersession | Issuing a new setup token invalidates all previous unused setup tokens of the user |
| Link | `{WEB_URL}/set-password?token=<raw>` |
| Logging | Raw tokens are never logged; URLs with tokens are redacted from access logs |

### 6.3 Token Error States
| Case | HTTP / Code | UI message | Action offered |
|---|---|---|---|
| Invalid / unknown | 400 TOKEN_INVALID | "This link is invalid." | Resend setup link form |
| Expired | 410 TOKEN_EXPIRED | "This link has expired." | Resend setup link form |
| Already used | 410 TOKEN_USED | "This link has already been used. Please log in." | Login button |
| Account already active (setup token) | 410 TOKEN_USED | same as above | Login |
| Account inactive | 403 ACCOUNT_INACTIVE | "Your account has been deactivated." | Contact |

### 6.4 Password Rules [RECOMMENDATION] (shared by setup, reset, change)
- 8–128 characters; at least one letter and one digit.
- Must not equal the email or mobile; must not be in a common-password deny list (top-1000).
- Confirm password must match exactly.
- Hashing: Argon2id (or bcrypt cost ≥ 12 as fallback) – never reversible encryption.
- Live checklist shown in UI.

### 6.5 Resend Setup Link
- Public endpoint accepting email; always returns the generic message "If a pending account exists for this email, a new link has been sent." Rate-limited 3/hour/email and 10/hour/IP. Only `PENDING_ACTIVATION` accounts receive an email.
- Admins can resend from User Management (audited).

### 6.6 Security Considerations
Tokens transmitted only via HTTPS; `Referrer-Policy: no-referrer` on token pages to prevent leaking via Referer; tokens consumed with `UPDATE … WHERE used_at IS NULL AND expires_at > now()` (atomic) to prevent race reuse; after setting password all other sessions are revoked; "password set" confirmation email optional (template `PASSWORD_CHANGED`).

---

## 7. Login

### 7.1 Module Card
- **Purpose:** Authenticate users with email or mobile + password. **Phase:** MVP / Must. AC §46.3; APIs §39.1; EC-07.

### 7.2 Rules
| Topic | Rule | Label |
|---|---|---|
| Identifier | Single field accepts email **or** mobile; detected by presence of `@` | CONFIRMED (email or mobile) / RECOMMENDATION (single field) |
| Valid login | Session created; redirect to `returnUrl` (same-origin only) or `/dashboard` | CONFIRMED |
| Invalid credentials / user not found | Same generic response 401 `INVALID_CREDENTIALS` "Invalid email/mobile or password." (prevents enumeration) | RECOMMENDATION |
| Pending activation | 401 `INVALID_CREDENTIALS` (no password exists) – login page shows "Didn't set your password yet? Resend setup link." | RECOMMENDATION |
| Inactive account (correct password) | 403 `ACCOUNT_INACTIVE` | RECOMMENDATION |
| Failed attempts | `failed_login_count` +1 per wrong password; reset on success | RECOMMENDATION |
| Locking | After 5 consecutive failures (configurable `auth.maxFailedLogins`), `locked_until = now + 15 min` (`auth.lockMinutes`); 423 `ACCOUNT_LOCKED` "Too many failed attempts. Try again in 15 minutes or reset your password." Successful password reset clears the lock. Admin can unlock. | RECOMMENDATION |
| IP rate limit | 20 login requests / 15 min / IP | RECOMMENDATION |
| Session | Opaque 256-bit session id in `HttpOnly; Secure; SameSite=Lax` cookie; hash stored in `sessions` | RECOMMENDATION |
| Session timeout | Idle timeout 2 h (sliding; any authenticated API call refreshes), absolute lifetime 7 days (`auth.sessionIdleMinutes`, `auth.sessionAbsoluteDays`). Exam auto-save calls keep the session alive. | RECOMMENDATION |
| Session expiry during exam | Attempt endpoints reject with 401; engine shows "Session expired – log in to continue" modal and preserves the local unsynced queue; after re-login the queue is flushed (if before deadline). | RECOMMENDATION |
| Logout | Revokes the current session server-side, clears cookie | CONFIRMED |
| Logout all devices | Profile action; revokes all sessions | RECOMMENDATION |
| Concurrent sessions | Allowed, max 5 active sessions per user (`auth.maxSessions`); the oldest is revoked when exceeded. Exam attempts additionally enforce a single active exam client (§21.6). | RECOMMENDATION / OD-10 |
| CAPTCHA | Not in MVP [CONFIRMED]; login & registration handlers call a `CaptchaVerifier` interface whose MVP implementation is a no-op, enabling later activation via config `auth.captchaProvider`. | CONFIRMED / RECOMMENDATION |
| Audit | `AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILED`, `AUTH_LOCKED`, `AUTH_LOGOUT` with IP and user-agent | RECOMMENDATION |

---

## 8. Forgot Password

### 8.1 Flow [CONFIRMED]
Login → Forgot Password → Enter Email → Send Reset Link → Email received → Open secure link → Set new password → Password updated → Redirect to Login.

### 8.2 Rules [RECOMMENDATION]
| Topic | Rule |
|---|---|
| Response | Always generic 200 "If an account exists for this email, a reset link has been sent." |
| Eligible accounts | `ACTIVE` (and locked) accounts receive `PASSWORD_RESET`; `PENDING_ACTIVATION` accounts receive a fresh `PASSWORD_SETUP` link instead; `INACTIVE` accounts receive nothing |
| Token | Same design as §6.2, type `PASSWORD_RESET`, expiry **30 minutes** (`auth.resetTokenTtlMinutes`) |
| Single use / supersession | As §6.2 |
| On success | Password updated, `failed_login_count=0`, `locked_until=null`, **all sessions revoked**, `PASSWORD_CHANGED` email sent, redirect to Login with success toast |
| Resend | Same endpoint; rate-limited 3/hour/email, 10/hour/IP |
| Errors | As §6.3 (invalid / expired / used) |

### 8.3 Change Password (logged in)
Fields: current password, new password, confirm. Wrong current password → 400 `INVALID_CURRENT_PASSWORD`. New must differ from current. On success, all **other** sessions revoked, `PASSWORD_CHANGED` email sent.

---

## 9. User Dashboard

### 9.1 Module Card
- **Purpose:** Personal home for candidates. **Actors:** Registered user. **Phase:** MVP (commercial widgets P3) / Must. Screens §43.2.

### 9.2 Widgets / Pages [CONFIRMED list]

| Widget / page | Content | Phase |
|---|---|---|
| Continue Exam (banner, top) | Every IN_PROGRESS attempt: exam name, time remaining (live), Resume button | MVP |
| Available Exams | Open exams the user can still attempt (recommend top 6 + link to catalog) | MVP |
| My Exams | Exams the user has attempted or is entitled to (P3), with attempts used / allowed and best/latest score per result-selection rule | MVP |
| Ongoing Exams | IN_PROGRESS attempts | MVP |
| Completed Exams | Exams with ≥1 submitted attempt | MVP |
| My Attempts | Table of all attempts: exam, attempt #, started, submitted, status, score (if visible) | MVP |
| My Results | Result list with score, %, pass/fail, "Result pending" if not yet visible | MVP |
| Certificates | Certificate list with download (PDF) and verification link | MVP |
| Profile | First/last name, email (read-only, change via support – OD-11), mobile (editable with uniqueness check), member since | MVP |
| Change Password | §8.3 | MVP |
| Purchase History | Orders with status, amount, invoice | P3 |
| Payment History | Payment transactions | P3 |
| Summary stats | Attempts taken, average %, certificates earned | MVP |

### 9.3 Dashboard States
| State | Behaviour |
|---|---|
| New user (no attempts) | Welcome card "Start your first mock test", recommended exams (featured/latest), empty states for results/certificates |
| User with no available exams | "No exams are open right now. Check back soon." with link to catalog |
| User with ongoing exam | Prominent "Continue Exam" banner with countdown; Resume CTA first |
| User with completed exams | Recent results list, stats, certificates |
| User with paid exams (P3) | "My Purchases" section; purchased exams shown under My Exams with "Purchased" badge |

---

## 10. Exam Catalog

### 10.1 Module Card
- **Purpose:** Configurable taxonomy and discovery. **Actors:** Public user, Candidate, Exam/Content Manager. **Phase:** MVP / Must. AC §46.5.

### 10.2 Taxonomy [CONFIRMED: configurable] [RECOMMENDATION: structure]

| Element | Model | Notes |
|---|---|---|
| Category | `categories` with `parent_id = null` | e.g. SSC, Banking, Railway, UPSC |
| Subcategory | `categories` with `parent_id` set (max depth 2) | e.g. SSC CGL, SSC CHSL, IBPS, SBI, RRB, Civil Services |
| Exam | `exams.category_id` → a category or subcategory | Exams listed under parent category too |
| Subject | `subjects` master | Linked to questions and (optionally) sections |
| Section | `exam_sections` (per exam) | Optionally linked to subject |
| Tags | `tags`, `exam_tags`, `question_tags` | Free-form labels, lowercase unique |
| Difficulty | Enum `EASY`, `MEDIUM`, `HARD`, `MIXED` (exam); `EASY`/`MEDIUM`/`HARD` (question) | |
| Language | ISO code (`en`, `hi`, …) | Multi-language content is FUT (OD-04) |
| Exam Type | Enum `MOCK_TEST`, `PRACTICE_TEST`, `PREVIOUS_YEAR`, `SECTIONAL_TEST`, `QUIZ` | Admin-extendable list is OD-12 |
| Free/Paid | `is_free`, `price`, `currency` | Paid purchase P3 |

Category fields: name (2–80, unique among siblings), slug (auto, unique), description (≤ 500), icon/emoji (optional), sort order, active flag. A category cannot be deleted if it has subcategories, exams or questions; deactivate instead. Deactivated categories and their exams are hidden from the public catalog (exams remain accessible to users with in-progress attempts and results).

### 10.3 Catalog Visibility Rule [RECOMMENDATION]
An exam is visible publicly iff `status ∈ {PUBLISHED, ACTIVE, CLOSED}` and `is_listed = true` and its category is active. CLOSED exams are shown with "Closed" badge (filterable) so users can still view results; ARCHIVED exams are hidden.

### 10.4 Search / Filter / Sort [CONFIRMED list]
- Search: case-insensitive match on name, code, description and tags (Postgres `ILIKE` in MVP; full-text/trigram index P2).
- Filters: Category (includes descendants), Subject (any section/question subject), Free/Paid, Difficulty, Duration bucket, Exam status (Open/Upcoming/Closed), Language, Exam type.
- Sort: newest (default), popular, duration, price, name.
- Pagination: page/pageSize (max 50).


## 11. Exam Structure and Configuration Precedence

### 11.1 Module Card
- **Purpose:** Define how exams are composed and how settings at different levels combine. **Phase:** MVP / Must.

### 11.2 Structure [CONFIRMED]
Exam → 1..n Sections (ordered) → 1..n Questions (ordered). Each section: name, description/instructions, optional subject link, questions, marks, negative marks, question order, randomization, navigation rules.

### 11.3 Setting Levels [RECOMMENDATION]

| Setting | Exam level | Section level | Question level (exam-question mapping) | Question bank default |
|---|---|---|---|---|
| Marks for correct answer | `default_marks` | `default_marks` | `marks` override | `default_marks` of version |
| Negative marks (wrong answer) | `default_negative_marks` + master switch `negative_marking_enabled` | `default_negative_marks` | `negative_marks` override | `default_negative_marks` |
| Unattempted marks | `unattempted_marks` (default 0) | — | — | — |
| Partial marking | master switch `partial_marking_enabled` | — | — | `partial_marking` flag on version |
| Randomize questions | `randomize_questions` | `randomize_questions` (null = inherit) | — | — |
| Randomize options | `randomize_options` | `randomize_options` (null = inherit) | — | `lock_option_order` flag on version (e.g. "All of the above") |
| Navigation | `navigation_mode` (`FREE` MVP; `SECTION_LOCKED` P2) | — | — | — |
| Duration | `duration_minutes` | sectional duration (P2, OD-02) | — | — |
| Instructions | exam instructions | section instructions | — | — |

### 11.4 Precedence Rule [RECOMMENDATION]
**Most specific wins**, evaluated per question when the exam version is published:

```
effective_marks          = exam_question.marks          ?? section.default_marks          ?? question_version.default_marks          ?? exam.default_marks
effective_negative_marks = exam.negative_marking_enabled
                             ? (exam_question.negative_marks ?? section.default_negative_marks ?? question_version.default_negative_marks ?? exam.default_negative_marks)
                             : 0
partial_allowed          = exam.partial_marking_enabled AND question_version.partial_marking
randomize_questions(sec) = section.randomize_questions ?? exam.randomize_questions
randomize_options(q)     = (section.randomize_options ?? exam.randomize_options) AND NOT question_version.lock_option_order AND type supports option shuffle
```

Rationale: a section default lets the admin apply uniform SSC-style marking (+2/−0.5) to an entire section regardless of bank defaults, while still allowing a per-question override inside the exam. The negative-marking master switch at exam level always wins so that "Negative Marking: No" is guaranteed. Effective values are **frozen into the exam version snapshot** and then into each attempt question, so later edits never alter running or historical attempts.

---

## 12. Exam Creation

### 12.1 Module Card
- **Purpose:** Admin creates and configures exams. **Actors:** Exam Manager, Admin, Super Admin. **Phase:** MVP / Must. Screens A-EXAM-*; AC §46.16.

### 12.2 Exam Fields and Validations [CONFIRMED fields] [RECOMMENDATION validations]

| Field | Type | Required | Validation / Default |
|---|---|---|---|
| Exam Name | string | Yes | 3–150 chars |
| Exam Code | string | Yes | 3–40 chars, `^[A-Z0-9_-]+$` (auto upper-cased), unique (case-insensitive) |
| Slug | string | auto | from name + code; unique |
| Description | text | No | ≤ 5,000 chars, Markdown |
| Category / Subcategory | FK | Yes | active category (leaf or parent) |
| Exam Type | enum | Yes | default `MOCK_TEST` |
| Language | ISO code | Yes | default `en` |
| Difficulty | enum | Yes | default `MIXED` |
| Free/Paid | boolean | Yes | default Free |
| Price | decimal(10,2) | If paid | > 0 and ≤ 1,00,000; P3 only; must be 0 for free |
| Currency | ISO 4217 | If paid | default `INR` |
| Duration (minutes) | int | Yes | 1–600 |
| Maximum Attempts | int / null | Yes | 1–100 or Unlimited (null); default 1 |
| Start Date/Time | timestamptz | No | null = available immediately on publish |
| End Date/Time | timestamptz | No | must be > start; null = no end |
| End behaviour | enum | Yes | `CUT_OFF_AT_END` (deadline = min(start+duration, end)) or `ALLOW_FULL_DURATION`; default `CUT_OFF_AT_END` (OD-13) |
| Total Questions | int | derived | computed from mapped questions; optional `expected_total_questions` blocks publish if mismatch |
| Maximum Marks | decimal | derived | Σ effective marks; shown live |
| Passing criteria | enum + value | No | `NONE`, `MARKS` (0 < value ≤ max marks), `PERCENTAGE` (0 < value ≤ 100) |
| Instructions | Markdown | No | ≤ 20,000 chars |
| Sections | list | Yes (≥1 to publish) | name 2–100 unique within exam; description ≤ 2,000; subject optional |
| Subjects | via sections/questions | — | |
| Randomize questions / options | boolean | Yes | default No / No |
| Negative marking enabled | boolean | Yes | default Yes; default negative marks ≥ 0 |
| Default marks / negative marks | decimal | Yes | marks > 0 ≤ 100; negative ≥ 0 ≤ 100 (stored positive, applied as deduction) |
| Unattempted marks | decimal | Yes | default 0; range −100…100 |
| Partial marking enabled | boolean | Yes | default No |
| Score rounding | int | Yes | decimals 0–4, default 2, half-up |
| Minimum total score | enum | Yes | `ALLOW_NEGATIVE` (default) or `FLOOR_AT_ZERO` |
| Timer warnings | int list | Yes | minutes before end, default [10, 5]; each 1–duration; max 5 |
| Auto-save interval | int seconds | Yes | 10–120, default 30 (periodic background sync) |
| Navigation mode | enum | Yes | `FREE` (MVP) |
| Security: full-screen | enum | Yes | `OFF`, `PROMPT` (deterrent) default `OFF` |
| Security: tab-switch detection | boolean | Yes | default On (log + warn) |
| Security: max tab switches before auto-submit | int/null | No | P2; null = never |
| Security: block copy/paste/right-click | boolean | Yes | default Off |
| Result visibility | enum | Yes | `IMMEDIATE` (default), `AFTER_EXAM_CLOSE`, `SCHEDULED` (+ datetime > end or now), `MANUAL` |
| Show answers in result | boolean | Yes | default Yes (question-wise review with correct answers) |
| Explanation visibility | enum | Yes | `WITH_RESULT` ("Immediately"), `AFTER_EXAM_CLOSE`, `AFTER_RESULT_PUBLISH`, `NEVER`; default `WITH_RESULT` |
| Result selection rule | enum | Yes | `LATEST`, `BEST`, `FIRST`, `ALL`; default `BEST` (OD-07) |
| Certificate enabled | boolean | Yes | default No |
| Certificate criteria | enum + value | If enabled | `PASS` (requires passing criteria), `MIN_PERCENTAGE` (value 0–100), `COMPLETION` |
| Certificate template | FK | If enabled | default template |
| Featured | boolean | No | default No |
| Listed | boolean | No | default Yes (unlisted exams reachable by link only) |
| Tags | list | No | ≤ 20 tags, each ≤ 30 chars |

### 12.3 Publish-time Validations [RECOMMENDATION]
1. ≥ 1 section; each section ≥ 1 question.
2. Every mapped question has an ACTIVE current version.
3. Duration 1–600; end > start when both set; end in the future.
4. Passing marks ≤ maximum marks; passing % ≤ 100.
5. If certificate criteria = PASS then passing criteria ≠ NONE.
6. If paid: price > 0 and payments enabled (`commerce.enabled`), otherwise blocked with "Paid exams require the commerce module (Phase 3)".
7. If result visibility = SCHEDULED then schedule datetime set.
8. Category active.
9. If `expected_total_questions` is set it must equal mapped question count.
10. Every question of type MATCH_FOLLOWING / FILL_BLANK with partial marking passes type validation (§14).

Validation failures are returned as a list so the admin sees all problems at once.

### 12.4 Admin Flow
Create (Basic info) → Save as DRAFT → Configure Rules tabs → Add Sections → Add Questions (from bank search, by CSV import directly into a section, or create inline) → Set overrides & order → Preview as candidate → Submit for Review (if `exam.requireReview`) → Publish → (auto) Active at start → Close (auto at end/manual) → Archive.

---

## 13. Exam Lifecycle and Versioning

### 13.1 States [CONFIRMED lifecycle] [RECOMMENDATION details]

```
DRAFT ──submit──▶ IN_REVIEW ──approve/publish──▶ PUBLISHED ──(start time reached)──▶ ACTIVE ──(end time / manual close)──▶ CLOSED ──archive──▶ ARCHIVED
  ▲                   │ reject                        │ unpublish (no attempts)          │ reopen (new end date)  ▲          │ unarchive
  └───────────────────┘                               └──────────────▶ DRAFT              └─────────────────────────┘          └──▶ CLOSED
```
When `exam.requireReview = false` (system setting) the publish action is also available from DRAFT.

| State | Meaning | Visible publicly | New attempts | Edit working copy | Who can change status |
|---|---|---|---|---|---|
| DRAFT | Being authored | No | No | Yes | `exam.submit_review` → IN_REVIEW; `exam.publish` → PUBLISHED (if review not required) ; `exam.delete` (never published) |
| IN_REVIEW | Awaiting approval | No | No | Yes (changes visible to reviewer; reviewer re-validates) | `exam.publish` → PUBLISHED; `exam.publish` reject → DRAFT (comment required) |
| PUBLISHED | Released, before start time | Yes ("Upcoming") | No | Yes → "unpublished changes" | System → ACTIVE at start; `exam.publish` → DRAFT (unpublish, only if 0 attempts) ; `exam.close` → CLOSED |
| ACTIVE | Open for attempts | Yes ("Open") | Yes | Yes → requires re-publish (new version) | System → CLOSED at end; `exam.close` → CLOSED; `exam.publish` → DRAFT only if 0 attempts |
| CLOSED | No new attempts; in-progress attempts finish | Yes ("Closed") | No | Yes (for a possible reopen) | `exam.publish` → ACTIVE (reopen; end date must be in future or cleared); `exam.archive` → ARCHIVED |
| ARCHIVED | Retired | No (results still visible to candidates) | No | No | `exam.archive` → CLOSED |

### 13.2 Rules
- RB-LC-01 Publish validations §12.3 must pass on every publish (first publish and re-publish).
- RB-LC-02 Unpublish is allowed only when the exam has **zero attempts**; otherwise only Close is allowed.
- RB-LC-03 Closing: when an exam closes (manually or at end time) no new attempts start; IN_PROGRESS attempts continue to their own `deadline_at` (which, with `CUT_OFF_AT_END`, already equals the end time). The admin's manual close dialog offers **"Force-submit all in-progress attempts now"** (audited).
- RB-LC-04 Archive: only from CLOSED. Archived exams disappear from catalog and reports default filters but all attempts, results and certificates stay intact.
- RB-LC-05 Deletion: only DRAFT exams that were never published; soft delete.
- RB-LC-06 Status transitions are audited (`EXAM_STATUS_CHANGED` with from/to and reason).

### 13.3 Exam Versioning Strategy [CONFIRMED requirement: historical attempts preserve configuration] [RECOMMENDATION: design]

1. **Working copy.** `exams`, `exam_sections` and `exam_questions` rows are the editable working copy. Editing them never affects candidates directly.
2. **Immutable published versions.** Each Publish (or Re-publish) creates an `exam_versions` row with an incrementing `version_number` and a JSON **snapshot** containing: all effective settings, sections (id, name, order, instructions, subject, randomization), questions (question_version_id, section, order, effective marks/negative marks/partial flag), totals (question count, max marks). `exams.current_version_id` points to it.
3. **Question pinning.** The snapshot references **question versions** (immutable) — never mutable questions.
4. **Attempts bind to a version.** `attempts.exam_version_id` is set at attempt creation; the engine, scoring and result pages read only from the version snapshot and `attempt_questions` copies.
5. **Editing a published exam.** Allowed. The exam shows a "Unpublished changes" badge until re-published. In-progress and historical attempts keep their version. New attempts after re-publish use the new version.
6. **Non-structural fields** (description, marketing copy, featured flag, tags, end date extension, result publication date) are **live fields** that apply immediately without a new version because they cannot affect attempt integrity. The list of live fields is fixed in code.
7. **Schedule fields** (start/end) are live but validated: shortening end date while attempts are in progress shows a warning and requires confirmation; in-progress attempts keep their stored `deadline_at` (RB-ATT-09).

---

## 14. Question Types

### 14.1 Module Card
- **Purpose:** Support 10 question types with a single extensible abstraction. **Phase:** MVP / Must (A/V Should). AC §46.13; CSV §30.

### 14.2 Question-Type Abstraction [RECOMMENDATION]
Each type is implemented as a **type handler** exposing: `validateContent(content)`, `validateResponse(response, content)`, `sanitizeForCandidate(content, optionOrder)` (strips answer key), `evaluate(response, content, marking)`, `formatAnswer(content|response)` (for result display), `fromCsv(row)` and `toCsv(content)`. New types are added by registering a new handler — no schema change. Content is stored as JSON in `question_versions.content` (validated by handler), enabling polymorphic types without sparse columns.

### 14.3 Common Content Fields (all types)
`text` (Markdown, ≤ 10,000 chars, required), `media[]` (question-level media ids), `explanation`, `solution`, `reference`, `videoExplanationUrl` (https only), plus type-specific fields below. Option object: `{ key: "A".."F", text, mediaId? }`.

### 14.4 Type Specifications

#### 1. Single Choice MCQ (`SINGLE_CHOICE`)
| Facet | Specification |
|---|---|
| UI | Radio buttons A–F; click again does **not** unselect (use Clear Response) |
| Input | One option |
| Answer format (response) | `{"selected": ["B"]}` |
| Correct answer config | Exactly one option key |
| Validation | 2–6 options (§15), non-empty unique option texts (or media), correct key exists |
| Scoring | correct → +marks; other → −negative; none → unattempted marks |
| Partial | N/A |
| Randomization | Options shuffle allowed (unless `lock_option_order`) |
| Result display | All options; user's choice marked ✓/✗; correct option highlighted |
| CSV | Options A..F, Correct Answer = `B` |
| Edge cases | Duplicate option text → validation error; correct key pointing to empty option → error |

#### 2. Multiple Choice MCQ (`MULTIPLE_CHOICE`)
| Facet | Specification |
|---|---|
| UI | Checkboxes; hint "Select all that apply" |
| Response | `{"selected": ["A","C"]}` (order-insensitive) |
| Correct config | ≥ 1 option keys (typically ≥ 2) |
| Scoring (no partial) | exact set match → +marks; otherwise −negative |
| Scoring (partial allowed) | any wrong option selected → −negative (INCORRECT); else marks × (#correct selected ÷ #correct) rounded; full set → CORRECT, subset → PARTIAL |
| Randomization | Options shuffle |
| Result display | Each option with selected/correct markers |
| CSV | Correct Answer = `A,C` (comma or pipe separated) |
| Edge cases | Selecting all options never yields full marks unless all are correct |

#### 3. True/False (`TRUE_FALSE`)
| Facet | Specification |
|---|---|
| UI | Two radio buttons "True" / "False" |
| Response | `{"selected": ["A"]}` (A = True, B = False) |
| Correct config | `A` or `B`; CSV accepts `TRUE`/`FALSE`/`T`/`F`/`A`/`B` |
| Scoring | As single choice |
| Randomization | Never shuffled |
| CSV | Options ignored (fixed); Correct Answer = `TRUE` |

#### 4. Numerical Answer (`NUMERICAL`)
| Facet | Specification |
|---|---|
| UI | Numeric text input (on-screen keypad optional P2); accepts negatives and decimals |
| Response | `{"value": "12.5"}` (string preserved as typed; parsed server-side) |
| Correct config | `{ "min": 12.4, "max": 12.6 }` – exact value is `min = max`; or value ± tolerance |
| Validation | min ≤ max; finite numbers; ≤ 6 decimals |
| Scoring | parsed value within [min, max] (inclusive) → +marks; non-numeric/outside → −negative; empty → unattempted |
| Partial | N/A |
| CSV | Correct Answer = `12.5` or range `12.4..12.6` or tolerance `12.5~0.1` |
| Edge cases | `"12.50"` equals 12.5; `"1e3"` rejected by UI (digits, `.`, `-` only); comma decimal rejected |

#### 5. Fill in the Blank (`FILL_BLANK`)
| Facet | Specification |
|---|---|
| UI | Text inputs; question text contains placeholders `{{1}}`, `{{2}}`… rendered inline; if none, one input below the text |
| Response | `{"blanks": ["Delhi", "Mumbai"]}` |
| Correct config | `{"blanks": [["Delhi","New Delhi"],["Mumbai","Bombay"]], "caseSensitive": false}` — list of accepted answers per blank |
| Matching | trim, collapse internal whitespace, case-insensitive unless `caseSensitive`; exact string match (fuzzy matching P2) |
| Scoring | all blanks correct → +marks; with partial: marks × correct/total (0 correct → −negative); without partial: any wrong → −negative; all empty → unattempted |
| CSV | Correct Answer = `Delhi|New Delhi;Mumbai|Bombay` (`;` separates blanks, `|` alternatives) |
| Edge cases | Placeholder count must equal number of answer groups; ≤ 10 blanks |

#### 6. Match the Following (`MATCH_FOLLOWING`)
| Facet | Specification |
|---|---|
| UI | Left column items (L1…Ln); for each a dropdown of right-column items (shown shuffled, labelled P, Q, R…) |
| Response | `{"matches": {"L1":"R3","L2":"R1"}}` |
| Correct config | Ordered pairs `[{left, right}]`; pair i's right item is the correct match for left i; 2–6 pairs |
| Scoring | all pairs correct → +marks; partial: marks × correct pairs/total (0 → −negative); without partial: any wrong → −negative; no pair answered → unattempted; partially answered counts as attempted |
| Randomization | Right column always shuffled per attempt (stored); left column shuffled if option randomization on |
| CSV | Option A..F = `Left text::Right text`; Correct Answer may be left blank or `AUTO` |
| Edge cases | Duplicate right items → error; same right item chosen twice by user allowed but scored per pair |

#### 7. Assertion & Reason (`ASSERTION_REASON`)
| Facet | Specification |
|---|---|
| UI | "Assertion (A): …" and "Reason (R): …" blocks, then radio options |
| Content | `assertion` (=text), `reason`, options (default 4 standard options below, editable; 5th "Both A and R are false" optional) |
| Default options | A: Both A and R are true and R is the correct explanation of A; B: Both A and R are true but R is not the correct explanation of A; C: A is true but R is false; D: A is false but R is true |
| Response / scoring | As single choice |
| Randomization | Options never shuffled (standard ordering) |
| CSV | Question Text = assertion; `Reason Text` column required; Options optional (defaults used); Correct Answer = letter |

#### 8. Passage / Comprehension (`COMPREHENSION`)
| Facet | Specification |
|---|---|
| UI | Split view (desktop): passage on left (scrollable), question on right; stacked on mobile with collapsible passage |
| Content | `passage {code, title, body}` snapshot + choice question (single or multiple via `selectionMode`) |
| Grouping | Questions sharing a passage code are kept **contiguous** even when questions are randomized (the group moves as a block; questions inside may shuffle) |
| Scoring | As single/multiple choice |
| CSV | `Passage Code` (required), `Passage Text` (required on first row of the code within the file or if code new), Options, Correct Answer |
| Edge cases | Editing a passage creates new versions of the dependent questions (admin confirms) |

#### 9. Image-Based (`IMAGE_BASED`)
| Facet | Specification |
|---|---|
| UI | Image(s) above question text, click to zoom; options may have images (P2 option media) |
| Content | ≥ 1 image media required; choice question (`selectionMode` SINGLE/MULTIPLE) |
| Scoring | As single/multiple choice |
| CSV | `Media Reference` = media asset id(s) or uploaded file names (resolved against media library); required |
| Edge cases | Missing/broken image → placeholder "Image unavailable – report issue"; question still answerable; logged |

#### 10. Audio/Video-Based (`AUDIO_VIDEO`)
| Facet | Specification |
|---|---|
| UI | HTML5 audio/video player with controls (download disabled), then question & options |
| Content | ≥ 1 audio or video media; choice question; optional `playLimit` (P2) |
| Scoring | As single/multiple choice |
| CSV | `Media Reference` required (audio/video asset) |
| Edge cases | Media fails to load → retry button + message; candidate can report; admin can award bonus via answer-key correction (P2) |

### 14.5 Subjective Questions
Descriptive/essay answers with manual evaluation are **not** in scope (OD-14, FUT).

---

## 15. Question Options [CONFIRMED]
- Min and max option counts are configurable (System Configuration `question.minOptions` default 2, `question.maxOptions` default 6, hard cap 6). Up to 6 options: A, B, C, D, E, F.
- Admin is not forced to provide six options; options must be contiguous (A..n with no gaps) — a CSV row with A, B, D filled but C empty fails "Options must be contiguous".
- Applies to SINGLE_CHOICE, MULTIPLE_CHOICE, IMAGE_BASED, AUDIO_VIDEO, COMPREHENSION, ASSERTION_REASON (4–5 typical), and pairs of MATCH_FOLLOWING (2–6). TRUE_FALSE always has 2.
- Option text ≤ 1,000 chars; at least text or image.

---

## 16. Question Marking

### 16.1 [CONFIRMED] Marks configurable at individual question level, supporting positive, negative, zero, partial, decimal, maximum marks, formulas and rounding.

### 16.2 Rules [RECOMMENDATION]
| Item | Rule |
|---|---|
| Storage | `DECIMAL(10,4)`; arithmetic in fixed-point (integer ten-thousandths) to avoid floating-point error |
| Positive marks | 0 < marks ≤ 100 (0 allowed only for "practice/ungraded" questions – flagged) |
| Negative marks | Stored as a non-negative magnitude 0 ≤ n ≤ 100; deducted when wrong |
| Zero marks | marks = 0 and negative = 0 allowed (survey/practice) |
| Unattempted | exam-level `unattempted_marks` (default 0; may be negative if a rule requires) |
| Decimal marks | Up to 4 decimals (e.g. 0.25, 0.3333) |
| Partial | §14 per type, only when both exam and question flags allow |
| Maximum marks | Σ effective marks of all questions in the version |
| Rounding | Per-question awarded marks rounded to exam `score_decimals` (half-up); totals summed from rounded values; percentage rounded to 2 decimals |
| Formula | See §25.3; formulas are selected by configuration (scoring model), not free-form expressions (free-form formula engine = FUT) |

Example [CONFIRMED]: Q1 correct +2, wrong −0.5, unattempted 0; Q2 correct +1, wrong −0.25, unattempted 0.


## 17. Exam Timer

### 17.1 Module Card
- **Purpose:** Fair, tamper-resistant countdown. **Phase:** MVP / Must. AC §46.10; EC-08…EC-14, EC-19.

### 17.2 Requirements [CONFIRMED]
Configurable duration; countdown; auto-submit at expiry; warnings (default 10 and 5 minutes, configurable); server-side validation; persistence; synchronization; **must not rely exclusively on client-side JavaScript**.

### 17.3 Design [RECOMMENDATION]
| Topic | Rule |
|---|---|
| Source of truth | `attempts.deadline_at` computed **once** at attempt creation: `deadline_at = min(started_at + duration, exam_end_at)` when end behaviour = `CUT_OFF_AT_END`, else `started_at + duration`. |
| Timer start | When the server creates the attempt (after the user clicks Start on the Instructions page). Loading the engine does not reset it. |
| Pause / resume | **No pause.** Time continues during refresh, disconnection, browser close. (Pause is an admin-only P2 capability via "Extend time".) |
| Remaining time | `remaining = deadline_at − server_now`. Every attempt API response returns `serverNow` and `deadlineAt`; the client computes `offset = serverNow − clientNow` and displays `deadlineAt − (Date.now() + offset)` updated every second (monotonic ticks). |
| Synchronization | Client re-syncs every 60 s (`GET /attempts/:id/time`) and on every save response; drift > 2 s is corrected immediately. |
| Browser refresh | Engine reloads state from server; timer continues from server deadline. |
| Network disconnect | Timer continues locally using last offset; banner "You are offline"; server deadline unchanged. |
| Session expiration | Re-login modal; timer continues server-side. |
| Multiple tabs | Same deadline everywhere; only the active client can save (§21.6). |
| Warnings | At each configured minute mark (default 10, 5) a non-blocking toast + persistent timer colour change (amber ≤ 10 min, red ≤ 5 min); additional "1 minute left" toast. Each warning fires once per client session; if the page loads after a threshold passed, it is not replayed. Screen-reader live region announces warnings. |
| Time expiration (client) | At 0: engine locks inputs, flushes pending saves (best effort, ≤ 10 s) and calls Submit with `reason=AUTO_TIMEOUT`. |
| Server enforcement | Saves after `deadline_at + grace (15 s)` are rejected `409 ATTEMPT_TIME_OVER`. A background job every 15 s auto-submits IN_PROGRESS attempts whose `deadline_at + grace < now` (`submit_type = AUTO_TIMEOUT`). Any read of an expired attempt also triggers synchronous auto-submission. |
| Clock tampering | Changing the device clock does not change the deadline; the offset re-sync corrects display. |
| Duration change by admin during attempt | Does not affect in-progress attempts (deadline frozen). Admin may extend an individual attempt (P2, audited). |

---

## 18. Exam Navigation and Question States

### 18.1 Controls [CONFIRMED]
Next, Previous, Question palette, Section navigation (tabs), Mark for Review (& Next), Clear Response, plus **Save & Next** [RECOMMENDATION] and **Submit Exam**. Keyboard: ← / → previous/next, 1–6 select options (single choice), M mark for review [RECOMMENDATION].

### 18.2 Question States [CONFIRMED indicators] [RECOMMENDATION definitions]

| State | Definition | Palette style | Counts as attempted for scoring? |
|---|---|---|---|
| `NOT_VISITED` | Never displayed to the user | Grey | No |
| `NOT_ANSWERED` | Visited, no response saved | Red | No |
| `ANSWERED` | Has a non-empty response, not marked | Green | Yes |
| `MARKED_FOR_REVIEW` | Marked, no response | Purple | No |
| `ANSWERED_AND_MARKED` | Marked and has a response | Purple with green tick | **Yes** (OD-06 default: evaluated) |

State is derived from stored fields (`visited`, `response`, `marked_for_review`) and is identical after refresh/resume. The palette shows counts per state for the current section and overall. Mobile: palette in a slide-up drawer.

### 18.3 Navigation Rules (MVP `FREE` mode) [CONFIRMED]
Users can move backward and forward freely within and across sections. Clicking a palette number navigates directly. Navigation triggers a save of the current question if dirty. `SECTION_LOCKED` mode (cannot return to a previous section) is P2 (OD-02).

---

## 19. Answer Modification [CONFIRMED – critical]

| Phase | Rule |
|---|---|
| During an active attempt | User **can** change answers any number of times, navigate back/forward, clear responses, mark/unmark review. Last saved response wins. |
| After final submission (manual or auto) | Attempt status becomes SUBMITTED/AUTO_SUBMITTED, `locked_at` set. All answer, mark, and submit endpoints return `409 ATTEMPT_LOCKED`. Responses are immutable; score is final; result generated. |
| Administrative correction | Only via the audited **Answer-Key Correction / Re-evaluation** process (P2, `result.modify`) which re-scores attempts without changing the candidate's responses; previous result values are retained in `result_revisions`. Candidate responses are never edited by staff. |

Enforcement is server-side (status check inside the same DB transaction as the write, with row lock on the attempt).

---

## 20. Question Randomization

### 20.1 Configuration [CONFIRMED]
Randomize Questions: Yes/No; Randomize Options: Yes/No (exam level; section override §11.3).

### 20.2 Logic [RECOMMENDATION]
1. At attempt creation, generate a cryptographically random 32-bit `seed` stored on the attempt.
2. A deterministic PRNG (e.g. Mulberry32) seeded with `seed` drives a Fisher–Yates shuffle.
3. **Section order is never shuffled** (sections follow configured order).
4. **Question order** within a section is shuffled if enabled. Comprehension groups (same passage) move as one block and stay contiguous.
5. **Option order** per question shuffled if enabled and type permits (not TRUE_FALSE, ASSERTION_REASON, or `lock_option_order`). MATCH_FOLLOWING right column is always shuffled.
6. The resulting `display_order` and `option_order` (array of original keys) are **persisted** in `attempt_questions` at creation. Refresh, resume, network recovery and other devices read the stored order — order never changes for an attempt.
7. Different users (and different attempts by the same user) get different orders.
8. **Result mapping:** responses are always stored using **original option keys** (the canonical keys of the question version), never display positions. The UI maps display position → original key using `option_order`. Display labels (A, B, C… in display order) are presentation only. Results show options in the same order the user saw, with correct answers mapped by original key.

---

## 21. Attempt Management

### 21.1 Attempt Status Model [RECOMMENDATION]

| Status | Meaning |
|---|---|
| `IN_PROGRESS` | Created and running; deadline in the future or within grace |
| `SUBMITTED` | Manually submitted by user |
| `AUTO_SUBMITTED` | Submitted by system (timeout, exam force-close, admin force-submit, tab-switch policy P2); `submit_type` records which |
| `INVALIDATED` | Voided by admin with reason (malpractice/technical); excluded from attempt count (configurable OD-08) and reports |

Evaluation status is tracked separately in `results.status` (`PENDING`, `EVALUATED`, `FAILED`).

### 21.2 Lifecycle
| Event | Behaviour |
|---|---|
| Attempt creation / start | `POST /exams/:id/attempts`. Checks in one transaction (with row lock on user+exam): exam ACTIVE and within window; category active; user ACTIVE; entitlement (paid, P3); no other IN_PROGRESS attempt for this exam (if exists → return it, `resumed=true`); attempts used < max attempts. Creates attempt (`attempt_number = previous max + 1`), `attempt_questions` with order, effective marks and question version ids from the exam version snapshot. |
| In progress | Saves, marks, navigation allowed until deadline + grace. `last_activity_at` updated. |
| Resume | `GET /attempts/:id` returns full state (questions sans answer key, responses, states, timer). Allowed from any device (takes over active client, §21.6). |
| Completion | Manual submit or auto submit → locked → evaluated. |
| Expiration | Deadline passed without submission → auto-submitted by job / on access. There is no "expired without result" state: saved answers are always evaluated. |
| Abandonment | User leaves and never returns → identical to expiration (auto-submitted at deadline). Attempt counts toward the limit. |
| Retake | Allowed when attempts used (excluding INVALIDATED) < max attempts and the exam is ACTIVE. Each retake gets a fresh randomization seed and uses the **current** exam version. |
| Numbering | Per user per exam starting at 1, unique `(user_id, exam_id, attempt_number)`. |
| History | All attempts listed with number, version, start, submit time, submit type, status, score (if visible). |

### 21.3 Max Attempts [CONFIRMED]
1, 2, 3 … or Unlimited (null). Changing max attempts later applies to future attempt creation only.

### 21.4 Result Selection Rule [CONFIRMED: configurable]
`LATEST`, `BEST`, `FIRST`, `ALL` (default `BEST`, OD-07). Determines the "considered result" shown on My Exams and used for exam-level reports of "per-user score". `ALL` shows every attempt with no single considered score (reports use all attempts). Certificates are issued per qualifying attempt (§28) independent of this rule.

### 21.5 One Active Attempt
At most one IN_PROGRESS attempt per user per exam, enforced by a partial unique index `UNIQUE(user_id, exam_id) WHERE status='IN_PROGRESS'`.

### 21.6 Multiple Tabs / Devices [RECOMMENDATION]
- Each engine load calls `POST /attempts/:id/claim` and receives a random `clientToken`; the server stores it as `active_client_token`. All save/submit calls must send header `X-Attempt-Client`.
- If another tab/device claims the attempt, the old client's next request receives `409 ATTEMPT_CLIENT_REPLACED`; it shows "This exam is open in another window/device. [Continue here]" (Continue here re-claims). Unsynced local answers of the old client are offered for sync on re-claim only if their sequence is newer.
- Same-browser tabs are additionally detected instantly via `BroadcastChannel`.
- Each takeover is logged in `attempt_events` (`CLIENT_CLAIMED`, with IP/UA) for review.

---

## 22. Auto-Save

### 22.1 Requirements [CONFIRMED]
Save on answer selection, on navigation, periodic background save, server persistence, refresh/close/network recovery, API retry, conflict handling. Users must not lose already-saved answers due to temporary network/browser issues.

### 22.2 Architecture [RECOMMENDATION]
| Layer | Behaviour |
|---|---|
| Local journal | Every change (response, mark, visit, time-spent) is written synchronously to a per-attempt journal in `localStorage` with a per-question monotonic **sequence number** (`seq`). This survives refresh, crash and browser close on the same device. |
| Immediate save | Choice changes are sent immediately; text/numeric inputs debounced 600 ms; navigation forces a flush of the current question. |
| Periodic save | Every `autosave_interval_seconds` (default 30) the client flushes all dirty items via the batch endpoint and sends accumulated time-spent. |
| Server persistence | `PUT /attempts/:id/answers` (batch) upserts into `attempt_questions` within a transaction, only when `incoming.seq > stored.seq` (**last-writer-wins by sequence**). Stale writes are acknowledged as `ignored: stale`. |
| Acknowledgement | Response lists saved items with server `seq`; client removes acknowledged items from the journal. |
| Retry | Exponential backoff 1 s, 2 s, 4 s … max 30 s, with jitter; retries until acknowledged, deadline + grace passes, or the attempt is locked. Idempotent because of sequence numbers. |
| Status indicator | "All answers saved ✓", "Saving…", "Offline – 3 answers pending", "Save failed – retrying". |
| Refresh / close recovery | On load, server state is fetched; journal items with `seq` > server `seq` are re-applied to the UI and re-sent. `beforeunload` warns if items are pending; `sendBeacon`/`keepalive` fetch attempts a final flush on close. |
| Conflict handling | Two devices: the server's sequence comparison plus the active-client token (§21.6) resolve conflicts; the replaced client cannot overwrite. Sequence numbers are generated as `max(local, server) + 1` to remain monotonic across devices. |
| Validation | Server validates the response format per question type; invalid payload → 422 for that item (others still saved). |

---

## 23. Network Failure Handling

### 23.1 Required Behaviour [CONFIRMED]
Preserve saved answers; inform user of connection loss; attempt reconnection; resume synchronization; preserve server-calculated end time.

### 23.2 Scenarios [RECOMMENDATION]

| Scenario | Detection | Behaviour |
|---|---|---|
| Internet disconnect | `navigator.onLine=false`, `offline` event, failed fetch | Red banner "You are offline. Keep answering – your answers are stored on this device and will sync when you reconnect." Answers continue to be journaled locally. Timer continues. |
| API timeout (10 s) | Fetch abort | Item stays dirty, retry with backoff; indicator "Retrying…" |
| Server error (5xx) | HTTP status | Same as timeout; after 3 consecutive failures show "Server is having trouble. Your answers are safe on this device." |
| Browser refresh | Page load | Reload state from server + journal (§22.2) |
| Browser close / crash | — | Journal persists; on return (same device) pending items are synced if before deadline + grace. On a different device only server-saved answers exist. |
| Session interruption (401) | HTTP 401 | Modal "Your session expired – log in again to continue." Login in modal (no navigation), journal retained, sync resumes. |
| Temporary failure | — | Auto-resume when `online` event fires; immediate flush + time re-sync. |
| **Prolonged disconnection** | Offline at or past deadline | At 0 the client shows "Time is up. We'll submit your saved answers." The server auto-submits at deadline + grace using **only server-saved answers**. Locally journaled answers that never reached the server before deadline + grace are **not** accepted (fairness: server time is authoritative). When the device reconnects after submission, the client shows "Your exam was submitted automatically at 11:00. N answers made while offline could not be saved." and clears the journal. This rule is displayed in exam instructions. |

---

## 24. Exam Submission

### 24.1 Manual Submission [CONFIRMED]
"Submit Exam" → confirmation modal summarising: answered, not answered, marked for review (answered and not answered), not visited — e.g. "You have attempted 85 of 100 questions. 5 questions are marked for review. Are you sure you want to submit?" Buttons: "Return to Exam", "Submit". Warnings highlighted if unanswered > 0 or marked > 0. If unsynced answers exist, the client flushes them first; if flush fails it warns "N answers are not yet saved. Retry / Submit anyway".

### 24.2 Automatic Submission [CONFIRMED]
At timer zero: auto-submit, saved answers evaluated, attempt locked, result generated (client + server job, §17.3).

### 24.3 Submission API & Idempotency [RECOMMENDATION]
- `POST /attempts/:id/submit` with optional final batch of answers and header `Idempotency-Key`.
- Server transaction: `SELECT … FOR UPDATE` the attempt; if already SUBMITTED/AUTO_SUBMITTED → return 200 with the existing submission (no duplicate result); else apply final batch (if within deadline + grace), set status, `submitted_at = now`, `locked_at = now`, `submit_type`; commit; then evaluate (same transaction in MVP – evaluation is fast and deterministic; if evaluation fails the attempt stays locked with `results.status = FAILED` and a retry job re-evaluates).
- Duplicate submission prevention: row lock + status check + idempotency key; UI disables the button after click.
- Submission failure (network): client retries with the same idempotency key; UI shows "Submitting… do not close this window" and, after 3 failures, "We couldn't confirm submission. Your answers are saved; the exam will be auto-submitted at time end. Retry".
- Final locking: §19.

---

## 25. Result Engine

### 25.1 Module Card
- **Purpose:** Deterministic, auditable scoring. **Phase:** MVP / Must. AC §46.13–46.14; EC-34.

### 25.2 Metrics [CONFIRMED]
Total questions, attempted, unattempted, correct, incorrect, (partial), total (maximum) marks, obtained marks, percentage, time taken, section-wise score, subject-wise score, question-wise result (correct answer, user answer, positive marks, negative marks), final score, pass/fail.

### 25.3 Formulas [RECOMMENDATION – default scoring model `STANDARD`]
Let Q be the attempt questions; for each q: `m_q` effective marks, `n_q` effective negative magnitude, `u` unattempted marks, `f_q ∈ [0,1]` partial fraction.

| Metric | Formula |
|---|---|
| Outcome(q) | UNATTEMPTED if response empty; else CORRECT / PARTIAL / INCORRECT per type handler (§14) |
| Awarded(q) | CORRECT → `m_q`; PARTIAL → `round(m_q × f_q)`; INCORRECT → `−n_q`; UNATTEMPTED → `u`; questions dropped by correction → 0 and excluded from max |
| Positive marks | Σ awarded(q) for awarded > 0 |
| Negative marks | Σ \|awarded(q)\| for awarded < 0 |
| Obtained (final) score | `round(Positive − Negative)`; if `min_score = FLOOR_AT_ZERO` → `max(0, …)` |
| Maximum marks | Σ m_q (excluding dropped) |
| Attempted | count(outcome ≠ UNATTEMPTED) |
| Correct / Incorrect / Partial / Unattempted | counts by outcome |
| Accuracy % | correct ÷ attempted × 100 (0 if attempted = 0) |
| Percentage | obtained ÷ maximum × 100, rounded 2 decimals; 0 if maximum = 0; can be negative when negatives allowed |
| Pass/Fail | `MARKS`: obtained ≥ passing marks; `PERCENTAGE`: percentage ≥ passing %; `NONE`: null |
| Time taken | `min(submitted_at, deadline_at) − started_at` (seconds) |
| Section score | same formulas restricted to the section's questions |
| Subject score | same formulas grouped by question subject (falls back to section subject) |
| Time per question | Σ client-reported focused time per question (approximate; analytics only) |

Example: Q1 (+2/−0.5) correct, Q2 (+1/−0.25) wrong, Q3 (+1/−0.25) unattempted → Positive 2, Negative 0.25, Final 1.75, Max 4, Percentage 43.75 %.

**Configurable scoring models** [RECOMMENDATION]: `STANDARD` (above, MVP). The engine selects the model by `exam.scoring_model`, allowing future models (e.g. `NO_NEGATIVE_BELOW_ZERO_PER_SECTION`, `NORMALIZED`) without changing callers (FUT / OD-15).

### 25.4 Storage
Results stored in `results` (aggregates, section/subject breakdown JSON) and per-question evaluation in `attempt_questions` (`outcome`, `awarded_marks`, `evaluated_at`). Re-evaluation increments `results.revision` and stores the previous snapshot in `result_revisions`.

---

## 26. Result Visibility [CONFIRMED modes]

| Mode | Result visible to candidate when | States shown before visible |
|---|---|---|
| `IMMEDIATE` | Right after evaluation | "Evaluating…" (seconds) |
| `AFTER_EXAM_CLOSE` | Exam reaches CLOSED (or end time passes) | "Submitted. Result will be available after the exam closes on {end}." |
| `SCHEDULED` | At `result_publish_at` | "Result will be published on {date}." |
| `MANUAL` | Admin clicks "Publish Results" (`result.publish`) for the exam | "Result will be published by the exam administrator." |

Result-visibility state per attempt: `PENDING_EVALUATION` → `EVALUATED_HIDDEN` → `PUBLISHED`. Staff with `result.read` see results regardless. Certificates are downloadable only when the result is visible. The mode is part of the exam version snapshot; the manual publication flag (`exams.results_published_at`) and schedule date are live fields (§13.3). Unpublishing results after publication is allowed (audited) for corrections.

---

## 27. Question Explanations [CONFIRMED]
Question model supports explanation, solution, reference/source, video explanation URL – all optional. Explanation visibility (exam-level): `WITH_RESULT` ("Immediately" – shown together with the result, never during the attempt), `AFTER_EXAM_CLOSE`, `AFTER_RESULT_PUBLISH`, `NEVER`. Explanations are never sent to the client during an active attempt. Correct answers in result review follow `show_answers` (default on).

---

## 28. Certificates

### 28.1 Module Card
- **Purpose:** Issue verifiable certificates. **Phase:** MVP basic / P2 enhanced. AC §46.15; EC-33.

### 28.2 Rules [RECOMMENDATION unless noted]
| Topic | Rule |
|---|---|
| Eligibility | Exam has certificates enabled and the attempt meets criteria: `PASS`, `MIN_PERCENTAGE ≥ x`, or `COMPLETION` (any submitted attempt). INVALIDATED attempts never qualify. |
| Issuance | Automatically after evaluation, one certificate per qualifying attempt; visible/downloadable only when the result is visible. Re-evaluation that makes an attempt non-qualifying sets the certificate to REVOKED (reason "Re-evaluation"); newly qualifying attempts get a certificate. |
| Content [CONFIRMED fields] | User full name (as on profile at issue time, frozen), exam name, score (obtained/max), percentage, date of issue, Certificate ID (`CERT-YYYY-XXXXXXXX`), verification code (10-char unambiguous alphanumerics) and verification URL + QR code |
| Template | `certificate_templates`: title, body text with placeholders `{{name}} {{exam}} {{score}} {{maxScore}} {{percentage}} {{date}} {{certificateNo}}`, signatory name/title, accent colour, layout (landscape A4). Default template seeded. Visual designer P2. |
| Download / Print | PDF rendered server-side on demand from frozen certificate data (deterministic, no stored file needed); print via PDF. |
| Verification | Public page `/verify/:code` shows Valid/Revoked, name, exam, date, (score if `show_score` in template). Rate-limited. |
| Admin | List/search certificates, view, revoke (reason required) / restore, regenerate (re-render), manage templates, preview. All audited. |
| Name change | Certificates keep the issue-time name; admin "reissue" creates a new number with the current name and revokes the old (P2). |


## 29. Admin Portal

### 29.1 General [RECOMMENDATION]
Separate route space `/admin/*` in the same web application (one deployable, shared design system) accessible only to users with `admin.access`. Left navigation shows only modules the user has permission for. Every list: server-side pagination (default 20), search, filters, sort, CSV export where permitted. Every destructive action: confirmation dialog; reason field where audited. Every form: client + server validation with field-level errors.

### 29.2 Modules

| # | Module | Key functions | Permissions | Phase |
|---|---|---|---|---|
| 1 | **Dashboard** | KPIs: total users, new users (7 d), active users (30 d, ≥1 login or attempt), exams by status, attempts today, in-progress now, submissions (7 d), average score (30 d), pending imports, revenue (P3); charts: registrations and attempts per day (30 d); recent attempts; recent audit events | `admin.access` (widgets filtered by permission) | MVP |
| 2 | **User Management** | List (search name/email/mobile; filter status, role, registered date); view (profile, roles, attempts, sessions, orders); create user (staff or candidate) → setup email; edit name/mobile/email; activate/deactivate (reason); unlock; resend setup link; revoke all sessions; assign roles; export | `user.*` | MVP |
| 3 | **Role Management** | List roles with user counts; create/edit custom role (name, description, permissions); delete unassigned custom roles; system role protections | `role.read`, `role.manage` | MVP |
| 4 | **Permission Management** | Permission matrix (roles × permissions grouped by module) with checkboxes; read-only catalogue of permissions | `role.manage` | MVP |
| 5 | **Category Management** | Tree view; create/edit category & subcategory (name, slug, description, icon, order, active); deactivate; delete if empty | `category.manage` | MVP |
| 6 | **Subject Management** | CRUD subjects (name, code, description, active); usage counts; delete if unused | `subject.manage` | MVP |
| 7 | **Section Management** | Within exam editor: add/edit/reorder/delete sections; section defaults (marks, negative, randomization, instructions, subject) | `exam.update` | MVP |
| 8 | **Exam Management** | List (status, category, free/paid, search); create/edit (tabs §12.2); duplicate exam; preview as candidate; versions list; lifecycle actions; unpublished-changes indicator | `exam.*` | MVP |
| 9 | **Question Bank** | Search/filter (type, subject, category, difficulty, status, tag, text, created by, import id); view with version history; usage (exams/versions); bulk actions (activate, retire, tag, add to exam section) | `question.read` | MVP |
| 10 | **Question Management** | Create/edit per type with live preview; save creates new version when the current version is used by any published exam version, otherwise updates the draft version in place; retire; delete (only if never used); duplicate | `question.create/update/delete` | MVP |
| 11 | **CSV Import** | Download template; upload; options (target exam+section optional, default status, mode) | `question.import` | MVP |
| 12 | **CSV Validation** | Validation report, preview table, row-level errors, error report download, commit | `question.import` | MVP |
| 13 | **Exam Publishing** | Validation checklist; submit for review; approve/reject with comment; publish; re-publish; unpublish; close (with optional force-submit); reopen; archive | `exam.submit_review`, `exam.publish`, `exam.close`, `exam.archive` | MVP |
| 14 | **Attempt Management** | List attempts (exam, user, status, date); detail: timeline (started, claims, saves count, tab switches, submit), responses, IP/device; actions: force-submit, extend time (P2), invalidate (reason) | `attempt.read`, `attempt.manage` | MVP (extend P2) |
| 15 | **Result Management** | Per-exam results table; publish/unpublish results (manual mode); answer-key correction (correct key / bonus marks to all / drop question) and re-evaluation with revision history (P2); export | `result.read/publish/modify` | MVP / P2 |
| 16 | **Certificate Management** | List/search; view; revoke/restore; templates CRUD and preview | `certificate.*` | MVP |
| 17 | **Reports** | §36 report catalogue with filters and CSV export | `report.read/export` | MVP |
| 18 | **Analytics** | Charts: trends, per-exam performance, question difficulty & discrimination, section/subject performance | `report.read` | MVP basic / P2 advanced |
| 19 | **Payment Management** | Payments list (status, provider, date); detail with webhook events; refund | `payment.*` | P3 |
| 20 | **Order Management** | Orders list/detail; invoices; manual entitlement grant/revoke; coupons | `order.read`, `coupon.manage`, `entitlement.manage` | P3 |
| 21 | **Notification Management** | Email templates (subject/body with variables, preview, test send, enable/disable); outbox log with retry; exam announcements to candidates of an exam | `notification.manage` | MVP |
| 22 | **Audit Logs** | Search by actor, action, entity, date; diff view (before/after); export | `audit.read` | MVP |
| 23 | **System Configuration** | Site name, support email, banner, legal pages, auth & session settings, token TTLs, registration open, review requirement, question option limits, media limits, commerce toggle, currency, invoice details | `settings.manage` | MVP |
| + | **Contact Messages** | Inbox of contact form submissions; mark resolved | `contact.read` | MVP |
| + | **Media Library** | Upload/list/search media, usage, delete unused | `media.upload` | MVP |

---

## 30. CSV Question Import

### 30.1 Module Card
- **Purpose:** Bulk question creation. **Actors:** Content Manager, Admin. **Phase:** MVP / Must. AC §46.18; EC-24…EC-27.

### 30.2 Template [RECOMMENDATION]
UTF-8 (BOM tolerated), comma separated, RFC 4180 quoting, header row required (case/space-insensitive header matching), max 5,000 rows and 5 MB per file. Columns:

| # | Column | Requirement | Type | Allowed values / rules |
|---|---|---|---|---|
| 1 | Question ID | Optional | string ≤ 40 | External/reference code. If it matches an existing question code → a **new version** of that question is created (update). Unique within file. |
| 2 | Question Type | Required | enum | `SINGLE_CHOICE`, `MULTIPLE_CHOICE`, `TRUE_FALSE`, `NUMERICAL`, `FILL_BLANK`, `MATCH_FOLLOWING`, `ASSERTION_REASON`, `COMPREHENSION`, `IMAGE_BASED`, `AUDIO_VIDEO` (aliases: `MCQ`→SINGLE_CHOICE, `MSQ`→MULTIPLE_CHOICE, `TF`→TRUE_FALSE, `NUMERIC`→NUMERICAL, `FIB`→FILL_BLANK, `MATCH`→MATCH_FOLLOWING, `AR`→ASSERTION_REASON, `PASSAGE`→COMPREHENSION, `IMAGE`→IMAGE_BASED, `AUDIO`/`VIDEO`→AUDIO_VIDEO) |
| 3 | Question Text | Required | text ≤ 10,000 | Markdown; for ASSERTION_REASON this is the Assertion |
| 4 | Category | Optional | string | Existing category name or slug |
| 5 | Subject | Conditional | string | Existing subject name or code. Required if the import targets an exam section that has no subject (recommended always) |
| 6 | Section | Conditional | string | Existing section name in the **target exam**; required when a target exam is chosen and no default section is selected; ignored otherwise |
| 7 | Difficulty | Optional | enum | `EASY`, `MEDIUM` (default), `HARD` |
| 8–13 | Option A … Option F | Conditional | text ≤ 1,000 | Choice types: ≥ min options, contiguous from A. MATCH_FOLLOWING: `Left::Right`. TRUE_FALSE/NUMERICAL/FILL_BLANK: must be empty (ignored with warning). ASSERTION_REASON: optional (defaults) |
| 14 | Correct Answer | Conditional | string | SINGLE/TF/AR/single-select types: one letter (TF also TRUE/FALSE); MULTIPLE: letters separated by `,` or `|`; NUMERICAL: `12.5`, `12.4..12.6`, `12.5~0.1`; FILL_BLANK: `alt1|alt2;blank2`; MATCH: blank or `AUTO`. Not required only for MATCH_FOLLOWING |
| 15 | Marks | Optional | decimal | 0–100, ≤ 4 decimals; default exam/section default or 1 |
| 16 | Negative Marks | Optional | decimal | 0–100 magnitude (a leading `-` is accepted and stripped) ; default 0 |
| 17 | Explanation | Optional | text ≤ 10,000 | |
| 18 | Media Reference | Conditional | string | Media asset ids or file names in the Media Library separated by `|`; required for IMAGE_BASED (image) and AUDIO_VIDEO (audio/video) |
| 19 | Tags | Optional | string | `|`-separated, each ≤ 30 chars |
| 20 | Status | Optional | enum | `ACTIVE` (default), `DRAFT` |
| 21 | Reason Text | Conditional | text | Required for ASSERTION_REASON |
| 22 | Passage Code | Conditional | string ≤ 40 | Required for COMPREHENSION |
| 23 | Passage Text | Conditional | text ≤ 20,000 | Required for COMPREHENSION when the passage code is new (first row of that code in file suffices) |
| 24 | Partial Marking | Optional | `Y`/`N` | default `N` |
| 25 | Solution | Optional | text | |
| 26 | Selection Mode | Optional | `SINGLE`/`MULTIPLE` | For COMPREHENSION/IMAGE/AUDIO_VIDEO; inferred from number of correct answers if blank |

### 30.3 Validation Checks [CONFIRMED list + RECOMMENDATION detail]
| Check | Example error |
|---|---|
| Malformed CSV (unclosed quotes, wrong delimiter, binary file, empty file, no header, > 5 MB, > 5,000 rows) | "File error: Unclosed quote at line 18." (file-level, nothing previewed) |
| Unknown/missing header columns | "Missing required column: Question Type." |
| Missing required fields | "Row 18: Correct Answer is missing." |
| Invalid question type | "Row 12: Invalid Question Type 'MCQS'." |
| Invalid correct answer | "Row 20: Correct Answer 'E' does not match a provided option." |
| Invalid marks | "Row 22: Marks must be a number between 0 and 100." |
| Invalid negative marks | "Row 25: Invalid Negative Marks." |
| Duplicate questions | Within file: same type + normalized text + options → "Row 31: Duplicate of row 7." Against bank: same content hash → warning "Row 32: Possible duplicate of Q-000123" (not blocking; configurable to blocking) |
| Invalid section | "Row 40: Section 'Maths' not found in exam SSC-CGL-01." |
| Invalid subject | "Row 41: Subject 'Physic' not found." |
| Invalid media | "Row 43: Media 'map.png' not found in Media Library." / wrong media kind |
| Invalid option count | "Row 44: SINGLE_CHOICE requires 2–6 options; found 1." / non-contiguous |
| Type-specific | numeric range invalid, blank count mismatch, duplicate match right items, passage text missing |

Row numbers refer to the **CSV line number including header** (row 2 = first data row) so they match spreadsheet row numbers.

### 30.4 Process
1. Upload → server parses and validates without writing questions; stores a validation snapshot (`question_imports`, status `VALIDATED`, parsed rows, errors, warnings).
2. Preview: summary (total, valid, invalid, warnings, new vs updates), table of first 100 rows with parsed values, list of all row errors; downloadable error report CSV (original columns + `Row`, `Errors`).
3. Commit with mode:
   - **All-or-nothing (default, RECOMMENDED – safer):** allowed only when 0 invalid rows; all rows inserted in one DB transaction; any failure rolls everything back.
   - **Import valid rows only (partial):** explicit opt-in checkbox "Skip N invalid rows"; valid rows committed in one transaction; invalid rows listed in the error report.
4. Optional target exam + section: imported questions are appended to the section(s) (exam must not be ARCHIVED; mapping changes go to the working copy).
5. Imports expire after 24 h if not committed (status `EXPIRED`). Re-validation required if the target exam changed.

### 30.5 Import History
Import ID (`IMP-YYYYMMDD-####`), file name, uploaded by, uploaded at, committed at, mode, target exam/section, total rows, successful rows, failed rows, status (`VALIDATED`, `COMPLETED`, `PARTIAL`, `FAILED`, `EXPIRED`), download error report, link to imported questions (filter by import id).

---

## 31. Question Bank

### 31.1 Model [RECOMMENDATION]
| Concept | Definition |
|---|---|
| Question ID | Internal UUID + human code `Q-000001` (or CSV-provided code) unique |
| Question version | `question_versions` row; immutable once **used** (referenced by any exam version); `version_number` increments |
| Question status | `DRAFT` (not selectable for publishing), `ACTIVE`, `RETIRED` (hidden from pickers; existing exam versions unaffected) |
| Ownership | `created_by` (owner) and `updated_by`; content managers can edit any question (ownership-based restriction is OD-16) |
| Exam-question mapping | `exam_questions` (working copy): exam, section, question, order, overrides |
| Section-question mapping | via `exam_questions.section_id` |
| Reuse | A question can be mapped to many exams (once per exam) |
| Editing | Editing a question whose current version is unused updates that version in place; if used by any published exam version, a **new version** is created and becomes current. Working copies of exams referencing the question automatically use the new current version at their next publish (admin sees "N questions have newer versions" on the exam). |
| Versioning | Version history page shows each version with diff of text/options/answer/marks, author and time |

### 31.2 Critical Rule [CONFIRMED]
If a question is modified after users attempted an exam, historical attempts continue to show the **original** question and answer state – guaranteed because attempts reference immutable question versions and store their own option order, effective marks and responses.

### 31.3 Deletion Rule [RECOMMENDATION]
A question can be hard-deleted only if no version is referenced by an exam version or attempt; otherwise it can only be RETIRED. Deleting a question removes it from DRAFT exam working copies (with confirmation listing affected exams).

---

## 32. Media Questions

| Topic | Rule [RECOMMENDATION] |
|---|---|
| File types | Images: JPEG, PNG, WEBP, GIF, SVG (sanitized; P2 – disabled in MVP); Audio: MP3, M4A/AAC, OGG, WAV; Video: MP4 (H.264), WEBM |
| Size limits | Image ≤ 2 MB, Audio ≤ 10 MB, Video ≤ 50 MB (configurable `media.*MaxMb`) |
| Upload validation | Extension allow-list **and** magic-byte sniffing must agree; filename sanitized; stored under random UUID key; image dimensions recorded; reject executables/HTML |
| Storage | Abstraction `StorageDriver` with `local` (MVP/dev: `uploads/` volume) and `s3`-compatible (prod) drivers |
| Access control | Media served through `/api/media/:id` with `Cache-Control: private` for question media; requires authentication; URLs are unguessable UUIDs. P2: short-lived signed URLs via CDN. |
| Security | `Content-Type` from sniffed type, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, no SVG script execution, anti-virus scan hook (P2) |
| Broken media | Engine shows placeholder + "Retry" + "Report problem" (creates attempt event `MEDIA_ERROR`); question remains answerable |
| CDN | Prod: object storage behind CDN with signed URLs (P2); long cache TTL since media are immutable by id |
| Mathematical expressions | LaTeX inline `$…$` and block `$$…$$` rendered with KaTeX in question text, options and explanations (MVP renderer, authoring help P2) |
| Diagrams | As images (SVG sanitized P2) |
| Deletion | Media referenced by any question version cannot be deleted |

---

## 33. Security

### 33.1 Technically Enforceable Controls (server-side, cannot be bypassed by the client)

| Control | Implementation | Phase |
|---|---|---|
| Authentication & sessions | Opaque session tokens, hashed at rest, HttpOnly/Secure/SameSite cookies, idle + absolute expiry, server-side revocation | MVP |
| Authorization | Permission middleware on every admin route; ownership checks on candidate resources | MVP |
| Password hashing | Argon2id / bcrypt(12) | MVP |
| Account lockout & rate limiting | Per-account lockout; per-IP/per-route rate limits (login, register, forgot, contact, verify, saves) | MVP |
| Timer & deadline | Server-side deadline, save rejection after grace, auto-submit job | MVP |
| Answer immutability after submit | Status check under row lock | MVP |
| Single active exam client | Client token per attempt (§21.6) | MVP |
| Answer key confidentiality | Correct answers/explanations never sent during attempt | MVP |
| Input validation | Schema validation (zod) on every request; type-specific response validation | MVP |
| SQL injection prevention | ORM / parameterized queries only; no string-built SQL | MVP |
| XSS protection | No raw HTML rendering; Markdown rendered without HTML; CSP; output encoding | MVP |
| CSRF | SameSite=Lax cookies + double-submit CSRF token header on all state-changing requests | MVP |
| File upload security | Allow-list + magic bytes + size limits + random names + nosniff | MVP |
| Security headers | HSTS, CSP, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy | MVP |
| Token expiration | Setup/reset token TTL, single-use | MVP |
| Audit & logging | IP + user-agent logging for auth, attempts, admin actions | MVP |
| Webhook verification | HMAC signature + idempotent event store | P3 |
| Concurrent login limit | Max sessions per user (configurable) | MVP |

### 33.2 Deterrent-Only Controls (client-side; detectable/loggable but bypassable)

| Control | Behaviour | Phase |
|---|---|---|
| Full-screen mode | Request full-screen on start; on exit show blocking overlay "Return to full screen to continue" and log `FULLSCREEN_EXIT` | MVP (prompt+log) / P2 (policy) |
| Tab-switch detection | `visibilitychange`/`blur` → warning toast + `TAB_SWITCH` event with count; P2 policy: auto-submit after N switches | MVP log / P2 policy |
| Multiple-tab detection | BroadcastChannel (deterrent) — the enforced part is §21.6 | MVP |
| Copy / paste / right-click restriction | Block `copy`, `cut`, `paste`, `contextmenu`, text selection on question area; log attempts | MVP (configurable) |
| Browser refresh handling | `beforeunload` prompt; state fully recoverable anyway | MVP |
| Developer tools / screenshots | Cannot be prevented in browsers; not attempted | — |

Suspicious activity log: `attempt_events` (tab switch, full-screen exit, copy attempt, client takeover, IP change during attempt, media error) visible in Attempt detail; Phase 2 adds a suspicion score and filters.

---

## 34. Free and Paid Exams

| Topic | Rule |
|---|---|
| Free exam [CONFIRMED] | Any logged-in ACTIVE user can attempt without payment (subject to schedule and max attempts). |
| Paid exam [CONFIRMED] | Requires an ACTIVE entitlement (purchase or admin grant). |
| MVP | Exams may be flagged paid with price but cannot be published unless `commerce.enabled` (P3). Data model (orders, payments, entitlements) exists from MVP to avoid redesign. |
| Price / currency | `exams.price` DECIMAL(10,2), `currency` ISO 4217 (single currency per installation in P3, OD-17) |
| Order | Created per purchase intent; statuses `PENDING`, `PAID`, `FAILED`, `CANCELLED`, `EXPIRED` (30 min), `REFUNDED`, `PARTIALLY_REFUNDED` |
| Payment | Each provider payment attempt: `CREATED`, `PENDING`, `SUCCEEDED`, `FAILED`; provider payment id, method, raw payload |
| Transaction ID | Provider transaction/payment id stored (`provider_payment_id`) + internal payment id |
| Purchase date | `orders.paid_at` |
| Entitlement | `ACTIVE` / `REVOKED` / `EXPIRED`; `valid_until` optional (access validity days per exam, OD-18); unique active entitlement per user+exam |
| Refund | Admin-initiated via provider adapter; full refund in P3 (partial FUT); revokes entitlement for future attempts; attempts and results retained (OD-19) |
| Failed payment | Order stays PENDING → FAILED on provider failure event; user can retry (new payment on same order) |
| Duplicate payment | One PAID order per user+exam; a second successful payment for an already-paid order triggers automatic refund flag `NEEDS_REVIEW` and admin alert |
| Callback / webhook | `POST /api/payments/webhooks/:provider`; signature verified; event id stored unique (`webhook_events`) → idempotent; processing in a transaction |
| Invoice / receipt | Sequential invoice number `INV-YYYY-000001` generated on PAID; PDF receipt download; seller details from settings; tax handling OD-20 |
| Provider | **Not assumed** [CONFIRMED]. `PaymentProvider` adapter interface: `createCheckout(order)`, `verifyWebhook(headers, rawBody)`, `parseEvent()`, `refund(payment, amount)`, `fetchStatus(payment)`. Reference implementation ships a `mock` provider for development/testing. |
| Reconciliation | Job queries provider status for PENDING payments older than 10 min (`fetchStatus`) to heal missed webhooks (payment success but entitlement missing) |
| Coupons | Code, type (PERCENT/FLAT), value, max discount, min order amount, valid from/to, total usage limit, per-user limit, applicable exams (all or list), active flag; redemption recorded on PAID |

---

## 35. User Reports [CONFIRMED list]
Attempt history; exam results; score; percentage; correct/incorrect/unattempted; section performance; subject performance; question-wise analysis (filter: all/correct/incorrect/partial/unattempted/marked); time analysis (time taken overall, per section, per question – approximate); certificates; purchase history (P3). Downloads [RECOMMENDATION]: scorecard PDF per attempt, attempt history CSV, invoices (P3).

---

## 36. Admin Reports

| Group | Report | Metrics / columns | Filters | Export | Phase |
|---|---|---|---|---|---|
| User | Users summary | Total users, new users (period), active users (period: logged in or attempted), activated vs pending | Date | CSV | MVP |
| User | Registrations by date | Date, registrations, activations | Date range | CSV | MVP |
| Exam | Exam summary | Total, by status (Published, Active, Closed, Archived), attempts per exam, unique candidates | Date, category | CSV | MVP |
| Performance | Exam performance | Attempts, submitted, completion rate (submitted ÷ started), average/highest/lowest score, average %, pass rate (passed ÷ evaluated with criteria), average time | Date, exam, category | CSV | MVP |
| Performance | Question analysis | Per question: times presented, attempted, correct, accuracy % (correct ÷ attempted), skip rate (unattempted ÷ presented), difficulty index (correct ÷ presented), most skipped, most difficult ranking, avg time; discrimination index (upper-27 % vs lower-27 %) P2 | Exam (required), section, subject | CSV | MVP (discrimination P2) |
| Performance | Section / subject performance | Average score and accuracy per section/subject | Exam, date, subject, section | CSV | MVP |
| Performance | Candidate report | Per user attempts, best/latest score | Exam, user | CSV | MVP |
| Commercial | Orders | Orders by status | Date, exam | CSV | P3 |
| Commercial | Payments | Successful, failed, refunded payments | Date, exam, status | CSV | P3 |
| Commercial | Revenue | Gross, discounts, refunds, net; by exam; by date | Date, exam, category | CSV | P3 |

Export format: UTF-8 CSV with BOM (opens correctly in Excel); native XLSX is P2 (OD-21). Large exports (> 50,000 rows) generated asynchronously (P2).

---

## 37. Audit Log

| Topic | Rule [RECOMMENDATION] |
|---|---|
| Events [CONFIRMED examples] | `USER_CREATED`, `USER_UPDATED`, `USER_DEACTIVATED`, `USER_ACTIVATED`, `USER_UNLOCKED`, `USER_ROLES_CHANGED`, `ROLE_CREATED/UPDATED/DELETED`, `EXAM_CREATED`, `EXAM_UPDATED`, `EXAM_STATUS_CHANGED` (published/unpublished/closed/archived), `EXAM_VERSION_PUBLISHED`, `SECTION_*`, `QUESTION_CREATED/UPDATED/VERSIONED/RETIRED/DELETED`, `QUESTIONS_IMPORTED`, `RESULT_PUBLISHED/UNPUBLISHED`, `RESULT_REEVALUATED`, `ANSWER_KEY_CORRECTED`, `ATTEMPT_FORCE_SUBMITTED`, `ATTEMPT_EXTENDED`, `ATTEMPT_INVALIDATED`, `CERTIFICATE_ISSUED/REVOKED/RESTORED`, `ORDER_*`, `PAYMENT_REFUNDED`, `ENTITLEMENT_GRANTED/REVOKED`, `COUPON_*`, `SETTINGS_UPDATED`, `TEMPLATE_UPDATED`, `AUTH_LOGIN_SUCCESS/FAILED`, `AUTH_LOCKED`, `PASSWORD_CHANGED/RESET` |
| Captured fields [CONFIRMED] | actor user id (null for system), actor display, action, entity type, entity id, timestamp (UTC), previous value (JSON), new value (JSON), IP, user-agent/device |
| Integrity | Append-only table; no update/delete API; DB role for the app has no DELETE on `audit_logs` in production (recommended); optional hash chain P2 |
| Secrets | Password hashes, tokens and payment secrets are redacted from before/after JSON |
| Retention | 3 years (OD-09) |


## 38. Database Design

### 38.1 Principles [RECOMMENDATION]
- Relational database (PostgreSQL 15+): strong transactions (attempt locking, payments), partial unique indexes, JSONB for polymorphic question content and immutable snapshots.
- Primary keys: UUID v4 (`id`), non-guessable in URLs. Human-readable codes (exam code, question code, certificate no., invoice no., import id) are separate unique columns.
- Timestamps `created_at`, `updated_at` (UTC, `timestamptz`) on all mutable tables; soft delete (`deleted_at`) on users, exams, questions, categories where history matters.
- Money: `DECIMAL(10,2)`; marks: `DECIMAL(10,4)`.
- Immutable tables: `question_versions` (once used), `exam_versions`, `audit_logs`, `webhook_events`, `result_revisions`.
- Naming: snake_case tables/columns.

### 38.2 Entity Catalogue

> Entities requested by the brief are mapped as follows: **ExamConfiguration** → `exams.settings` JSONB (1:1 value object, schema-validated) + frozen copy in `exam_versions.snapshot`; **QuestionOption** → option objects inside `question_versions.content` (immutable with the version); **QuestionMedia** → `media_assets` referenced by id from content (+ `question_version_media` join for usage queries); **AttemptAnswer** and **ResultDetail** → response and evaluation columns of `attempt_questions` (strict 1:1 with the attempt question; merging avoids a join on the hottest write path). This is a deliberate design decision [RECOMMENDATION].

| Entity (table) | Purpose | PK | Important fields | FKs / relationships | Constraints & indexes | Audit |
|---|---|---|---|---|---|---|
| User (`users`) | Accounts (candidates & staff) | id | first_name, last_name, email, mobile, password_hash, status, failed_login_count, locked_until, last_login_at, terms_accepted_at, deleted_at | 1-n sessions, user_roles, attempts, orders | UNIQUE(email), UNIQUE(mobile); idx(status), idx(created_at) | create/update/deactivate |
| Role (`roles`) | Permission bundles | id | code, name, description, is_system | n-n permissions; n-n users | UNIQUE(code) | yes |
| Permission (`permissions`) | Capabilities (seeded) | id | code, module, description | n-n roles | UNIQUE(code) | — |
| RolePermission (`role_permissions`) | Join | (role_id, permission_id) | | role, permission | PK composite | via role audit |
| UserRole (`user_roles`) | Join | (user_id, role_id) | assigned_by, assigned_at | user, role | PK composite; idx(role_id) | yes |
| Session (`sessions`) | Login sessions | id | token_hash, csrf_secret, ip, user_agent, last_seen_at, expires_at, revoked_at | user | UNIQUE(token_hash); idx(user_id) | login/logout events |
| AuthToken (`auth_tokens`) | Setup/reset tokens | id | type, token_hash, expires_at, used_at | user | UNIQUE(token_hash); idx(user_id,type) | — |
| Category (`categories`) | 2-level taxonomy | id | parent_id, name, slug, description, icon, sort_order, is_active | self-ref parent; 1-n exams | UNIQUE(slug); UNIQUE(parent_id,name) | yes |
| Subject (`subjects`) | Subject master | id | code, name, description, is_active | 1-n questions, sections | UNIQUE(code), UNIQUE(name) | yes |
| Tag (`tags`) + `exam_tags`, `question_tags` | Labels | id | name | n-n exams/questions | UNIQUE(name) | — |
| Exam (`exams`) | Working copy & live fields | id | code, slug, name, description, category_id, exam_type, language, difficulty, is_free, price, currency, duration_minutes, max_attempts, start_at, end_at, status, settings (JSONB: ExamConfiguration), is_featured, is_listed, current_version_id, has_unpublished_changes, results_published_at, review_comment, created_by, deleted_at | category; 1-n sections, exam_questions, versions, attempts | UNIQUE(code), UNIQUE(slug); idx(status), idx(category_id), idx(start_at,end_at) | all changes |
| ExamSection (`exam_sections`) | Sections (working copy) | id | exam_id, name, description, instructions, subject_id, sort_order, default_marks, default_negative_marks, randomize_questions, randomize_options | exam, subject | UNIQUE(exam_id,name); idx(exam_id,sort_order) | yes |
| ExamQuestion (`exam_questions`) | Question mapping (working copy) | id | exam_id, section_id, question_id, sort_order, marks, negative_marks | exam, section, question | UNIQUE(exam_id,question_id); idx(section_id,sort_order) | yes |
| ExamVersion (`exam_versions`) | Immutable published snapshot | id | exam_id, version_number, snapshot JSONB, total_questions, max_marks, published_by, published_at | exam; 1-n attempts | UNIQUE(exam_id,version_number) | EXAM_VERSION_PUBLISHED |
| Passage (`passages`) | Comprehension passages (authoring) | id | code, title, body | 1-n questions | UNIQUE(code) | yes |
| Question (`questions`) | Bank identity | id | code, type, subject_id, category_id, difficulty, status, current_version_id, passage_id, created_by, updated_by, import_id, deleted_at | 1-n versions; n-n tags | UNIQUE(code); idx(type), idx(subject_id), idx(status) | all changes |
| QuestionVersion (`question_versions`) | Immutable content | id | question_id, version_number, content JSONB (text, options, answer key, explanation…), default_marks, default_negative_marks, partial_marking, lock_option_order, content_hash, is_locked (used), created_by | question | UNIQUE(question_id,version_number); idx(content_hash) | QUESTION_VERSIONED |
| MediaAsset (`media_assets`) | Uploaded files | id | kind, mime_type, size_bytes, storage_key, original_name, checksum_sha256, width, height, uploaded_by | n-n question_versions via `question_version_media` | UNIQUE(storage_key); idx(original_name) | upload/delete |
| QuestionImport (`question_imports`) | CSV import jobs | id | import_code, file_name, status, mode, target_exam_id, target_section_id, total_rows, valid_rows, error_rows, imported_rows, errors JSONB, rows JSONB (parsed, purged after commit+7d), uploaded_by, committed_at, expires_at | user, exam | UNIQUE(import_code) | QUESTIONS_IMPORTED |
| Attempt (`attempts`) | One sitting | id | user_id, exam_id, exam_version_id, attempt_number, status, submit_type, seed, started_at, deadline_at, submitted_at, locked_at, last_activity_at, active_client_token, ip, user_agent, tab_switch_count, extended_seconds, invalidated_reason | user, exam, exam_version; 1-n attempt_questions, events; 1-1 result | UNIQUE(user_id,exam_id,attempt_number); **partial UNIQUE(user_id,exam_id) WHERE status='IN_PROGRESS'**; idx(status,deadline_at) | admin actions |
| AttemptQuestion (`attempt_questions`) — includes AttemptAnswer & ResultDetail | Question as delivered + response + evaluation | id | attempt_id, question_version_id, section_key, display_order, option_order JSONB, marks, negative_marks, partial_allowed, visited, marked_for_review, response JSONB, answered_at, client_seq, time_spent_seconds, outcome, awarded_marks, evaluated_at | attempt, question_version | UNIQUE(attempt_id,display_order); UNIQUE(attempt_id,question_version_id); idx(question_version_id) for analytics | — (responses immutable after lock) |
| AttemptEvent (`attempt_events`) | Security/activity log | id | attempt_id, type, meta JSONB, ip, user_agent, created_at | attempt | idx(attempt_id,created_at) | — |
| Result (`results`) | Aggregates | id | attempt_id, user_id, exam_id, exam_version_id, status, total_questions, attempted, correct, incorrect, partial, unattempted, max_marks, positive_marks, negative_marks, obtained_marks, percentage, passed, time_taken_seconds, section_stats JSONB, subject_stats JSONB, revision, evaluated_at | attempt (1-1) | UNIQUE(attempt_id); idx(exam_id,obtained_marks), idx(user_id) | RESULT_* |
| ResultRevision (`result_revisions`) | Prior result snapshots | id | result_id, revision, snapshot JSONB, reason, created_by | result | idx(result_id) | yes |
| AnswerKeyCorrection (`answer_key_corrections`) | P2 corrections per exam version | id | exam_version_id, question_version_id, action (CORRECT_ANSWER/BONUS/DROP), corrected_answer JSONB, reason, created_by | exam_version, question_version | UNIQUE(exam_version_id,question_version_id) | ANSWER_KEY_CORRECTED |
| CertificateTemplate (`certificate_templates`) | Layout | id | name, title, body, signatory_name, signatory_title, accent_color, show_score, is_default | 1-n certificates | — | yes |
| Certificate (`certificates`) | Issued certificate | id | certificate_no, verification_code, attempt_id, user_id, exam_id, template_id, recipient_name, exam_name, obtained_marks, max_marks, percentage, issued_at, status, revoked_reason | attempt (1-1), user, exam | UNIQUE(certificate_no), UNIQUE(verification_code), UNIQUE(attempt_id) | issue/revoke |
| Order (`orders`) P3 | Purchase intent | id | order_no, user_id, exam_id, status, currency, subtotal, discount, total, coupon_id, paid_at, expires_at | user, exam; 1-n payments; 1-1 invoice | UNIQUE(order_no); **partial UNIQUE(user_id,exam_id) WHERE status='PAID'**; idx(status,created_at) | ORDER_* |
| Payment (`payments`) P3 | Provider transaction | id | order_id, provider, provider_order_id, provider_payment_id, amount, currency, status, method, failure_reason, raw JSONB | order | UNIQUE(provider, provider_payment_id) | yes |
| Refund (`refunds`) P3 | Refunds | id | payment_id, amount, status, provider_refund_id, reason, created_by | payment | — | PAYMENT_REFUNDED |
| Entitlement (`entitlements`) P3 | Paid access | id | user_id, exam_id, source (PURCHASE/ADMIN_GRANT), order_id, status, valid_until, granted_by | user, exam, order | **partial UNIQUE(user_id,exam_id) WHERE status='ACTIVE'** | grant/revoke |
| Coupon (`coupons`) + `coupon_redemptions` P3 | Discounts | id | code, type, value, max_discount, min_amount, valid_from, valid_to, usage_limit, per_user_limit, exam_ids, is_active | 1-n redemptions | UNIQUE(code) | yes |
| Invoice (`invoices`) P3 | Receipts | id | invoice_no, order_id, issued_at, seller JSONB, buyer JSONB, lines JSONB, totals | order (1-1) | UNIQUE(invoice_no) | — |
| WebhookEvent (`webhook_events`) P3 | Idempotent webhook log | id | provider, event_id, type, payload, signature_valid, processed_at, error | — | UNIQUE(provider,event_id) | — |
| NotificationTemplate (`notification_templates`) | Email templates | id | code, name, subject, body_text, body_html, variables, is_active | — | UNIQUE(code) | TEMPLATE_UPDATED |
| Notification (`notifications`) | Email outbox | id | user_id, channel, to_address, template_code, subject, body_text, body_html, status, attempts, last_error, scheduled_at, sent_at | user | idx(status,scheduled_at) | — |
| AuditLog (`audit_logs`) | Audit trail | id | actor_id, action, entity_type, entity_id, before JSONB, after JSONB, ip, user_agent, created_at | user (nullable) | idx(entity_type,entity_id), idx(actor_id), idx(action), idx(created_at) | (is the audit) |
| SystemSetting (`system_settings`) | Key/value config | key | value JSONB, updated_by, updated_at | — | PK key | SETTINGS_UPDATED |
| ContactMessage (`contact_messages`) | Support inbox | id | name, email, subject, message, user_id, status, ip | — | idx(status) | — |
| Counter (`counters`) | Gap-free human sequences | name | value | — | PK name; updated with `UPDATE … RETURNING` inside transaction | — |

### 38.3 ER Relationship Explanation
- A **User** has many **Roles** through **UserRole**; a **Role** has many **Permissions** through **RolePermission**.
- **Category** forms a two-level tree (self-reference). An **Exam** belongs to one Category; a Category has many Exams.
- An **Exam** has many **ExamSections**; each section has many **ExamQuestions**; each ExamQuestion references one **Question** (bank). A Question has many **QuestionVersions**; `questions.current_version_id` points to the latest. A Question optionally belongs to a **Passage** and a **Subject**.
- Publishing an Exam creates an **ExamVersion** whose snapshot references **QuestionVersion** ids. `exams.current_version_id` points to the live version.
- A **User** has many **Attempts** per Exam; each Attempt belongs to exactly one **ExamVersion** and has many **AttemptQuestions** (each referencing one QuestionVersion) and many **AttemptEvents**; an Attempt has at most one **Result** and at most one **Certificate**.
- **Result** has many **ResultRevisions**; **AnswerKeyCorrections** belong to an ExamVersion and a QuestionVersion.
- P3: a **User** places **Orders** for an **Exam**; an Order has many **Payments**, each Payment many **Refunds**; a PAID Order yields one **Entitlement** and one **Invoice**; an Order may use one **Coupon** (redemption recorded).
- **Notifications** optionally belong to a User. **AuditLogs** optionally reference an actor User and a polymorphic entity (type + id).

```
users ─< user_roles >─ roles ─< role_permissions >─ permissions
users ─< sessions        users ─< auth_tokens
categories ─< categories (parent)      categories ─< exams ─< exam_sections ─< exam_questions >─ questions ─< question_versions
exams ─< exam_versions ─< attempts ─< attempt_questions >─ question_versions
attempts ─ results ─< result_revisions       attempts ─ certificates >─ certificate_templates
users ─< orders ─< payments ─< refunds       orders ─ invoices      users ─< entitlements >─ exams
```

### 38.4 Data Retention [OPEN DECISION OD-09 – defaults]
Attempts/results/certificates: retained indefinitely while account exists; on account deletion request, personal data is anonymised (name/email/mobile replaced) while aggregate results remain for analytics. Audit logs 3 years. Notifications outbox 180 days. Sessions purged 30 days after expiry. Import parsed rows purged 7 days after commit. Webhook payloads 2 years. Payment/invoice records per tax law (typically 8 years in India) – legal confirmation required.

---

## 39. API Requirements

### 39.0 Conventions [RECOMMENDATION]
- Base path `/api` (versioning via `/api/v1` alias reserved; MVP serves `/api`). JSON UTF-8. Timestamps ISO-8601 UTC.
- Auth: session cookie `sid`; state-changing requests require header `X-CSRF-Token` equal to the `csrf` cookie value.
- Success envelope: `{"data": …, "meta": {page, pageSize, total}}` (meta for lists). Error envelope: `{"error": {"code": "VALIDATION_ERROR", "message": "…", "details": [{"path": "email", "message": "…"}]}}`.
- Status codes: 200 OK, 201 Created, 204 No Content, 400 Bad request/invalid token, 401 Unauthenticated, 403 Forbidden, 404 Not found, 409 Conflict (state/duplicate), 410 Gone (expired/used token), 413 Payload too large, 415 Unsupported media, 422 Validation error, 423 Locked, 429 Rate limited, 500 Internal, 503 Maintenance.
- Pagination: `?page=1&pageSize=20` (max 100). Sorting `?sort=field:asc`.
- Idempotency: `Idempotency-Key` header supported on submit, order creation and refund; webhooks idempotent by event id; answer saves idempotent by sequence.
- Request IDs: every response carries `X-Request-Id` for support/log correlation.

### 39.1 Authentication

| Method & Endpoint | Auth | Request | Response | Errors / notes |
|---|---|---|---|---|
| POST `/api/auth/register` | Public (rate-limited) | `{firstName, lastName?, email, mobile, acceptTerms}` | 201 `{data:{userId, emailMasked}}` | 409 EMAIL_TAKEN / EMAIL_PENDING_ACTIVATION / MOBILE_TAKEN; 422; 403 REGISTRATION_CLOSED; 429 |
| POST `/api/auth/password/setup/validate` | Public | `{token}` | 200 `{data:{valid:true, firstName}}` | 400 TOKEN_INVALID; 410 TOKEN_EXPIRED / TOKEN_USED |
| POST `/api/auth/password/setup` | Public | `{token, password, confirmPassword}` | 200 | 400/410 token errors; 422 password rules |
| POST `/api/auth/password/setup/resend` | Public (rate-limited) | `{email}` | 200 generic | 429 |
| POST `/api/auth/login` | Public (rate-limited) | `{identifier, password}` | 200 `{data:{user, permissions}}` + Set-Cookie sid, csrf | 401 INVALID_CREDENTIALS; 403 ACCOUNT_INACTIVE; 423 ACCOUNT_LOCKED; 429 |
| POST `/api/auth/logout` | Session | — | 204 | — |
| POST `/api/auth/logout-all` | Session | — | 204 | — |
| GET `/api/auth/me` | Session (optional) | — | 200 `{data:{user, permissions, roles}}` or `{data:null}` | — |
| POST `/api/auth/password/forgot` | Public (rate-limited) | `{email}` | 200 generic | 429 |
| POST `/api/auth/password/reset/validate` | Public | `{token}` | 200 | 400/410 |
| POST `/api/auth/password/reset` | Public | `{token, password, confirmPassword}` | 200 | 400/410/422 |
| GET `/api/me/profile` | Session | — | 200 profile | 401 |
| PATCH `/api/me/profile` | Session | `{firstName, lastName, mobile}` | 200 | 409 MOBILE_TAKEN; 422 |
| POST `/api/me/password` | Session | `{currentPassword, newPassword, confirmPassword}` | 200 | 400 INVALID_CURRENT_PASSWORD; 422 |

### 39.2 Catalog / Exam (public)

| Method & Endpoint | Auth | Request | Response | Errors |
|---|---|---|---|---|
| GET `/api/categories` | Public | `?withCounts=true` | tree of active categories with exam counts | — |
| GET `/api/subjects` | Public | — | active subjects | — |
| GET `/api/exams` | Public | `q, category, subject, isFree, difficulty, duration (short/medium/long/xlong), availability (open/upcoming/closed), language, examType, sort, page, pageSize` | paginated exam cards | 422 on invalid params |
| GET `/api/exams/:slug` | Public (+user context if logged in) | — | exam details incl. sections summary, marking summary, availability, `viewer:{attemptsUsed, inProgressAttemptId, canStart, reason, entitled}` | 404 |
| GET `/api/exams/:slug/instructions` | Public | — | instructions, sections, marking | 404 |
| GET `/api/certificates/verify/:code` | Public (rate-limited) | — | certificate public view | 404 |
| GET `/api/public/settings` | Public | — | site name, support email, banner, legal page text, commerce enabled | — |
| POST `/api/contact` | Public (rate-limited) | `{name,email,subject,message}` | 201 | 422, 429 |

### 39.3 Attempt (candidate)

| Method & Endpoint | Auth | Request | Response | Errors / idempotency |
|---|---|---|---|---|
| POST `/api/exams/:examId/attempts` (Create/Start; also returns existing in-progress = Resume) | Session (ACTIVE user) | `{acceptInstructions:true}` | 201 `{data:{attemptId, resumed:false}}` / 200 `{resumed:true}` | 403 NOT_ENTITLED; 409 EXAM_NOT_OPEN / MAX_ATTEMPTS_REACHED; 422. Idempotent by the one-in-progress rule |
| POST `/api/attempts/:id/claim` | Owner | — | `{clientToken}` | 409 ATTEMPT_LOCKED |
| GET `/api/attempts/:id` (Get attempt / Resume) | Owner | — | `{attempt:{status, startedAt, deadlineAt, serverNow, settings}, sections:[…], questions:[{id(attemptQuestionId), sectionKey, displayOrder, type, text, media, options(in display order, no answer), passage, state:{visited, markedForReview, response, seq}}]}` | 404; triggers auto-submit if expired (returns status AUTO_SUBMITTED) |
| GET `/api/attempts/:id/questions/:aqId` (Get question) | Owner | — | single question payload | 404 |
| GET `/api/attempts/:id/time` | Owner | — | `{serverNow, deadlineAt, status}` | — |
| PUT `/api/attempts/:id/answers` (Save answer / Navigate / Mark for review — batch) | Owner + `X-Attempt-Client` | `{items:[{attemptQuestionId, seq, response?, markedForReview?, visited?, timeSpentDelta?}]}` (≤ 200 items) | `{results:[{attemptQuestionId, status:"saved"|"stale"|"invalid", seq, error?}], serverNow, deadlineAt}` | 409 ATTEMPT_LOCKED / ATTEMPT_TIME_OVER / ATTEMPT_CLIENT_REPLACED; 422 per item. Idempotent via seq |
| POST `/api/attempts/:id/events` | Owner | `{type, meta}` (TAB_SWITCH, FULLSCREEN_EXIT, COPY_BLOCKED, MEDIA_ERROR, OFFLINE, ONLINE) | 204 | rate-limited |
| POST `/api/attempts/:id/submit` | Owner + `X-Attempt-Client` | `{items?:[…final batch], reason:"MANUAL"|"AUTO_TIMEOUT"}` + `Idempotency-Key` | 200 `{status, submittedAt, resultVisible}` | Idempotent: repeated calls return the same submission; 409 ATTEMPT_CLIENT_REPLACED |

### 39.4 Results (candidate)

| Method & Endpoint | Auth | Response | Errors |
|---|---|---|---|
| GET `/api/me/attempts` | Session | attempt history (exam, number, status, dates, score if visible) | — |
| GET `/api/me/exams` | Session | exams attempted/entitled with considered result | — |
| GET `/api/me/dashboard` | Session | dashboard aggregates | — |
| GET `/api/attempts/:id/result` | Owner | summary + section/subject stats; `visibility:{visible, reason, availableAt}` | 404; 403 RESULT_NOT_PUBLISHED returns visibility info |
| GET `/api/attempts/:id/result/questions` | Owner | question-wise review (options in user's order, user answer, correct answer if `show_answers`, marks, explanation per visibility) | 403 RESULT_NOT_PUBLISHED |
| GET `/api/attempts/:id/scorecard.pdf` | Owner | PDF | 403 |
| GET `/api/me/certificates` | Session | certificates (visible only) | — |
| GET `/api/certificates/:id/pdf` | Owner or `certificate.read` | PDF | 404/403 |

### 39.5 Admin (all require session + `admin.access` + listed permission)

| Area | Endpoints (method path → permission) |
|---|---|
| Dashboard | GET `/api/admin/dashboard` → admin.access |
| Users | GET `/api/admin/users` (user.read); GET `/api/admin/users/:id` (user.read); POST `/api/admin/users` (user.create) `{firstName,lastName,email,mobile,roleIds}`; PATCH `/api/admin/users/:id` (user.update); POST `/:id/deactivate` `{reason}` / `/:id/activate` (user.deactivate); POST `/:id/unlock` (user.update); POST `/:id/resend-setup` (user.update); POST `/:id/revoke-sessions` (user.update); PUT `/:id/roles` `{roleIds}` (user.assign_roles) |
| Roles & permissions | GET `/api/admin/roles` (role.read); POST/PATCH/DELETE `/api/admin/roles[/:id]` (role.manage) `{name, description, permissionCodes[]}`; GET `/api/admin/permissions` (role.read) |
| Categories | GET/POST `/api/admin/categories`, PATCH/DELETE `/api/admin/categories/:id` (category.manage) |
| Subjects | GET/POST `/api/admin/subjects`, PATCH/DELETE `/:id` (subject.manage) |
| Exams | GET `/api/admin/exams` (exam.read); POST (exam.create); GET/PATCH/DELETE `/api/admin/exams/:id` (exam.read/update/delete); POST `/:id/duplicate` (exam.create); GET `/:id/validate` (exam.read); POST `/:id/submit-review` (exam.submit_review); POST `/:id/publish` (exam.publish); POST `/:id/reject` `{comment}` (exam.publish); POST `/:id/unpublish` (exam.publish); POST `/:id/close` `{forceSubmit}` (exam.close); POST `/:id/reopen` `{endAt}` (exam.publish); POST `/:id/archive` / `/:id/unarchive` (exam.archive); GET `/:id/versions` (exam.read); GET `/:id/preview` (exam.read) |
| Sections | POST `/api/admin/exams/:id/sections`; PATCH/DELETE `/api/admin/sections/:sid`; PUT `/api/admin/exams/:id/sections/order` (exam.update) |
| Exam questions | POST `/api/admin/sections/:sid/questions` `{questionIds[]}`; PATCH `/api/admin/exam-questions/:eqid` `{marks, negativeMarks, sectionId}`; DELETE `/api/admin/exam-questions/:eqid`; PUT `/api/admin/sections/:sid/questions/order` `{ids[]}` (exam.update) |
| Questions | GET `/api/admin/questions` (question.read: filters type, subjectId, categoryId, difficulty, status, tag, q, importId, page); POST (question.create); GET `/:id` (with versions & usage); PATCH `/:id` (question.update → may create version); POST `/:id/retire`, `/:id/activate` (question.update); DELETE `/:id` (question.delete); POST `/:id/duplicate` (question.create); GET `/api/admin/questions/export` (question.export) |
| Passages | GET/POST `/api/admin/passages`, PATCH `/:id` (question.update) |
| Media | POST `/api/admin/media` multipart (media.upload); GET `/api/admin/media`; DELETE `/:id`; GET `/api/media/:id` (authenticated) |
| CSV import / validation | GET `/api/admin/imports/template` ; POST `/api/admin/imports` multipart `{file, targetExamId?, targetSectionId?, defaultStatus}` → validation report (question.import); GET `/api/admin/imports` (history); GET `/:id` (preview); GET `/:id/errors.csv`; POST `/:id/commit` `{mode:"ALL_OR_NOTHING"|"VALID_ONLY"}`; POST `/:id/cancel` |
| Attempts | GET `/api/admin/attempts` (attempt.read); GET `/:id` (detail + events + responses); POST `/:id/force-submit`, `/:id/extend` `{minutes, reason}`, `/:id/invalidate` `{reason}` (attempt.manage) |
| Results | GET `/api/admin/exams/:id/results` (result.read); POST `/api/admin/exams/:id/results/publish` / `unpublish` (result.publish); GET/POST `/api/admin/exam-versions/:vid/corrections` (result.modify); POST `/api/admin/exam-versions/:vid/reevaluate` `{reason}` (result.modify) |
| Certificates | GET `/api/admin/certificates`; POST `/:id/revoke` `{reason}`, `/:id/restore` (certificate.manage); GET/POST/PATCH `/api/admin/certificate-templates` (certificate.manage) |
| Reports & analytics | GET `/api/admin/reports/:report` with filters (`users-summary`, `registrations`, `exams-summary`, `exam-performance`, `question-analysis`, `section-performance`, `subject-performance`, `candidates`, `orders`, `payments`, `revenue`) (report.read); add `?format=csv` (report.export) |
| Notifications | GET/PATCH `/api/admin/notification-templates[/:code]`; POST `/:code/test`; GET `/api/admin/notifications` (outbox); POST `/api/admin/notifications/:id/retry`; POST `/api/admin/exams/:id/announce` `{subject, message}` (notification.manage) |
| Audit | GET `/api/admin/audit-logs` (audit.read) |
| Settings | GET/PUT `/api/admin/settings` (settings.manage) |
| Contact | GET `/api/admin/contact-messages`, PATCH `/:id` (contact.read) |

Validation errors use 422 with field details; state conflicts (e.g. publishing an exam with validation failures) return 409 `EXAM_VALIDATION_FAILED` with `details` listing every failed rule.

### 39.6 Payment – Phase 3

| Method & Endpoint | Auth | Request | Response | Errors / idempotency |
|---|---|---|---|---|
| POST `/api/orders` (Create order) | Session | `{examId, couponCode?}` + `Idempotency-Key` | 201 order (reuses existing PENDING order for same exam) | 409 ALREADY_ENTITLED; 422 COUPON_INVALID; 409 EXAM_NOT_PURCHASABLE |
| POST `/api/orders/:id/coupon` | Owner | `{couponCode}` | updated totals | 422 |
| POST `/api/orders/:id/pay` (Initiate payment) | Owner | — | `{paymentId, checkoutUrl | providerPayload}`; zero-total orders complete immediately | 409 ORDER_NOT_PAYABLE |
| POST `/api/payments/webhooks/:provider` (Callback) | Provider signature | raw body | 200 always after durable storage | 400 invalid signature (logged). Idempotent by event id |
| GET `/api/orders/:id` (Verify payment / status poll) | Owner | — | order + payment status + entitlement | — |
| POST `/api/orders/:id/verify` | Owner | — | forces `fetchStatus` from provider and reconciles | — |
| GET `/api/me/orders`, `/api/me/payments`, `/api/orders/:id/invoice.pdf` | Session | — | history, invoice | — |
| GET `/api/me/entitlements` (Entitlement) | Session | — | entitlements | — |
| POST `/api/admin/payments/:id/refund` (Refund) | `payment.refund` | `{reason}` + `Idempotency-Key` | refund record | 409 ALREADY_REFUNDED |
| POST/DELETE `/api/admin/entitlements` | `entitlement.manage` | `{userId, examId, reason}` | entitlement | 409 |
| CRUD `/api/admin/coupons` | `coupon.manage` | coupon fields | coupon | 409 CODE_TAKEN |

---

## 40. Notifications

| Template code | Trigger | Variables | Phase |
|---|---|---|---|
| `REGISTRATION_WELCOME_SETUP` | Registration (welcome + password setup link combined) | firstName, setupUrl, expiresHours, siteName | MVP |
| `PASSWORD_SETUP` | Resend setup / admin-created user | firstName, setupUrl, expiresHours | MVP |
| `PASSWORD_RESET` | Forgot password | firstName, resetUrl, expiresMinutes | MVP |
| `PASSWORD_CHANGED` | Password set/reset/changed | firstName, time, supportEmail | MVP |
| `RESULT_PUBLISHED` | Result becomes visible (non-immediate modes) | firstName, examName, resultUrl | MVP |
| `CERTIFICATE_AVAILABLE` | Certificate visible | firstName, examName, certificateNo, downloadUrl, verifyUrl | MVP |
| `EXAM_ANNOUNCEMENT` | Admin announcement to an exam's candidates ("Important exam notifications") | firstName, examName, message | MVP |
| `EXAM_PURCHASED` / `PAYMENT_SUCCESS` | Order paid | firstName, examName, orderNo, amount, invoiceUrl | P3 |
| `PAYMENT_FAILED` | Payment failed | firstName, examName, retryUrl | P3 |
| `REFUND_PROCESSED` | Refund succeeded | firstName, amount, orderNo | P3 |

Rules [RECOMMENDATION]: Templates editable (subject, text and HTML body with `{{variable}}` placeholders; unknown variables rejected on save; HTML-escaping of variables); preview and test send; disable per template (security emails – setup/reset – cannot be disabled). Delivery through an **outbox** (`notifications`) written in the same transaction as the triggering change; a worker sends via SMTP/provider adapter with retries (5 attempts, exponential backoff) and records status. SMS/WhatsApp/push are FUT via the same channel abstraction.


## 41. Edge-Case Matrix

| ID | Scenario | Trigger | Expected behaviour | User message | Data behaviour | Logging | Recovery |
|---|---|---|---|---|---|---|---|
| EC-01 | Duplicate registration (same email & mobile) | Re-submit form | Reject | "An account with this email already exists…" | No write | Rate-limit counter | Login / forgot password |
| EC-02 | Duplicate email | Email exists | 409 EMAIL_TAKEN (or EMAIL_PENDING_ACTIVATION) | §5.4 | No write | info | Resend setup link offered for pending |
| EC-03 | Duplicate mobile | Mobile exists | 409 MOBILE_TAKEN | "This mobile number is already registered." | No write | info | Login with mobile / contact support |
| EC-04 | Invalid email | Bad format | 422 | "Enter a valid email address." | — | — | Correct input |
| EC-05 | Invalid mobile | Bad format | 422 | "Enter a valid 10-digit mobile number." | — | — | Correct input |
| EC-06 | Expired password-setup link | Open link after TTL | 410 TOKEN_EXPIRED | "This link has expired." + resend form | Token unchanged | warn | Resend link (new token, old ones invalid) |
| EC-07 | Expired reset link | Open after 30 min | 410 | "This link has expired. Request a new one." | — | warn | Forgot password again |
| EC-08 | User starts exam and closes browser | Close tab/window | Timer continues server-side; saved answers persist | On return: "Welcome back – resume your exam" | Attempt IN_PROGRESS; journal stays in localStorage | `CLIENT_CLAIMED` on return | Resume before deadline; otherwise auto-submitted |
| EC-09 | Browser refresh | F5 | Reload from server + journal | none (brief loader) | Order/answers unchanged | claim event | Automatic |
| EC-10 | Browser crash | Crash | Same as EC-08 | — | Journal survives | — | Resume |
| EC-11 | Internet disconnect | Offline | Offline banner; continue answering locally; timer runs | "You are offline…" | Journal grows | `OFFLINE`/`ONLINE` events after reconnect | Auto sync on reconnect |
| EC-12 | Server failure (5xx / down) | Server error | Retry with backoff; answers journaled | "Server is having trouble. Your answers are safe on this device." | — | error alerts | Auto when server back; deadline unchanged; if server down past deadline the job auto-submits on recovery using saved answers; ops may extend affected attempts (P2) |
| EC-13 | API timeout | > 10 s | Abort + retry | "Retrying…" indicator | Idempotent by seq | warn | Automatic |
| EC-14 | Timer expiry | deadline reached | Client auto-submits; server job ensures submission | "Time's up! Submitting your exam…" | AUTO_SUBMITTED, locked | info | Result per visibility |
| EC-15 | Duplicate submission | Double click / retries / two tabs | First wins under row lock; others get same response | none | One result | info (duplicate count) | — |
| EC-16 | Multiple browser tabs | Second tab opens engine | Second tab claims; first tab shows takeover modal | "This exam is open in another tab. Continue here?" | Only active client can write | `CLIENT_CLAIMED` | User chooses tab |
| EC-17 | Multiple devices | Open on phone while on laptop | Same as EC-16 across devices | as above | as above | IP/UA logged | as above |
| EC-18 | Question edited after attempt begins | Content manager edits question | Running attempt keeps its question version | none | New question version; attempt unaffected | QUESTION_VERSIONED | — |
| EC-19 | Question deleted after attempt begins | Delete/retire | Hard delete blocked if used; retire allowed; attempt unaffected | Admin: "Question is used in published exams – retired instead." | — | audit | — |
| EC-20 | Exam edited after attempt begins | Admin edits/re-publishes | Attempt keeps its exam version | none | New version for new attempts | audit | — |
| EC-21 | Exam closed during active attempt | Manual/automatic close | Attempt continues to its deadline unless admin chose force-submit | Force-submit: "This exam was closed by the administrator. Your answers were submitted." | AUTO_SUBMITTED (`EXAM_CLOSED`) if forced | audit | Result |
| EC-22 | Duration changed during active attempt | Admin edits duration | Not applied to running attempts (deadline frozen) | none | New duration in next version | audit | Admin may extend specific attempts (P2) |
| EC-23 | Marking rules changed during active attempt | Admin edits marks | Not applied (frozen in attempt_questions); to change scores of past attempts use answer-key correction/re-evaluation | none | — | audit | Re-evaluation (P2) |
| EC-24 | CSV duplicate | Duplicate rows/bank duplicates | Row error (in-file) or warning (bank) | "Row 31: Duplicate of row 7." | Not imported in all-or-nothing until fixed | import record | Fix file / partial mode |
| EC-25 | Invalid CSV | Malformed | File-level error, no preview | "File error: …" | Import status FAILED | warn | Fix file |
| EC-26 | Invalid question type | Unknown type | Row error | "Row 12: Invalid Question Type." | — | — | Fix |
| EC-27 | Missing correct answer | Empty | Row error (except MATCH) | "Row 18: Correct Answer is missing." | — | — | Fix |
| EC-28 | Invalid option | Correct key not among options / non-contiguous / too few | Row error | "Row 20: Correct Answer 'E' does not match a provided option." | — | — | Fix |
| EC-29 | Payment successful but entitlement missing | Webhook lost / processing error | Reconciliation job (10 min) and "Verify payment" button fetch provider status and create entitlement idempotently | "We're confirming your payment… This can take a few minutes." | Entitlement created; order PAID | error + alert | Automatic; support can grant manually |
| EC-30 | Payment failed | Provider failure | Order remains payable; payment FAILED | "Payment failed. No money was deducted. [Try again]" | payment FAILED | info | Retry |
| EC-31 | Callback received multiple times | Provider retries | Event id dedupe; second processing no-op | — | One entitlement | info (duplicate) | — |
| EC-32 | Duplicate purchase | User tries to buy owned exam | Blocked at order creation; if two payments succeed, second flagged NEEDS_REVIEW and auto-refund recommended | "You already own this exam." | One PAID order per user+exam | alert | Admin refund |
| EC-33 | Certificate generation failure | PDF render error | Certificate record exists (data frozen); PDF re-rendered on demand; error shown on download with retry | "Certificate is being prepared. Please try again shortly." | Record intact | error | Retry / admin regenerate |
| EC-34 | Result calculation failure | Exception in scoring | Attempt locked; result status FAILED; retry job every 5 min; admin alert | "Your exam is submitted. Your result is being processed." | Responses intact | error + alert | Auto retry / admin re-evaluate |
| EC-35 | Network recovery conflict | Old offline client syncs after another device saved newer | Sequence comparison keeps newer; replaced client rejected | Old client: "This exam continued on another device." | Newer answer kept | info | — |
| EC-36 | Login during lock | Locked account | 423 | "Too many failed attempts. Try again in 15 minutes or reset your password." | — | AUTH_LOCKED | Wait/reset/admin unlock |
| EC-37 | Exam start at boundary | User clicks start 1 s before end | With CUT_OFF_AT_END, deadline = end → near-zero time; start blocked if remaining < 1 min | "This exam closes in less than a minute and can no longer be started." | No attempt | — | — |
| EC-38 | Session expires mid-exam | Idle > timeout (unlikely due to saves) | Re-login modal; journal preserved | "Session expired – please log in." | — | — | Re-login and continue |
| EC-39 | Category deactivated with active exams | Admin action | Exams hidden from catalog; in-progress attempts continue; new starts blocked | Admin warning dialog lists affected exams | — | audit | Reactivate |
| EC-40 | Admin deactivates user mid-exam | Admin action | Sessions revoked; attempt auto-submits at deadline | — | — | audit | — |

---

## 42. End-to-End User Flows

### Flow A – New User [CONFIRMED]
Public Website → Browse Exam → Exam Details → (Start Exam → redirected to Login) → Register → "Check your email" → Open setup link → Set password → Account active → Login → Dashboard → Select Exam → Instructions (accept declaration) → Start Exam (attempt created, timer starts) → Attempt questions (auto-save) → Submit (confirmation) → Result (per visibility) → Certificate (if eligible) → Download/verify.

Failure branches: duplicate email (A1 → login/forgot); setup email not received (A2 → resend from login page); setup link expired (A3 → resend); exam not open (A4 → upcoming message); network loss during exam (→ Flow D); result hidden (A5 → pending state with date); certificate not eligible (A6 → "Certificate requires 60 %").

### Flow B – Existing User [CONFIRMED]
Login → Dashboard → Select Exam → Start → Answer questions → Change answers if required (navigate back, modify, clear) → Submit → Result.
Failure branches: wrong password ×5 → lock (B1); max attempts reached (B2 → View results); in-progress attempt exists (B3 → Resume instead of new); paid exam not purchased (B4 → Flow F).

### Flow C – Resume Exam [CONFIRMED]
Login → Dashboard shows "Continue Exam" → Resume → claim client token → restore questions (stored order) → restore answers/marks/visited → restore remaining time (server deadline) → apply unsynced journal (same device) → Continue → Submit.
Failure branches: deadline passed while away (C1 → attempt already auto-submitted → result page with notice); opened on another device (C2 → takeover prompt).

### Flow D – Network Failure [CONFIRMED]
Exam in progress → Network failure → Offline banner + indicator → Saved answers preserved (server) + new answers journaled (device) → Network restored → Synchronization (batch flush, time re-sync) → "All answers saved" → Continue exam.
Failure branch: offline past deadline → server auto-submits with server-saved answers → on reconnect user informed of unsynced answers (§23.2).

### Flow E – Admin Creates Exam [CONFIRMED]
Admin login → Create Category (and subcategory) → Create Subject → Create Exam (basic info) → Create Sections → Configure rules (marking, randomization, timer warnings, result & explanation visibility, certificate, security) → Upload CSV (target exam + section) → Validate → Preview (row errors) → Import questions → Review mapping, overrides, order → Preview as candidate → Submit for review → Reviewer approves & publishes → Exam visible (Upcoming) → becomes Active at start time.
Failure branches: CSV errors (E1 → fix & re-upload or partial import); publish validation fails (E2 → checklist with links); reviewer rejects (E3 → back to Draft with comment).

### Flow F – Paid Exam (P3) [CONFIRMED]
User → Browse paid exam → View price → Buy Now (login if needed) → Order created (coupon optional) → Pay → Provider checkout → Payment verification (webhook + client polling `GET /orders/:id`) → Entitlement created → Invoice + email → Start exam → Submit → Result.
Failure branches: payment failed (F1 → retry); user closes checkout (F2 → order stays PENDING, expires 30 min, can retry); webhook delayed (F3 → "Confirming payment…" + reconciliation); already owned (F4 → start exam); refund (F5 → entitlement revoked).

### Flow G – Forgot Password
Login → Forgot password → Email → generic confirmation → Email link → Reset form → Password updated, sessions revoked → Login.

### Flow H – Admin Result Publication (MANUAL mode)
Exam closes → Admin reviews results table → (optional P2) answer-key correction + re-evaluate → Publish results → Candidates notified (`RESULT_PUBLISHED`) → Certificates become downloadable.

---

## 43. UI Screen Inventory

Common to all screens: loading = skeleton/spinner; error = inline alert with Retry; empty = illustration + guidance + primary action; success = toast (non-blocking) unless stated; all forms show field-level errors from 422 responses; buttons disable while submitting.

### 43.1 Public & User Portal

| ID | Screen | Role | Purpose | Fields / components | Buttons / actions | Validation | Empty | Error | Success | Permission | API |
|---|---|---|---|---|---|---|---|---|---|---|---|
| P-01 | Home | Any | Discovery | hero search, categories, featured, latest | Search, Browse, Register | search length | "Exams coming soon" | retry card | — | none | GET /categories, /exams |
| P-02 | Exam Listing + Search + Filters | Any | Browse | cards, filter panel/drawer, sort, pagination | Apply, Clear, View, Start | enum params | "No exams match" | retry | — | none | GET /exams |
| P-03 | Categories | Any | Taxonomy | tiles with subcategories | open category | — | "No categories" | retry | — | none | GET /categories |
| P-04 | Exam Details | Any | Decide | details, sections, marking, CTA | Start/Resume/Buy/View results | — | — | 404 page | — | none | GET /exams/:slug |
| P-05 | Instructions | Any (start: user) | Rules | instructions, declaration | Start Exam | checkbox | — | start errors (409) shown inline | navigate to engine | user to start | GET instructions, POST attempts |
| P-06 | Login | Guest | Auth | identifier, password | Login, Forgot, Resend setup, Register | required | — | 401/403/423 messages | redirect | guest | POST /auth/login |
| P-07 | Register | Guest | Sign up | first, last, email, mobile, terms | Register | §5.4 | — | 409/422 | "Check your email" screen | guest | POST /auth/register |
| P-08 | Check Email / Resend | Guest | Guidance | masked email | Resend | email | — | 429 | toast | guest | POST setup/resend |
| P-09 | Set Password | Token | Activate | password, confirm, checklist | Set password | §6.4 | — | token errors §6.3 | → Login | token | POST setup/validate, setup |
| P-10 | Forgot Password | Guest | Reset request | email | Send | email | — | 429 | generic message | guest | POST forgot |
| P-11 | Reset Password | Token | Reset | password, confirm | Reset | §6.4 | — | token errors | → Login | token | POST reset/validate, reset |
| P-12 | Contact | Any | Support | name, email, subject, message | Send | §4.3 | — | 422/429 | thank-you | none | POST /contact |
| P-13 | Terms / Privacy | Any | Legal | rich text | — | — | placeholder | — | — | none | GET /public/settings |
| P-14 | Verify Certificate | Any | Verification | code input, result card | Verify | format | "Not found" | — | Valid/Revoked card | none | GET /certificates/verify/:code |
| U-01 | Dashboard | User | Home | continue banner, stats, available, recent results | Resume, Start, View | — | new-user welcome | retry | — | user | GET /me/dashboard |
| U-02 | My Exams | User | Exams attempted/entitled | table: exam, attempts used/allowed, considered score | Start/Resume/Results | — | "No exams yet" | retry | — | user | GET /me/exams |
| U-03 | My Attempts | User | History | table, filter by status/exam | View result, Resume | — | "No attempts" | retry | — | user | GET /me/attempts |
| U-04 | Result Summary | Owner | Score | cards (score, %, pass, correct/incorrect/unattempted, time), section & subject tables, certificate CTA | Review questions, Download scorecard, Download certificate | — | pending-visibility state | retry | — | owner | GET /attempts/:id/result |
| U-05 | Question Review | Owner | Analysis | filter tabs, question cards with user/correct answers, marks, explanation | Filter, Print | — | "No questions in this filter" | retry | — | owner | GET result/questions |
| U-06 | Certificates | User | Certificates | list | Download PDF, Copy verify link | — | "Earn a certificate by…" | retry | — | user | GET /me/certificates |
| U-07 | Profile | User | Profile | first, last, email (ro), mobile | Save, Logout all devices | §5.2 | — | 409/422 | toast | user | GET/PATCH /me/profile |
| U-08 | Change Password | User | Security | current, new, confirm | Update | §6.4 | — | 400/422 | toast + other sessions revoked | user | POST /me/password |
| U-09 | Purchases & Payments (P3) | User | Commerce | orders table, payments, invoices | Download invoice, Pay pending | — | "No purchases" | retry | — | user | GET /me/orders |
| U-10 | Checkout (P3) | User | Pay | order summary, coupon field | Apply coupon, Pay | coupon | — | payment errors | → order status page | user | POST /orders, /pay |
| U-11 | Order Status (P3) | Owner | Verify | status timeline | Refresh, Start exam, Retry | — | — | failed state | success state | owner | GET /orders/:id |
| E-01 | Exam Engine | Owner | Attempt | header (exam, timer, save status, user), section tabs, question panel (type renderer, passage split view, media), palette with legend & counts, nav bar (Previous, Mark for Review & Next, Clear Response, Save & Next), Submit; offline banner; warnings; takeover modal; full-screen overlay; session modal | all §18.1 | response validation per type (numeric pattern, etc.) | — | offline/5xx/401/409 handling §23 | autosave indicator | owner | GET attempt, claim, PUT answers, POST events, submit, time |
| E-02 | Submit Confirmation | Owner | Confirm | counts by state | Return, Submit | — | — | submit retry | → submitted screen | owner | POST submit |
| E-03 | Submitted / Time-up | Owner | Closure | message, visibility info | View result, Dashboard | — | — | — | — | owner | GET result |

### 43.2 Admin Portal

| ID | Screen | Purpose | Key fields / components | Actions | Permission | API |
|---|---|---|---|---|---|---|
| A-01 | Admin Dashboard | Overview | KPI tiles, trend charts, recent attempts/audit | navigate | admin.access | GET /admin/dashboard |
| A-02 | Users List | Find users | search, filters (status, role), table | create, export, open | user.read | GET /admin/users |
| A-03 | User Detail / Edit | Manage user | profile form, roles multi-select, status, sessions, attempts | save, activate/deactivate, unlock, resend setup, revoke sessions | user.update etc. | GET/PATCH /admin/users/:id |
| A-04 | Create User | Add staff/candidate | first, last, email, mobile, roles | create | user.create | POST /admin/users |
| A-05 | Roles List | Roles | table with user counts | create, edit, delete | role.read | GET /admin/roles |
| A-06 | Role Editor / Permission Matrix | Permissions | name, description, grouped checkboxes | save | role.manage | POST/PATCH /admin/roles |
| A-07 | Categories | Taxonomy | tree, inline form | add, edit, deactivate, delete, reorder | category.manage | /admin/categories |
| A-08 | Subjects | Subjects | table, form | add, edit, delete | subject.manage | /admin/subjects |
| A-09 | Exams List | Exams | filters, table with status, version, attempts | create, open, duplicate | exam.read | GET /admin/exams |
| A-10 | Exam Editor – Basic | Exam info | §12.2 basic fields | save | exam.update | PATCH /admin/exams/:id |
| A-11 | Exam Editor – Rules | Marking, timer, randomization, security | §12.2 | save | exam.update | PATCH |
| A-12 | Exam Editor – Results & Certificate | Visibility, explanations, selection rule, passing, certificate | §12.2 | save | exam.update | PATCH |
| A-13 | Exam Editor – Sections & Questions | Structure | section list (reorder), question table per section with overrides, "Add from bank" picker modal, "Import CSV into section" | add/edit/delete/reorder | exam.update | sections/exam-questions APIs |
| A-14 | Exam Editor – Publish | Lifecycle | validation checklist, status, versions, review comment | submit review, publish, reject, unpublish, close, reopen, archive | exam.* | lifecycle APIs |
| A-15 | Exam Preview | Candidate view | engine in preview mode (no saving, answers revealed toggle) | navigate | exam.read | GET /admin/exams/:id/preview |
| A-16 | Question Bank List | Bank | filters, table (code, type, subject, difficulty, status, version, usage) | create, edit, bulk actions, export | question.read | GET /admin/questions |
| A-17 | Question Editor | Author | type selector, text (Markdown + LaTeX), media, options (2–6), correct answer per type, marks, explanation fields, tags, live preview | save (version), retire, duplicate | question.create/update | POST/PATCH /admin/questions |
| A-18 | Question Versions | History | version list, diff | view | question.read | GET /admin/questions/:id |
| A-19 | CSV Import Upload | Import | file, target exam/section, default status, template link | validate | question.import | POST /admin/imports |
| A-20 | CSV Validation Preview | Review | summary, row errors, preview table, mode selection | commit, cancel, download errors | question.import | GET/POST imports |
| A-21 | Import History | Track | table | open, download errors | question.import | GET /admin/imports |
| A-22 | Media Library | Media | upload, grid/table, usage | upload, delete | media.upload | /admin/media |
| A-23 | Attempts List | Monitor | filters, table | open | attempt.read | GET /admin/attempts |
| A-24 | Attempt Detail | Investigate | summary, responses, events timeline | force-submit, extend, invalidate | attempt.manage | /admin/attempts/:id |
| A-25 | Exam Results | Results | table, stats, publish state, corrections panel | publish/unpublish, correct key, re-evaluate, export | result.* | /admin/exams/:id/results |
| A-26 | Certificates | Certificates | table, search | revoke, restore, download | certificate.* | /admin/certificates |
| A-27 | Certificate Templates | Templates | form + live preview | save, set default | certificate.manage | /admin/certificate-templates |
| A-28 | Reports | Reports | report picker, filters, table, chart, export | export CSV | report.* | /admin/reports/:report |
| A-29 | Orders (P3) | Orders | table, detail | view, invoice | order.read | /admin/orders |
| A-30 | Payments (P3) | Payments | table, detail with webhook events | refund | payment.* | /admin/payments |
| A-31 | Coupons (P3) | Coupons | table, form | create, edit, deactivate | coupon.manage | /admin/coupons |
| A-32 | Entitlements (P3) | Access | table, grant form | grant, revoke | entitlement.manage | /admin/entitlements |
| A-33 | Notification Templates | Email | list, editor, preview | save, test send, enable/disable | notification.manage | /admin/notification-templates |
| A-34 | Notification Outbox | Delivery log | table with status | retry | notification.manage | /admin/notifications |
| A-35 | Audit Logs | Audit | filters, table, diff drawer | export | audit.read | /admin/audit-logs |
| A-36 | System Configuration | Settings | grouped settings form | save | settings.manage | /admin/settings |
| A-37 | Contact Messages | Support | table, detail | mark resolved | contact.read | /admin/contact-messages |

Admin screen states follow the common rules; destructive actions use confirmation dialogs; 403 responses show "You don't have permission to perform this action."


## 44. Non-Functional Requirements

### 44.1 Performance [RECOMMENDATION targets, measured at p95 under design load]
| Operation | Target |
|---|---|
| Public page load (LCP, 4G mobile) | ≤ 2.5 s |
| Catalog/list APIs | ≤ 300 ms |
| Exam start (attempt creation, 100 questions) | ≤ 1.0 s |
| Engine initial load (attempt payload ≤ 150 KB gz for 100 questions) | ≤ 1.5 s |
| Answer save (single/batch ≤ 20) | ≤ 300 ms |
| Submission + evaluation (100 questions) | ≤ 2 s |
| Result page | ≤ 800 ms |
| Report queries (≤ 100k attempts) | ≤ 3 s; larger async (P2) |
| CSV validation (5,000 rows) | ≤ 15 s |

### 44.2 Scalability
- Stateless API servers behind a load balancer (sessions in DB/Redis, no in-memory session state); horizontal scaling.
- Design load (MVP): 2,000 concurrent exam takers, 50 saves/s sustained, bursts of 500 submissions/min at scheduled exam end; 100k users; 50k questions; 1M attempts/year.
- Growth path: Postgres read replicas for reports; Redis for rate-limits/caching; partition `attempt_questions` by month or attempt hash beyond ~200M rows; object storage + CDN for media; background workers separated from API (job runner with advisory locks already safe for multiple instances).

### 44.3 Availability
- Target 99.5 % monthly (MVP), 99.9 % (P3, commercial). Planned maintenance outside peak hours with banner; **never** during scheduled live exams.
- Graceful degradation: exam engine tolerates API outage via local journal; deadlines are honored and auto-submit job catches up after recovery.
- RPO ≤ 15 minutes, RTO ≤ 4 hours (MVP).

### 44.4 Security
TLS 1.2+ everywhere, HSTS; passwords Argon2id/bcrypt; secrets in environment/secret manager; DB encryption at rest (managed service); backups encrypted; least-privilege DB users; PII minimised (name, email, mobile); OWASP ASVS L2 as verification baseline; dependency vulnerability scanning in CI; annual penetration test before P3 launch.

### 44.5 Accessibility
WCAG 2.1 AA: keyboard navigation (engine fully operable by keyboard), visible focus, ARIA labels on palette and options, screen-reader live announcements for timer warnings and save status, colour is not the only state indicator (palette shapes/icons + text), contrast ≥ 4.5:1, resizable text to 200 %, captions/transcripts recommended for A/V questions (content responsibility), reduced-motion support.

### 44.6 Responsive Design
Breakpoints: mobile ≤ 640 px, tablet 641–1024 px, laptop 1025–1440 px, desktop > 1440 px. Engine: desktop = question + side palette; tablet = collapsible palette; mobile = full-width question, palette in bottom drawer, sticky action bar, passage collapsible. Touch targets ≥ 44 px.

### 44.7 Browser Compatibility
Latest 2 major versions of Chrome, Edge, Firefox, Safari (macOS & iOS), Samsung Internet; Android Chrome. No IE. Required APIs: localStorage, fetch, BroadcastChannel (graceful fallback), Fullscreen API (optional).

### 44.8 Backup
| Item | Policy |
|---|---|
| Database | Continuous WAL archiving / PITR (managed service) + daily full snapshot; retention 30 days daily, 12 monthly |
| Media | Object storage with versioning; daily replication to a second region/bucket; retention 30 days for deleted versions |
| Restore drills | Quarterly restore test documented |
| Recovery | Runbook: provision DB from PITR → point app → verify integrity checks (attempt counts, results) |

### 44.9 Monitoring
| Area | Requirement |
|---|---|
| Application logs | Structured JSON (timestamp, level, request id, user id, route, latency); no secrets/PII beyond ids |
| API logs | Access logs with status/latency; token query strings redacted |
| Error monitoring | Exception tracking (e.g. Sentry-compatible) for API and web with release tags |
| Performance | Metrics: request rate/latency/error per route, save latency, submission latency, job lag (auto-submit backlog), DB pool, outbox backlog; dashboards + alerts (p95 save > 1 s, auto-submit backlog > 0 for 2 min, 5xx > 1 %) |
| Security | Alerts on login failure spikes, lockouts, permission-denied spikes, webhook signature failures |
| Health | `GET /api/health` (liveness) and `/api/health/ready` (DB check) |

---

## 45. QA and Testing Strategy

### 45.1 Test Types
| Type | Scope / approach |
|---|---|
| Requirement testing | Review this document; each requirement ID mapped to tests (§54) |
| Functional | Manual + automated per module against acceptance criteria (§46) |
| UI | Component tests; visual checks of states (loading/empty/error) |
| API | Automated integration tests (supertest) for every endpoint: auth, validation, permission (positive & negative), status codes |
| Database | Migration tests (up on empty DB), constraint tests (unique, partial unique), data integrity checks after submission |
| Integration | Email outbox → SMTP (Mailpit), payment provider adapter (mock), storage driver |
| Regression | Full automated suite in CI on every merge; scoring golden-file tests |
| Smoke | Post-deploy: health, login, catalog, start/submit a smoke exam, admin login |
| Sanity | Focused checks after hotfix |
| Security | OWASP Top 10 checks, authz matrix tests, IDOR tests on attempts/results/certificates, rate-limit tests, CSRF, XSS payloads in question text/CSV, file upload bypass attempts, dependency scan |
| Performance | k6/JMeter: catalog browse, exam start, save at 50/s, submission spike 500/min |
| Load / Stress | 2× design load for 30 min; find breaking point; verify no data loss under overload (saves retried) |
| Compatibility | Browser matrix §44.7 |
| Responsive | Breakpoints §44.6, engine usability on 360 px wide device |
| Accessibility | axe automated scan + keyboard-only + screen reader (NVDA/VoiceOver) walkthrough of engine |
| Payment | Mock provider: success, failure, duplicate webhook, delayed webhook, refund, zero-amount coupon |
| Email | Every template renders; links valid; tokens expire; outbox retry |
| Timer | Deadline math, clock skew (device clock ±1 h), warnings, refresh, auto-submit by client and by job, CUT_OFF_AT_END |
| Auto-save | Every type saves; debounce; journal survives reload; stale seq ignored; batch partial invalid |
| Network recovery | DevTools offline, throttling, server kill during exam; reconnection sync; offline past deadline |
| Session | Idle expiry, logout-all, concurrent session cap, session expiry during exam |
| Randomization | Different orders across users; stable across refresh; comprehension group contiguity; result mapping correctness with shuffled options |
| Scoring | Golden test table per type (correct/incorrect/partial/unattempted, negative, decimals, rounding, floor at zero, dropped/bonus) |

### 45.2 Highest-Risk Modules
1. **Exam engine – auto-save, timer, submission** (data loss = critical trust failure).
2. **Scoring engine & randomization mapping** (wrong scores).
3. **Versioning** (historical integrity).
4. **Authentication & authorization** (IDOR, privilege escalation).
5. **CSV import** (bad data at scale).
6. **Payments & entitlements** (money; P3).

### 45.3 Representative Test Scenarios
| Area | Scenarios |
|---|---|
| Authentication | register valid; duplicate email/mobile; setup with valid/expired/used token; login by email; login by mobile; wrong password ×5 → lock; inactive user; logout invalidates cookie; forgot for unknown email returns generic; reset revokes sessions |
| Exam start | start free open exam; start upcoming → 409; start closed → 409; start at max attempts → 409; start with in-progress → resume; concurrent double-click start → one attempt |
| Navigation | next/prev across sections; palette jump; state colours for 5 states; refresh preserves state |
| Answer saving | save each type; invalid payload → 422 item; batch with mixed; save after deadline+grace → 409; save from replaced client → 409 |
| Answer modification | change A→B persists; clear response → unattempted; after submit change → 409 ATTEMPT_LOCKED |
| Timer | remaining equals server deadline after refresh; device clock +1 h shows correct time; warnings at 10/5 min; auto-submit at 0 |
| Auto-submit | close browser and wait past deadline → job submits; result computed from saved answers |
| Scoring | +2/−0.5 example; partial MCQ; numeric range; fill blank case-insensitive; match partial; floor at zero; rounding 0.3333 |
| Result | visibility modes each; explanation modes each; section totals sum to total |
| CSV import | template round-trip; every validation error; all-or-nothing with 1 error blocked; partial mode imports valid only; history counts; error CSV content |
| Question reuse | question in 2 exams; edit after attempts → new version; old attempt shows old text; new attempt shows new |
| Payment | purchase → webhook → entitlement; duplicate webhook; failure; refund revokes entitlement; coupon 100 % |
| Security | candidate A cannot read candidate B's attempt/result/certificate (404); candidate cannot call admin APIs (403); Exam Manager cannot manage roles (403); XSS string in question text renders inert; CSRF header missing → 403 |

---

## 46. Acceptance Criteria (Given / When / Then)

### 46.1 Registration
1. **Given** a visitor on the registration page, **when** they submit valid first name, email, mobile and accept terms, **then** an account in `PENDING_ACTIVATION` is created, a password-setup email is queued, and a confirmation with the masked email is shown.
2. **Given** an email already registered, **when** a visitor registers with it, **then** the system returns "An account with this email already exists" and creates nothing.
3. **Given** a mobile already registered, **when** a visitor registers with it, **then** the system returns "This mobile number is already registered."
4. **Given** an invalid email or mobile, **when** submitted, **then** field-level errors are shown and nothing is created.

### 46.2 Password Setup
1. **Given** a valid unused setup link, **when** the user sets a compliant password with matching confirmation, **then** the account becomes ACTIVE, the token is marked used, and the user is redirected to login.
2. **Given** an expired link, **when** opened, **then** "This link has expired" is shown with an option to resend.
3. **Given** a used link, **when** opened again, **then** "This link has already been used" is shown.
4. **Given** a new link was requested, **when** the older link is opened, **then** it is rejected as invalid.

### 46.3 Login
1. **Given** a registered active user with valid credentials, **when** they enter a valid email and password, **then** the system authenticates them and redirects to the dashboard. [CONFIRMED example]
2. **Given** an active user, **when** they log in with their mobile number and password, **then** they are authenticated.
3. **Given** a wrong password, **when** submitted, **then** "Invalid email/mobile or password" is shown without revealing whether the account exists.
4. **Given** 5 consecutive wrong passwords, **when** the 6th attempt is made within 15 minutes, **then** the account is locked with a lock message even if the password is correct.
5. **Given** a deactivated user, **when** they log in with correct credentials, **then** "Your account has been deactivated" is shown.

### 46.4 Forgot Password
1. **Given** any email, **when** a reset is requested, **then** the same generic confirmation is shown.
2. **Given** an active account, **when** the reset link is used within 30 minutes with a valid password, **then** the password changes, all sessions are revoked, and the user is redirected to login.
3. **Given** a reset link older than 30 minutes, **when** opened, **then** it is rejected as expired.

### 46.5 Exam Browsing
1. **Given** published exams, **when** a public user opens the exam listing, **then** they see exam cards with questions, duration, negative marking and Free/Paid info without logging in.
2. **Given** filters Category=SSC and Free, **when** applied, **then** only free exams in SSC and its subcategories are shown.
3. **Given** a public user on Exam Details, **when** they click Start Exam, **then** they are redirected to Login/Register and returned to the instructions after login.

### 46.6 Exam Start
1. **Given** a logged-in user and an ACTIVE free exam with attempts remaining, **when** they accept instructions and click Start, **then** an attempt is created with a server deadline and the engine opens.
2. **Given** an in-progress attempt, **when** the user clicks Start/Resume, **then** the same attempt is resumed (no new attempt).
3. **Given** the user used all allowed attempts, **when** they try to start, **then** the system refuses with "Attempt limit reached".
4. **Given** an exam that is not yet open or is closed, **when** the user tries to start, **then** the system refuses with the schedule reason.

### 46.7 Question Navigation
1. **Given** an attempt, **when** the user clicks Next/Previous or a palette number, **then** the corresponding question is shown and the palette reflects five states correctly.
2. **Given** a question marked for review with an answer, **then** its palette state is "Answered & Marked for Review" and it is counted as answered in the submit summary.

### 46.8 Answer Change
1. **Given** the user selected A on Q1 and moved to Q2, **when** they return to Q1 and select B, **then** B is saved and A is discarded. [CONFIRMED]
2. **Given** a submitted attempt, **when** any save is attempted, **then** the server rejects it with ATTEMPT_LOCKED and the stored answers are unchanged. [CONFIRMED]

### 46.9 Auto-Save
1. **Given** the user selects an option, **when** the network is available, **then** the answer is persisted on the server within 2 seconds and the indicator shows "All answers saved".
2. **Given** the network is offline, **when** the user answers 3 questions and the network returns before the deadline, **then** all 3 answers are synced automatically.
3. **Given** the user refreshes the page, **then** all saved answers, marks and the remaining time are restored.

### 46.10 Timer
1. **Given** a 60-minute exam started at 10:00, **when** the user refreshes at 10:20, **then** the timer shows ~40:00 regardless of device clock.
2. **Given** default warnings, **then** warnings appear at 10 and 5 minutes remaining.
3. **Given** the timer reaches zero, **then** the exam is submitted automatically and the user sees "Time's up".
4. **Given** the browser is closed, **when** the deadline passes, **then** the server auto-submits the attempt within 1 minute.

### 46.11 Submission
1. **Given** 85 of 100 answered, **when** the user clicks Submit, **then** a confirmation shows "You have attempted 85 of 100 questions…" and the attempt is submitted only on confirmation.
2. **Given** the submit request is sent twice, **then** exactly one submission and one result exist.

### 46.12 Free Exam
1. **Given** a free ACTIVE exam, **when** a logged-in user starts it, **then** no payment is requested.

### 46.13 Scoring
1. **Given** Q1 (+2/−0.5) correct, Q2 (+1/−0.25) wrong, Q3 unattempted, **then** final score = 1.75 and percentage = 43.75 % of max 4.
2. **Given** negative marking disabled at exam level, **then** wrong answers award 0 regardless of question negatives.
3. **Given** shuffled options, **when** the user selects the displayed option corresponding to the correct original key, **then** it is scored correct.
4. **Given** partial marking enabled and a multi-select with 2 of 3 correct options selected and no wrong one, **then** awarded = marks × 2/3 rounded.

### 46.14 Result
1. **Given** visibility IMMEDIATE, **when** the attempt is submitted, **then** the result with section-wise and question-wise analysis is visible immediately.
2. **Given** visibility MANUAL, **when** submitted, **then** the user sees "Result will be published by the administrator" until an admin publishes.
3. **Given** explanation visibility NEVER, **then** explanations are never returned by the API.

### 46.15 Certificate
1. **Given** certificates enabled with MIN_PERCENTAGE 60 and an attempt scoring 72 %, **when** the result is visible, **then** the user can download a PDF certificate with name, exam, score, percentage, date, certificate ID and verification URL.
2. **Given** a certificate code, **when** anyone opens the verification page, **then** validity, name, exam and date are shown.
3. **Given** a revoked certificate, **then** verification shows "Revoked".

### 46.16 Admin Exam Creation
1. **Given** an Exam Manager, **when** they create an exam with required fields, **then** it is saved as DRAFT and audited.
2. **Given** a duplicate exam code, **then** creation fails with "Exam code already exists".

### 46.17 Exam Publishing
1. **Given** a draft exam with no questions, **when** publish is attempted, **then** it fails listing "Section X has no questions".
2. **Given** a valid exam, **when** published, **then** version 1 is created and the exam appears in the catalog (Upcoming or Open).
3. **Given** a published exam with attempts, **when** an admin changes a question's marks and re-publishes, **then** version 2 applies to new attempts while previous attempts keep version 1 marks.
4. **Given** an exam with attempts, **when** unpublish is attempted, **then** it is refused (close instead).

### 46.18 CSV Import
1. **Given** a CSV with 3 invalid rows, **when** uploaded, **then** a preview lists each row error (e.g. "Row 12: Invalid Question Type") and all-or-nothing commit is disabled.
2. **Given** the admin opts into "Import valid rows only", **when** committing, **then** only valid rows are imported and history shows success/failed counts with downloadable error report.
3. **Given** a valid CSV targeted to an exam section, **when** committed, **then** questions are created in the bank and mapped to the section.

### 46.19 Paid Exam (P3)
1. **Given** a paid exam, **when** a user without entitlement tries to start, **then** they are asked to purchase.
2. **Given** a successful payment webhook, **then** the order is PAID, an entitlement is created once, an invoice is generated and the user can start the exam.
3. **Given** the same webhook delivered twice, **then** only one entitlement exists.
4. **Given** a refund, **then** the entitlement is revoked for future attempts while existing results remain.

### 46.20 Reporting
1. **Given** a Report Manager, **when** they open Exam Performance for an exam, **then** average, highest, lowest score, completion and pass rate are shown and match raw data.
2. **Given** export CSV, **then** the downloaded file contains the filtered rows with headers.

### 46.21 RBAC
1. **Given** a Content Manager, **when** they call publish exam, **then** 403 is returned.
2. **Given** a Super Admin edits a custom role's permissions, **then** users with that role gain/lose access on their next request and the change is audited.
3. **Given** the last Super Admin, **when** deactivation is attempted, **then** it is refused.

---

## 47. Consolidated Business Rules

| ID | Area | Rule | Label |
|---|---|---|---|
| BR-REG-01 | Registration | Required: first name, email, mobile; last name optional | CONFIRMED |
| BR-REG-02 | Registration | Email and mobile each unique across all accounts (including inactive/pending) | RECOMMENDATION |
| BR-REG-03 | Registration | No OTP; activation by password-setup email | CONFIRMED |
| BR-AUTH-01 | Authentication | Login with email+password or mobile+password | CONFIRMED |
| BR-AUTH-02 | Authentication | Lock after 5 failures for 15 min; generic invalid-credential message | RECOMMENDATION |
| BR-AUTH-03 | Authentication | Setup token 48 h, reset token 30 min, single-use, newest supersedes | RECOMMENDATION |
| BR-AUTH-04 | Authentication | Password change/reset revokes other sessions | RECOMMENDATION |
| BR-ACC-01 | Exam access | Browsing public; attempting requires login | CONFIRMED |
| BR-ACC-02 | Exam access | Attempts only when exam ACTIVE and inside schedule window | RECOMMENDATION |
| BR-ACC-03 | Exam access | Paid exams require active entitlement | CONFIRMED (P3) |
| BR-ATT-01 | Attempt limits | Max attempts configurable (n or unlimited) | CONFIRMED |
| BR-ATT-02 | Attempt limits | Only one in-progress attempt per user per exam | RECOMMENDATION |
| BR-ATT-03 | Attempt limits | Invalidated attempts do not count toward the limit | RECOMMENDATION (OD-08) |
| BR-ATT-04 | Attempt | Abandoned attempts are auto-submitted at deadline and count as attempts | RECOMMENDATION |
| BR-TMR-01 | Timer | Server deadline is authoritative; no pause | CONFIRMED (server-side) / RECOMMENDATION (no pause) |
| BR-TMR-02 | Timer | Warnings default 10 and 5 min, configurable | CONFIRMED |
| BR-TMR-03 | Timer | Saves accepted until deadline + 15 s grace | RECOMMENDATION |
| BR-TMR-04 | Timer | Exam end cuts off attempts by default (CUT_OFF_AT_END) | RECOMMENDATION (OD-13) |
| BR-ANS-01 | Answer modification | Answers can be changed during an active exam | CONFIRMED |
| BR-ANS-02 | Answer modification | Answers cannot be changed after final submission | CONFIRMED |
| BR-ANS-03 | Answer modification | Admin corrections only via audited re-evaluation; responses never edited | CONFIRMED (audited) / RECOMMENDATION (mechanism) |
| BR-SUB-01 | Final submission | Submission idempotent; first submission wins | RECOMMENDATION |
| BR-SUB-02 | Final submission | Answered-and-marked questions are evaluated | RECOMMENDATION (OD-06) |
| BR-SCR-01 | Scoring | Marks configurable per question; precedence §11.4 | CONFIRMED / RECOMMENDATION |
| BR-SCR-02 | Scoring | Default model: Σ awarded positives − Σ negatives; percentage = obtained/max | RECOMMENDATION |
| BR-SCR-03 | Scoring | Per-question rounding half-up to exam decimals (default 2) | RECOMMENDATION |
| BR-NEG-01 | Negative marking | Exam master switch overrides all negative values | RECOMMENDATION |
| BR-NEG-02 | Negative marking | Unattempted = 0 unless configured | CONFIRMED (example) |
| BR-NEG-03 | Negative marking | Partial answers never incur negative marks; any wrong selection in multi-select = incorrect | RECOMMENDATION |
| BR-RND-01 | Randomization | Order generated once per attempt and stored | CONFIRMED |
| BR-RND-02 | Randomization | Sections never shuffled; passage groups contiguous; TF/AR options not shuffled | RECOMMENDATION |
| BR-QR-01 | Question reuse | Questions reusable across exams, once per exam | CONFIRMED / RECOMMENDATION |
| BR-QR-02 | Question reuse | Used question versions are immutable; edits create versions | CONFIRMED (history) / RECOMMENDATION |
| BR-RES-01 | Result generation | Result generated on submission; visibility per mode | CONFIRMED |
| BR-RES-02 | Result generation | Explanations never exposed during attempt | RECOMMENDATION |
| BR-CRT-01 | Certificate | Issued per qualifying attempt; downloadable when result visible | RECOMMENDATION |
| BR-CRT-02 | Certificate | Certificate data frozen at issue; revocation audited | RECOMMENDATION |
| BR-FREE-01 | Free exams | No payment, no entitlement row required | CONFIRMED |
| BR-PAID-01 | Paid exams | One paid order per user+exam; entitlement on verified payment only (webhook/fetch), never on client redirect alone | RECOMMENDATION |
| BR-PAID-02 | Paid exams | Refund revokes entitlement; results retained | RECOMMENDATION (OD-19) |
| BR-LC-01 | Exam lifecycle | DRAFT → REVIEW → PUBLISHED → ACTIVE → CLOSED → ARCHIVED | CONFIRMED |
| BR-LC-02 | Exam lifecycle | Published exams editable; changes apply via new version | CONFIRMED / RECOMMENDATION |
| BR-LC-03 | Exam lifecycle | Unpublish only without attempts; delete only never-published drafts | RECOMMENDATION |
| BR-PRM-01 | Permissions | Server-side RBAC on every request; roles configurable | CONFIRMED |
| BR-PRM-02 | Permissions | Last Super Admin protected | RECOMMENDATION |
| BR-RET-01 | Data retention | Defaults §38.4 pending legal confirmation | OPEN DECISION (OD-09) |

---

## 48. Open Decisions / Product Decisions Required

| ID | Decision | Options | Recommended (default used in build) | Technical impact | Product impact | Phase |
|---|---|---|---|---|---|---|
| OD-01 | Brand / product name & domain | — | Configurable `site.name` | None | Marketing | MVP |
| OD-02 | Section-specific timers & section-locked navigation | (a) No (b) Optional per exam | (b) in P2; MVP free navigation, single timer | Engine state machine per section, server deadlines per section | Needed for exams like IBPS sectional timing | P2 |
| OD-03 | Partial marking default | Off / On | Off by default; per exam + per question opt-in (implemented) | Scoring handlers support both | Exam fidelity | MVP |
| OD-04 | Language support | English only / bilingual questions / full i18n UI | English UI + per-exam language field; bilingual content FUT | Content model would need translations table | Large Hindi-medium audience | FUT |
| OD-05 | Mobile number scope | India only / international | India default + E.164 with `+` | libphonenumber for strict validation | International users | MVP |
| OD-06 | Evaluate "Answered & Marked for Review"? | Evaluate / Ignore | Evaluate (common Indian exam convention) | Flag in scoring | Candidate expectation | MVP |
| OD-07 | Default result-selection rule | Latest / Best / First / All | Best (configurable per exam) | Report queries | Fairness/marketing | MVP |
| OD-08 | Do invalidated attempts count toward max attempts? | Count / Don't count | Don't count | Count query filter | Support policy | MVP |
| OD-09 | Data retention & deletion | Various | §38.4 defaults | Purge jobs, anonymisation | Legal compliance (DPDP Act 2023) | MVP |
| OD-10 | Concurrent sessions | Unlimited / limit N / single | Limit 5 sessions; single active exam client | Session table | Account sharing deterrence | MVP |
| OD-11 | Can users change email themselves? | Yes with re-verification / via support | Via support (admin edit) in MVP | Re-verification flow | Support load | P2 |
| OD-12 | Admin-defined exam types | Fixed enum / configurable master | Fixed enum MVP | Master table | Flexibility | P2 |
| OD-13 | Exam end vs in-progress attempts | Cut off at end / allow full duration | Cut off (configurable per exam) | Deadline calc | Fairness for scheduled exams | MVP |
| OD-14 | Subjective questions | No / manual evaluation workflow | No (FUT) | Evaluator workflow, rubric | Market reach | FUT |
| OD-15 | Additional scoring models (normalization, sectional cut-offs) | — | STANDARD only; pluggable | Scoring model registry | Exam fidelity | P2/FUT |
| OD-16 | Question ownership restrictions | Any content manager can edit / owner only | Any (audited) | Ownership checks | Team workflow | P2 |
| OD-17 | Currency | INR only / multi-currency | INR single currency | Price per currency table | International sales | P3 |
| OD-18 | Purchase validity | Lifetime / N days | Lifetime (nullable `valid_until` supported) | Expiry job | Pricing strategy | P3 |
| OD-19 | Refund rules | No refunds / before first attempt / within N days | Allowed only before first attempt, within 7 days, admin-initiated | Refund eligibility check | Revenue & trust | P3 |
| OD-20 | Taxes (GST) on invoices | Inclusive / exclusive / none | Prices GST-inclusive; GSTIN configurable on invoice | Tax lines | Legal | P3 |
| OD-21 | Excel export format | CSV / XLSX | CSV (Excel compatible) MVP, XLSX P2 | Library | Convenience | P2 |
| OD-22 | Payment provider | Razorpay / Cashfree / PayU / Stripe / … | Razorpay (India UPI coverage) – adapter pattern keeps choice open | One adapter implementation | Fees, UX | P3 |
| OD-23 | Leaderboards / ranking / percentile | None / per exam / all-India rank | FUT; data model supports (results indexed by exam, score) | Ranking queries / materialized views | Engagement | FUT |
| OD-24 | Certificate criteria default | Pass / Min % / Completion | Per exam (no global default) | — | Certificate value | MVP |
| OD-25 | Exam proctoring | None / deterrents / AI webcam | Deterrents MVP; advanced FUT | Third-party integrations | Exam integrity | FUT |
| OD-26 | Institution accounts / multi-tenant | Single tenant / tenant_id everywhere | Single tenant; keep `organization_id` reserved nullable in future migration | Row-level scoping | B2B revenue | FUT |
| OD-27 | Review step required before publish | Required / optional | Configurable; default required (`exam.requireReview=true`) | Status machine | Content quality vs speed | MVP |
| OD-28 | Show correct answers in result | Always / configurable | Configurable per exam (default show) | Flag | Content protection for paid series | MVP |
| OD-29 | Leaderboard privacy / name display | — | n/a until OD-23 | — | — | FUT |

---

## 49. MVP Scope (final)

Public website (all pages incl. certificate verification) · Registration · Password setup · Login (email/mobile) · Forgot/reset password · Change password · User dashboard (non-commercial widgets) · Exam catalog with categories (2 levels), subjects, tags, difficulty, language, exam type, search/filter/sort · Exam creation with sections and configurable rules · Exam lifecycle with optional review and versioning · Question bank with versioning and reuse · 10 question types (A/V basic) · KaTeX math rendering · CSV import with validation, preview, row errors, all-or-nothing/partial modes, history, error report · Media library (images, audio, video) · Exam engine: server timer + warnings, navigation & palette with 5 states, mark for review, answer modification, randomization with stored order, auto-save with local journal, network recovery, multi-tab/device control, manual/auto submission (idempotent) · Scoring engine (per-question marks, negative marking, partial marking, rounding) · Results: summary, section/subject/question-wise analysis, scorecard PDF · Result & explanation visibility modes · Basic certificates (PDF, verification, revoke) · Admin roles & permissions (configurable) · User management · Attempt management (view, force-submit, invalidate) · Basic reports + CSV export · Email notifications with editable templates and outbox · Audit logs · System configuration · Basic security (enforced controls + deterrents with logging) · Responsive UI.

## 50. Phase 2 Scope
Answer-key correction (correct key / bonus / drop) & re-evaluation with result revisions · Attempt time extension · Advanced anti-cheating policies (auto-submit after N tab switches, full-screen enforcement, IP change alerts, suspicion score) · Sectional timers & section-locked navigation (OD-02) · Question difficulty & discrimination analytics, distractor analysis · Advanced user analytics (time per question, topic weakness, trend charts) · Question approval workflow (`question.approve`) · Option-level media & A/V playback limits · Enhanced certificate templates (designer, backgrounds, QR, reissue) · XLSX exports & async large exports · Full-text search · Signed media URLs via CDN · CAPTCHA activation · Email change with re-verification · Configurable exam types master · Bulk question export & edit.

## 51. Phase 3 – Commercialization
Paid exams · Payment gateway adapter (provider per OD-22) · Orders & transactions · Webhooks with idempotency & reconciliation · Entitlements (purchase, admin grant, expiry) · Refunds · Coupons & discounts · Invoices/receipts (sequential, GST per OD-20) · Purchase & payment history · Commercial emails · Revenue reporting (by exam, by date, net of refunds/discounts) · Commercial analytics (conversion funnel: detail view → order → paid) · Subscription possibilities (designed: `plans`, `subscriptions`, entitlements with source SUBSCRIPTION and validity) · Promotional campaigns (coupon batches, featured placement) · Bundles/test series (order items with multiple exams). The MVP schema already contains orders, payments, entitlements, coupons, invoices and webhook events so P3 requires no redesign.

## 52. Future Roadmap (not committed)
AI-generated questions · AI explanations · Adaptive exams (IRT) · Personalized learning paths · AI performance analysis · Smart recommendations · Leaderboards · All-India ranking · Percentile · Multi-language exams · Android app · iOS app · Institution accounts · Coaching institute accounts · White-label portals (multi-tenant) · Scheduled live exams with synchronized start · Advanced proctoring · Webcam monitoring · Browser lockdown (SEB integration) · Subscription plans · Referral program · Affiliate system · Question marketplace · Subjective answers with manual/AI evaluation · SMS/WhatsApp notifications · Discussion forum per question.


## 53. Development Recommendations

| Area | Recommendation | Why |
|---|---|---|
| Modular architecture | Modular monolith: one API service with domain modules (`auth`, `rbac`, `catalog`, `exams`, `questions`, `imports`, `media`, `attempts`, `scoring`, `results`, `certificates`, `commerce`, `notifications`, `reports`, `audit`, `settings`), each with routes → service → data access. Background jobs in the same codebase, runnable as a separate worker process. | Fast to build for a small team, easy to split later along module boundaries; avoids distributed-system complexity before it is needed. |
| Language/stack (reference implementation) | TypeScript end-to-end: Node.js 22 + Express 5 API, Prisma ORM, PostgreSQL 16; React 19 + Vite + TailwindCSS SPA; zod for validation. | One language for the whole team, shared mental model of types, large hiring pool. PostgreSQL chosen for transactional integrity, partial unique indexes (one in-progress attempt, one paid order) and JSONB (polymorphic question content, snapshots). Any equivalent stack meeting this SRS is acceptable. |
| Database design | Normalised core + JSONB for immutable snapshots and polymorphic content; migrations versioned in VCS; partial unique indexes for invariants; `SELECT … FOR UPDATE` on attempt rows for submission. | Integrity enforced by the DB, not just code. |
| API design | REST, resource-oriented, consistent envelopes/error codes (§39.0), OpenAPI spec generated from zod schemas (P2), idempotency keys on unsafe retries. | Predictable for web and future mobile apps. |
| Authentication | Opaque server-side sessions in HttpOnly cookies + CSRF double-submit; Argon2id/bcrypt; token hashing. JWT only if/when native apps need bearer tokens (add `/api/auth/token` later with short-lived access + rotating refresh). | Immediate revocation, simpler security than JWT in browsers. |
| Authorization | Permission codes checked by middleware `requirePermission('exam.publish')`; ownership checks in services; permissions cached per request. | Centralised, testable RBAC. |
| Exam engine | Server holds the canonical state (`attempt_questions`); client is a thin, resilient view with a local journal. All time decisions server-side. | Trust + recoverability. |
| Question-type abstraction | Registry of type handlers (§14.2) shared by API validation, CSV import, scoring and rendering contracts. | Adding a type = one module. |
| Scoring engine | Pure functions, fixed-point arithmetic, golden-file tests, versioned scoring model; evaluation reproducible from stored data (`attempt_questions` + corrections). | Correctness, re-evaluation. |
| Timer architecture | `deadline_at` stored; `serverNow` in responses; client offset; job-based auto-submit using DB advisory locks so only one worker processes a batch. | No reliance on client JS. |
| Auto-save | Batch endpoint, per-question sequence numbers, local journal, exponential backoff, active-client token. | Idempotent, conflict-safe, offline-tolerant. |
| File/media storage | `StorageDriver` interface (local disk dev, S3-compatible prod) + CDN; immutable keys. | Swap storage without code changes. |
| CSV processing | Streaming parser with strict RFC 4180 mode; two-phase (validate → commit) with stored parse result; DB transaction for commit; error report generation. Move to background job if > 5,000 rows (P2). | Safe and reviewable imports. |
| Caching | MVP: HTTP caching for public catalog (short TTL, `stale-while-revalidate`), in-process cache for settings/permissions (≤ 60 s). P2: Redis for rate limits, sessions, catalog. Never cache attempt state. | Simplicity first. |
| Logging | Structured JSON logs (pino), request id propagation, redaction of secrets/tokens. | Debuggability. |
| Monitoring | Health endpoints, metrics (Prometheus/OpenTelemetry), error tracking (Sentry), uptime checks, alerts per §44.9. | Operability. |
| Scalability | Stateless API, horizontal scale; DB connection pooling (PgBouncer); read replica for reports; Redis-backed rate limiter when > 1 instance. | Growth without redesign. |
| Versioning | Exam versions + question versions (§13.3, §31); DB migrations; API backward compatibility within `/api/v1`. | Historical integrity. |
| Deployment | Docker images; single container serving API + built SPA (MVP) or SPA on CDN; managed Postgres; CI pipeline: lint → typecheck → unit → integration (ephemeral Postgres) → build → deploy to staging → smoke → production (blue/green). Migrations run before app rollout, backward compatible. | Repeatable, low-risk releases. |
| Backup | Managed PITR + daily snapshots; media bucket versioning; quarterly restore drills. | §44.8. |
| Security | OWASP ASVS L2; helmet security headers; strict CSP; rate limiting; dependency scanning; secrets in env/secret manager; least-privilege DB user; audit everything administrative. | §33. |

---

## 54. Requirement Traceability Matrix

| Req ID | Requirement | Module | Phase | Priority | Acceptance Criteria | Test Area |
|---|---|---|---|---|---|---|
| PUB-001 | Public users can browse exams without login | Public website | MVP | Must | 46.5-1 | Functional, UI |
| PUB-002 | Start Exam redirects anonymous users to Login/Register | Public website | MVP | Must | 46.5-3 | Functional |
| PUB-003 | Search, filter, sort exams | Catalog | MVP | Must | 46.5-2 | Functional, API |
| PUB-004 | Exam details & instructions pages | Public website | MVP | Must | 46.6-1 | UI |
| PUB-005 | Contact, Terms, Privacy pages | Public website | MVP | Must | — (content check) | UI |
| PUB-006 | Public certificate verification | Certificates | MVP | Must | 46.15-2 | Functional, Security |
| AUTH-001 | Registration with first name, last name (opt), email, mobile | Auth | MVP | Must | 46.1-1 | Functional, API |
| AUTH-002 | Duplicate email/mobile handling | Auth | MVP | Must | 46.1-2,3 | API |
| AUTH-003 | Email/mobile validation | Auth | MVP | Must | 46.1-4 | API, UI |
| AUTH-004 | Password-setup email with secure single-use expiring token | Auth | MVP | Must | 46.2-1..4 | Security, Email |
| AUTH-005 | Login with email or mobile + password | Auth | MVP | Must | 46.3-1,2 | Functional |
| AUTH-006 | Failed-login lockout | Auth | MVP | Must | 46.3-4 | Security |
| AUTH-007 | Session timeout, logout, concurrent session cap | Auth | MVP | Must | 46.3 | Session |
| AUTH-008 | Forgot/reset password | Auth | MVP | Must | 46.4-1..3 | Functional, Email |
| AUTH-009 | Change password | Auth | MVP | Must | §8.3 | Functional |
| AUTH-010 | CAPTCHA-ready architecture | Auth | MVP | Should | §7.2 | Code review |
| USER-001 | Dashboard widgets & states | Dashboard | MVP | Must | §9.3 | UI |
| USER-002 | Profile management | Dashboard | MVP | Must | U-07 | Functional |
| USER-003 | Attempt history & results list | Dashboard | MVP | Must | 46.14 | Functional |
| USER-004 | Purchase & payment history | Dashboard | P3 | Must | 46.19 | Payment |
| CAT-001 | Configurable categories/subcategories | Catalog | MVP | Must | 46.5-2 | Functional |
| CAT-002 | Subjects, tags, difficulty, language, exam type | Catalog | MVP | Must | §10.2 | Functional |
| EXAM-001 | Exam CRUD with all fields & validations | Exams | MVP | Must | 46.16-1,2 | Functional, API |
| EXAM-002 | Sections with defaults and overrides | Exams | MVP | Must | §11 | Scoring |
| EXAM-003 | Configuration precedence exam/section/question | Exams | MVP | Must | 46.13-2 | Scoring |
| EXAM-004 | Lifecycle with review, publish, close, archive | Exams | MVP | Must | 46.17-1..4 | Functional |
| EXAM-005 | Exam versioning preserving historical attempts | Exams | MVP | Must | 46.17-3 | Regression, DB |
| EXAM-006 | Max attempts configuration | Attempts | MVP | Must | 46.6-3 | Functional |
| EXAM-007 | Result selection rule | Results | MVP | Should | §21.4 | Functional |
| EXAM-008 | Free exams attemptable without payment | Commerce | MVP | Must | 46.12-1 | Functional |
| QUESTION-001 | 10 question types with type handlers | Questions | MVP | Must | 46.13 | Scoring |
| QUESTION-002 | 2–6 configurable options | Questions | MVP | Must | §15 | Functional |
| QUESTION-003 | Per-question marks, negative, decimal, partial | Questions | MVP | Must | 46.13-1,4 | Scoring |
| QUESTION-004 | Question bank reuse across exams | Questions | MVP | Must | §31 | Functional |
| QUESTION-005 | Question versioning; historical attempts show original | Questions | MVP | Must | 46.17-3 | Regression |
| QUESTION-006 | Explanations/solution/reference/video with visibility | Questions | MVP | Must | 46.14-3 | Functional |
| QUESTION-007 | Media (image/audio/video) upload with validation | Media | MVP | Must | §32 | Security |
| QUESTION-008 | Math (LaTeX) rendering | Questions | MVP | Should | §32 | UI |
| IMPORT-001 | CSV template & upload | Import | MVP | Must | 46.18 | Functional |
| IMPORT-002 | Row-level validation & preview | Import | MVP | Must | 46.18-1 | Functional |
| IMPORT-003 | All-or-nothing default; optional valid-only | Import | MVP | Must | 46.18-2 | DB |
| IMPORT-004 | Import history & error report | Import | MVP | Must | 46.18-2 | Functional |
| ENGINE-001 | Server-authoritative countdown timer | Engine | MVP | Must | 46.10-1 | Timer |
| ENGINE-002 | Configurable timer warnings (10/5 default) | Engine | MVP | Must | 46.10-2 | Timer |
| ENGINE-003 | Auto-submit at expiry (client + server) | Engine | MVP | Must | 46.10-3,4 | Timer |
| ENGINE-004 | Navigation & palette with 5 states | Engine | MVP | Must | 46.7 | UI |
| ENGINE-005 | Answer change during exam | Engine | MVP | Must | 46.8-1 | Functional |
| ENGINE-006 | Answers immutable after submission | Engine | MVP | Must | 46.8-2 | Security, API |
| ENGINE-007 | Question & option randomization stored per attempt | Engine | MVP | Must | 46.13-3 | Randomization |
| ENGINE-008 | Auto-save with journal, retry, conflict handling | Engine | MVP | Must | 46.9 | Auto-save |
| ENGINE-009 | Network failure handling & recovery | Engine | MVP | Must | 46.9-2 | Network |
| ENGINE-010 | Multi-tab/device single active client | Engine | MVP | Must | EC-16/17 | Session |
| ENGINE-011 | Manual submit with confirmation summary | Engine | MVP | Must | 46.11-1 | Functional |
| ENGINE-012 | Duplicate submission prevention | Engine | MVP | Must | 46.11-2 | API |
| ENGINE-013 | Security deterrents (fullscreen, tab switch, copy) with logs | Engine | MVP | Should | §33.2 | Security |
| ENGINE-014 | Sectional timers / locked navigation | Engine | P2 | Could | OD-02 | Timer |
| RESULT-001 | Result metrics & formulas | Results | MVP | Must | 46.13-1 | Scoring |
| RESULT-002 | Section/subject/question-wise analysis | Results | MVP | Must | 46.14-1 | Functional |
| RESULT-003 | Result visibility modes | Results | MVP | Must | 46.14-1,2 | Functional |
| RESULT-004 | Scorecard PDF download | Results | MVP | Should | §35 | Functional |
| RESULT-005 | Answer-key correction & re-evaluation with revisions | Results | P2 | Should | §29 #15 | Scoring, Audit |
| CERT-001 | Certificate eligibility & issuance | Certificates | MVP | Must | 46.15-1 | Functional |
| CERT-002 | Certificate PDF & verification code/URL | Certificates | MVP | Must | 46.15-1,2 | Functional |
| CERT-003 | Revoke/restore & templates | Certificates | MVP | Should | 46.15-3 | Functional |
| ADMIN-001 | Admin dashboard | Admin | MVP | Must | A-01 | UI |
| ADMIN-002 | User management | Admin | MVP | Must | A-02..04 | Functional |
| ADMIN-003 | Configurable roles & permissions (RBAC) | RBAC | MVP | Must | 46.21 | Security |
| ADMIN-004 | Category/subject management | Admin | MVP | Must | A-07/08 | Functional |
| ADMIN-005 | Attempt management (force-submit, invalidate) | Admin | MVP | Should | A-24 | Functional |
| ADMIN-006 | Attempt time extension | Admin | P2 | Should | A-24 | Timer |
| ADMIN-007 | Notification templates & outbox | Notifications | MVP | Should | §40 | Email |
| ADMIN-008 | Audit logs | Audit | MVP | Must | §37 | Audit |
| ADMIN-009 | System configuration | Settings | MVP | Must | A-36 | Functional |
| REPORT-001 | User reports | Reports | MVP | Must | 46.20 | Functional |
| REPORT-002 | Exam & performance reports | Reports | MVP | Must | 46.20-1 | Functional |
| REPORT-003 | Question analysis (accuracy, difficult, skipped) | Reports | MVP | Should | §36 | Functional |
| REPORT-004 | CSV export | Reports | MVP | Must | 46.20-2 | Functional |
| REPORT-005 | Commercial reports | Reports | P3 | Must | §36 | Payment |
| PAY-001 | Orders for paid exams | Commerce | P3 | Must | 46.19-1 | Payment |
| PAY-002 | Provider-agnostic payment adapter | Commerce | P3 | Must | §34 | Integration |
| PAY-003 | Webhook verification & idempotency | Commerce | P3 | Must | 46.19-3 | Payment, Security |
| PAY-004 | Entitlements | Commerce | P3 | Must | 46.19-2 | Payment |
| PAY-005 | Refunds | Commerce | P3 | Must | 46.19-4 | Payment |
| PAY-006 | Coupons & discounts | Commerce | P3 | Should | §34 | Payment |
| PAY-007 | Invoices/receipts | Commerce | P3 | Should | §34 | Payment |
| PAY-008 | Reconciliation of missed webhooks | Commerce | P3 | Must | EC-29 | Payment |
| NOTIF-001 | Registration/setup/reset/changed emails | Notifications | MVP | Must | 46.2 | Email |
| NOTIF-002 | Result/certificate/announcement emails | Notifications | MVP | Should | §40 | Email |
| NOTIF-003 | Commerce emails | Notifications | P3 | Should | §40 | Email |
| SEC-001 | Password hashing, sessions, CSRF, headers | Security | MVP | Must | §33.1 | Security |
| SEC-002 | Rate limiting | Security | MVP | Must | §33.1 | Security |
| SEC-003 | Input validation, SQLi/XSS prevention | Security | MVP | Must | §33.1 | Security |
| SEC-004 | File upload security | Security | MVP | Must | §32 | Security |
| NFR-001 | Performance targets | NFR | MVP | Must | §44.1 | Performance |
| NFR-002 | Responsive & browser support | NFR | MVP | Must | §44.6/7 | Compatibility |
| NFR-003 | Accessibility WCAG 2.1 AA | NFR | MVP | Should | §44.5 | Accessibility |
| NFR-004 | Backup & recovery | NFR | MVP | Must | §44.8 | Ops |
| NFR-005 | Monitoring & logging | NFR | MVP | Must | §44.9 | Ops |

---

## 55. Priority Summary

| Priority | Requirements |
|---|---|
| **Must Have** | All MVP "Must" rows in §54: authentication, catalog, exam creation/lifecycle/versioning, question bank & 10 types, CSV import, exam engine (timer, navigation, answer change, randomization, auto-save, recovery, submission), scoring, results & visibility, certificates (basic), RBAC, user management, audit, settings, reports (basic) + export, security baseline, NFRs. P3 Musts: orders, adapter, webhooks, entitlements, refunds, reconciliation, commercial reports. |
| **Should Have** | CAPTCHA hook, result selection rule, LaTeX, scorecard PDF, security deterrents, certificate templates/revoke, attempt management actions, notification templates, question analysis, accessibility AA; P2: answer-key correction, time extension; P3: coupons, invoices, commerce emails. |
| **Could Have** | Sectional timers / locked navigation, XLSX export, full-text search, question approval workflow, option media, playback limits. |
| **Future** | Everything in §52, subscriptions, multi-tenant, leaderboards/ranking/percentile, subjective questions, native apps. |

No requirement has been removed; non-MVP items are assigned to P2, P3 or Future.

---

## 56. Appendices

### 56.1 Sample CSV (header + rows)

```csv
Question ID,Question Type,Question Text,Category,Subject,Section,Difficulty,Option A,Option B,Option C,Option D,Option E,Option F,Correct Answer,Marks,Negative Marks,Explanation,Media Reference,Tags,Status,Reason Text,Passage Code,Passage Text,Partial Marking,Solution,Selection Mode
GK-001,SINGLE_CHOICE,What is the capital of India?,SSC,General Awareness,General Awareness,EASY,Mumbai,New Delhi,Kolkata,Chennai,,,B,2,0.5,New Delhi is the capital.,,geography|capitals,ACTIVE,,,,N,,
QA-010,MULTIPLE_CHOICE,Which of the following are prime numbers?,,Quantitative Aptitude,Quantitative Aptitude,MEDIUM,2,4,7,9,11,,"A,C,E",2,0.5,,,primes,ACTIVE,,,,Y,,
GK-002,TRUE_FALSE,The Ganga is the longest river in India.,,General Awareness,General Awareness,EASY,,,,,,,TRUE,1,0.25,,,,ACTIVE,,,,N,,
QA-011,NUMERICAL,What is 15% of 80?,,Quantitative Aptitude,Quantitative Aptitude,EASY,,,,,,,12,2,0,,,,ACTIVE,,,,N,,
EN-001,FILL_BLANK,The opposite of 'ancient' is {{1}}.,,English,English,EASY,,,,,,,modern|new,1,0.25,,,,ACTIVE,,,,N,,
GK-003,MATCH_FOLLOWING,Match the states with their capitals.,,General Awareness,General Awareness,MEDIUM,Kerala::Thiruvananthapuram,Bihar::Patna,Odisha::Bhubaneswar,,,,AUTO,2,0.5,,,,ACTIVE,,,,Y,,
GI-001,ASSERTION_REASON,The Earth has seasons.,,General Intelligence,General Intelligence,MEDIUM,,,,,,,A,2,0.5,,,,ACTIVE,The Earth's axis is tilted.,,,N,,
EN-010,COMPREHENSION,What is the author's main concern?,,English,English,MEDIUM,Pollution,Education,Health,Economy,,,A,2,0.5,,,,ACTIVE,,P-ENV-1,"Cities are choking on smog...",N,,
GI-010,IMAGE_BASED,How many triangles are in the figure?,,General Intelligence,General Intelligence,HARD,8,10,12,14,,,C,2,0.5,,triangles.png,,ACTIVE,,,,N,,
```

### 56.2 Error Code Catalogue
`VALIDATION_ERROR` 422 · `UNAUTHENTICATED` 401 · `FORBIDDEN` 403 · `CSRF_INVALID` 403 · `NOT_FOUND` 404 · `RATE_LIMITED` 429 · `EMAIL_TAKEN` / `EMAIL_PENDING_ACTIVATION` / `MOBILE_TAKEN` 409 · `REGISTRATION_CLOSED` 403 · `INVALID_CREDENTIALS` 401 · `ACCOUNT_INACTIVE` 403 · `ACCOUNT_LOCKED` 423 · `TOKEN_INVALID` 400 · `TOKEN_EXPIRED` / `TOKEN_USED` 410 · `INVALID_CURRENT_PASSWORD` 400 · `EXAM_NOT_OPEN` / `MAX_ATTEMPTS_REACHED` 409 · `NOT_ENTITLED` 403 · `ATTEMPT_LOCKED` / `ATTEMPT_TIME_OVER` / `ATTEMPT_CLIENT_REPLACED` 409 · `RESULT_NOT_PUBLISHED` 403 · `EXAM_VALIDATION_FAILED` / `INVALID_STATE_TRANSITION` 409 · `IN_USE` 409 · `IMPORT_HAS_ERRORS` / `IMPORT_EXPIRED` 409 · `FILE_TOO_LARGE` 413 · `UNSUPPORTED_MEDIA` 415 · `ALREADY_ENTITLED` / `ORDER_NOT_PAYABLE` / `ALREADY_REFUNDED` 409 · `COUPON_INVALID` 422 · `INTERNAL_ERROR` 500 · `MAINTENANCE` 503.

### 56.3 System Settings Catalogue (defaults)
| Key | Default |
|---|---|
| `site.name` | "ExamPrep Portal" |
| `site.supportEmail` | support@example.com |
| `site.banner` | "" |
| `legal.terms`, `legal.privacy` | placeholder text |
| `auth.registrationOpen` | true |
| `auth.defaultCountryCode` | "+91" |
| `auth.maxFailedLogins` | 5 |
| `auth.lockMinutes` | 15 |
| `auth.setupTokenTtlHours` | 48 |
| `auth.resetTokenTtlMinutes` | 30 |
| `auth.sessionIdleMinutes` | 120 |
| `auth.sessionAbsoluteDays` | 7 |
| `auth.maxSessions` | 5 |
| `exam.requireReview` | true |
| `exam.saveGraceSeconds` | 15 |
| `question.minOptions` / `question.maxOptions` | 2 / 6 |
| `media.imageMaxMb` / `audioMaxMb` / `videoMaxMb` | 2 / 10 / 50 |
| `commerce.enabled` | false |
| `commerce.currency` | "INR" |
| `commerce.orderExpiryMinutes` | 30 |
| `commerce.seller` | name, address, GSTIN placeholders |

### 56.4 Reference Implementation Notes

The repository contains a complete reference implementation of this specification (see `README.md`). Where the build had to make a concrete choice, it is recorded here so that the document and the code stay consistent.

| Topic | Implementation decision | Section |
|---|---|---|
| Scope delivered | All MVP requirements; from Phase 2: answer-key correction (correct key / bonus / drop) with re-evaluation and result revisions, per-attempt time extension, tab-switch auto-submit policy, question difficulty & discrimination analytics, LaTeX rendering, option images; from Phase 3: orders, provider adapter with mock gateway, idempotent signed webhooks, reconciliation, entitlements, coupons, invoices, refunds, revenue reports. | §49–§51 |
| Not yet implemented | Sectional timers / section-locked navigation (OD-02), native XLSX export (CSV with BOM is provided, OD-21), signed CDN media URLs, real payment provider adapter (OD-22), subscriptions, leaderboards. | §48, §52 |
| `commerce.enabled` | Defaults to **true** in the reference build so the mock gateway can be demonstrated end-to-end. Production must either plug in a real provider or switch it off until Phase 3 launch. | §56.3 |
| Live vs versioned exam fields | Live (apply immediately, audited): name, description, category, type, language, difficulty, free/paid & price, max attempts, start/end dates, featured/listed, tags, result visibility mode and date, show-answers, explanation visibility, result-selection rule. Versioned (require re-publish): duration, instructions, sections, question mapping and mark overrides, marking/negative/partial/rounding rules, randomization, timer warnings, auto-save interval, security, passing and certificate criteria. | §13.3 |
| Explanation visibility `AFTER_RESULT_PUBLISH` | Explanations appear only after an explicit publication event (manual "Publish results" or the scheduled date), even when scores are visible immediately – letting teams release scores first and solutions later. `WITH_RESULT` shows them together with the result. | §27 |
| Result API when hidden | `GET /attempts/:id/result` returns 200 with `visibility.visible = false` and no scores (simpler client handling); the question-review endpoint returns 403 `RESULT_NOT_PUBLISHED`. | §39.4 |
| Password hashing | bcrypt (cost 12, pure-JS for portability). Argon2id remains the recommended upgrade path. | §6.4 |
| Background jobs | In-process scheduler guarded by PostgreSQL transaction-scoped advisory locks (safe with multiple replicas). | §53 |
| Certificates & invoices | PDFs are rendered on demand from frozen database records (no file storage). | §28 |
| Accessibility | Form labels are programmatically associated with controls; hints/errors linked via `aria-describedby`; palette states carry text labels and shapes, not only colour. | §44.5 |

---
*End of document.*


