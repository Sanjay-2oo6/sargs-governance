// Client-only helper that keeps the user's Supabase access token in sync with
// a cookie the browser sends automatically on same-origin server-function RPCs.
// TanStack Start server functions (createServerFn) do not forward the Supabase
// JWT as a Bearer Authorization header, so we mirror the session token into a
// cookie that the auth middleware (auth-middleware.ts) can read.
//
// SEC-008 / B-07 NOTE: document.cookie CANNOT set the HttpOnly flag — only
// the server can do that via a Set-Cookie response header. This client-side
// cookie is therefore readable by JavaScript, which is a known limitation.
// TODO: migrate to a server-side Set-Cookie flow using setAuthCookieServer
// (see auth-cookie-server.ts) so the production cookie becomes fully HttpOnly.
// The server action is already called below as a belt-and-suspenders measure.
import { supabase } from "@/integrations/supabase/client";
import { AUTH_COOKIE_NAME } from "./auth-cookie-name";

let started = false;

function setCookie(token: string) {
  // Add Secure flag when served over HTTPS; SameSite=Strict tightens CSRF
  // protection vs. the previous SameSite=Lax.
  // HttpOnly cannot be set here — see the comment at the top of this file.
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${AUTH_COOKIE_NAME}=${encodeURIComponent(
    token,
  )}; path=/; max-age=604800; SameSite=Strict${secure}`;
}

function clearCookie() {
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${AUTH_COOKIE_NAME}=; path=/; max-age=0; SameSite=Strict${secure}`;
}

export function startAuthCookieSync() {
  if (started || typeof window === "undefined") return;
  started = true;

  // One listener handles INITIAL_SESSION / SIGNED_IN / TOKEN_REFRESHED (token
  // present) and SIGNED_OUT (no session → erase cookie). supabase-js fires
  // SIGNED_IN before signInWithPassword resolves, so the cookie is set before
  // the post-login navigate("/app") happens.
  supabase.auth.onAuthStateChange((_evt, sess) => {
    if (sess?.access_token) {
      setCookie(sess.access_token);
      // Belt-and-suspenders: also ask the server to set an HttpOnly cookie.
      import("./auth-cookie-server").then(({ setAuthCookieServer }) => {
        setAuthCookieServer({ data: { token: sess.access_token } }).catch((e: unknown) =>
          console.warn("[auth-cookie] server HttpOnly cookie set failed:", e),
        );
      }).catch(() => {});
    } else {
      clearCookie();
      import("./auth-cookie-server").then(({ setAuthCookieServer }) => {
        setAuthCookieServer({ data: { token: null } }).catch((e: unknown) =>
          console.warn("[auth-cookie] server HttpOnly cookie clear failed:", e),
        );
      }).catch(() => {});
    }
  });

  // On a hard reload while already logged in, onAuthStateChange fires
  // INITIAL_SESSION, but prime the cookie explicitly too so the very first
  // server-function call on /app has a token available.
  supabase.auth.getSession().then(({ data }) => {
    if (data.session?.access_token) setCookie(data.session.access_token);
  });
}
