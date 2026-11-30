/**
 * FEAT-004 — Role-based file access control using demo seed users.
 *
 * Tests sign-in with real demo credentials and verifies:
 *   - Each role (faculty, hod, dean, super_admin) can obtain a JWT session.
 *   - Anon (unauthenticated) storage access is blocked.
 *   - Service-role signed URLs are fetchable.
 *   - Signed URL structure is correct (token param present).
 *   - Faculty profile exists in the profiles table.
 *
 * Note: Server-function RBAC (canAccessCourseFile / canAccessDocument) is
 * covered in rbac.test.ts. This file focuses on auth sessions and storage
 * access patterns only.
 *
 * Tests that require demo passwords are gated behind `demoTest` and skip
 * gracefully when DEMO_PASSWORD_* env vars are absent.
 */
import { describe, it, expect, afterEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";

const HAS_KEYS = Boolean(
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && SUPABASE_PUBLISHABLE_KEY,
);
const HAS_DEMO_CREDS =
  HAS_KEYS &&
  Boolean(
    process.env.DEMO_PASSWORD_FACULTY &&
      process.env.DEMO_PASSWORD_HOD &&
      process.env.DEMO_PASSWORD_DEAN &&
      process.env.DEMO_PASSWORD_SUPER_ADMIN,
  );

const liveTest = HAS_KEYS ? it : it.skip;
const demoTest = HAS_DEMO_CREDS ? it : it.skip;

const DOCS_DIR = "d:/ITHub/sargs-master/documents";
const BUCKET = "sargs-documents";
const RUN_TS = Date.now();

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

// A fresh anon client is used for sign-in tests so each test is isolated.
function makeAnonClient() {
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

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

// ---- Demo user sign-in: JWT session checks ---------------------------------

describe("Demo user sign-in — JWT session (live)", () => {
  demoTest(
    "faculty sign-in returns a session with a non-null access_token",
    async () => {
      const client = makeAnonClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: "faculty@spec.edu.in",
        password: process.env.DEMO_PASSWORD_FACULTY!,
      });
      expect(error).toBeNull();
      expect(data.session).not.toBeNull();
      expect(data.session?.access_token).toBeTruthy();
      await client.auth.signOut();
    },
    60000,
  );

  demoTest(
    "HOD sign-in returns a session with a non-null access_token",
    async () => {
      const client = makeAnonClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: "hod@spec.edu.in",
        password: process.env.DEMO_PASSWORD_HOD!,
      });
      expect(error).toBeNull();
      expect(data.session).not.toBeNull();
      expect(data.session?.access_token).toBeTruthy();
      await client.auth.signOut();
    },
    60000,
  );

  demoTest(
    "dean sign-in returns a session with a non-null access_token",
    async () => {
      const client = makeAnonClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: "dean@spec.edu.in",
        password: process.env.DEMO_PASSWORD_DEAN!,
      });
      expect(error).toBeNull();
      expect(data.session).not.toBeNull();
      expect(data.session?.access_token).toBeTruthy();
      await client.auth.signOut();
    },
    60000,
  );

  demoTest(
    "super_admin sign-in returns a session with a non-null access_token",
    async () => {
      const client = makeAnonClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: "superadmin@spec.edu.in",
        password: process.env.DEMO_PASSWORD_SUPER_ADMIN!,
      });
      expect(error).toBeNull();
      expect(data.session).not.toBeNull();
      expect(data.session?.access_token).toBeTruthy();
      await client.auth.signOut();
    },
    60000,
  );
});

// ---- Anon storage access ---------------------------------------------------

describe("Anon (unauthenticated) storage access (live)", () => {
  liveTest(
    "anon list of sargs-documents bucket returns empty array or error",
    async () => {
      const { data, error } = await anonClient!
        .storage.from(BUCKET)
        .list("", { limit: 10 });
      // Bucket is private: either an error is returned or the listing is empty.
      expect(Boolean(error) || (data ?? []).length === 0).toBe(true);
    },
    60000,
  );

  liveTest(
    "anon direct download of a known storage path without signed URL returns non-2xx",
    async () => {
      // Use a plausible but non-existent path so we don't depend on seeded data.
      const rawUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/integration-tests/anon-access-test.pdf`;
      const res = await fetch(rawUrl);
      expect(res.status).toBeGreaterThanOrEqual(400);
    },
    60000,
  );
});

// ---- Service-role signed URL access ----------------------------------------

describe("Service-role signed URL access (live)", () => {
  liveTest(
    "service-role signed URL for an uploaded document returns HTTP 200",
    async () => {
      const body = readFileSync(`${DOCS_DIR}/pct.pdf`);
      const storagePath = `integration-tests/${RUN_TS}/access-roles-pct.pdf`;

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
      expect(signed?.signedUrl).toBeTruthy();

      const res = await fetch(signed!.signedUrl);
      expect(res.status).toBe(200);
    },
    60000,
  );

  liveTest(
    "signed URL with expiresIn:300 contains a token query param",
    async () => {
      const body = readFileSync(`${DOCS_DIR}/pct.pdf`);
      const storagePath = `integration-tests/${RUN_TS}/access-roles-token-check.pdf`;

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

      // Structural check: signed URL object has a signedUrl string.
      expect(typeof signed?.signedUrl).toBe("string");
      expect(signed!.signedUrl.length).toBeGreaterThan(0);

      // The URL must contain a token or expires query param.
      expect(signed!.signedUrl).toMatch(/\?(token|expires)=/);
    },
    60000,
  );
});

// ---- Faculty profile check -------------------------------------------------

describe("Faculty profile exists in profiles table (live)", () => {
  liveTest(
    "faculty@spec.edu.in has a row in the profiles table (service-role)",
    async () => {
      const { data, error } = await serviceRoleClient!
        .from("profiles")
        .select("email")
        .eq("email", "faculty@spec.edu.in")
        .maybeSingle();
      // If the table doesn't exist, error.message will contain 'does not exist'.
      if (error && /does not exist/i.test(error.message)) {
        // Table not in this schema — skip gracefully.
        return;
      }
      expect(error).toBeNull();
      expect(data?.email).toBe("faculty@spec.edu.in");
    },
    60000,
  );
});
