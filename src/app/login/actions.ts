"use server";

import { createSupabaseServer } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/errors";

/**
 * Signs in on the server so the session cookies arrive as HTTP Set-Cookie
 * headers (persistent, 30 days). Safari limits cookies written by page scripts
 * to 7 days, which is why the browser itself doesn't do this.
 */
export async function signIn(email: string, password: string): Promise<{ error: string | null }> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (!error) return { error: null };
  return { error: /invalid/i.test(error.message) ? "Email or password is incorrect." : friendlyError(error) };
}
