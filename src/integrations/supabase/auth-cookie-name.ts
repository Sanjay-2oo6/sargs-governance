// Server-safe constant shared by the client cookie-sync helper and the
// server auth middleware. Contains no client code, so it can be imported
// into the server bundle without pulling client modules.
export const AUTH_COOKIE_NAME = "sb-access-token";
