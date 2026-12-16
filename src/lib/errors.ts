import type { PostgrestError } from "@supabase/supabase-js";

/** Turn a Supabase / Postgres error into a sentence a shop assistant can act on. */
export function friendlyError(error: unknown): string {
  if (!error) return "Something went wrong";
  const e = error as Partial<PostgrestError> & { message?: string; status?: number };
  const msg = e.message ?? String(error);
  if (/Failed to fetch|NetworkError|fetch failed|Load failed/i.test(msg)) {
    return "Can't reach the server. Check the shop Wi-Fi and try again.";
  }
  if (e.code === "42501" && !/owner|staff/i.test(msg)) return "You don't have permission to do that.";
  if (e.code === "23505") {
    if (/sku/i.test(msg)) return "That SKU already exists.";
    if (/code/i.test(msg)) return "That product code is already used.";
    if (/barcode/i.test(msg)) return "That barcode is already used by another item.";
    return "That already exists.";
  }
  if (e.code === "23514") return "That value isn't allowed.";
  if (/JWT|session/i.test(msg)) return "Your session expired. Please sign in again.";
  return msg;
}
