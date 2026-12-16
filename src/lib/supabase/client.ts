"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/config";

let client: SupabaseClient | undefined;

/** One browser client per tab, shared by every screen and Realtime channel. */
export function getSupabase() {
  client ??= createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    // Staff stay signed in on the shop device for 30 days.
    { cookieOptions: { maxAge: SESSION_MAX_AGE_SECONDS } },
  );
  return client;
}
