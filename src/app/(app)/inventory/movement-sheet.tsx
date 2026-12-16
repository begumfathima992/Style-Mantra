"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowDownRight, ArrowUpRight, Loader2, PackagePlus, RotateCcw, ShoppingBag, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Swatch } from "@/components/app/product-thumb";
import { useRealtime } from "@/hooks/use-realtime";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { colourLabel, stockLevel } from "@/lib/catalog";
import { cn, fmtDateTime } from "@/lib/utils";
import type { Movement, MovementType, Product, Variant } from "@/lib/types";

const TYPE: Record<MovementType, { label: string; icon: typeof ShoppingBag; cls: string }> = {
  received: { label: "Received", icon: PackagePlus, cls: "bg-success/10 text-success" },
  sold: { label: "Sold", icon: ShoppingBag, cls: "bg-primary/10 text-primary" },
  returned: { label: "Returned", icon: RotateCcw, cls: "bg-blue-500/10 text-blue-700" },
  adjusted: { label: "Adjusted", icon: SlidersHorizontal, cls: "bg-amber-500/10 text-amber-800" },
};

export function MovementSheet({
  target,
  onClose,
  canAdjust,
}: {
  target: { product: Product; variant: Variant } | null;
  onClose: () => void;
  canAdjust: boolean;
}) {
  const variantId = target?.variant.id;
  const [moves, setMoves] = useState<Movement[] | null>(null);
  const [count, setCount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!variantId) return;
    const { data, error } = await getSupabase()
      .from("stock_movements")
      .select("id, type, qty_change, stock_after, reason, created_at, staff:profiles(name), sale:sales!stock_movements_ref_sale_id_fkey(receipt_no)")
      .eq("variant_id", variantId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) toast.error(friendlyError(error));
    setMoves((data as unknown as Movement[]) ?? []);
  }, [variantId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMoves(null);
    setCount("");
    setReason("");
    load();
  }, [load]);

  useRealtime(variantId ? [{ table: "stock_movements", event: "INSERT", filter: `variant_id=eq.${variantId}` }] : [], () => load());

  async function adjust() {
    if (!target) return;
    const n = Number(count);
    if (!Number.isInteger(n) || n < 0) return toast.error("Enter the counted quantity (0 or more)");
    if (!reason.trim()) return toast.error("Give a reason, e.g. “Stocktake” or “Damaged”");
    setBusy(true);
    const { error } = await getSupabase().rpc("adjust_stock", {
      p_variant_id: target.variant.id,
      p_new_count: n,
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(`${colourLabel(target.variant)} set to ${n}`);
    setCount("");
    setReason("");
  }

  const v = target?.variant;
  const level = v ? stockLevel(v) : "ok";

  return (
    <Sheet open={!!target} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        {target && v && (
          <>
            <SheetHeader className="border-b">
              <SheetTitle className="flex items-center gap-2 font-heading text-xl">
                <Swatch colour={v.colour} className="size-5" />
                {colourLabel(v)}
              </SheetTitle>
              <SheetDescription>
                {target.product.name}
                <br />
                <span className="font-mono text-xs">
                  {v.sku} · {v.barcode}
                </span>
              </SheetDescription>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  className={cn(
                    "tabular font-heading text-5xl font-semibold",
                    level === "out" && "text-destructive",
                    level === "low" && "text-amber-700",
                  )}
                >
                  {v.stock}
                </span>
                <span className="text-sm text-muted-foreground">
                  in stock · low at {v.low_stock_threshold}
                </span>
              </div>
            </SheetHeader>

            {canAdjust && (
              <div className="space-y-3 border-b p-4">
                <div className="text-sm font-semibold">Stocktake / correction</div>
                <div className="grid grid-cols-[100px_1fr] gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="count" className="text-xs">Counted</Label>
                    <Input
                      id="count"
                      inputMode="numeric"
                      value={count}
                      onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))}
                      placeholder={String(v.stock)}
                      className="tabular h-11 text-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="reason" className="text-xs">Reason</Label>
                    <Input
                      id="reason"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Stocktake"
                      className="h-11"
                    />
                  </div>
                </div>
                <Button className="h-11 w-full" disabled={busy || count === ""} onClick={adjust}>
                  {busy && <Loader2 className="animate-spin" />}
                  Set stock to {count || "…"}
                </Button>
              </div>
            )}

            <div className="p-4">
              <div className="mb-2 text-sm font-semibold">History</div>
              {!moves && <Skeleton className="h-40" />}
              {moves && moves.length === 0 && <p className="text-sm text-muted-foreground">No movements yet.</p>}
              <ol className="space-y-2">
                {moves?.map((m) => {
                  const t = TYPE[m.type];
                  const Icon = t.icon;
                  return (
                    <li key={m.id} className="slide-in flex items-center gap-3 rounded-xl border p-3">
                      <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", t.cls)}>
                        <Icon className="size-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium">
                          {t.label}
                          {m.sale?.receipt_no && <span className="text-muted-foreground"> · {m.sale.receipt_no}</span>}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {fmtDateTime(m.created_at)}
                          {m.staff?.name && ` · ${m.staff.name}`}
                          {m.reason && m.type !== "sold" && ` · ${m.reason}`}
                        </div>
                      </div>
                      <div className="text-right">
                        <div
                          className={cn(
                            "tabular flex items-center justify-end gap-0.5 font-semibold",
                            m.qty_change > 0 ? "text-success" : "text-primary",
                          )}
                        >
                          {m.qty_change > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                          {m.qty_change > 0 ? `+${m.qty_change}` : m.qty_change}
                        </div>
                        <div className="tabular text-xs text-muted-foreground">→ {m.stock_after}</div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
