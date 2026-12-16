"use client";

import { useEffect, useRef, useState } from "react";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase/client";

type Table = "variants" | "sales" | "stock_movements";
type Listener = {
  table: Table;
  event?: "INSERT" | "UPDATE" | "DELETE" | "*";
  filter?: string;
};
export type RealtimeStatus = "connecting" | "live" | "offline";

/**
 * Subscribe to Postgres changes. The callback always sees the latest closure,
 * so callers don't need to memoise it. Returns the connection status.
 */
export function useRealtime(
  listeners: Listener[],
  onChange: (table: Table, payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => void,
) {
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  });
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const key = JSON.stringify(listeners);

  useEffect(() => {
    const supabase = getSupabase();
    const parsed = JSON.parse(key) as Listener[];
    let channel = supabase.channel(`rt-${parsed.map((l) => l.table).join("-")}-${Math.random().toString(36).slice(2)}`);
    for (const l of parsed) {
      channel = channel.on(
        "postgres_changes",
        { event: l.event ?? "*", schema: "public", table: l.table, ...(l.filter ? { filter: l.filter } : {}) },
        (payload) => cb.current(l.table, payload as RealtimePostgresChangesPayload<Record<string, unknown>>),
      );
    }
    // Make sure Realtime uses the signed-in user's token so RLS lets events through.
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.realtime.setAuth(data.session.access_token);
      channel.subscribe((s) => {
        if (s === "SUBSCRIBED") setStatus("live");
        else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") setStatus("offline");
      });
    });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [key]);

  return status;
}
