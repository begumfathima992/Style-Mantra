import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import { AUTH_STATE_HEADER, USER_ID_HEADER } from "@/lib/auth-cookies";
import type { Profile } from "@/lib/types";

type ProfileResult =
  | { status: "ok"; profile: Profile }
  | { status: "signed-out" }
  | { status: "no-profile" }
  | { status: "unavailable" };

/**
 * Who is signed in. The proxy has already verified the session with getUser()
 * (and refreshed it) on this request and passes the user id on in a header it
 * controls, so pages don't hit Supabase Auth a second time.
 */
const loadProfile = cache(async (): Promise<ProfileResult> => {
  const h = await headers();
  const state = h.get(AUTH_STATE_HEADER);
  let userId = h.get(USER_ID_HEADER);
  const supabase = await createSupabaseServer();

  if (!userId) {
    if (state === "signed-out") return { status: "signed-out" };
    // Proxy couldn't reach Supabase Auth: try a local JWT check before giving up.
    const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));
    userId = data?.claims?.sub ?? null;
    if (!userId) return { status: state === "unknown" ? "unavailable" : "signed-out" };
  }

  const { data, error } = await supabase.from("profiles").select("id, name, role").eq("id", userId).maybeSingle();
  if (error) return { status: "unavailable" };
  return data ? { status: "ok", profile: data as Profile } : { status: "no-profile" };
});

/** The signed-in staff member, or null. */
export async function getProfile(): Promise<Profile | null> {
  const r = await loadProfile();
  return r.status === "ok" ? r.profile : null;
}

export async function requireProfile() {
  const r = await loadProfile();
  if (r.status === "ok") return r.profile;
  if (r.status === "signed-out") redirect("/login");
  // Signed in but no staff profile (e.g. a self sign-up): no access to anything.
  if (r.status === "no-profile") redirect("/no-access");
  // Network trouble is never a reason to sign someone out: show the retry screen.
  throw new Error("Can't reach the shop server right now. Check the connection and try again.");
}

/** Owner-only screens. RLS and the RPCs enforce this again on the server. */
export async function requireOwner() {
  const profile = await requireProfile();
  if (profile.role !== "owner") redirect("/pos");
  return profile;
}
