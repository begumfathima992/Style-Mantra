/**
 * Session cookie rules, shared by the proxy, server and browser clients.
 *
 * @supabase/ssr writes its own maxAge (400 days) and no `secure` flag, so we
 * normalise every auth cookie we write: persistent for 30 days (renewed on each
 * token refresh, so 30 days since last use), secure on HTTPS, SameSite=Lax,
 * Path=/. httpOnly stays off because the browser client must read the session.
 */
import { SESSION_MAX_AGE_SECONDS } from "./config";

export type CookieOpts = {
  path?: string;
  domain?: string;
  maxAge?: number;
  expires?: Date | string | number;
  sameSite?: "lax" | "strict" | "none" | boolean;
  secure?: boolean;
  httpOnly?: boolean;
  priority?: "low" | "medium" | "high";
  partitioned?: boolean;
};

const isRemoval = (o?: CookieOpts) =>
  o?.maxAge === 0 || (o?.expires != null && new Date(o.expires).getTime() <= Date.now());

/** Options for a session cookie we write. `expires` is dropped in favour of maxAge. */
export type PersistentCookieOpts = Omit<CookieOpts, "expires" | "sameSite"> & { sameSite: "lax" };

export function persistentCookieOptions(options: CookieOpts | undefined, secure: boolean): PersistentCookieOpts {
  const rest = { ...options };
  delete rest.expires;
  return {
    ...rest,
    path: "/",
    sameSite: "lax",
    secure,
    httpOnly: false,
    maxAge: isRemoval(options) ? 0 : SESSION_MAX_AGE_SECONDS,
  };
}

/** Supabase auth cookies are named sb-<project-ref>-auth-token (optionally chunked: .0, .1 …). */
export const isAuthCookie = (name: string) => /^sb-.+-auth-token(\.\d+)?$/.test(name);

/** Headers the proxy passes to pages (and always strips from incoming requests). */
export const USER_ID_HEADER = "x-et-user-id";
export const AUTH_STATE_HEADER = "x-et-auth-state"; // signed-in | signed-out | unknown
export const PATH_HEADER = "x-et-path";

type AuthLikeError = { name?: string; status?: number; code?: string; message?: string } | null | undefined;

/**
 * True only when Supabase has definitely said "this session is not valid"
 * (no session, refresh token revoked or already used, user gone, bad JWT).
 * Network failures, timeouts, rate limits and 5xx are NOT a reason to log out.
 */
export function isDefinitiveAuthFailure(error: AuthLikeError): boolean {
  if (!error) return false;
  if (error.name === "AuthSessionMissingError") return true;
  if (error.name === "AuthRetryableFetchError") return false;
  const status = error.status ?? 0;
  if (status === 0 || status === 408 || status === 429 || status >= 500) return false;
  return status >= 400 && status < 500;
}
