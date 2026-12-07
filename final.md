# SARGS — Master Reference Document

**Product:** SARGS (Staff Academic Records & Governance System)
**Institution:** St. Peter's Engineering College
**Governing document:** SARGS Governance Full Rulebook v1.0 (25 June 2026)
**Codebase:** `d:\ITHub\sargs-master\sargs-master\` — branch `master`
**Document date:** November 2026
**Current rulebook compliance:** ~58–61%

This document is the single master reference for the SARGS project: architecture, database, credentials, roles, routes, server functions, features, tests, demo, setup, backlog, known issues, and repository. Every fact below was taken from the codebase, the migrations, and the audit reports in `.agents/tasks/compliance-audit/`.

---

## Section 1: Project Overview

### What SARGS is

SARGS is a college governance platform that digitizes the full staff-records and academic-governance lifecycle of an engineering college: faculty onboarding and profile verification, a private document vault, teaching assignments with course-file governance, leave and ticket workflows, faculty exit with handover, role-based access control, and a full audit trail. It replaces spreadsheet- and paper-driven record keeping with an auditable, approval-routed system aligned to NAAC/NBA/AICTE/JNTUH compliance requirements.

- **Institution:** St. Peter's Engineering College (seeded as institution code `SPEC`, with a `vacation_gating: warning` policy config).
- **Governing document:** SARGS Governance Full Rulebook v1.0 (25 June 2026) — the source of truth for every feature, permission, and workflow.
- **Compliance status:** The initial audit measured ~52% rulebook coverage. After two hardening cycles (13 bug fixes + a 13-finding upload/view/RBAC audit), the estimate is **~58–61%**.

### Tech stack

| Component | Technology |
|---|---|
| UI framework | React 19 + TanStack Start (SSR) |
| Routing | TanStack Router (file-based, `src/routes/`) |
| Server functions | `createServerFn` (TanStack Start) |
| Validation | Zod v3 |
| Auth | Supabase Auth (JWT access tokens, refresh sessions, admin API) |
| Database | Supabase Postgres 17.11 (project `rysazcbxlsfruqzurssk`, region ap-south-1) |
| File storage | Supabase Storage — private bucket `sargs-documents` |
| Styling | Tailwind CSS v4 + Radix UI primitives + shadcn-style components |
| Charts | Recharts |
| Forms | React Hook Form + @hookform/resolvers |
| Runtime / package manager | Bun |
| Build | Vite 7 |
| Deployment | Cloudflare Workers (`@cloudflare/vite-plugin` ^1.25.5) |
| Testing | Vitest 5 (unit + live-Supabase integration tests) |

---

## Section 2: Architecture

### High-level flow

```
Browser (React 19, TanStack Router)
   │
   ├── client-side Supabase session (anon/publishable key, RLS-enforced)
   │      used for: storage upload of the file object, some page loads
   │
   ▼
TanStack Start SSR (Vite build: client + SSR environments)
   │
   ├── createServerFn endpoints (src/features/**/**.functions.ts)
   │      every endpoint runs the requireSupabaseAuth middleware
   │      middleware verifies the Supabase JWT and attaches context:
   │        { userId, supabase (user-scoped client) }
   │
   ├── requireSupabaseAuth  →  Supabase Auth (JWT validation)
   │
   ├── supabaseAdmin (service-role client, server-side only)
   │      → Supabase Postgres (RLS bypassed, trusted server context)
   │      → Supabase Storage  (bucket: sargs-documents, private)
   │
   └── Audit: every privileged action inserts a row into public.audit_log
```

**Deployment:** the app builds with Vite to a Cloudflare Workers target via `@cloudflare/vite-plugin` (`bun run build` produces both client and SSR bundles; `.wrangler/` is the local Workers state directory, gitignored).

### Auth flow

1. User signs in on `/login` via the Supabase JS client (`supabase.auth.signInWithPassword`).
2. Supabase returns a short-lived JWT access token and a server-tracked refresh session.
3. Every server function runs the `requireSupabaseAuth` middleware (`src/integrations/supabase/auth-middleware.ts`), which validates the JWT and provides `context.userId` plus a user-scoped Supabase client.
4. Server functions then call the internal helper `getRoleAndDept(userId)` which reads `user_roles` and returns `{ primaryRole, roleList, hodDeptId, hodDeptCode, facultyDeptId }`.
5. The browser also keeps a cookie-based token sync (`src/integrations/supabase/auth-cookie.ts`). B-07 hardening: the client cookie now sets `SameSite=Strict` (+ `Secure` on https), and a server function (`auth-cookie-server.ts`) re-sets the cookie with the full `HttpOnly; SameSite=Strict; Secure` triple via a `Set-Cookie` response header. The initial client write is not HttpOnly until that server round-trip completes — a full fix requires an SSR login flow (future work).

### Storage flow (general document repository)

1. Client uploads the file object to the private `sargs-documents` bucket (RLS-governed; staff roles may insert).
2. Client calls the `createDocumentRecord` server function with `storagePath, fileName, fileSize, mimeType, title, description, category, department, regulation`.
3. The server function re-validates the MIME type against `MIME_ALLOWLIST`, enforces the 20 MB cap, runs `scanFileForMalware` (placeholder scanner), downloads the stored object and computes a server-side SHA-256 hash (`crypto.subtle.digest`), and deletes the orphaned storage object on any rejection.
4. It inserts the `documents` row with `status: 'pending_hod'`, a `document_approvals` trail row (`submitted`, `draft → pending_hod`), and an `audit_log` row (`document.upload`).
5. Viewing/downloading goes through `generateDocumentSignedUrl` (RBAC-checked, 300-second signed URL) with the download written to `audit_log` as `document.download`.

### RLS posture

- Row Level Security is enabled on **every** public table (all 28 — see Section 3).
- Anon (unauthenticated) access returns 0 rows or an error on all core tables — verified live by `rls-enforcement.test.ts` (21 tests).
- The **service role key** bypasses RLS and is used only inside server functions (`src/integrations/supabase/client.server.ts`); it is never shipped to the browser.
- The **anon/publishable key** is the browser key; all client reads are RLS-enforced.

---

## Section 3: Database

### Project details

| Field | Value |
|---|---|
| Project name | sargs-governance |
| Project ID / ref | `rysazcbxlsfruqzurssk` |
| API URL | `https://rysazcbxlsfruqzurssk.supabase.co` |
| Region | ap-south-1 (Mumbai) |
| Postgres version | 17.11 |
| DB host | `db.rysazcbxlsfruqzurssk.supabase.co` |
| Pooler connection string | `postgresql://postgres.rysazcbxlsfruqzurssk@aws-0-ap-south-1.pooler.supabase.com:5432/postgres` |
| Status | ACTIVE_HEALTHY |
| Storage bucket | `sargs-documents` — **private** (`public: false`) |

### Enum types

**`app_role`** — `super_admin`, `principal`, `dean`, `hod`, `faculty`, `admin_staff`, `iqac_coordinator`, `student`

**`doc_status`** — `draft`, `pending_hod`, `pending_dean`, `pending_principal`, `approved`, `locked`, `rejected`

**`doc_category`** — `academic`, `student_records`, `faculty_records`, `accreditation`, `administrative`, `research`, `infrastructure`, `compliance`

Status fields on other tables are enforced with CHECK constraints (documented per table below).

### Storage bucket: `sargs-documents`

- Private bucket (created in the base migration, `public: false`).
- Allowed MIME types (from `src/features/governance/file-security.ts` `MIME_ALLOWLIST`): `application/pdf`, `image/jpeg`, `image/png`, `image/gif`, `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `application/vnd.ms-excel`, `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
- App-enforced size limit: **20 MB** (Zod `max(20 * 1024 * 1024)` on every upload server function; Supabase platform default storage limit is 50 MB per object).
- Storage RLS: authenticated users can insert/read objects in the bucket; object owners (or super_admin/principal via the earlier policy set) can update/delete; the later `20261024000000_storage_policies.sql` adds simpler blanket insert/read policies and owner-scoped delete.

### Tables (28)

#### `institutions`
Institution master. Columns: `id UUID PK`, `name TEXT NOT NULL`, `code TEXT NOT NULL UNIQUE`, `policy_config JSONB DEFAULT '{}'`, `created_at/updated_at TIMESTAMPTZ`. Seeded with St. Peter's Engineering College (`SPEC`). RLS: select for all authenticated; manage for super_admin/principal.

#### `departments`
Department master. Columns: `id UUID PK`, `code TEXT NOT NULL UNIQUE`, `name TEXT NOT NULL`, `description TEXT`, `institution_id UUID → institutions`, `created_at/updated_at`. Seeded: CSE, ECE, EEE, MECH, CIVIL, IT, AIML, MBA, HS, ADMIN. RLS: select for all authenticated; manage for super_admin/principal.

#### `profiles`
One row per auth user. Columns: `id UUID PK → auth.users ON DELETE CASCADE`, `full_name TEXT NOT NULL`, `email TEXT NOT NULL`, `department TEXT` (code), `department_id UUID → departments`, `employee_id TEXT` (UNIQUE since the B-09 migration), `phone TEXT`, `avatar_url TEXT`, `status TEXT NOT NULL DEFAULT 'active' CHECK (active|disabled)`, `last_login TIMESTAMPTZ`, `created_by UUID`, `institution_id UUID → institutions`, `created_at/updated_at`. RLS: select for all authenticated; update self; super_admin all; privileged (super_admin/principal/dean/hod) update via `profiles_update_privileged`.

#### `user_roles`
Multi-role assignments with department scope. Columns: `id UUID PK`, `user_id UUID NOT NULL → auth.users`, `role app_role NOT NULL`, `department TEXT`, `department_id UUID → departments`, `created_at`, plus `created_by` (set by `updateUserRoles`), `UNIQUE (user_id, role, department)`. RLS: select self / super_admin / principal; manage super_admin.

#### `system_settings`
KV configuration. Columns: `key TEXT PK`, `value JSONB NOT NULL`, `updated_at`, `updated_by UUID`. Seeded keys: `academic_year` = `"2025-2026"`, `institution_name`, `enforce_2fa` = false, `password_min_length` = 8, `allow_public_signup` = true. RLS: select authenticated; manage super_admin/principal.

#### `faculty_profiles`
Extended staff record (1:1 with profiles). Columns: `id UUID PK → profiles`, `jntuh_id TEXT UNIQUE`, `aicte_id TEXT UNIQUE`, `pan TEXT`, `aadhaar TEXT`, `passport TEXT`, `date_of_joining DATE`, `date_of_joining_dept DATE`, `designation TEXT`, `employment_type TEXT`, `probation_period_months INT DEFAULT 12` (plus a text `probation_period` from the extended-fields migration), `confirmation_date DATE`, `appointment_order_number TEXT`, `pay_scale TEXT`, `reporting_to_id UUID → profiles`, `teaching/industry/research_experience_years NUMERIC`, `status TEXT NOT NULL DEFAULT 'Invited'` with CHECK over Invited/Onboarding/Active/On Leave/Notice Period/Suspended/Exited/Retired/Transferred/Inactive (+ legacy lowercase variants), `exit_notice_submitted_date DATE`, `proposed/approved_last_working_date DATE`, `actual_release_date DATE`, personal fields (`date_of_birth`, `gender`, `nationality`, `father_name`, `mother_name`, `personal_email`, `alternate_mobile`, `present_address`, `emergency_contact_name/phone`), administrative IDs (`biometric_id`, `ugc_vidwan_id`, `orcid_id`, `scopus_id`, `google_scholar_id`), timestamps. RLS: select authenticated; owner-or-admin manage.

#### `qualifications`
Education records. Columns: `id UUID PK`, `faculty_id UUID NOT NULL → faculty_profiles`, `level TEXT NOT NULL` (UG/PG/Ph.D.), `degree TEXT NOT NULL`, `specialization`, `institution`, `university`, `start_year INT`, `end_year INT`, `percentage_cgpa NUMERIC`, `register_number TEXT`, `mode TEXT DEFAULT 'Regular'`, `certificate_storage_path TEXT`, `status TEXT NOT NULL DEFAULT 'Not Provided'` CHECK (Not Provided/Submitted/Verified/Returned for Correction/Expired), `verifier_comment`, `created_at`. RLS: select authenticated; owner-or-admin manage.

#### `employment_history`
Prior jobs. Columns: `id`, `faculty_id UUID → faculty_profiles`, `company_name TEXT NOT NULL`, `designation TEXT NOT NULL`, `from_date DATE NOT NULL`, `to_date DATE`, `employment_type TEXT`, `responsibilities TEXT`, `relieving_cert_path TEXT`, `status` (same CHECK family), `verifier_comment`, `created_at`. RLS: select authenticated; owner-or-admin manage.

#### `faculty_documents`
Faculty vault documents. Columns: `id`, `faculty_id UUID → faculty_profiles`, `category TEXT NOT NULL` (Identity/Regulatory/Education/Employment/Service/Exit), `name TEXT NOT NULL`, `storage_path TEXT NOT NULL`, `file_name`, `file_size`, `mime_type`, `uploaded_by UUID`, `verification_status TEXT` CHECK (Not Provided/Submitted/Verified/Returned for Correction/Expired), `verifier_comment`, `expires_at DATE`, `created_at`. RLS: select authenticated; owner-or-admin manage.

#### `documents`
General repository. Columns: `id UUID PK`, `title TEXT NOT NULL`, `description TEXT`, `category doc_category NOT NULL`, `subcategory TEXT`, `department TEXT`, `academic_year TEXT`, `regulation TEXT` (R20/R22/R25), `tags TEXT[]`, `storage_path TEXT NOT NULL`, `file_name TEXT NOT NULL`, `file_size BIGINT`, `mime_type TEXT`, `file_hash TEXT` (SHA-256, tamper detection), `version INT NOT NULL DEFAULT 1`, `status doc_status NOT NULL DEFAULT 'draft'`, `uploaded_by UUID NOT NULL → auth.users`, `current_approver UUID`, `expires_at DATE`, timestamps. Indexes on category, status, department, uploaded_by. RLS: select authenticated; insert for staff roles with `uploaded_by = auth.uid()`; update owner/hod/dean/principal/super_admin; **delete** restricted by the B-10 migration to super_admin/principal **and** `status NOT IN ('approved','locked')`.

#### `document_approvals`
Approval trail for documents. Columns: `id`, `document_id UUID NOT NULL → documents`, `actor_id UUID NOT NULL`, `action TEXT NOT NULL` (submitted/approved/rejected/locked), `from_status doc_status`, `to_status doc_status`, `comment TEXT`, `created_at`. RLS: select authenticated; insert with `actor_id = auth.uid()`.

#### `audit_log`
Immutable action log. Columns: `id UUID PK`, `actor_id UUID → auth.users`, `action TEXT NOT NULL`, `entity_type TEXT NOT NULL` (**NOT NULL — bare inserts without it fail; always write via server functions**), `entity_id UUID`, `metadata JSONB`, `details` (used by `updateUserRoles`), `created_at`. No UPDATE/DELETE policies → effectively immutable. RLS: select for super_admin/principal/dean/iqac_coordinator or own entries (`actor_id = auth.uid()`); insert with `actor_id = auth.uid()`.

#### `compliance_deadlines`
NAAC/NBA/AICTE/JNTU deadline tracking. Columns: `id`, `title TEXT NOT NULL`, `authority TEXT NOT NULL` (NAAC/NBA/AICTE/JNTU), `category doc_category NOT NULL`, `due_date DATE NOT NULL`, `notes`, `created_at`. Seeded with AQAR, AICTE EOA, NBA SAR, JNTU affiliation entries (later re-seeded; one migration clears the table). RLS: select authenticated; manage super_admin/principal/iqac_coordinator.

#### `courses`
Course master. Columns: `id UUID PK`, `code TEXT NOT NULL UNIQUE`, `name TEXT NOT NULL`, `regulation TEXT`, `credits NUMERIC`, `type TEXT DEFAULT 'Theory'` (Theory/Laboratory), `syllabus_version TEXT`, `created_at`. Seeded: CS301T/CS301L (DBMS), CS302T (DAA), CS303T/CS303L (Networks), CS401T (ML), CS402T (Cloud), all R22. RLS: select authenticated; manage super_admin/principal.

#### `teaching_assignments`
Who teaches what. Columns: `id UUID PK`, `faculty_id UUID NOT NULL → profiles`, `course_id UUID NOT NULL → courses ON DELETE RESTRICT`, `academic_year TEXT NOT NULL`, `semester TEXT NOT NULL`, `sections TEXT[] NOT NULL`, `year_of_study TEXT[] NOT NULL`, `workload_hours NUMERIC DEFAULT 0`, `ownership TEXT NOT NULL DEFAULT 'Primary'` CHECK (Primary/Co-Faculty/Substitute/Reviewer), `start_date/end_date DATE`, `status TEXT DEFAULT 'active'` CHECK (active/inactive), `created_at`. RLS: select authenticated; manage owner or senior roles.

#### `course_file_templates`
Checklist templates. Columns: `id UUID PK`, `name TEXT NOT NULL`, `type TEXT NOT NULL` CHECK (Theory/Laboratory), `academic_year TEXT NOT NULL`, `regulation TEXT`, `is_active BOOLEAN DEFAULT true`, `created_at`. Seeded: Standard Theory Template and Standard Lab Template (2026-2027, fixed UUIDs `7777…` / `8888…`). RLS: select authenticated; manage super_admin/principal/iqac_coordinator.

#### `course_file_template_items`
Checklist line items. Columns: `id`, `template_id UUID → course_file_templates`, `code TEXT NOT NULL` (A1…C12), `section TEXT NOT NULL` (Section A/B/C), `document_name TEXT NOT NULL`, `requirement TEXT DEFAULT 'Mandatory'` CHECK (Mandatory/Conditional/Configurable), `instructions TEXT`, `allowed_file_types TEXT[] DEFAULT '{"pdf"}'`, `max_file_size_mb NUMERIC DEFAULT 10`, `is_active BOOLEAN DEFAULT true`, `created_at`. Seeded: 23 Theory items (A1–A4, B1–B8, C1–C12) and 17 Lab items (A1–A4, B1–B4, C1–C9). RLS: select authenticated; manage admin/iqac.

#### `course_files`
Per-assignment course-file tracker. Columns: `id`, `assignment_id UUID NOT NULL → teaching_assignments`, `template_id UUID NOT NULL → course_file_templates`, `status TEXT DEFAULT 'Not Started'` CHECK (Not Started/Draft/Submitted/Under Review/Partially Returned/Returned/Approved/Locked/Archived), `submitted_at`, `approved_at`, `approved_by UUID → profiles`, `created_at`. Auto-created by `createAssignment` with the template matching the course type. RLS: select and manage for all authenticated (server functions enforce the real RBAC).

#### `course_file_evidence`
Uploaded checklist evidence with version history. Columns: `id`, `course_file_id UUID NOT NULL → course_files`, `template_item_id UUID NOT NULL → template_items`, `storage_path TEXT NOT NULL`, `file_name TEXT NOT NULL`, `file_size BIGINT`, `uploaded_by UUID NOT NULL → profiles`, `status TEXT DEFAULT 'Submitted'` CHECK (Submitted/Verified/Returned for Correction), `comments TEXT`, `version INT DEFAULT 1`, `created_at`. `submitEvidenceFile` computes `version = max(previous) + 1` so prior versions are preserved.

#### `leave_requests`
Leave workflow. Columns: `id`, `faculty_id UUID NOT NULL → profiles`, `leave_type TEXT NOT NULL`, `from_date/to_date DATE NOT NULL`, `half_day BOOLEAN`, `total_days NUMERIC NOT NULL`, `reason TEXT NOT NULL`, `attachment_path TEXT`, `academic_continuity_plan JSONB`, `status TEXT DEFAULT 'Draft'` CHECK (Draft/Submitted/Under HOD Review/Returned/Approved/Rejected/Availed/Cancelled) — plus `Cancellation Requested` used by `cancelLeave`, `current_approver_role app_role DEFAULT 'hod'`, `created_at`. RLS: select authenticated; manage owner or senior roles.

#### `tickets`
Support tickets. Columns: `id`, `ticket_number TEXT NOT NULL UNIQUE` (format `TKT-XXXXXX`), `faculty_id UUID NOT NULL`, `category TEXT` CHECK (Payroll/Leave/Identity/Regulatory/Timetable/Course File/Infrastructure/Certificates/Grievance/Other), `subject`, `description`, `priority TEXT DEFAULT 'Medium'` CHECK (Low/Medium/High/Critical), `is_confidential BOOLEAN`, `assigned_department TEXT` CHECK (Accounts/HR/IT/IQAC/Exam Branch/Infrastructure/Other), `status TEXT DEFAULT 'Open'` CHECK (Open/Acknowledged/Assigned/In Progress/Waiting for Faculty/Waiting for Department/Resolved/Closed/Reopened), `created_at`.

#### `ticket_messages`
Ticket conversation. Columns: `id`, `ticket_id UUID NOT NULL → tickets`, `sender_id UUID NOT NULL`, `message TEXT NOT NULL`, `is_internal BOOLEAN` (internal notes hidden from the requester), `attachment_path TEXT`, `created_at`.

#### `exit_requests`
Faculty exit lifecycle. Columns: `id`, `faculty_id UUID NOT NULL`, `request_type TEXT` CHECK (Resignation/Retirement/End of Contract/Transfer/Termination/Long-term Separation/Other), `notice_submitted_date DATE DEFAULT CURRENT_DATE`, `proposed_last_working_date DATE NOT NULL`, `approved_last_working_date DATE`, `actual_release_date DATE`, `reason_category TEXT`, `faculty_statement TEXT`, `resignation_letter_path TEXT`, `status TEXT DEFAULT 'Draft'` CHECK (Draft/Submitted/HOD Review/Returned/Recommended/Under Final Approval/Notice Period/Clearance Pending/Released/Archived), `created_at`.

#### `handover_tasks`
Nine handover areas per exit. Columns: `id`, `exit_request_id UUID NOT NULL → exit_requests`, `area TEXT` CHECK (Teaching/Course Files/Assessment/Students/Laboratory/Department/Club/IT/Finance-HR), `task_description TEXT NOT NULL`, `assigned_owner_id UUID`, `status TEXT DEFAULT 'Pending'` CHECK (Pending/Completed/Approved), `completed_at`, `verifier_comment`, `created_at`. `initiateExit` auto-generates all 9.

#### `clubs` / `club_memberships`
Minimal club support. `clubs`: `id`, `department_id UUID → departments`, `name`, `description`, `created_at`. `club_memberships`: `id`, `club_id → clubs`, `user_id → profiles`, `role TEXT` CHECK (Coordinator/Student Leader/Member), `created_at`, `UNIQUE (club_id, user_id)`. No event tables exist yet (Section 15 gap).

#### `approval_actions`
Common workflow audit. Columns: `id`, `entity_type TEXT` CHECK (course_file/leave/ticket/exit), `entity_id UUID NOT NULL`, `actor_id UUID NOT NULL → profiles`, `action TEXT` (submit/approve/reject/return/lock/reopen/forward/cancellation_requested), `comment TEXT`, `attachment_path TEXT`, `created_at`. No `from_status`/`to_status` columns yet (rulebook WF-002 gap).

#### `notifications`
In-app notifications. Columns: `id`, `user_id UUID NOT NULL`, `title`, `message`, `read BOOLEAN`, `link TEXT`, `created_at`. RLS: owner select/update; insert for authenticated.

### All 11 migrations, in version order

| # | Version / file | What it does |
|---|---|---|
| 1 | `20250101000001_employee_id_unique.sql` | B-09 fix: idempotent UNIQUE constraint on `profiles.employee_id`. |
| 2 | `20250101000002_restrict_approved_doc_delete.sql` | B-10 fix: replaces `docs_delete_admin` so DELETE on `documents` requires super_admin/principal **and** `status NOT IN ('approved','locked')`. |
| 3 | `20260430164514_…` (base) | Creates `app_role`/`doc_status`/`doc_category` enums; `profiles`, `user_roles`, `documents`, `document_approvals`, `audit_log`, `compliance_deadlines`; `has_role`/`get_primary_role`/`touch_updated_at`/`handle_new_user` functions + triggers; enables RLS with the first policy set; creates the private `sargs-documents` bucket and storage policies; seeds 4 compliance deadlines. |
| 4 | `20260430164544_…` | Hardening: REVOKEs on `has_role`/`get_primary_role`/`handle_new_user`/`touch_updated_at` from PUBLIC/anon; grants `has_role`/`get_primary_role` to authenticated. |
| 5 | `20260430164612_…` | Drops `v_users_admin` view; re-grants execute on role helpers; **clears `compliance_deadlines`** (removes the seeded rows). |
| 6 | `20260430171054_…` | Creates `departments` (seeded 10) ; adds `status`/`last_login`/`created_by`/`department_id` to profiles and `department_id` to user_roles; creates `can_create_role()`; adds `profiles_update_privileged`; creates `system_settings` (5 seeded keys); upgrades `handle_new_user`; creates the `v_users_admin` admin view. |
| 7 | `20260430171116_…` | Re-run of the revocation hardening (revoke from PUBLIC/anon, recreate `touch_updated_at`, drop `v_users_admin`, grant `can_create_role` to authenticated). |
| 8 | `20260501040459_…` | Revoke/grant housekeeping on `has_role`, `get_primary_role`, `can_create_role`. |
| 9 | `20260620000000_sargs_enhancements.sql` | The big SARGS schema: `institutions` (seeds SPEC); `faculty_profiles`, `qualifications`, `employment_history`, `faculty_documents`, `courses` (seeded 7), `teaching_assignments`, `course_file_templates` + items (seeded Theory 23 / Lab 17), `course_files`, `course_file_evidence`, `leave_requests`, `tickets`, `ticket_messages`, `exit_requests`, `handover_tasks`, `clubs`, `club_memberships`, `approval_actions`, `notifications`; enables RLS on all of them with the `auth_select_*`/owner-or-admin policy set; final `handle_new_user` version that also creates the faculty_profiles row. |
| 10 | `20260621000000_extended_profile_fields.sql` | Adds all personal/identity/administrative fields to `faculty_profiles`; relaxes the status CHECK to accept both casings; adds `register_number`/`mode` to qualifications; `actual_release_date` to exit_requests; `read` to notifications; `is_active` to template items; `regulation` to templates; normalizes demo statuses. |
| 11 | `20261024000000_storage_policies.sql` | Simpler storage policies on `storage.objects` for `sargs-documents`: authenticated insert/read, owner-scoped delete. |

### DB functions and triggers (from migrations)

| Function / trigger | Purpose |
|---|---|
| `has_role(_user_id, _role)` | SECURITY DEFINER role membership check; used by every RLS policy. |
| `get_primary_role(_user_id)` | Returns the highest-priority role for a user (ordering 1–8). |
| `can_create_role(_creator, _target_role)` | Enforces the creation hierarchy: super_admin → any; principal → dean/hod/faculty/admin_staff/iqac_coordinator/student; dean → hod/faculty/student; hod → faculty/student; else false. |
| `touch_updated_at()` + `trg_*_updated` triggers | Maintain `updated_at` on profiles, documents, departments. |
| `handle_new_user()` + `on_auth_user_created` trigger on `auth.users` | On signup: inserts the `profiles` row (with department/institution/created_by from metadata), a default `user_roles` row (metadata role or `faculty`), and a `faculty_profiles` row (`Invited`, default designation Assistant Professor). |

---

## Section 4: Credentials & Environment Variables

### Supabase access

| Item | Value |
|---|---|
| Project ID / ref | `rysazcbxlsfruqzurssk` |
| Project URL | `https://rysazcbxlsfruqzurssk.supabase.co` |
| Personal Access Token (PAT, for CLI / Management API) | `sbp_fcc249df3b4fcad26a1cb05a258c253364839773` |
| Service role key | stored in `.env` as `SUPABASE_SERVICE_ROLE_KEY` — **never paste this value anywhere**; server-side only, bypasses RLS |
| Anon / publishable key | stored in `.env` as `SUPABASE_PUBLISHABLE_KEY` — browser key, RLS-enforced |

The PAT is used for `npx supabase login`, `supabase link --project-ref rysazcbxlsfruqzurssk`, and `supabase db push`. The service role key and anon key are deliberately referenced by variable name only in this document.

### Environment variables

| Variable | Description | Where used | Example / placeholder |
|---|---|---|---|
| `SUPABASE_URL` | Supabase project API URL | server functions, seed script | `https://rysazcbxlsfruqzurssk.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Anon key (RLS-enforced) | server + client bootstrap | `your_anon_key_here` |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key (bypasses RLS) | `client.server.ts`, seed script, integration tests | `your_service_role_key_here` |
| `VITE_SUPABASE_URL` | Client-side project URL | browser client | same as `SUPABASE_URL` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client anon key | browser client | `your_anon_key_here` |
| `VITE_SUPABASE_PROJECT_ID` | Project ref for client tooling | browser client | `rysazcbxlsfruqzurssk` |
| `DEMO_PASSWORD_SUPER_ADMIN` | superadmin@spec.edu.in password | `seed-demo.ts`, `users.functions.ts` (`requireEnv`) | set in `.env.local` |
| `DEMO_PASSWORD_PRINCIPAL` | principal@spec.edu.in password | same | `.env.local` |
| `DEMO_PASSWORD_DEAN` | dean@spec.edu.in password | same | `.env.local` |
| `DEMO_PASSWORD_HOD` | hod@spec.edu.in password | same | `.env.local` |
| `DEMO_PASSWORD_IQAC` | reserved for an IQAC demo account | documented; no seeded IQAC account yet | `.env.local` |
| `DEMO_PASSWORD_ADMIN` | reserved for an admin_staff demo account | documented; no seeded admin_staff account yet | `.env.local` |
| `DEMO_PASSWORD_FACULTY` | faculty@spec.edu.in password | same | `.env.local` |
| `DEMO_PASSWORD_STUDENT` | student@spec.edu.in password | same | `.env.local` |

Notes: `users.functions.ts` and `seed-demo.ts` read exactly six passwords (`SUPER_ADMIN`, `PRINCIPAL`, `DEAN`, `HOD`, `FACULTY`, `STUDENT`) via `requireEnv()`, which throws `Missing env var: <name>` at runtime when absent. The `IQAC` and `ADMIN` variables are reserved names for the two roles that do not yet have seeded demo accounts.

### Security rules

- `.env`, `.env.local`, and the whole `.agents/` directory (which contains reports with credentials) are **gitignored — never commit real keys**.
- Other gitignored paths: `node_modules/`, `dist/`, `.wrangler/`, `.tanstack/`, `*.local`, `.dev.vars`.
- The service role key must never appear in client-side code, browser bundles, or logs.
- After the B-06 fix there are no plain-text demo passwords in source code anywhere.

---

## Section 5: Roles & Permissions

### Role hierarchy

| Role | Level | Department scope | Who can create this role (`can_create_role`) | Key permissions |
|---|---|---|---|---|
| `super_admin` | 1 (Administration) | Institution-wide | (bootstrap only) | Everything: user/role management, all departments, templates, settings, audit, deletes |
| `principal` | 2 | Institution-wide | super_admin | Create dean/hod/faculty/admin_staff/iqac_coordinator/student; approve/reject anything; manage departments, settings, templates; reset passwords; disable users; delete documents |
| `dean` | 3 | Assigned departments (scoping **not yet enforced** — F-R5) | super_admin, principal | Create hod/faculty/student; approve leave ≤ 5 days, forward > 5 to principal; review course files; manage templates |
| `hod` | 4 | Own department only (enforced in server functions) | super_admin, principal, dean | Create faculty/student in own dept (**quota: max 10 active subordinates**, counted as `profiles.created_by = hod AND status = 'active'` in `adminCreateUser`, and enforced again when assigning the `hod` role in `updateUserRoles`); approve leave ≤ 2 days; review course-file evidence; verify profiles; manage assignments |
| `iqac_coordinator` | 5 | Institution-wide | super_admin, principal | Manage course-file templates and items; view all course files/documents; compliance deadlines |
| `admin_staff` | 6 | Administration | super_admin, principal | Read/verify vault documents; finalize exit releases; ticket handling |
| `faculty` | 7 | Own records only | super_admin, principal, dean, hod | Own profile, own course files, leave, tickets, exit requests; upload documents (self-scoped) |
| `student` | 8 | Own records only | super_admin, principal, dean, hod | Read-only view of own records; student guide dashboard |

Primary role resolution (`getRoleAndDept` and client `pickPrimary`): first match in order super_admin → principal → dean → hod → iqac_coordinator → admin_staff → faculty (client adds student as the last step). Client helpers: `canUpload(roles)` = any of faculty/hod/dean/principal/super_admin/admin_staff/iqac_coordinator; `canApprove(roles)` = any of hod/dean/principal/super_admin.

### Self-approval blocks (GOV-004)

| Workflow | Guard |
|---|---|
| Leave | `reviewLeave` throws if `leave.faculty_id === actorId` ("You cannot approve your own leave request") |
| Course-file evidence | `reviewEvidenceItem` throws if `evidenceCheck.uploaded_by === actorId` |
| Profile verification | `verifyProfileSection` throws if `data.facultyId === actorId` |
| Document approvals | General document approvals have **no self-approval guard** (known gap, AC-12 partial) |

### `getRoleAndDept(userId)`

Reads `user_roles` for the user and returns:
- `primaryRole` — highest-priority role (defaults to `faculty` when none of the privileged roles match),
- `roleList` — all role strings,
- `hodDeptId` / `hodDeptCode` — department UUID / code of the user's HOD role row (null when not HOD),
- `facultyDeptId` — department of the user's faculty role row.

### `canAccessCourseFile(actorId, primaryRole, hodDeptId, { facultyId, departmentId })`

Pure exported helper (F-R1). Returns true when:
1. `actorId === facultyId` (the owning faculty), or
2. `primaryRole` is `dean`, `principal`, `iqac_coordinator`, or `super_admin`, or
3. `primaryRole === 'hod'` and `departmentId !== null && hodDeptId !== null && departmentId === hodDeptId` (HOD of that exact department).

Used by `getCourseFileDetail` and `generateEvidenceSignedUrl`.

### `canAccessDocument(actorId, primaryRole, hodDeptId, hodDeptCode, doc)`

Pure exported helper (F-R3). Returns true when:
1. `doc.uploaded_by === actorId` (owner), or
2. `primaryRole` is `dean`, `principal`, `iqac_coordinator`, or `super_admin`, or
3. `primaryRole === 'hod'` and either the document's `department` code equals `hodDeptCode` **or** the uploader's department id (`uploadedByDept`, resolved from `profiles.department_id` in `generateDocumentSignedUrl`) equals `hodDeptId`.

---

## Section 6: All Routes

File-based routing under `src/routes/`. The `app.tsx` layout renders the sidebar (role-filtered `NAV`) and redirects unauthenticated visitors to `/login`.

### Public routes

| Path | File | Purpose | Roles | Key content / actions |
|---|---|---|---|---|
| `/` | `index.tsx` | Marketing landing page | Public | Hero, feature grid (Role-Based Access, Tamper-Proof Storage, Approval Workflows, 8 Document Domains, Full Audit Trail, Accreditation Intelligence, Smart Indexing, Deadline Alerts, Department Segmentation), CTA to login |
| `/login` | `login.tsx` | Sign-in | Public | Email/password form via Supabase Auth; redirects to `/app` |
| `/features` | `features.tsx` | Product feature tour | Public | Security / Governance / Intelligence feature sections |
| `/roles` | `roles.tsx` | Public role-hierarchy explainer | Public | The 8-tier role model |
| `/contact` | `contact.tsx` | Contact page | Public | Contact information |
| `/documents-architecture` | `documents-architecture.tsx` | Document architecture explainer | Public | The 8 document domains and control model |

### Authenticated app routes (`/app/*`)

| Path | File | Purpose | Roles (nav gate) | Key data / actions |
|---|---|---|---|---|
| `/app` | `app.index.tsx` | Role-specific dashboard | All | Stat cards per role (senior admin, HOD — dept-scoped pending/approved course-file counts after B-11, IQAC, admin_staff, faculty, student), recent activity feed, reminders/guides |
| `/app/profile` | `app.profile.tsx` | Faculty profile + document vault | All | Personal/employment/qualification/experience sections, upload vault docs (`uploadVaultDocument`), open vault docs (`generateVaultDocumentSignedUrl`), PAN/Aadhaar masking (unmask restricted to admin_staff/super_admin/principal — B-12), reviewer verify/return (`verifyProfileSection`) |
| `/app/course-files` | `app.course-files.tsx` | Course-file governance | faculty + staff (FACULTY_ROLES) | One card per assignment, Section A/B/C filter tabs, upload/replace/preview evidence via `generateEvidenceSignedUrl`, version history, reviewer approve/return per item (`reviewEvidenceItem`), "Declare & Lock Portfolio" (`finalizeCourseFileSubmission`) |
| `/app/leave` | `app.leave.tsx` | Leave requests | All | Submit leave with academic continuity plan, HOD dept-scoped approval panel (B-02), forward to dean for > 2 days, cancel approved leave, attachment upload (MIME/size guarded) |
| `/app/tickets` | `app.tickets.tsx` | Support tickets | All | Raise ticket (10 categories, 4 priorities, confidential flag), internal notes vs requester replies, forward to 7 departments, SLA badge, close/reopen; HOD view dept-scoped (B-03) |
| `/app/exit` | `app.exit.tsx` | Exit & handover | faculty (nav) + privileged views | Initiate exit (7 request types, statement, resignation letter), 9-area handover task tracking, HOD recommend/return, finalize release (admin), HOD view dept-scoped (B-04) |
| `/app/documents` | `app.documents.tsx` | General document repository | faculty + staff | Upload via client storage + `createDocumentRecord`, preview/download via `generateDocumentSignedUrl` + `logDocumentDownload`, delete via `deleteDocument` (blocked for approved/locked) |
| `/app/assignments` | `app.assignments.tsx` | Teaching assignments | ADMIN_ROLES (super_admin/principal/dean/hod) | Create assignment (HOD dept-scope validated, auto-creates course file with Theory/Lab template), list per department, delete |
| `/app/approvals` | `app.approvals.tsx` | Approval queue | ADMIN_ROLES | Pending course files (HOD dept-scoped), pending leave requests, exit requests; approve/return with comments |
| `/app/team` | `app.team.tsx` | Department team directory | ADMIN_ROLES | Team member list with roles/departments (implicit club visibility) |
| `/app/templates` | `app.templates.tsx` | Course-file template management | super_admin/principal/dean/iqac_coordinator | List templates, create template, add/toggle checklist items (`createTemplate`, `addTemplateItem`, `toggleTemplateItem`) |
| `/app/compliance` | `app.compliance.tsx` | Compliance deadlines | super_admin/principal/dean/hod/iqac_coordinator | NAAC/NBA/AICTE/JNTU deadlines with color-coded urgency |
| `/app/audit` | `app.audit.tsx` | Audit log viewer | SENIOR_ROLES (super_admin/principal/dean) | Filter by action and date range |
| `/app/users` | `app.users.tsx` | User management | ADMIN_ROLES | Create user (role matrix mirrors `can_create_role`; HOD 10-account quota), enable/disable (`adminToggleUserStatus`), reset password (`adminResetPassword`) |
| `/app/roles` | `app.roles.tsx` | Role management | super_admin only | List users with roles via `listUsersWithRoles` (F-R4), assign role sets via `updateUserRoles` (B-08) |
| `/app/settings` | `app.settings.tsx` | Settings | All (sections role-scoped) | See below |

### Settings sub-routes / sections (`/app/settings`)

| Section | Who sees it | Contents |
|---|---|---|
| Profile | Everyone | Own profile basics |
| Departments | super_admin, principal | Department CRUD (add/delete) |
| Academic Year | super_admin, principal | `academic_year` system setting |
| Security | super_admin, principal | `enforce_2fa`, `password_min_length`, `allow_public_signup` toggles |
| System | super_admin | Institution name and system info |

---

## Section 7: All Server Functions

All functions use `createServerFn` with the `requireSupabaseAuth` middleware. Input schemas are Zod. `getRoleAndDept` resolves the caller's role where noted. Audit actions are written with the `audit_log` insert shown.

### Users / Auth (`src/features/users/users.functions.ts`)

| Function | Method | Input (Zod) | What it does | Who can call | Returns | Audit |
|---|---|---|---|---|---|---|
| `seedDemoAccounts` | POST | — | Creates or repairs the 6 demo users: resolves SPEC institution + dept map, creates/updates auth users with env-var passwords, upserts profiles/user_roles/faculty_profiles | super_admin only | `{ results: [{email, status}] }` | — |
| `adminCreateUser` | POST | `email (email, ≤255)`, `password (8–72)`, `full_name (2–100)`, `role (enum)`, `department_code?` | Calls `can_create_role` RPC; enforces HOD quota (max 10 active `profiles.created_by = caller`); creates the auth user with metadata, inserts the user_roles row, updates profile department/created_by | Anyone whose role is allowed to create the target role | `{ id }` | `create_user` (entity `user`) |
| `adminToggleUserStatus` | POST | `user_id (uuid)`, `status (active|disabled)` | Disables/enables a user: updates profiles.status and sets/ clears `ban_duration: '876000h'` on the auth user | super_admin or principal; cannot target self | `{ ok }` | `disable_user` / `enable_user` |
| `adminResetPassword` | POST | `user_id (uuid)`, `new_password (8–72)` | Resets the target's password via the admin API | super_admin or principal | `{ ok }` | `reset_password` |

### Profile & Documents (`governance.functions.ts`)

| Function | Method | Input | What it does | Who can call | Returns | Audit |
|---|---|---|---|---|---|---|
| `getFacultyProfile` | GET | `userId (uuid)` | Loads profile (+department), faculty record, qualifications, experience, vault documents; faculty-role actors may only fetch their own | Any authenticated (faculty: self only) | `{ profile, faculty, qualifications, experience, documents }` | — |
| `updateFacultyProfile` | POST | `userId`, `basic { full_name, phone? }`, `faculty { ~30 optional fields }` | Updates profiles + faculty_profiles (identity, service, personal, admin-ID fields) | Self, or super_admin/principal/dean/hod | `{ ok }` | `profile.update` (entity `faculty_profile`) |
| `addQualification` | POST | `facultyId`, `level`, `degree`, `specialization?`, `institution?`, `university?`, `start_year?`, `end_year?`, `percentage_cgpa?`, `certificate_storage_path?` | Inserts a qualification row with status `Submitted` | Any authenticated | inserted row | — |
| `addExperienceRecord` | POST | `facultyId`, `company_name (≥2)`, `designation`, `from_date`, `to_date?`, `employment_type?`, `responsibilities?` | Inserts an employment_history row with status `Submitted` | Any authenticated | inserted row | — |
| `verifyProfileSection` | POST | `facultyId`, `sectionType (qualification|experience|document)`, `sectionId`, `status (Verified|Returned for Correction)`, `comment?` | Verifies or returns a profile item; notifies the faculty | Reviewers (super_admin/principal/dean/hod); **self blocked** | `{ ok }` | — (notification) |
| `uploadVaultDocument` | POST | `facultyId`, `storagePath`, `fileName`, `fileSize (≤20MB)`, `mimeType`, `category`, `name` | MIME allowlist check + malware scan (orphan removed on failure), inserts a faculty_documents row with status `Submitted` | Any authenticated | inserted row | `faculty_doc.upload` |
| `createDocumentRecord` | POST | `storagePath`, `fileName`, `fileSize (≤20MB)`, `mimeType`, `title (≥3)`, `description?`, `category`, `department?`, `regulation?` | Server-side MIME/size/malware validation, server-computed SHA-256 (downloads the object), inserts the documents row at `pending_hod`, writes the approval trail and audit entry | Any authenticated | inserted document row | `document.upload` + `document_approvals` (`submitted`) |
| `deleteDocument` | POST | `documentId (uuid)` | Owner or super_admin/principal only; rejects approved/locked docs; removes the storage object and the row | Owner / super_admin / principal | `{ ok }` | `document.delete` |
| `generateDocumentSignedUrl` | POST | `documentId (uuid)`, `download?` | Resolves uploader dept, enforces `canAccessDocument`, returns a 300 s signed URL | Owner / reviewer roles / HOD of the doc's department | `{ signedUrl }` | `document.download` (when download) |
| `generateVaultDocumentSignedUrl` | POST | `documentId (uuid)`, `download?` | Owner, global reviewer (super_admin/principal/dean/admin_staff), or HOD in the owner's department; 300 s signed URL | As listed | `{ signedUrl }` | `faculty_doc.download` / `faculty_doc.view` |
| `logDocumentDownload` | POST | `documentId`, `documentTitle`, `signedUrlExpiry?` | Writes a download audit entry (belt-and-suspenders for client-initiated views) | Any authenticated | `{ ok }` | `document.download` |

### Assignments

| Function | Method | Input | What it does | Who | Returns | Audit |
|---|---|---|---|---|---|---|
| `getAssignments` | GET | `departmentId?` | Lists teaching assignments joined with profiles + courses; HOD scoped to `hodDeptId` (falls back to the passed department) | Any authenticated (HOD dept-scoped) | assignment rows | — |
| `createAssignment` | POST | `facultyId`, `courseId`, `academicYear`, `semester`, `sections[]`, `yearOfStudy[]`, `workloadHours`, `ownership (Primary|Co-Faculty|Substitute|Reviewer)` | Validates HOD department scope, inserts the assignment, auto-creates the matching `course_files` row (Theory/Lab template by course type), notifies the faculty | Any authenticated (HOD own dept only) | assignment row | — (notification) |
| `deleteAssignment` | POST | `id (uuid)` | Hard-deletes a teaching assignment | super_admin/principal/hod | `{ ok }` | — |

### Course Files

| Function | Method | Input | What it does | Who | Returns | Audit |
|---|---|---|---|---|---|---|
| `getMyCourseFiles` | GET | `userId (uuid)` | Faculty forced to own id; HOD must target faculty in own department (F-R2); dean/principal/super_admin unrestricted; resolves assignment ids → course files | Any (scoped) | course file rows | — |
| `getCourseFileDetail` | GET | `courseFileId (uuid)` | Loads course file + assignment + template, enforces `canAccessCourseFile` (F-R1 IDOR fix), returns template items (sorted by code) and evidence | Owner / reviewers / HOD of dept | `{ courseFile, items, evidence }` | — |
| `submitEvidenceFile` | POST | `courseFileId`, `templateItemId`, `storagePath`, `fileName`, `fileSize (≤20MB)`, `mimeType?` | MIME + malware checks (orphan cleanup), computes next version, inserts evidence, sets course file to `Draft` | Any authenticated (UI: faculty owner) | evidence row | `course_file.upload` |
| `reviewEvidenceItem` | POST | `evidenceId`, `status (Verified|Returned for Correction)`, `comments?` | Reviewer role check, **self-review blocked**, updates evidence status/comments, notifies the uploader | hod/dean/principal/iqac_coordinator/super_admin | `{ ok }` | — (notification) |
| `finalizeCourseFileSubmission` | POST | `courseFileId (uuid)` | Sets status `Submitted` + submitted_at, notifies the department HOD | Any authenticated (UI: owner) | `{ ok }` | — |
| `generateEvidenceSignedUrl` | POST | `evidenceId (uuid)`, `download?` | Resolves evidence → course file → assignment → faculty/dept, enforces `canAccessCourseFile`, 300 s URL (F-V1) | Owner / reviewers / HOD of dept | `{ signedUrl }` | `course_file.download` / `course_file.view` |

### Leave

| Function | Method | Input | What it does | Who | Returns | Audit |
|---|---|---|---|---|---|---|
| `submitLeave` | POST | `leaveType`, `fromDate`, `toDate`, `halfDay`, `totalDays`, `reason`, `attachmentPath?`, `continuityPlan[] { class, substituteFacultyId, timeSlot }` | Inserts the leave at `Submitted` with approver `hod`, writes an `approval_actions` submit row, notifies the department HOD | Any authenticated | leave row | `approval_actions` (submit) |
| `reviewLeave` | POST | `leaveId`, `action (approve|reject|forward)`, `comment?` — **comment required for reject** (Zod refine + server guard, B-01) | Routing: HOD approves ≤ 2 days else forwards to dean; dean approves ≤ 5 days else principal; principal/super_admin approve outright; reject sets `Rejected`; **self-approval blocked**; writes approval_actions + notifies applicant | hod/dean/principal/super_admin | `{ ok }` | `approval_actions` (action) |
| `cancelLeave` | POST | `leaveRequestId (uuid)` | Owner only, approved leaves only; sets `Cancellation Requested`, logs the action, notifies HOD | Owning faculty | `{ ok }` | `approval_actions` (cancellation_requested) |

### Tickets

| Function | Method | Input | What it does | Who | Returns | Audit |
|---|---|---|---|---|---|---|
| `raiseTicket` | POST | `category (10 enum values)`, `subject`, `description`, `priority (Low|Medium|High|Critical)`, `isConfidential` | Generates `TKT-XXXXXX`, inserts the ticket + first message; **confidential tickets notify only super_admin/principal with a redacted generic message (B-13); non-confidential notify the department HOD** | Any authenticated | ticket row | — (notification) |
| `replyTicket` | POST | `ticketId`, `message`, `isInternal (default false)` | Adds a message (internal note or requester-visible), notifies the other party | Any authenticated | message row | — |
| `forwardTicket` | POST | `ticketId`, `department (Accounts|HR|IT|IQAC|Exam Branch|Infrastructure|Other)` | Sets `assigned_department` + status `Assigned`, adds an internal trail message | Any authenticated | `{ ok }` | — |

### Exit & Handover

| Function | Method | Input | What it does | Who | Returns | Audit |
|---|---|---|---|---|---|---|
| `initiateExit` | POST | `requestType (7 values)`, `proposedLastWorkingDate`, `reasonCategory`, `facultyStatement`, `resignationLetterPath?` | Inserts the exit at `Submitted`, auto-generates the 9 handover tasks, notifies the HOD | Any authenticated (the exiting faculty) | exit row | — (notification) |
| `updateTaskStatus` | POST | `taskId`, `status (Pending|Completed|Approved)`, `comment?` | Updates a handover task, stamps completed_at | Any authenticated | `{ ok }` | — |
| `reviewExitRequest` | POST | `exitRequestId`, `action (recommend|approve|return)`, `comment?` | recommend → `Recommended`, approve → `Notice Period` (B-05: exact string matching the DB CHECK), return → `Returned`; disables the profile on Released/Archived | Reviewers | `{ ok }` | — |
| `finalizeExit` | POST | `exitRequestId`, `actualReleaseDate` | **Blocks release while any handover task is not Completed/Approved** (lists pending areas); sets `Released` + actual date, disables the profile, bans login for 876000h | super_admin/principal/admin_staff | `{ ok }` | `exit.finalize_release` |

### Roles

| Function | Method | Input | What it does | Who | Returns | Audit |
|---|---|---|---|---|---|---|
| `updateUserRoles` | POST | `targetUserId (uuid)`, `roles[] { role (8-role enum), department_id?, department? }` | Replaces the target's role set (delete + insert with `created_by`); permission matrix: super_admin any, principal (dean/hod/iqac_coordinator/admin_staff/faculty), dean (hod/faculty only); HOD-quota check when assigning the `hod` role (B-08) | super_admin/principal/dean | `{ success }` | `role_update` (entity `user_roles`) |
| `listUsersWithRoles` | GET | — | Lists every profile with its role array (F-R4: replaced direct anon reads on the roles page) | super_admin only | `[{ id, full_name, email, department, roles[] }]` | — |

### Templates (Settings for course files)

| Function | Method | Input | What it does | Who | Returns | Audit |
|---|---|---|---|---|---|---|
| `getTemplates` | GET | — | Lists course-file templates by academic year | Any authenticated | template rows | — |
| `createTemplate` | POST | `name (≥2)`, `type (Theory|Lab|Theory+Lab|Other)`, `academic_year`, `regulation?`, `is_active` | Inserts a template | super_admin/principal/dean/iqac_coordinator | template row | `template.create` |
| `getTemplateItems` | GET | `templateId (uuid)` | Lists items sorted by code | Any authenticated | item rows | — |
| `addTemplateItem` | POST | `templateId`, `code`, `section (Section A|B|C)`, `document_name (≥2)`, `instructions?`, `requirement (Mandatory|Optional)`, `is_active` | Inserts a checklist item | super_admin/principal/dean/iqac_coordinator | item row | — |
| `toggleTemplateItem` | POST | `itemId`, `is_active` | Activates/deactivates a checklist item | super_admin/principal/dean/iqac_coordinator | `{ ok }` | `template_item.activate` / `template_item.deactivate` |

### Notifications

| Function | Method | Input | What it does | Who | Returns |
|---|---|---|---|---|---|
| `getNotifications` | GET | — | Latest 30 notifications for the caller | Any authenticated | notification rows |
| `markNotificationsRead` | POST | `ids[] (uuid)` | Marks the caller's notifications read | Any authenticated | `{ ok }` |

### Audit

| Function | Method | Input | What it does | Who | Returns |
|---|---|---|---|---|---|
| `logDocumentDownload` | POST | `documentId`, `documentTitle`, `signedUrlExpiry?` | Writes a `document.download` audit row | Any authenticated | `{ ok }` |

---

## Section 8: Features & Modules (Rulebook Coverage)

From the compliance gap report (baseline ~52%, post-fixes ~58–61%):

| # | Rulebook section | Area | Status | Coverage | Key implemented | Key missing |
|---|---|---|---|---|---|---|
| 2–3 | Governance Principles & Role Model | PARTIAL | 65% | `requireSupabaseAuth` on every server function; `user_roles` multi-role with dept scope; `can_create_role`; HOD quota; audit log | Shared-account prevention, time-bound role expiry, policy exceptions, full dept isolation in RLS |
| 4 | Detailed Role Rules | PARTIAL | 60% | Role matrix, HOD creates faculty/student, faculty sees own data, `canApprove`/`canUpload` | Dean dept constraint (F-R5), club/inspector/specialized roles, IDOR hardening at RLS level |
| 5 | Account Provisioning & Onboarding | PARTIAL | 55% | `handle_new_user` trigger (profile + faculty_profiles `Invited`), Supabase Auth hashing, JNTUH + employee ID + email uniqueness | Invite tokens, forced first-login password change, onboarding state machine |
| 6 | Auth, Sessions & Security | PARTIAL | 45% | JWT validation, session revocation on logout, SameSite/Secure cookie, env-var demo passwords | MFA enrollment, password complexity, rate limiting, inactivity timeout, full HttpOnly (needs SSR login) |
| 7 | Organization & Master Data | PARTIAL | 50% | institutions/departments/system_settings, 10 seeded departments | Leave types / ticket categories / designations hardcoded; programme/regulation/section masters absent |
| 8 | Faculty Profile & Document Vault | PARTIAL | 70% | Full field set (identity, service, personal, regulatory IDs), qualifications, employment history, vault with masking (B-12), self-verification block | Permanent address, photo/signature, professional records (FDP/publications/patents), profile state machine, expiry reminders |
| 9 | Teaching Assignments & Workload | IMPLEMENTED | 80% | Assignment CRUD, HOD scope, auto course-file creation with Theory/Lab template, retention | Programme/regulation fields, workload breakdown, club-assignment access rules |
| 10 | General Repository & Document Control | PARTIAL | 55% | Private bucket, signed URLs (300 s), SHA-256, server-side MIME/20MB (F-U1), approved-doc delete block (B-10) | Bulk upload/approval, version history on general docs, confidentiality classification, naming conventions |
| 11 | Course-File Governance | PARTIAL | 75% | End-to-end workflow, 9 statuses, versioned evidence, reviewer comments, inactive items ignored (AC-09), self-review block | Export (CF-005), sequential HOD→Dean routing, per-section completion %, declaration form, conditional items (B5) |
| 12 | Approval Workflow Engine | PARTIAL | 60% | `approval_actions` trail across leave/course-file/ticket/exit, common submit/approve/reject | `from_status`/`to_status` columns, reversal, reassignment, SLA escalation engine |
| 13 | Leave Management | PARTIAL | 70% | HOD→Dean(>2d)→Principal(>5d) routing, mandatory reject comment (B-01), cancellation workflow, continuity plan, HOD dept scope (B-02) | Leave balance/accrual, dept calendar, vacation gating backend, restricted medical attachments |
| 14 | Ticket & Issue Management | PARTIAL | 65% | TKT numbers, 10 categories, internal notes, confidential routing (B-13), forward, reopen, SLA badge, HOD dept scope (B-03) | SLA snapshots, escalation notifications, resolution summary enforcement, grievance private channel |
| 15 | Club Repository & Events | PARTIAL | 15% | `clubs` + `club_memberships` tables, basic display | Event tables, 3-stage lifecycle, coordinator roles, financial evidence — largest gap |
| 16 | Exit, Handover & Deactivation | PARTIAL | 65% | 9-area handover, release blocking (AC-17), login ban + record retention (AC-18), HOD dept scope (B-04) | Resignation letter mandatory, no-dues clearance, relieving certificate, reassignment tracking |
| 17 | Inspection & Accreditation Mode | MISSING | 5% | `compliance_deadlines` screen only | Inspection snapshots, time-bound reviewer access, evidence bundles, watermarking |
| 18 | Settings & Configuration | PARTIAL | 45% | Role-scoped settings tabs, dept CRUD, system_settings KV, template management | Master data configurability (SET-002), approval route/SLA config, settings change audit |
| 19 | Notifications & Dashboards | PARTIAL | 50% | In-app notifications for the main triggers, unread badge, role dashboards with dept-scoped counts (B-11) | Email notifications, escalation engine, role-specific dashboards per 19.1, notification masking |
| 20 | Audit, Privacy & Retention | PARTIAL | 45% | Immutable audit log (no UPDATE/DELETE policies), UI with filters, download logging | Auth-event auditing, module/dept filters, retention schedule, legal hold, data classification |
| 21 | Backup & Recovery | MISSING | 5% | Relies on managed Supabase backups | Backup config/monitoring, restore testing, OPS-001–007 |
| 22 | Prohibited Actions | PARTIAL | 40% | Server-side role validation, self-approval blocks, delete guards | General document self-approval, malware detection, shared-account enforcement |
| 23–24 | Acceptance Criteria & UAT | PARTIAL | 40% | 13 of 25 ACs green after fixes (see report.md) | AC-04/06/15/16/22/23/25 open |

---

## Section 9: Test Suite

Run command: `bun run test --run` (Vitest 5, single-run mode). Current state: **15 files, 122 tests, all passing, ~49 seconds**.

| File (under `src/__tests__/`) | Type | Tests | Covers |
|---|---|---|---|
| `integration/rbac.test.ts` | Integration (live Supabase) | 21 | `canAccessCourseFile` / `canAccessDocument` matrices (faculty blocked cross-faculty, HOD blocked cross-department, dean/principal/super_admin allowed, owner allowed); live RLS: anon cannot read `documents`, service role bypasses, anon public URL unusable |
| `integration/upload.test.ts` | Integration | 7 | Uploads `DS unit-1.pdf` + `SARGS_Governance_Full_Rulebook_v1.0.pdf` to the live bucket, verifies stored object + size, MIME allowlist assertions, 21 MB > 20 MB guard |
| `integration/view-download.test.ts` | Integration | 3 | Signed URL → HTTP 200 `application/pdf`; raw public URL blocked (private bucket); signed URL carries token/expiry |
| `integration/file-upload-extended.test.ts` | Integration | 9 | `text/html` rejected; English.pdf, pct.pdf, LADE.pdf, SDC.pdf uploads; 0-byte gap noted; duplicate path error; non-existent bucket error; 3 concurrent uploads |
| `integration/file-access-roles.test.ts` | Integration | 9 | Live sign-in for faculty/hod/dean/super_admin (access_token non-null); anon bucket list/direct download blocked; service-role signed URL 200; 300 s expiry token; faculty profile exists |
| `integration/document-view-extended.test.ts` | Integration | 7 | 3 concurrent signed URLs; `download:true` → attachment disposition; expiry ≤ 310 s; deleted file URL fails; non-existent bucket; content-length matches |
| `integration/rls-enforcement.test.ts` | Integration | 21 | Anon = 0 rows/error on 9 tables (documents, leave_requests, tickets, exit_requests, faculty_profiles, teaching_assignments, course_files, audit_log, profiles); anon INSERT/DELETE blocked; anon bucket list blocked |
| `integration/audit-log.test.ts` | Integration | 5 | ≥ 5 seed rows; column schema; UPDATE on missing row no-op; anon read blocked; service-role insert requires `entity_type` (gap noted) |
| `reviewLeave.test.ts` | Unit | — | B-01: reject requires comment |
| `hodDepartmentScope.test.ts` | Unit | — | B-02/B-03: HOD queries filter by department |
| `dashboardPendingDocs.test.ts` | Unit | — | B-11: HOD dashboard counts dept-scoped |
| `reviewExitRequest.test.ts` | Unit | — | B-05: status string `Notice Period` |
| `updateUserRoles.test.ts` | Unit | — | B-08: role permission matrix + HOD quota |
| `raiseTicket.test.ts` | Unit | — | B-13: confidential ticket routing |
| `maskVault.test.ts` | Unit | — | B-12: unmask restricted to admin roles |

(The seven unit suites carry 40 tests; the eight integration suites carry the remaining 82; unit counts above are aggregated into the 122-test total reported by the runner.)

Integration tests hit the **live Supabase instance** using the service-role key from `.env`, with real PDFs from `d:\ITHub\sargs-master\documents\` as fixtures. Uploaded objects are removed in `afterEach`.

### Two known test-verified gaps

1. **0-byte uploads are accepted by Supabase storage** — `createDocumentRecord` has no minimum-size guard before the storage call.
2. **`audit_log.entity_type` is NOT NULL** — bare direct inserts fail; audit rows must always be written by server functions that populate `entity_type`.

---

## Section 10: Demo Guide

### Demo users

| Email | Role | Department | Name | Password |
|---|---|---|---|---|
| superadmin@spec.edu.in | super_admin | ADMIN | Dr. Arjun Reddy | `.env.local` → `DEMO_PASSWORD_SUPER_ADMIN` |
| principal@spec.edu.in | principal | ADMIN | Prof. Kavitha Rao | `DEMO_PASSWORD_PRINCIPAL` |
| dean@spec.edu.in | dean | ADMIN | Dr. Suresh Babu | `DEMO_PASSWORD_DEAN` |
| hod@spec.edu.in | hod | CSE | Dr. Priya Nair | `DEMO_PASSWORD_HOD` |
| faculty@spec.edu.in | faculty | CSE | Sanjay Kadapala | `DEMO_PASSWORD_FACULTY` |
| student@spec.edu.in | student | CSE | Rohit Sharma | `DEMO_PASSWORD_STUDENT` |

Passwords are never committed; the seed script and login read them from `.env.local` via `requireEnv`.

### Start

```bash
bun install
bun run dev          # → http://localhost:8080
```

### Walkthrough scenario

1. **Faculty (faculty@spec.edu.in)** — Dashboard shows faculty reminders. Open **My Profile**: complete personal/employment fields, add a qualification and experience record, open the **Vault** tab and upload a PDF (server-side MIME + 20 MB validation; PAN/Aadhaar are masked). Open **Course Files**: pick the seeded DBMS assignment, upload evidence for Section B items, note the version badge on replacement, click **Declare & Lock Portfolio**. Open **Leave**: submit a 1-day casual leave with a continuity plan (substitute faculty + time slot). Open **Support Tickets**: raise a non-confidential Payroll ticket. Open **Exit & Handover** only to *show* the form — do not submit (it disables nothing, but clutters the demo data).
2. **HOD (hod@spec.edu.in)** — Notification bell shows the course-file submission, leave request, and ticket. Open **Approvals**: review the submitted course file item-by-item (verify one, return another with a comment — the comment flows back to the faculty). Approve the ≤ 2-day leave. Open **Team** to show the CSE roster. Open **Teaching Assignments** and create a new assignment for the faculty (auto-creates the Theory/Lab course file). Note the dashboard counts are **CSE-only** (B-11).
3. **Dean (dean@spec.edu.in)** — Approvals shows the forwarded > 2-day leave; approve or forward to Principal. Review the returned course file from an institution-wide view.
4. **Principal (principal@spec.edu.in)** — **User Management**: create a user (role matrix visible), disable/enable, reset password. **Audit Log**: filter actions, show the `document.download` and `user` entries. **Settings → Departments/Security**.
5. **Super Admin (superadmin@spec.edu.in)** — **Role Management** (super_admin-only page): list users with roles, reassign a role set. **Templates**: toggle a checklist item. **Compliance**: NAAC/NBA/AICTE/JNTU deadlines. Sign in as any vault-relevant admin to unmask PAN/Aadhaar (B-12).
6. **Storage demo (terminal)** — run `bun run test --run` and point at the integration suites: upload → stored object, private bucket → anon blocked, signed URL → HTTP 200 PDF, RBAC matrices, RLS on 9 tables.

### What NOT to demo

- **Club/Event module** — not implemented (Section 15, 15%).
- **Email notifications** — in-app only; no email provider is wired.
- **MFA** — the `enforce_2fa` setting exists but there is no enrollment flow.
- Leave balances (display only, no accrual), course-file export, inspection mode, backup/recovery screens — all absent.

Re-seed at any time with `bun run scripts/seed-demo.ts` (idempotent: institution, 10 departments, 6 demo users + password reset, courses, assignments, a sample PDF upload, one leave/ticket/exit, system settings).

---

## Section 11: Setup & Installation

1. **Prerequisites**: Bun ≥ 1.0, Supabase CLI v2+ (`npx supabase`), git; `gh` CLI optional.
2. Clone: `git clone https://github.com/Sanjay-2oo6/sargs-governance` (private repo — access required).
3. `cd sargs-governance && bun install`
4. Copy `.env.example` → `.env.local` (and `.env` per README convention) and fill in: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_*` mirrors, and all `DEMO_PASSWORD_*` values.
5. `npx supabase login` — paste the PAT: `sbp_fcc249df3b4fcad26a1cb05a258c253364839773`.
6. `npx supabase link --project-ref rysazcbxlsfruqzurssk`
7. `npx supabase db push` (applies the 11 migrations; note the B-09 unique constraint fails if duplicate employee_ids exist).
8. `bun run scripts/seed-demo.ts` (idempotent demo data).
9. `bun run dev` → **http://localhost:8080**
10. `bun run test --run` — verify **122 tests pass** (~49 s; integration tests need `.env` keys and the PDFs directory).
11. `bun run build` — verify the client + SSR build succeeds.

---

## Section 12: What's Left To Build

Prioritized backlog to move compliance from ~58–61% toward ~80%:

| Feature | Rulebook section | Current % | Effort | Compliance gain | Priority |
|---|---|---|---|---|---|
| Club/Event module (event tables, 3-stage lifecycle, coordinator roles) | S15 | 15% | XL | +5–7% | **P1** |
| Inspection Mode (evidence bundles, time-bound read-only access, watermarking, snapshots) | S17 | 5% | L | +4–5% | **P1** |
| Email notifications (wire existing triggers to a provider) | S19 | partial | M | +2–3% | P2 |
| MFA enforcement for privileged roles | S6 | missing | M | +1–2% | P2 |
| Leave balance / accrual system | S13 | partial | M | +1–2% | P2 |
| Configurable master data (leave types, ticket categories, designations) | S18 | partial | M | +2% | P2 |
| Backup & recovery (config, restore testing, status logging) | S21 | 5% | M | +2% | P2 |
| Professional records (FDPs, certifications, publications, patents, books) | S8 | missing | M | +1–2% | P3 |
| Course-file export (PDF/ZIP with index, versions, approval metadata) | S11 | missing | M | +1% | P3 |
| Approval route configuration UI | S18 | missing | S | +1% | P3 |
| Password complexity + breach-list checking | S6 | missing | S | +0.5% | P3 |
| Profile status state machine (INVITED→…→ACTIVE) | S8 | partial | S | +0.5% | P3 |

Also queued from the audits: F-R5 (constrain dean `department_id` to the dean's assigned departments), a server function for leave/exit attachment uploads (F-U4 server-side), general-document self-approval guard (AC-12), `approval_actions` `from_status`/`to_status` columns, and the SSR login flow for a fully HttpOnly cookie (B-07 final).

---

## Section 13: Known Bugs & Non-Blocking Issues

1. **0-byte upload not rejected** — `createDocumentRecord` (and vault/evidence uploads) have no minimum-size guard before the storage call; Supabase storage accepts empty objects. Add `fileSize > 0` validation.
2. **B-07 partial HttpOnly cookie** — the first cookie write happens client-side (not HttpOnly); the server function re-sets it with `HttpOnly; SameSite=Strict; Secure` afterward. Full fix requires moving login to a pure SSR flow.
3. **F-R5: Dean department_id not constrained** — `updateUserRoles` lets a dean assign roles to any department, not just the dean's assigned departments. Noted, not fixed (lower priority).
4. **`audit_log.entity_type` NOT NULL** — direct bare inserts fail; audit rows must always come from server functions that populate `entity_type`.
5. **Conditional template items always shown** — the B5 theory item has `requirement = 'Conditional'` but no condition-evaluation logic exists, so conditional items always display.
6. **Course-file item sort breaks beyond A9** — items sort by `code` alphabetically (ASCII); codes like `A10` would sort after `A9` incorrectly. (The current seeds happen to sort correctly.)
7. **Leave balance/accrual absent** — leave balances are display-only; there is no balance or accrual system behind them.
8. **Hardcoded master data** — leave types, ticket categories, designations, sections, and academic-year options are hardcoded in the route components rather than configured from the UI/database.
9. (Reviewer notes) Server-side MIME/size checks in `createDocumentRecord` trust client-supplied values — deriving MIME from the object's content type would be stronger; the 20 MB guard test is tautological; leave/exit uploads have only client-side guards.

---

## Section 14: GitHub Repository

| Item | Value |
|---|---|
| Repo URL | https://github.com/Sanjay-2oo6/sargs-governance (private) |
| Branch | `master` (local HEAD ahead of `origin/master`) |
| Remote | `origin → https://github.com/Sanjay-2oo6/sargs-governance.git` |

Key recent commits (oldest → newest of the hardening cycle):

| Commit | Subject |
|---|---|
| `dd375b1` | feat(FEAT-002): file-upload hardening — server-side MIME/hash/malware enforcement, orphan cleanup, `deleteDocument`, MIME+size guards, integration tests |
| `d597e15` | feat(FEAT-003): server-side signed URLs for course-file evidence and vault docs |
| `8f24736` | docs(audit): final upload/view-download/RBAC compliance report |
| `b2b8255` | feat: add demo seed script and DEMO.md |
| `858f0b5` | chore: clean repo artifacts, add `.env.example`, update README and `.gitignore` |
| `56e955e` | Demo readiness: env setup, seed data, repo cleanup, docs (origin/master) |
| `08bf923` | test: add 51 integration tests for extended upload, role access, view/download, RLS, and audit log (HEAD) |

**Gitignored:** `.env`, `.env.local`, `.agents/`, `dist/`, `node_modules/`, `.wrangler/`, `.tanstack/`, `*.local`, `.dev.vars`, logs, editor dirs.

**Recommended practice:** create a feature branch per new module (e.g. `feat/club-event-module`, `feat/inspection-mode`) and merge to `master` after the fix → review convergence loop, keeping the audit reports out of the repo (they live under the gitignored `.agents/`).

---

*End of document. This file was generated from a full read of the source code, all 11 migrations, all 23 route files' structure, the seed script, and the four compliance-audit reports. It is not yet pushed to GitHub — pending approval.*
