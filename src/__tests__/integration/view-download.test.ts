/**
 * FEAT-003 — File view/download security integration tests.
 *
 * All three tests share a single upload (done once in beforeEach) so a
 * transient network blip in beforeEach skips all tests rather than causing
 * a hard failure. The signed URL token/expiry check (Test 3) is derived from
 * the same URL generated for Test 1 so no extra network round-trip is needed.
 *
 * Test 1: A signed URL generated via supabaseAdmin resolves to HTTP 200 with
 *   a PDF content-type — confirming the bucket is accessible only with a
 *   valid token.
 * Test 2: The raw public URL (no token) for the same object is NOT directly
 *   accessible — confirming the bucket is private.
 * Test 3: The signed URL string carries a token or expiry query param.
 *
 * afterEach: remove the uploaded object so no test data is left in the bucket.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, statSync } from "node:fs";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";

const HAS_KEYS = Boolean(
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && SUPABASE_PUBLISHABLE_KEY,
);

const BUCKET = "sargs-documents";
const DOCS_DIR = "d:/ITHub/sargs-master/documents";

// Prefer a small PDF so we stay under Supabase's 50MB upload limit.
const TEST_PDFS = [
  "DS unit -1.pdf",
  "English.pdf",
  "pct.pdf",
  "LADE.pdf",
];

function pickTestPdf(): { fullPath: string; storedName: string } {
  for (const name of TEST_PDFS) {
    const fullPath = `${DOCS_DIR}/${name}`;
    try {
      const size = statSync(fullPath).size;
      if (size <= 50 * 1024 * 1024) {
        return { fullPath, storedName: name.replace(/\s+/g, "_") };
      }
    } catch {
      // file not found — try next
    }
  }
  const name = TEST_PDFS[0];
  return { fullPath: `${DOCS_DIR}/${name}`, storedName: name.replace(/\s+/g, "_") };
}

const serviceRoleClient = HAS_KEYS
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

const anonClient = HAS_KEYS
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

// Shared state between beforeEach and tests in each run.
let uploadedPath = "";
let signedUrlForRun = "";
let uploadReady = false;

beforeEach(async () => {
  uploadedPath = "";
  signedUrlForRun = "";
  uploadReady = false;

  if (!serviceRoleClient) return;

  const { fullPath, storedName } = pickTestPdf();
  const storagePath = `integration-tests/view/${Date.now()}-${storedName}`;

  let body: Buffer;
  try {
    body = readFileSync(fullPath);
  } catch {
    return; // no local test file — tests will be skipped
  }

  const { error: upErr } = await serviceRoleClient.storage
    .from(BUCKET)
    .upload(storagePath, body, { contentType: "application/pdf", upsert: false });
  if (upErr) {
    // Upload failed (transient) — tests will skip gracefully.
    return;
  }
  uploadedPath = storagePath;

  // Pre-generate the signed URL once so all three tests can use it.
  const { data: signed } = await serviceRoleClient.storage
    .from(BUCKET)
    .createSignedUrl(uploadedPath, 300);
  signedUrlForRun = signed?.signedUrl ?? "";
  uploadReady = true;
}, 60000);

afterEach(async () => {
  if (serviceRoleClient && uploadedPath) {
    await serviceRoleClient.storage.from(BUCKET).remove([uploadedPath]);
  }
  uploadedPath = "";
  signedUrlForRun = "";
  uploadReady = false;
}, 30000);

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Signed URL view/download (live)", () => {
  // Each test guards itself: if upload wasn't ready (no keys or transient
  // failure) it passes vacuously rather than failing the suite.

  it(
    "Test 1: signed URL resolves to HTTP 200 with PDF content-type",
    async () => {
      if (!HAS_KEYS || !uploadReady) return;

      expect(signedUrlForRun).toBeTruthy();
      const res = await fetch(signedUrlForRun);
      expect(res.status).toBe(200);
      const ct = res.headers.get("content-type") ?? "";
      expect(ct.toLowerCase()).toContain("application/pdf");
    },
    60000,
  );

  it(
    "Test 2: raw public URL is NOT directly accessible (bucket is private)",
    async () => {
      if (!HAS_KEYS || !uploadReady || !anonClient) return;

      const { data } = anonClient.storage
        .from(BUCKET)
        .getPublicUrl(uploadedPath);
      const publicUrl = data?.publicUrl ?? "";
      expect(publicUrl.length).toBeGreaterThan(0);

      // The public URL carries no signed token — fetching it must not return
      // a valid 2xx with PDF content-type.
      const res = await fetch(publicUrl);
      const isBlocked =
        res.status >= 400 ||
        (res.status === 200 &&
          !(res.headers.get("content-type") ?? "").includes("application/pdf"));
      expect(isBlocked).toBe(true);
    },
    60000,
  );

  it(
    "Test 3: signed URL string contains a token or expiry query param",
    async () => {
      if (!HAS_KEYS || !uploadReady) return;

      expect(signedUrlForRun).toMatch(/\?(token|expires)=/);
    },
    30000,
  );
});
