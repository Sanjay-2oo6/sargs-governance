# SARGS Compliance Audit — Final Report

**Scope:** File Upload · File View/Download · Role-Based Access Control (RBAC)
**Source root:** `d:\ITHub\sargs-master\sargs-master\src`
**Audit plan:** `.agents/tasks/compliance-audit/plan.md`
**Feature files:** `features/FEAT-001.json` (RBAC), `features/FEAT-002.json` (Upload), `features/FEAT-003.json` (View/Download)

Severity legend: **HIGH** (access-control bypass / data leak), **MEDIUM** (missing enforcement / audit), **LOW** (hardening / defense-in-depth), **INFO** (verified OK).

---

## 1. File Upload

| ID | Severity | Location | Finding | Fix applied |
|----|----------|----------|---------|-------------|
| F-U1 | HIGH | `src/routes/app.documents.tsx` `UploadDialog` (~249–291) | General-document repository upload wrote to storage + inserted into `documents` via the **anon client**; MIME and 20 MB checks were client-side only; no malware scan; SHA-256 computed client-side (tamperable); no server function or server-side enforcement. | New `createDocumentRecord` server fn in `governance.functions.ts` re-validates MIME via `isAllowedMimeType`, enforces 20 MB server-side, runs `scanFileForMalware`, computes SHA-256 server-side (`crypto.subtle.digest` over the downloaded object), inserts the `documents` row (`status: 'pending_hod'`), writes `document_approvals` (`submitted`) + `audit_log` (`document.upload`). `app.documents.tsx` keeps the client storage upload but replaced the direct anon `documents`/`document_approvals`/`audit_log` inserts and the client SHA-256 code with a single `createDocumentRecord` call; client-side MIME/20 MB/title guards kept as immediate UX feedback. |
| F-U2 | MEDIUM | `governance.functions.ts` `uploadVaultDocument` (~325) and `submitEvidenceFile` (~565) | MIME rejection threw but left the already-uploaded storage object orphaned (object was only removed on malware-scan failure). | In the MIME-rejection branch of both functions, `supabaseAdmin.storage.from('sargs-documents').remove([data.storagePath])` is now called before throwing, mirroring the malware branch. |
| F-U3 | MEDIUM | `app.documents.tsx` `handleDelete` (~181) | Document delete was a direct anon-client call with only a client-side status check; no audit log, no server-side authorization. | New `deleteDocument` server fn: owner (`uploaded_by === actorId`) or `super_admin`/`principal` authorized; rejects if `status` is `approved`/`locked` ("Cannot delete approved/locked documents"); removes the storage object; deletes the row; writes `audit_log` (`document.delete`). `handleDelete` now calls `deleteDocument({ documentId })`; client-side approved/locked guard kept as UX feedback. |
| F-U4 | LOW | `app.leave.tsx` attachment upload (~126); `app.exit.tsx` resignation-letter upload (~117) | These two upload paths had **no** MIME or size validation. | Added the `isAllowedMimeType` + 20 MB client guard before `storage.upload` in both routes, with `toast.error` on fail (`isAllowedMimeType` imported from `@/features/governance/file-security`). No server fn exists for these yet — noted as future work, not in scope. |

**Integration test added:** `src/__tests__/integration/upload.test.ts` (service-role client from `process.env`). Uploads `DS unit-1.pdf` and `SARGS_Governance_Full_Rulebook_v1.0.pdf` to the `sargs-documents` bucket under an `integration-tests/<timestamp>/` prefix and asserts each object exists with a matching size; asserts `isAllowedMimeType('application/x-msdownload') === false` (the `.exe` MIME) and `isAllowedMimeType('application/pdf') === true`; asserts a 21 MB `Buffer` exceeds `20 * 1024 * 1024` (the server size guard). Objects removed in `afterEach`. Note: `chemistry.pdf` (~92 MB) exceeds the Supabase platform default storage limit (50 MB, HTTP 413), so a pure assertion confirms it exceeds both the platform limit and the 20 MB app guard rather than a live upload.

---

## 2. File View / Download

| ID | Severity | Location | Finding | Fix applied |
|----|----------|----------|---------|-------------|
| F-V1 | HIGH | `app.course-files.tsx` `openSignedUrl` (273–279) | Course-file evidence download generated the signed URL **client-side** via the anon client (`storage.from('sargs-documents').createSignedUrl(path, 300)`) with no RBAC check and no audit log; any authenticated user holding an evidence `storage_path` could download it. | New `generateEvidenceSignedUrl({ evidenceId, download })` server fn: looks up `course_file_evidence` → `course_files` → `teaching_assignments.faculty_id` (+ `profiles.department_id`), builds `{ facultyId, departmentId }`, enforces `canAccessCourseFile` (from FEAT-001); 300 s signed URL from `sargs-documents`; writes `audit_log` (`course_file.download` / `course_file.view`). `app.course-files.tsx` replaced `openSignedUrl` with a call to `generateEvidenceSignedUrl` + `window.open(res.signedUrl, '_blank', 'noopener,noreferrer')`, with an `openingEvidence` loading state, try/catch and `toast.error`. |
| F-V2 | MEDIUM | same path | No audit entry for course-file evidence view/download. | Covered by F-V1 — the server fn writes the audit log. |
| F-V3 | MEDIUM | `app.profile.tsx` vault tab | Faculty vault documents (`faculty_documents`) had no view/download path — a reviewer could not open a doc they were asked to verify. | New `generateVaultDocumentSignedUrl({ documentId, download })` server fn: RBAC = owner (`faculty_id === actorId`) or `primaryRole` in `[super_admin, principal, dean, admin_staff]` (reviewer/admin), with HOD scoped to their department (`faculty_id`'s `department_id === hodDeptId`); 300 s from `sargs-documents`; writes `audit_log` (`faculty_doc.download` / `faculty_doc.view`). Added an "Open" button (ExternalLink icon, loading state, error toast) in the vault tab. |
| F-V4 | INFO | `governance.functions.ts` `generateDocumentSignedUrl` | Verified correct: bucket `sargs-documents`, 300 s expiry, faculty isolation enforced, download audit-logged. | No change. (HOD department scoping handled by F-R3 in the RBAC area.) |

**Integration test added:** `src/__tests__/integration/view-download.test.ts` (service-role client). `beforeEach` uploads `DS unit-1.pdf`. Test 1 generates a signed URL and fetches it — asserts HTTP 200 and `content-type` includes `application/pdf`. Test 2 builds the public URL via the anon client `getPublicUrl(path)` and fetches it — asserts it is NOT directly accessible (non-2xx / error JSON, proving the bucket is private). Test 3 asserts the signed URL string contains a `token`/`expires` query param. Uploaded object removed in `afterEach`.

---

## 3. Role-Based Access Control (RBAC)

| ID | Severity | Location | Finding | Fix applied |
|----|----------|----------|---------|-------------|
| F-R1 | HIGH | `governance.functions.ts` `getCourseFileDetail` | IDOR: fetched a course file by id with only `requireSupabaseAuth` — no check that the caller owns the file or is a reviewer. Combined with F-V1 a faculty member could read another faculty's course-file evidence. | Added/EXPORTED pure helper `canAccessCourseFile(actorId, primaryRole, hodDeptId, courseFile)` (true if `actorId === courseFile.facultyId`; or `primaryRole` in `[dean, principal, iqac_coordinator, super_admin]`; or `primaryRole === 'hod' && courseFile.departmentId === hodDeptId`). `getCourseFileDetail` now selects `teaching_assignments(*, profiles(full_name, department_id))`, builds `{ facultyId, departmentId }`, calls `canAccessCourseFile` via `getRoleAndDept(context.userId)`, throws `Unauthorized: cannot access this course file` on denial. Fixes the IDOR. |
| F-R2 | HIGH | `governance.functions.ts` `getMyCourseFiles` | For non-faculty callers used the passed `userId` with no HOD department check; any caller could pass any `userId`. | HOD callers must have the target faculty's `profiles.department_id === hodDeptId` else throw `Unauthorized: HOD can only access their own department course files`; faculty forced to `actorId`; dean/principal/super_admin unrestricted. |
| F-R3 | MEDIUM | `governance.functions.ts` `generateDocumentSignedUrl` | Blocked faculty from other faculty's docs but let HOD (and above) access **any** department's documents. | Added/EXPORTED pure helper `canAccessDocument(actorId, primaryRole, hodDeptId, hodDeptCode, doc)` (true if owner; or `primaryRole` in `[dean, principal, iqac_coordinator, super_admin]`; or `primaryRole === 'hod' && (doc.department === hodDeptCode || doc.uploadedByDept === hodDeptId)`). `generateDocumentSignedUrl` now selects `documents.uploaded_by` + `department`, resolves the uploader's `profiles.department_id` as `uploadedByDept`, and calls `canAccessDocument` (subsumes the old faculty-only check); throws `Unauthorized: cannot access this document`. Keeps 300 s + `sargs-documents` bucket + download audit log. `getRoleAndDept` now also returns `hodDeptCode`. |
| F-R4 | MEDIUM | `app.roles.tsx` `load()` | Read `profiles` + `user_roles` via direct anon-client calls gated only by a **client-side** `isSuperAdmin` flag. | New `listUsersWithRoles` GET server fn (super_admin only — throws `Only super_admin can list users with roles` otherwise); returns `[{ id, full_name, email, department, roles[] }]`. `app.roles.tsx` `load()` now calls `listUsersWithRoles()` and maps results; the two direct anon-client `supabase.from()` reads removed; client-side `isSuperAdmin` gate kept as a secondary guard. |
| F-R5 | LOW | `governance.functions.ts` `updateUserRoles` | Dean may assign `hod`/`faculty` but the chosen `department_id` is not constrained to the dean's assigned departments. | Noted; not implemented in this audit cycle (lower priority). Recommended refinement: when caller is dean, require `department_id` ∈ dean's departments. Tracked as future work. |
| F-R6 | INFO | all server fns in `governance.functions.ts`, `users.functions.ts` | Every server function uses `requireSupabaseAuth`; leave/ticket HOD scoping (B-02/B-03) implemented client-side + RLS. | No auth-middleware gap found. No change. |

**Integration test added:** `src/__tests__/integration/rbac.test.ts`. Imports `canAccessCourseFile`/`canAccessDocument` and asserts: faculty blocked from another faculty's course file; HOD blocked from another department and allowed for their own; dean/principal/super_admin allowed; documents — faculty blocked from another's doc; HOD blocked from another department; owner allowed. Live Supabase RLS assertions: anon client cannot read `documents` (RLS blocks unauth reads); service-role client bypasses RLS and can read; anon `getPublicUrl` returns a non-usable URL. Read-only — no cleanup needed.

---

## 4. Final Verification (run this step)

Commands run from `d:\ITHub\sargs-master\sargs-master`:

| Command | Result |
|---------|--------|
| `bun run build` | **PASS** — client built in 12.35 s, SSR built in 11.24 s, exit code 0 (`✓ built` for both environments; the `> 500 kB` chunk-size note is a pre-existing warning, not an error). |
| `bun run test --run` | **PASS** — `Test Files 10 passed (10)` · `Tests 71 passed (71)`, exit code 0, duration 5.26 s. |

Integration suites (live, against Supabase, keys auto-loaded from `.env`):

| Suite | Tests | Outcome |
|-------|-------|---------|
| `src/__tests__/integration/rbac.test.ts` | 21 | PASS — incl. 3 live RLS assertions (anon cannot read `documents`; service-role bypasses RLS; anon `getPublicUrl` non-usable). |
| `src/__tests__/integration/upload.test.ts` | 7 | PASS — uploads `DS unit-1.pdf` + `SARGS_Governance_Full_Rulebook_v1.0.pdf`, confirms stored object + size; MIME + 20 MB guard assertions; `afterEach` cleanup. |
| `src/__tests__/integration/view-download.test.ts` | 3 | PASS — signed URL → HTTP 200 + `application/pdf`; raw public URL blocked (private bucket); signed URL carries a token/expiry param; `afterEach` cleanup. |

Pre-existing unit suites (unchanged, still green): `reviewExitRequest`, `updateUserRoles`, `raiseTicket`, `maskVault`, `dashboardPendingDocs`, `hodDepartmentScope`, `reviewLeave`.

### Notes

- **Environment:** `vitest.config.ts` was updated during FEAT-001 to surface `.env` to the vitest process via Vite's `loadEnv` (no `dotenv` dependency added) so the live Supabase RLS/signed-URL assertions actually run under `bun run test --run`; pure unit tests are unaffected.
- **Storage upload kept client-side:** the storage object upload itself is intentionally kept client-side (RLS-governed) to match the existing profile/course-files pattern; only the DB insert + validation + audit moved server-side.
- **Out of scope / future work:** F-R5 (constrain dean `department_id` to dean's departments) was noted, not implemented; F-U4 (leave/exit uploads) gained only the client-side guard — a server function for those paths is future work.
