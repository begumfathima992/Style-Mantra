"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Minus, PackageCheck, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { LiveBadge, PageHeader } from "@/components/app/page-header";
import { imageFor } from "@/lib/catalog";
import { ProductThumb } from "@/components/app/product-thumb";
import { StockGrid } from "@/components/app/stock-grid";
import { useCatalog } from "@/hooks/use-catalog";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

export function StockInScreen() {
  const { products, realtime, error } = useCatalog();
  const [productId, setProductId] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const product = products?.find((p) => p.id === (productId ?? products[0]?.id)) ?? null;
  const entries = Object.entries(qty).filter(([, n]) => n > 0);
  const units = entries.reduce((s, [, n]) => s + n, 0);

  const bump = (id: string, d: number) =>
    setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(9999, (q[id] ?? 0) + d)) }));

  async function save() {
    if (!product || entries.length === 0) return;
    setBusy(true);
    const { data, error } = await getSupabase().rpc("receive_stock_batch", {
      p_items: entries.map(([variant_id, n]) => ({ variant_id, qty: n })),
      p_reason: reason.trim() || "Delivery",
    });
    setBusy(false);
    if (error) return toast.error("Stock not saved", { description: friendlyError(error) });
    toast.success(`Received ${data.units} unit${data.units === 1 ? "" : "s"}`, {
      description: `${product.name} · ${data.lines} line${data.lines === 1 ? "" : "s"}`,
    });
    setQty({});
    setReason("");
  }

  return (
    <div>
      <PageHeader
        title="Stock in"
        description="Pick a product, enter what arrived, and save it in one go."
        actions={<LiveBadge status={realtime} />}
      />
      <div className="space-y-5 px-4 pb-32 md:px-8">
        {error && <p className="rounded-lg bg-danger-soft p-3 text-sm text-destructive">{error}</p>}
        <div className="flex gap-3 overflow-x-auto pb-1">
          {!products && <Skeleton className="h-20 w-64 rounded-2xl" />}
          {products?.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                if (entries.length && p.id !== product?.id && !confirm("Discard the quantities you've entered?")) return;
                setProductId(p.id);
                setQty({});
              }}
              className={cn(
                "flex shrink-0 items-center gap-3 rounded-2xl border bg-card p-2 pr-5 text-left transition-colors",
                p.id === product?.id ? "border-primary ring-2 ring-primary" : "hover:bg-muted",
              )}
            >
              <ProductThumb src={imageFor(p)} name={p.name} colour={p.variants[0]?.colour} className="size-14 rounded-xl" />
              <div>
                <div className="text-xs text-muted-foreground">{p.code}</div>
                <div className="font-semibold">{p.name}</div>
              </div>
            </button>
          ))}
        </div>

        {product && (
          <section className="rounded-2xl border bg-card p-4 shadow-xs md:p-5">
            <h2 className="mb-1 font-heading text-lg font-semibold">{product.name}</h2>
            <p className="mb-3 text-sm text-muted-foreground">Quantity received per colour and size. Current stock is shown under each box.</p>
            <StockGrid
              product={product}
              rowTotal={(vs) => {
                const n = vs.reduce((s, v) => s + (qty[v.id] ?? 0), 0);
                return n ? <span className="text-success">+{n}</span> : <span className="text-muted-foreground">–</span>;
              }}
              renderCell={(v) =>
                v ? (
                  <div className="flex flex-col items-center gap-1">
                    <div className="flex w-full items-center rounded-lg border bg-background">
                      <button className="hidden h-12 w-8 items-center justify-center text-muted-foreground lg:flex" onClick={() => bump(v.id, -1)} aria-label="Less">
                        <Minus className="size-3.5" />
                      </button>
                      <input
                        inputMode="numeric"
                        aria-label={`${v.colour} ${v.size} received`}
                        value={qty[v.id] ? String(qty[v.id]) : ""}
                        placeholder="0"
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(/\D/g, "").slice(0, 4) || 0);
                          setQty((q) => ({ ...q, [v.id]: n }));
                        }}
                        onFocus={(e) => e.currentTarget.select()}
                        className={cn(
                          "tabular h-12 w-full min-w-0 bg-transparent text-center text-lg font-semibold outline-none placeholder:text-muted-foreground/40",
                          qty[v.id] && "text-success",
                        )}
                      />
                      <button className="hidden h-12 w-8 items-center justify-center text-muted-foreground lg:flex" onClick={() => bump(v.id, 1)} aria-label="More">
                        <Plus className="size-3.5" />
                      </button>
                    </div>
                    <span className="tabular text-[11px] text-muted-foreground">
                      {v.stock}
                      {qty[v.id] ? <b className="text-success"> → {v.stock + qty[v.id]}</b> : " now"}
                    </span>
                  </div>
                ) : (
                  <div className="h-12 rounded-lg border border-dashed" />
                )
              }
            />
            <div className="mt-4 max-w-md space-y-1.5">
              <Label htmlFor="reason">Note (supplier, delivery ref)</Label>
              <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Delivery" className="h-11" />
            </div>
          </section>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 p-3 backdrop-blur md:bottom-0 md:left-60 lg:left-64">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div className="text-sm">
            {units > 0 ? (
              <>
                <b className="tabular text-lg">{units}</b> unit{units === 1 ? "" : "s"} across {entries.length} line
                {entries.length === 1 ? "" : "s"}
              </>
            ) : (
              <span className="text-muted-foreground">Nothing entered yet</span>
            )}
          </div>
          <div className="flex gap-2">
            {units > 0 && (
              <Button variant="ghost" className="h-12" onClick={() => setQty({})}>
                Clear
              </Button>
            )}
            <Button size="lg" className="h-12 px-6 text-base" disabled={busy || units === 0} onClick={save}>
              {busy ? <Loader2 className="animate-spin" /> : <PackageCheck />}
              Save stock in
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
