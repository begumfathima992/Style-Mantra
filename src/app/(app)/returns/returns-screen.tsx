"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Banknote, CreditCard, Loader2, Minus, Plus, Printer, Search, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/app/page-header";
import { ReceiptView } from "@/components/app/receipt-view";
import { Swatch } from "@/components/app/product-thumb";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { formatGBP } from "@/lib/money";
import { cn, fmtDateTime } from "@/lib/utils";
import type { Receipt, SaleStatus } from "@/lib/types";

const REASONS = ["Wrong size", "Faulty / damaged", "Changed mind", "Not as expected"];

type RecentSale = { id: string; receipt_no: string; total_pence: number; created_at: string; status: SaleStatus };

export function ReturnsScreen() {
  const [query, setQuery] = useState("");
  const [sale, setSale] = useState<Receipt | null>(null);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<RecentSale[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<"cash" | "card">("cash");
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getSupabase()
      .from("sales")
      .select("id, receipt_no, total_pence, created_at, status")
      .order("created_at", { ascending: false })
      .limit(8)
      .then(({ data }) => setRecent((data as RecentSale[]) ?? []));
  }, [sale]);

  async function open(saleId: string) {
    setLoading(true);
    const { data, error } = await getSupabase().rpc("sale_receipt", { p_sale_id: saleId });
    setLoading(false);
    if (error || !data) return toast.error(error ? friendlyError(error) : "Sale not found");
    const r = data as Receipt;
    setSale(r);
    setQty({});
    setMethod(r.payment_method === "card" ? "card" : "cash");
  }

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    const raw = query.trim().toUpperCase();
    if (!raw) return;
    const receiptNo = /^\d+$/.test(raw) ? `ET-${raw.padStart(4, "0")}` : raw.startsWith("ET-") ? raw : `ET-${raw}`;
    setLoading(true);
    const { data, error } = await getSupabase().from("sales").select("id").eq("receipt_no", receiptNo).maybeSingle();
    setLoading(false);
    if (error) return toast.error(friendlyError(error));
    if (!data) return toast.error(`No sale with receipt ${receiptNo}`);
    open(data.id);
  }

  const selected = Object.entries(qty).filter(([, n]) => n > 0);
  const gross = sale
    ? selected.reduce((s, [vid, n]) => s + n * (sale.items.find((i) => i.variant_id === vid)?.unit_price_pence ?? 0), 0)
    : 0;
  const remainingAfter = sale
    ? sale.items.reduce((s, i) => s + (i.qty - i.returned_qty - (qty[i.variant_id] ?? 0)), 0)
    : 0;
  // Same rule as the database: the discount is shared pro rata; the last return refunds what's left.
  const refund = !sale || selected.length === 0
    ? 0
    : remainingAfter === 0
      ? sale.total_pence - sale.refunded_pence
      : sale.subtotal_pence === 0
        ? 0
        : Math.min(Math.round((gross * sale.total_pence) / sale.subtotal_pence), sale.total_pence - sale.refunded_pence);

  async function submit() {
    if (!sale || selected.length === 0) return;
    setBusy(true);
    const { data, error } = await getSupabase().rpc("return_items", {
      p_sale_id: sale.id,
      p_items: selected.map(([variant_id, n]) => ({ variant_id, qty: n })),
      p_refund_method: method,
      p_reason: [reason, note.trim()].filter(Boolean).join(": "),
    });
    setBusy(false);
    if (error) return toast.error("Return not processed", { description: friendlyError(error) });
    const units = selected.reduce((s, [, n]) => s + n, 0);
    toast.success(`Refund ${formatGBP(data.refund_pence)} by ${method}`, {
      description: `${units} item${units === 1 ? "" : "s"} back in stock`,
    });
    setNote("");
    open(sale.id);
  }

  return (
    <div>
      <PageHeader title="Returns" description="Find the sale by receipt number, choose what's coming back, refund." />
      <div className="grid gap-6 px-4 pb-10 md:px-8 xl:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <form onSubmit={search} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Receipt number, e.g. ET-0012 or 12"
                className="h-12 bg-card pl-11 text-base uppercase placeholder:normal-case"
                autoCapitalize="characters"
              />
            </div>
            <Button type="submit" size="lg" className="h-12 px-6" disabled={loading}>
              {loading ? <Loader2 className="animate-spin" /> : "Find"}
            </Button>
          </form>

          {!sale && recent.length > 0 && (
            <div>
              <div className="mb-2 text-sm font-medium text-muted-foreground">Recent sales</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {recent.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => open(s.id)}
                    className="flex items-center justify-between rounded-xl border bg-card p-3 text-left hover:bg-muted"
                  >
                    <div>
                      <div className="font-mono font-semibold">{s.receipt_no}</div>
                      <div className="text-xs text-muted-foreground">{fmtDateTime(s.created_at)}</div>
                    </div>
                    <div className="text-right">
                      <div className="tabular font-semibold">{formatGBP(s.total_pence)}</div>
                      <StatusBadge status={s.status} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {sale && (
            <section className="slide-in rounded-2xl border bg-card shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4 md:p-5">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-mono text-xl font-bold">{sale.receipt_no}</h2>
                    <StatusBadge status={sale.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {fmtDateTime(sale.created_at)} · {sale.staff_name} · paid {formatGBP(sale.total_pence)} by {sale.payment_method}
                    {sale.discount_pence > 0 && ` (${formatGBP(sale.discount_pence)} discount)`}
                  </p>
                </div>
                <Button variant="ghost" onClick={() => setSale(null)}>
                  Close
                </Button>
              </div>

              <ul className="divide-y">
                {sale.items.map((i) => {
                  const left = i.qty - i.returned_qty;
                  const n = qty[i.variant_id] ?? 0;
                  return (
                    <li key={i.id} className={cn("flex items-center gap-3 p-4 md:px-5", left === 0 && "opacity-50")}>
                      <Swatch colour={i.colour} className="size-6" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{i.product_name}</div>
                        <div className="text-sm text-muted-foreground">
                          {i.colour} / {i.size} · {i.qty} × {formatGBP(i.unit_price_pence)}
                          {i.returned_qty > 0 && <span className="text-blue-700"> · {i.returned_qty} returned</span>}
                        </div>
                      </div>
                      {left > 0 ? (
                        <div className="flex items-center rounded-lg border">
                          <Button variant="ghost" size="icon-lg" disabled={n === 0} onClick={() => setQty({ ...qty, [i.variant_id]: n - 1 })} aria-label="Less">
                            <Minus />
                          </Button>
                          <span className="tabular w-10 text-center text-lg font-semibold">{n}</span>
                          <Button variant="ghost" size="icon-lg" disabled={n >= left} onClick={() => setQty({ ...qty, [i.variant_id]: n + 1 })} aria-label="More">
                            <Plus />
                          </Button>
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">All returned</span>
                      )}
                    </li>
                  );
                })}
              </ul>

              {sale.status !== "refunded" && (
                <div className="space-y-4 border-t bg-muted/40 p-4 md:p-5">
                  <div>
                    <div className="mb-2 text-sm font-medium">Reason</div>
                    <div className="flex flex-wrap gap-2">
                      {REASONS.map((r) => (
                        <button
                          key={r}
                          onClick={() => setReason(r)}
                          className={cn(
                            "h-10 rounded-full border px-4 text-sm font-medium",
                            reason === r ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
                          )}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                    <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="mt-2 h-11 bg-background" />
                  </div>
                  <div>
                    <div className="mb-2 text-sm font-medium">Refund to</div>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ["cash", "Cash", Banknote],
                          ["card", "Card", CreditCard],
                        ] as const
                      ).map(([m, label, Icon]) => (
                        <button
                          key={m}
                          onClick={() => setMethod(m)}
                          className={cn(
                            "flex h-14 items-center justify-center gap-2 rounded-xl border font-semibold",
                            method === m ? "border-primary bg-primary/5 text-primary ring-1 ring-primary" : "bg-background hover:bg-muted",
                          )}
                        >
                          <Icon className="size-5" /> {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Button size="lg" className="h-14 w-full text-lg" disabled={busy || selected.length === 0} onClick={submit}>
                    {busy ? <Loader2 className="animate-spin" /> : <Undo2 />}
                    {selected.length === 0 ? "Choose items to return" : `Refund ${formatGBP(refund)} & restock`}
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>

        {sale && (
          <aside className="space-y-3">
            <div className="rounded-2xl border bg-white p-4">
              <ReceiptView receipt={sale} />
            </div>
            {sale.returns.length > 0 && (
              <div className="no-print rounded-2xl border bg-card p-4 text-sm">
                <div className="mb-2 font-semibold">Refunds on this sale</div>
                {sale.returns.map((r) => (
                  <div key={r.id} className="flex justify-between border-t py-2 first:border-0">
                    <span className="text-muted-foreground">
                      {fmtDateTime(r.created_at)} · {r.refund_method}
                      {r.reason && ` · ${r.reason}`}
                    </span>
                    <b className="tabular">{formatGBP(r.refund_pence)}</b>
                  </div>
                ))}
              </div>
            )}
            <Button variant="outline" className="no-print w-full" onClick={() => window.print()}>
              <Printer /> Print receipt copy
            </Button>
          </aside>
        )}
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: SaleStatus }) {
  if (status === "completed") return <Badge variant="secondary">Completed</Badge>;
  if (status === "refunded") return <Badge className="bg-blue-600 text-white">Refunded</Badge>;
  return <Badge className="bg-blue-100 text-blue-800">Part refunded</Badge>;
}
