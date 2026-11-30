// Server action that sets an HttpOnly auth cookie via response headers.
// Only the server can set HttpOnly — this is the proper secure path.
// Called from the client-side auth-cookie.ts in addition to the JS-accessible
// client cookie (belt-and-suspenders until the client cookie is removed).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AUTH_COOKIE_NAME } from "./auth-cookie-name";

export const setAuthCookieServer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ token: z.string().nullable() }).parse(d),
  )
  .handler(async ({ data }) => {
    // getWebRequest / appendHeader are available in the TanStack Start / Vinxi
    // server context. We access them via Function constructor to prevent
    // Rollup from trying to statically bundle them — they only exist at runtime
    // inside a Cloudflare Worker request cycle.
    // If they are unavailable (e.g. during SSG or tests), we silently skip.
    try {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const { getWebRequest, appendHeader } = await (new Function(
        'return import("vinxi/http")',
      )() as Promise<typeof import("vinxi/http")>);

      const req = getWebRequest();
      if (!req) return { ok: true };

      const isHttps =
        req.url?.startsWith("https:") ||
        req.headers.get("x-forwarded-proto") === "https";
      const secure = isHttps ? "; Secure" : "";

      let cookieValue: string;
      if (data.token) {
        cookieValue = `${AUTH_COOKIE_NAME}=${encodeURIComponent(data.token)}; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=604800`;
      } else {
        cookieValue = `${AUTH_COOKIE_NAME}=; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=0`;
      }

      appendHeader("Set-Cookie", cookieValue);
    } catch (e) {
      // Log a warning but never crash — the client cookie is still the fallback.
      console.warn("[auth-cookie-server] Could not set HttpOnly cookie:", e);
    }

    return { ok: true };
  });
