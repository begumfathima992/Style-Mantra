import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

/** The signed-in staff member, or null if not signed in / not set up as staff. */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createSupabaseServer();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return null;
  const { data } = await supabase.from("profiles").select("id, name, role").eq("id", userId).maybeSingle();
  return (data as Profile | null) ?? null;
});

export async function requireProfile() {
  const profile = await getProfile();
  // Signed in but no staff profile (e.g. a self sign-up): no access to anything.
  if (!profile) redirect("/no-access");
  return profile;
}

/** Owner-only screens. RLS and the RPCs enforce this again on the server. */
export async function requireOwner() {
  const profile = await requireProfile();
  if (profile.role !== "owner") redirect("/pos");
  return profile;
}
