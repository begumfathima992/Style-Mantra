"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { sizeRank } from "@/lib/catalog";
import type { Product, Variant } from "@/lib/types";
import { useRealtime } from "./use-realtime";

const sortVariants = (vs: Variant[]) => {
  const colourOrder = [...new Set(vs.map((v) => v.colour))];
  return [...vs].sort(
    (a, b) => colourOrder.indexOf(a.colour) - colourOrder.indexOf(b.colour) || sizeRank(a.size) - sizeRank(b.size),
  );
};

/**
 * Products with their variants, kept live: any stock change anywhere (another
 * till, stock in, a return) is pushed in by Supabase Realtime.
 */
export function useCatalog({ includeInactive = false } = {}) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    let q = getSupabase()
      .from("products")
      .select(
        "id, code, name, description, category_id, price_pence, image_url, active, created_at, variants(id, product_id, colour, size, sku, barcode, stock, low_stock_threshold, image_url, created_at)",
      )
      .order("code");
    if (!includeInactive) q = q.eq("active", true);
    const { data, error } = await q;
    if (error) {
      setError(friendlyError(error));
      return;
    }
    setError(null);
    setProducts(
      (data as unknown as (Product & { variants: (Variant & { created_at: string })[] })[]).map((p) => ({
        ...p,
        variants: sortVariants(
          [...p.variants].sort((a, b) => a.created_at.localeCompare(b.created_at)),
        ),
      })),
    );
  }, [includeInactive]);

  useEffect(() => {
    // Initial fetch; the state updates land after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  /** Optimistic local change, e.g. right after a sale; Realtime confirms it. */
  const patchStock = useCallback((changes: Record<string, number>) => {
    setProducts((prev) =>
      prev?.map((p) => ({
        ...p,
        variants: p.variants.map((v) => (v.id in changes ? { ...v, stock: Math.max(0, v.stock + changes[v.id]) } : v)),
      })) ?? prev,
    );
  }, []);

  const status = useRealtime([{ table: "variants" }], (_t, payload) => {
    if (payload.eventType === "UPDATE") {
      const row = payload.new as unknown as Variant;
      setProducts((prev) =>
        prev?.map((p) =>
          p.id !== row.product_id
            ? p
            : {
                ...p,
                variants: p.variants.map((v) => (v.id === row.id ? { ...v, ...row } : v)),
              },
        ) ?? prev,
      );
      setFlash((f) => ({ ...f, [row.id]: Date.now() }));
    } else {
      load();
    }
  });

  const variantIndex = new Map<string, { product: Product; variant: Variant }>();
  for (const p of products ?? []) for (const v of p.variants) variantIndex.set(v.id, { product: p, variant: v });

  return { products, error, reload: load, patchStock, realtime: status, flash, variantIndex };
}
