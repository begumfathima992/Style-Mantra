"use client";

import { createBrowserClient, parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { persistentCookieOptions } from "@/lib/auth-cookies";

let client: SupabaseClient | undefined;

/** One browser client per tab, shared by every screen and Realtime channel. */
export function getSupabase() {
  client ??= createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      cookies: {
        getAll: () => parseCookieHeader(document.cookie).map(({ name, value }) => ({ name, value: value ?? "" })),
        setAll: (toSet) => {
          const secure = location.protocol === "https:";
          for (const { name, value, options } of toSet) {
            document.cookie = serializeCookieHeader(name, value, persistentCookieOptions(options, secure));
          }
        },
      },
    },
  );
  return client;
}
