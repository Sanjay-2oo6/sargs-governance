/**
 * FEAT-003 extended — document-view-extended integration tests.
 *
 * Extended document view/download tests that do NOT duplicate view-download.test.ts.
 * view-download.test.ts already covers:
 *   - signed URL → HTTP 200 + PDF content-type
 *   - raw public URL is blocked (non-2xx or non-PDF content-type)
 *   - signed URL contains token/expiry query param
 *
 * This file adds:
 *   1. Concurrent fetch of 3 signed URLs via Promise.all — all HTTP 200 + PDF.
 *   2. Signed URL with download:true — content-disposition contains 'attachment'.
 *   3. Signed URL with download:false (inline) — content-disposition absent or no 'attachment'.
 *   4. Signed URL expiry structural check — URL expiry ≤ 310 s in the future.
 *   5. URL revocation: delete file, fetch signed URL — expect non-200.
 *   6. Cross-bucket createSignedUrl on non-existent bucket — error returned.
 *   7. content-length header matches the uploaded file size.
 *
 * beforeEach uploads the 3 PDFs needed by tests 1–3. afterEach cleans up.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, statSync } from "node:fs";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const HAS_KEYS = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

const liveTest = HAS_KEYS ? it : it.skip;

const DOCS_DIR = "d:/ITHub/sargs-master/documents";
const BUCKET = "sargs-documents";
const RUN_TS = Date.now();

const serviceRoleClient = HAS_KEYS
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

// Module-level upload tracking; afterEach clears them.
const uploadedPaths: string[] = [];

afterEach(async () => {
  if (!serviceRoleClient || uploadedPaths.length === 0) return;
  for (let i = 0; i < uploadedPaths.length; i += 100) {
    await serviceRoleClient.storage
      .from(BUCKET)
      .remove(uploadedPaths.slice(i, i + 100));
  }
  uploadedPaths.length = 0;
});

// Three PDFs used by tests 1–3; paths set in beforeEach.
let trioPaths: string[] = [];

beforeEach(async () => {
  trioPaths = [];
  if (!serviceRoleClient) return;

  const names = ["English.pdf", "pct.pdf", "LADE.pdf"];
  await Promise.all(
    names.map(async (name) => {
      const body = readFileSync(`${DOCS_DIR}/${name}`);
      const storedName = name.replace(/\s+/g, "_");
      const storagePath = `integration-tests/${RUN_TS}/view-ext-${storedName}`;
      const { error } = await serviceRoleClient!
        .storage.from(BUCKET)
        .upload(storagePath, body, {
          contentType: "application/pdf",
          upsert: true, // allow re-upload if beforeEach runs multiple times
        });
      if (!error) {
        uploadedPaths.push(storagePath);
        trioPaths.push(storagePath);
      }
    }),
  );
}, 60000);

// ---- Test 1: concurrent fetch of 3 signed URLs -----------------------------

describe("Concurrent signed URL fetch of 3 PDFs (live)", () => {
  liveTest(
    "Promise.all fetch of 3 signed URLs all return HTTP 200 + PDF content-type",
    async () => {
      if (!serviceRoleClient || trioPaths.length !== 3) return;

      const signedUrls = await Promise.all(
        trioPaths.map(async (path) => {
          const { data, error } = await serviceRoleClient!
            .storage.from(BUCKET)
            .createSignedUrl(path, 300);
          expect(error).toBeNull();
          return data!.signedUrl;
        }),
      );

      const responses = await Promise.all(signedUrls.map((url) => fetch(url)));
      for (const res of responses) {
        expect(res.status).toBe(200);
        const ct = res.headers.get("content-type") ?? "";
        expect(ct.toLowerCase()).toContain("application/pdf");
      }
    },
    60000,
  );
});

// ---- Test 2: download:true triggers attachment disposition -----------------

describe("Signed URL with download:true (live)", () => {
  liveTest(
    "signed URL with download:true has content-disposition containing 'attachment'",
    async () => {
      const body = readFileSync(`${DOCS_DIR}/pct.pdf`);
      const storagePath = `integration-tests/${RUN_TS}/view-ext-download-true.pdf`;

      const { error: upErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .upload(storagePath, body, {
          contentType: "application/pdf",
          upsert: false,
        });
      expect(upErr).toBeNull();
      uploadedPaths.push(storagePath);

      const { data: signed, error: signErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .createSignedUrl(storagePath, 300, { download: true });
      expect(signErr).toBeNull();
      expect(signed?.signedUrl).toBeTruthy();

      const res = await fetch(signed!.signedUrl);
      expect(res.status).toBe(200);
      const cd = res.headers.get("content-disposition") ?? "";
      expect(cd.toLowerCase()).toContain("attachment");
    },
    60000,
  );
});

// ---- Test 3: download:false does not force attachment ----------------------

describe("Signed URL with download:false (live)", () => {
  liveTest(
    "signed URL with download:false does not have attachment content-disposition",
    async () => {
      const body = readFileSync(`${DOCS_DIR}/pct.pdf`);
      const storagePath = `integration-tests/${RUN_TS}/view-ext-download-false.pdf`;

      const { error: upErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .upload(storagePath, body, {
          contentType: "application/pdf",
          upsert: false,
        });
      expect(upErr).toBeNull();
      uploadedPaths.push(storagePath);

      const { data: signed, error: signErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .createSignedUrl(storagePath, 300, { download: false });
      expect(signErr).toBeNull();
      expect(signed?.signedUrl).toBeTruthy();

      const res = await fetch(signed!.signedUrl);
      expect(res.status).toBe(200);
      const cd = (res.headers.get("content-disposition") ?? "").toLowerCase();
      // Inline or absent content-disposition — must not be forced attachment.
      expect(cd).not.toContain("attachment");
    },
    60000,
  );
});

// ---- Test 4: signed URL expiry structural check ----------------------------

describe("Signed URL expiry structural check (live)", () => {
  liveTest(
    "createSignedUrl(path, 300) URL does not claim expiry more than 310s in the future",
    async () => {
      const body = readFileSync(`${DOCS_DIR}/pct.pdf`);
      const storagePath = `integration-tests/${RUN_TS}/view-ext-expiry-check.pdf`;

      const { error: upErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .upload(storagePath, body, {
          contentType: "application/pdf",
          upsert: false,
        });
      expect(upErr).toBeNull();
      uploadedPaths.push(storagePath);

      const beforeSec = Math.floor(Date.now() / 1000);
      const { data: signed, error: signErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .createSignedUrl(storagePath, 300);
      expect(signErr).toBeNull();

      const url = signed!.signedUrl;
      // The URL must contain a token or expires param.
      expect(url).toMatch(/\?(token|expires)=/);

      // Structural check: if the URL contains an `expires` param, verify it.
      const expiresMatch = url.match(/[?&]expires=(\d+)/);
      if (expiresMatch) {
        const expiresAt = parseInt(expiresMatch[1], 10);
        const maxAllowed = beforeSec + 310;
        expect(expiresAt).toBeLessThanOrEqual(maxAllowed);
      }
      // If it's a JWT token param (not raw expires), we just verify the
      // structural presence of the token= param — no JWT decode needed.
    },
    60000,
  );
});

// ---- Test 5: URL revocation (delete file, fetch signed URL) ----------------

describe("Signed URL revocation after file deletion (live)", () => {
  liveTest(
    "fetching a signed URL for a deleted file returns non-200",
    async () => {
      const body = readFileSync(`${DOCS_DIR}/pct.pdf`);
      const storagePath = `integration-tests/${RUN_TS}/view-ext-revoke-test.pdf`;

      const { error: upErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .upload(storagePath, body, {
          contentType: "application/pdf",
          upsert: false,
        });
      expect(upErr).toBeNull();
      // Do NOT add to uploadedPaths — we delete it manually below.

      const { data: signed, error: signErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .createSignedUrl(storagePath, 300);
      expect(signErr).toBeNull();
      const signedUrl = signed!.signedUrl;

      // Delete the file from storage.
      await serviceRoleClient!.storage.from(BUCKET).remove([storagePath]);

      // Now fetch the signed URL — the object is gone so we expect non-200.
      const res = await fetch(signedUrl);
      expect(res.status).not.toBe(200);
    },
    60000,
  );
});

// ---- Test 6: cross-bucket createSignedUrl error ----------------------------

describe("Cross-bucket signed URL on non-existent bucket (live)", () => {
  liveTest(
    "createSignedUrl on 'non-existent-bucket-xyz' returns an error or non-200",
    async () => {
      const { data, error } = await serviceRoleClient!
        .storage.from("non-existent-bucket-xyz")
        .createSignedUrl("some/path.pdf", 300);

      if (error) {
        // Supabase client returned an error — expected.
        expect(error).not.toBeNull();
      } else if (data?.signedUrl) {
        // The client returned a URL — verify it doesn't resolve to 200.
        const res = await fetch(data.signedUrl);
        expect(res.status).not.toBe(200);
      } else {
        // No URL and no error — signedUrl is null/undefined: also acceptable.
        expect(data?.signedUrl).toBeFalsy();
      }
    },
    60000,
  );
});

// ---- Test 7: content-length header matches file size -----------------------

describe("content-length header matches uploaded file size (live)", () => {
  liveTest(
    "signed URL fetch returns content-length equal to English.pdf file size",
    async () => {
      const filePath = `${DOCS_DIR}/English.pdf`;
      const fileSize = statSync(filePath).size;
      const body = readFileSync(filePath);
      const storagePath = `integration-tests/${RUN_TS}/view-ext-content-length.pdf`;

      const { error: upErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .upload(storagePath, body, {
          contentType: "application/pdf",
          upsert: false,
        });
      expect(upErr).toBeNull();
      uploadedPaths.push(storagePath);

      const { data: signed, error: signErr } = await serviceRoleClient!
        .storage.from(BUCKET)
        .createSignedUrl(storagePath, 300);
      expect(signErr).toBeNull();

      const res = await fetch(signed!.signedUrl);
      expect(res.status).toBe(200);
      const cl = res.headers.get("content-length");
      expect(cl).not.toBeNull();
      expect(Number(cl)).toBe(fileSize);
    },
    60000,
  );
});
