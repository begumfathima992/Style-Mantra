"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { LiveBadge, PageHeader } from "@/components/app/page-header";
import { imageFor } from "@/lib/catalog";
import { ProductThumb } from "@/components/app/product-thumb";
import { StockGrid, stockCellClass } from "@/components/app/stock-grid";
import { useCatalog } from "@/hooks/use-catalog";
import { useProfile } from "@/components/app/profile-context";
import { formatGBPShort } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Product, Variant } from "@/lib/types";
import { MovementSheet } from "./movement-sheet";

export function InventoryScreen() {
  const profile = useProfile();
  const { products, error, realtime, flash } = useCatalog({ includeInactive: profile.role === "owner" });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ product: Product; variant: Variant } | null>(null);

  const q = query.trim().toLowerCase();
  const visible = (products ?? [])
    .map((p) => {
      if (!q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)) return { p, colours: undefined };
      const colours = [
        ...new Set(
          p.variants
            .filter((v) => v.colour.toLowerCase().includes(q) || v.sku.toLowerCase().includes(q) || v.barcode.includes(q))
            .map((v) => v.colour),
        ),
      ];
      return colours.length ? { p, colours } : null;
    })
    .filter((x): x is { p: Product; colours: string[] | undefined } => x !== null);

  const all = (products ?? []).flatMap((p) => p.variants);
  const overall = all.reduce((s, v) => s + v.stock, 0);
  const out = all.filter((v) => v.stock === 0).length;
  const low = all.filter((v) => v.stock > 0 && v.stock <= v.low_stock_threshold).length;
  const value = (products ?? []).reduce((s, p) => s + p.price_pence * p.variants.reduce((a, v) => a + v.stock, 0), 0);

  // Keep the open history in sync with live stock.
  const live = open ? (products ?? []).flatMap((p) => p.variants).find((v) => v.id === open.variant.id) : null;

  return (
    <div>
      <PageHeader
        title="Inventory"
        description={
          profile.role === "owner" ? "Tap any cell for its history or to correct a count." : "Tap any cell to see its history."
        }
        actions={<LiveBadge status={realtime} />}
      />

      <div className="space-y-5 px-4 pb-10 md:px-8">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Units in stock" value={overall.toLocaleString("en-GB")} />
          <Stat label="Retail value" value={formatGBPShort(value)} />
          <Stat label="Low stock" value={String(low)} tone="low" />
          <Stat label="Sold out" value={String(out)} tone="out" />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative max-w-md flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, SKU or colour"
              className="h-12 bg-card pl-11 text-base"
            />
          </div>
          <Legend />
        </div>

        {error && <p className="rounded-lg bg-danger-soft p-3 text-sm text-destructive">{error}</p>}
        {!products && <Skeleton className="h-64 rounded-2xl" />}

        {visible.map(({ p, colours }) => {
          const total = p.variants.reduce((s, v) => s + v.stock, 0);
          return (
            <section key={p.id} className={cn("rounded-2xl border bg-card p-4 shadow-xs md:p-5", !p.active && "opacity-60")}>
              <div className="mb-3 flex items-center gap-3">
                <ProductThumb src={imageFor(p)} name={p.name} colour={p.variants[0]?.colour} className="size-14 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                    {p.code} · {formatGBPShort(p.price_pence)}
                    {!p.active && " · hidden from till"}
                  </div>
                  <h2 className="truncate font-heading text-lg font-semibold">{p.name}</h2>
                </div>
                <div className="text-right">
                  <div className="tabular font-heading text-3xl font-semibold">{total}</div>
                  <div className="text-xs text-muted-foreground">units</div>
                </div>
              </div>
              <StockGrid
                product={p}
                colours={colours}
                rowTotal={(vs) => vs.reduce((s, v) => s + v.stock, 0)}
                renderCell={(v) =>
                  v ? (
                    <button
                      key={flash[v.id] ?? 0}
                      onClick={() => setOpen({ product: p, variant: v })}
                      className={cn(stockCellClass(v), flash[v.id] && "flash")}
                      title={`${v.sku} · ${v.stock} in stock`}
                    >
                      {v.stock}
                    </button>
                  ) : (
                    <div className="h-12 rounded-lg border border-dashed" />
                  )
                }
              />
            </section>
          );
        })}

        {products && visible.length === 0 && (
          <p className="py-10 text-center text-muted-foreground">Nothing matches “{query}”.</p>
        )}

        {products && products.length > 0 && (
          <div className="flex justify-end gap-2 text-sm text-muted-foreground">
            Overall total: <b className="tabular text-foreground">{overall} units</b>
          </div>
        )}
      </div>

      <MovementSheet
        target={open && live ? { product: open.product, variant: live } : null}
        onClose={() => setOpen(null)}
        canAdjust={profile.role === "owner"}
      />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "low" | "out" }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div
        className={cn(
          "tabular mt-1 font-heading text-2xl font-semibold",
          tone === "low" && value !== "0" && "text-amber-700",
          tone === "out" && value !== "0" && "text-destructive",
        )}
      >
        {value}
      </div>
    </div>
  );
}

function Legend() {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span className="size-3 rounded border border-amber-300 bg-warning-soft" /> Low
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-3 rounded border border-destructive/30 bg-danger-soft" /> Sold out
      </span>
    </div>
  );
}
