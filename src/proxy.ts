import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  AUTH_STATE_HEADER,
  USER_ID_HEADER,
  isAuthCookie,
  isDefinitiveAuthFailure,
  persistentCookieOptions,
} from "@/lib/auth-cookies";

const PUBLIC_PATHS = ["/login", "/offline", "/api/version"];

/**
 * Runs on every request except static files, the manifest and the service worker.
 *
 * 1. getUser() checks the session with Supabase Auth and, if the access token
 *    has expired, refreshes it. Refreshed cookies are written back to both the
 *    request (so the page renders with them) and the response (so the phone
 *    stores them).
 * 2. Auth cookies are always re-sent as persistent 30-day cookies, so the
 *    30 days count from last use and Safari's 7-day cap on script-written
 *    cookies never applies.
 * 3. We only send someone to /login when Supabase definitely says the session
 *    is gone. A slow network or a Supabase hiccup lets the request through.
 */
export async function proxy(request: NextRequest) {
  const secure = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  const written = new Map<string, { value: string; options: ReturnType<typeof persistentCookieOptions> }>();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          for (const { name, value, options } of toSet) {
            request.cookies.set(name, value);
            written.set(name, { value, options: persistentCookieOptions(options, secure) });
          }
        },
      },
    },
  );

  const hasAuthCookie = request.cookies.getAll().some((c) => isAuthCookie(c.name));
  let state: "signed-in" | "signed-out" | "unknown" = "signed-out";
  let userId: string | null = null;
  if (hasAuthCookie) {
    // Don't put code between createServerClient and getUser().
    const { data, error } = await supabase.auth.getUser();
    if (data.user) {
      state = "signed-in";
      userId = data.user.id;
    } else if (!isDefinitiveAuthFailure(error)) {
      state = "unknown"; // network/5xx/rate-limit: keep the session, try again next request
    }
  }

  // Headers for the page. request.headers already carries any refreshed cookies.
  const forward = new Headers(request.headers);
  forward.delete(USER_ID_HEADER); // never trust these from the outside world
  forward.set(AUTH_STATE_HEADER, state);
  if (userId) forward.set(USER_ID_HEADER, userId);

  let response: NextResponse;
  if (state === "signed-out" && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = path === "/" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    response = NextResponse.redirect(url);
  } else if (state === "signed-in" && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    response = NextResponse.redirect(url);
  } else {
    response = NextResponse.next({ request: { headers: forward } });
  }

  // Cookies Supabase just wrote (refresh or sign-out), always on the response —
  // redirects included, so a refreshed token is never thrown away.
  for (const [name, { value, options }] of written) response.cookies.set(name, value, options);

  // Sliding 30 days: re-send the current session cookies as persistent cookies.
  if (state === "signed-in") {
    for (const c of request.cookies.getAll()) {
      if (isAuthCookie(c.name) && !written.has(c.name)) {
        response.cookies.set(c.name, c.value, persistentCookieOptions(undefined, secure));
      }
    }
  }

  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    // Everything except static files, the manifest and the service worker.
    "/((?!_next/static|_next/image|icons/|favicon.ico|icon.svg|apple-icon.png|manifest.webmanifest|sw.js|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml|js|css|woff2?)$).*)",
  ],
};
