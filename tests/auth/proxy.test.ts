import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Fake Supabase: each test decides what getUser() returns and which cookies it writes.
type SetAll = (c: { name: string; value: string; options: Record<string, unknown> }[]) => void;
const fake = vi.hoisted(() => ({
  getUser: async (...args: [setAll: (c: never[]) => void]): Promise<{ data: { user: { id: string } | null }; error: unknown }> => {
    void args;
    return { data: { user: null }, error: null };
  },
  calls: 0,
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_u: string, _k: string, opts: { cookies: { setAll: SetAll } }) => ({
    auth: {
      getUser: () => {
        fake.calls++;
        return fake.getUser(opts.cookies.setAll as never);
      },
    },
  }),
}));

const { proxy, config } = await import("@/proxy");
const { isDefinitiveAuthFailure } = await import("@/lib/auth-cookies");

const COOKIE = "sb-rqvh-auth-token";
const THIRTY_DAYS = 60 * 60 * 24 * 30;
const req = (path: string, cookie?: string) =>
  new NextRequest(`https://shop.example.com${path}`, { headers: cookie ? { cookie } : {} });

beforeEach(() => {
  fake.calls = 0;
});

describe("proxy: staying signed in", () => {
  it("signed in: passes through and re-sends the session as a persistent 30-day cookie", async () => {
    fake.getUser = async () => ({ data: { user: { id: "u1" } }, error: null });
    const res = await proxy(req("/scan", `${COOKIE}=base64-abc`));
    expect(res.headers.get("location")).toBeNull();
    const c = res.cookies.get(COOKIE)!;
    expect(c.value).toBe("base64-abc");
    expect(c).toMatchObject({ maxAge: THIRTY_DAYS, secure: true, sameSite: "lax", path: "/" });
    expect(res.headers.get("x-middleware-request-x-et-user-id")).toBe("u1");
  });

  it("expired access token: refreshed cookies are written to the response with 30-day maxAge", async () => {
    fake.getUser = async (setAll) => {
      (setAll as unknown as SetAll)([{ name: COOKIE, value: "base64-new", options: { maxAge: 400 * 86400, path: "/" } }]);
      return { data: { user: { id: "u1" } }, error: null };
    };
    const res = await proxy(req("/", `${COOKIE}=base64-old`));
    const c = res.cookies.get(COOKIE)!;
    expect(c.value).toBe("base64-new");
    expect(c).toMatchObject({ maxAge: THIRTY_DAYS, secure: true, sameSite: "lax", path: "/" });
  });

  it("network error / Supabase down: does NOT redirect to /login", async () => {
    fake.getUser = async () => ({
      data: { user: null },
      error: { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" },
    });
    const res = await proxy(req("/scan", `${COOKIE}=base64-abc`));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-request-x-et-auth-state")).toBe("unknown");
  });

  it("Supabase 500 / 429: does NOT redirect", async () => {
    for (const status of [500, 502, 429]) {
      fake.getUser = async () => ({ data: { user: null }, error: { name: "AuthApiError", status } });
      const res = await proxy(req("/inventory", `${COOKIE}=x`));
      expect(res.headers.get("location")).toBeNull();
    }
  });

  it("revoked / invalid refresh token: redirects to /login", async () => {
    fake.getUser = async () => ({
      data: { user: null },
      error: { name: "AuthApiError", status: 400, code: "refresh_token_not_found" },
    });
    const res = await proxy(req("/inventory", `${COOKIE}=x`));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });

  it("no auth cookie: redirects to /login?next=… without calling Supabase", async () => {
    const res = await proxy(req("/stock-in"));
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/login");
    expect(loc.searchParams.get("next")).toBe("/stock-in");
    expect(fake.calls).toBe(0);
  });

  it("removal cookies (sign-out) keep maxAge 0", async () => {
    fake.getUser = async (setAll) => {
      (setAll as unknown as SetAll)([{ name: COOKIE, value: "", options: { maxAge: 0 } }]);
      return { data: { user: null }, error: { name: "AuthSessionMissingError", status: 400 } };
    };
    const res = await proxy(req("/", `${COOKIE}=x`));
    expect(res.cookies.get(COOKIE)!.maxAge).toBe(0);
  });

  it("strips a spoofed user-id header", async () => {
    const r = new NextRequest("https://shop.example.com/login", { headers: { "x-et-user-id": "attacker" } });
    const res = await proxy(r);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-request-x-et-auth-state")).toBe("signed-out");
    expect(res.headers.get("x-middleware-request-x-et-user-id")).toBeNull();
  });

  it("matcher skips static files, the manifest and the service worker", () => {
    const re = new RegExp(`^${config.matcher[0]}$`);
    for (const p of ["/sw.js", "/manifest.webmanifest", "/_next/static/a.js", "/icons/icon-192.png", "/seed.jpg"])
      expect(re.test(p), p).toBe(false);
    for (const p of ["/", "/login", "/scan", "/api/version", "/products/hanger-labels"]) expect(re.test(p), p).toBe(true);
  });

  it("classifies auth errors", () => {
    expect(isDefinitiveAuthFailure(null)).toBe(false);
    expect(isDefinitiveAuthFailure({ name: "AuthSessionMissingError" })).toBe(true);
    expect(isDefinitiveAuthFailure({ name: "AuthRetryableFetchError", status: 0 })).toBe(false);
    expect(isDefinitiveAuthFailure({ status: 403 })).toBe(true);
    expect(isDefinitiveAuthFailure({ status: 503 })).toBe(false);
  });
});
