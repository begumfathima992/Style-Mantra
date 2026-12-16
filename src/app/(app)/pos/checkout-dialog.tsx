"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Banknote, CreditCard, Loader2, Split, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { formatGBP, formatGBPShort, parsePounds } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PaymentMethod, Receipt } from "@/lib/types";
import type { CartLine } from "./pos-screen";

/** Sensible notes a customer might hand over for this total. */
function quickCash(total: number) {
  const opts = new Set<number>([total]);
  for (const step of [500, 1000, 2000, 5000]) opts.add(Math.ceil(total / step) * step);
  opts.add(Math.ceil(total / 5000) * 5000 + 5000);
  return [...opts].filter((v) => v >= total).sort((a, b) => a - b).slice(0, 5);
}

export function CheckoutDialog({
  open,
  onOpenChange,
  cart,
  subtotal,
  discountPence,
  total,
  patchStock,
  describe,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cart: CartLine[];
  subtotal: number;
  discountPence: number;
  total: number;
  patchStock: (changes: Record<string, number>) => void;
  describe: (variantId: string) => string;
  onCompleted: (receipt: Receipt) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [given, setGiven] = useState("");
  const [splitCash, setSplitCash] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [showCustomer, setShowCustomer] = useState(false);
  const [busy, setBusy] = useState(false);

  const givenPence = given === "" ? null : parsePounds(given);
  const splitCashPence = parsePounds(splitCash) ?? 0;
  const splitCardPence = total - splitCashPence;

  const problem =
    method === "cash"
      ? givenPence == null
        ? given === "" ? null : "Enter a valid amount"
        : givenPence < total
          ? `${formatGBP(total - givenPence)} short`
          : null
      : method === "split"
        ? splitCashPence <= 0 || splitCardPence <= 0
          ? "Enter the cash part (the rest goes on card)"
          : givenPence != null && givenPence < splitCashPence
            ? "Cash given is less than the cash part"
            : null
        : null;

  const change =
    method === "cash" && givenPence != null && givenPence >= total
      ? givenPence - total
      : method === "split" && givenPence != null && givenPence >= splitCashPence
        ? givenPence - splitCashPence
        : null;

  function reset() {
    setMethod("card");
    setGiven("");
    setSplitCash("");
    setCustomerName("");
    setCustomerPhone("");
    setShowCustomer(false);
  }

  async function complete() {
    setBusy(true);
    // Optimistic: take the stock off the shelves on screen right away.
    const delta = Object.fromEntries(cart.map((l) => [l.variantId, -l.qty]));
    patchStock(delta);

    const { data, error } = await getSupabase().rpc("complete_sale", {
      p_items: cart.map((l) => ({ variant_id: l.variantId, qty: l.qty })),
      p_discount_pence: discountPence,
      p_payment_method: method,
      p_cash_tendered_pence: method === "card" ? null : givenPence,
      p_cash_pence: method === "split" ? splitCashPence : null,
      p_card_pence: method === "split" ? splitCardPence : null,
      p_customer_name: customerName || null,
      p_customer_phone: customerPhone || null,
    });
    setBusy(false);

    if (error) {
      patchStock(Object.fromEntries(cart.map((l) => [l.variantId, l.qty]))); // roll back
      toast.error("Sale not completed", { description: friendlyError(error), duration: 8000 });
      return;
    }
    const receipt = data as Receipt;
    toast.success(`Sale ${receipt.receipt_no} complete`, {
      description: change ? `Give ${formatGBP(change)} change` : formatGBP(receipt.total_pence),
    });
    reset();
    onCompleted(receipt);
  }

  const units = cart.reduce((s, l) => s + l.qty, 0);
  const canComplete =
    !busy &&
    !problem &&
    (method !== "cash" || given === "" || (givenPence != null && givenPence >= total)) &&
    (method !== "split" || (splitCashPence > 0 && splitCardPence > 0));

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading text-2xl">Take payment</DialogTitle>
          <DialogDescription>
            {units} item{units === 1 ? "" : "s"}
            {discountPence > 0 && ` · ${formatGBP(discountPence)} off ${formatGBP(subtotal)}`}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-2xl bg-primary px-5 py-4 text-primary-foreground">
          <div className="text-sm opacity-80">Total to pay</div>
          <div className="tabular font-heading text-4xl font-semibold">{formatGBP(total)}</div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["card", "Card", CreditCard],
              ["cash", "Cash", Banknote],
              ["split", "Split", Split],
            ] as const
          ).map(([m, label, Icon]) => (
            <button
              key={m}
              onClick={() => setMethod(m)}
              className={cn(
                "flex h-16 flex-col items-center justify-center gap-1 rounded-xl border text-sm font-semibold transition-colors",
                method === m ? "border-primary bg-primary/5 text-primary ring-1 ring-primary" : "hover:bg-muted",
              )}
            >
              <Icon className="size-5" />
              {label}
            </button>
          ))}
        </div>

        {method === "card" && (
          <p className="rounded-xl bg-muted p-4 text-sm">
            Take <b className="tabular">{formatGBP(total)}</b> on the card terminal. Once it&apos;s approved, complete the sale here.
          </p>
        )}

        {method === "split" && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="split-cash">Cash part</Label>
              <Input
                id="split-cash"
                inputMode="decimal"
                placeholder="0.00"
                value={splitCash}
                onChange={(e) => setSplitCash(e.target.value)}
                className="tabular h-12 text-lg"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label>Card part (terminal)</Label>
              <div className="tabular flex h-12 items-center rounded-lg border bg-muted px-3 text-lg font-semibold">
                {splitCardPence > 0 && splitCashPence > 0 ? formatGBP(splitCardPence) : "–"}
              </div>
            </div>
          </div>
        )}

        {(method === "cash" || method === "split") && (
          <div className="space-y-2">
            <Label htmlFor="given">{method === "cash" ? "Cash given" : "Cash given (optional, for change)"}</Label>
            <Input
              id="given"
              inputMode="decimal"
              placeholder={method === "cash" ? formatGBP(total).slice(1) : "0.00"}
              value={given}
              onChange={(e) => setGiven(e.target.value)}
              className="tabular h-12 text-lg"
              autoFocus={method === "cash"}
            />
            {method === "cash" && (
              <div className="flex flex-wrap gap-2">
                {quickCash(total).map((v, i) => (
                  <Button key={v} variant="outline" className="h-11 min-w-16 text-base" onClick={() => setGiven((v / 100).toFixed(2))}>
                    {i === 0 ? "Exact" : formatGBPShort(v)}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}

        {change != null && (
          <div className="flex items-center justify-between rounded-xl border-2 border-success/40 bg-success/10 px-4 py-3">
            <span className="font-medium text-success">Change to give</span>
            <span className="tabular font-heading text-3xl font-semibold text-success">{formatGBP(change)}</span>
          </div>
        )}
        {problem && <p className="text-sm font-medium text-destructive">{problem}</p>}

        {showCustomer ? (
          <div className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cn">Customer name</Label>
              <Input id="cn" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="h-11" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp">Phone</Label>
              <Input
                id="cp"
                type="tel"
                inputMode="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="h-11"
              />
            </div>
          </div>
        ) : (
          <button
            onClick={() => setShowCustomer(true)}
            className="flex items-center gap-2 self-start text-sm font-medium text-primary hover:underline"
          >
            <UserRound className="size-4" /> Add customer name / phone for the receipt (optional)
          </button>
        )}

        <Button size="lg" className="h-14 w-full rounded-xl text-lg" disabled={!canComplete} onClick={complete}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Completing…" : `Complete sale · ${formatGBP(total)}`}
        </Button>
        <p className="sr-only">{cart.map((l) => describe(l.variantId)).join(", ")}</p>
      </DialogContent>
    </Dialog>
  );
}
