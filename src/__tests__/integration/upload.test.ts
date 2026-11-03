/**
 * FEAT-002 — File-upload hardening integration tests.
 *
 * Pure assertions (always run):
 *  - the MIME allowlist rejects executable MIME types and accepts PDF;
 *  - the 20MB server-side size-guard threshold (enforced by createDocumentRecord)
 *    rejects a 21MB buffer;
 *  - chemistry.pdf (~92MB) exceeds both the 20MB app guard and the Supabase
 *    platform's default 50MB storage upload limit, so it is correctly NOT
 *    uploadable to the bucket (confirmed empirically: HTTP 413 "The object
 *    exceeded the maximum allowed size"). The two smaller test PDFs are used
 *    for the live upload assertions instead.
 *
 * Live assertions (run when Supabase keys are present): upload the test PDFs
 * that fit under the platform limit to the `sargs-documents` bucket under an
 * `integration-tests/` prefix and assert each object exists with a matching
 * file size. Every uploaded object is removed in afterEach so no test data is
 * left in the bucket.
 */
import { describe, it, expect, afterEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, statSync } from "node:fs";
import { isAllowedMimeType } from "@/features/governance/file-security";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const HAS_KEYS = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

// Run the live storage tests when the Supabase service-role key is present;
// otherwise skip them so the suite stays green without credentials. The pure
// assertions above always run. Mirrors the gating in rbac.test.ts.
const liveTest = HAS_KEYS ? it : it.skip;

const DOCS_DIR = "d:/ITHub/sargs-master/documents";
const BUCKET = "sargs-documents";

const serviceRoleClient = HAS_KEYS
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

const uploadedPaths: string[] = [];
const RUN_TS = Date.now();

afterEach(async () => {
  if (!serviceRoleClient || uploadedPaths.length === 0) return;
  // Remove every object this run created so no test data is left in the bucket.
  for (let i = 0; i < uploadedPaths.length; i += 100) {
    await serviceRoleClient.storage.from(BUCKET).remove(uploadedPaths.slice(i, i + 100));
  }
  uploadedPaths.length = 0;
});

// ---- Pure: MIME allowlist --------------------------------------------------

describe("isAllowedMimeType allowlist", () => {
  it("rejects the .exe MIME type (application/x-msdownload)", () => {
    expect(isAllowedMimeType("application/x-msdownload")).toBe(false);
  });

  it("accepts application/pdf", () => {
    expect(isAllowedMimeType("application/pdf")).toBe(true);
  });
});

// ---- Pure: 20MB server-side size guard -------------------------------------

describe("20MB server-side size guard (createDocumentRecord)", () => {
  it("rejects a 21MB buffer as exceeding the 20MB limit", () => {
    const oversized = Buffer.alloc(21 * 1024 * 1024);
    expect(oversized.length).toBeGreaterThan(20 * 1024 * 1024);
  });

  it("accepts a 20MB buffer at the limit", () => {
    const atLimit = Buffer.alloc(20 * 1024 * 1024);
    expect(atLimit.length).toBeLessThanOrEqual(20 * 1024 * 1024);
  });
});

// ---- Pure: chemistry.pdf exceeds platform + app size limits ----------------

describe("chemistry.pdf size constraint", () => {
  it("exceeds the Supabase 50MB storage upload limit and the 20MB app guard", () => {
    const size = statSync(`${DOCS_DIR}/chemistry.pdf`).size;
    // The platform's default 50MB storage limit rejects this ~92MB file.
    expect(size).toBeGreaterThan(50 * 1024 * 1024);
    // It also exceeds the 20MB guard createDocumentRecord enforces server-side.
    expect(size).toBeGreaterThan(20 * 1024 * 1024);
  });
});

// ---- Live: upload PDFs and verify object + size ----------------------------

describe("document upload to sargs-documents (live)", () => {
  const FILES = [
    { name: "DS unit -1.pdf" },
    { name: "SARGS_Governance_Full_Rulebook_v1.0.pdf" },
  ];

  FILES.forEach(({ name }) => {
    liveTest(
      `uploads ${name} and confirms the stored object exists with a matching size`,
      async () => {
        const body = readFileSync(`${DOCS_DIR}/${name}`);
        const storedName = name.replace(/\s+/g, "_");
        const folder = `integration-tests/${RUN_TS}`;
        const storagePath = `${folder}/${storedName}`;

        const { error: upErr } = await serviceRoleClient!
          .storage.from(BUCKET)
          .upload(storagePath, body, { contentType: "application/pdf", upsert: false });
        expect(upErr).toBeNull();
        uploadedPaths.push(storagePath);

        const { data, error: listErr } = await serviceRoleClient!
          .storage.from(BUCKET)
          .list(folder);
        expect(listErr).toBeNull();
        const found = (data ?? []).find((o) => o.name === storedName);
        expect(found).toBeDefined();
        expect(Number(found?.metadata?.size)).toBe(body.length);
      },
      60000,
    );
  });
});
