"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Minus, Plus, Search, ShoppingBag, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { LiveBadge } from "@/components/app/page-header";
import { ProductThumb, Swatch } from "@/components/app/product-thumb";
import { ScannerDialog } from "@/components/app/scanner-dialog";
import { useCatalog } from "@/hooks/use-catalog";
import { SIZES, colourLabel, coloursOf, imageFor } from "@/lib/catalog";
import { formatGBP, formatGBPShort, parsePounds } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Product, Receipt, Variant } from "@/lib/types";
import { CheckoutDialog } from "./checkout-dialog";
import { ReceiptDialog } from "./receipt-dialog";

export type CartLine = { variantId: string; qty: number };
type Discount = { mode: "amount" | "percent"; value: string };

export function PosScreen() {
  const catalog = useCatalog();
  const { products, variantIndex } = catalog;

  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [colour, setColour] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [discount, setDiscount] = useState<Discount>({ mode: "amount", value: "" });
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lastScan, setScanResult] = useState<{ ok: boolean; text: string; n: number } | null>(null);
  const setLastScan = (r: { ok: boolean; text: string }) => setScanResult((prev) => ({ ...r, n: (prev?.n ?? 0) + 1 }));
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [cartSheetOpen, setCartSheetOpen] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [bumped, setBumped] = useState<string | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);

  const selected = products?.find((p) => p.id === selectedId) ?? null;
  const activeColour = selected ? (colour && coloursOf(selected.variants).includes(colour) ? colour : coloursOf(selected.variants)[0]) : null;

  const inCart = (variantId: string) => cart.find((l) => l.variantId === variantId)?.qty ?? 0;

  // ---- cart maths (display only: the database re-prices everything) ----
  const lines = cart
    .map((l) => ({ ...l, ...variantIndex.get(l.variantId)! }))
    .filter((l) => l.product);
  const subtotal = lines.reduce((s, l) => s + l.qty * l.product.price_pence, 0);
  const discountPence = useMemo(() => {
    if (!discount.value) return 0;
    if (discount.mode === "percent") {
      const pct = Number(discount.value);
      return Number.isFinite(pct) ? Math.round((subtotal * Math.min(Math.max(pct, 0), 100)) / 100) : 0;
    }
    return Math.min(parsePounds(discount.value) ?? 0, subtotal);
  }, [discount, subtotal]);
  const total = subtotal - discountPence;
  const units = cart.reduce((s, l) => s + l.qty, 0);

  function add(variant: Variant, product: Product, source: "tap" | "scan" = "tap") {
    const have = inCart(variant.id);
    const label = colourLabel(variant);
    if (variant.stock <= 0) {
      const msg = `${label} is sold out`;
      toast.error(msg);
      if (source === "scan") setLastScan({ ok: false, text: msg });
      return;
    }
    if (have + 1 > variant.stock) {
      const msg = `Only ${variant.stock} left of ${label}`;
      toast.warning(msg, { description: `${have} already in the cart` });
      if (source === "scan") setLastScan({ ok: false, text: msg });
      return;
    }
    setCart((c) =>
      have ? c.map((l) => (l.variantId === variant.id ? { ...l, qty: l.qty + 1 } : l)) : [...c, { variantId: variant.id, qty: 1 }],
    );
    setBumped(variant.id);
    setTimeout(() => setBumped((b) => (b === variant.id ? null : b)), 500);
    if (source === "scan") {
      setLastScan({ ok: true, text: `Added ${product.name.replace("Embroidered ", "")} · ${label}` });
      toast.success(`${label} added`, { description: product.name, duration: 1500 });
    }
  }

  function setQty(variantId: string, qty: number) {
    const entry = variantIndex.get(variantId);
    if (!entry) return;
    if (qty <= 0) {
      setCart((c) => c.filter((l) => l.variantId !== variantId));
      return;
    }
    if (qty > entry.variant.stock) {
      toast.warning(`Only ${entry.variant.stock} left of ${colourLabel(entry.variant)}`);
      return;
    }
    setCart((c) => c.map((l) => (l.variantId === variantId ? { ...l, qty } : l)));
  }

  function handleCode(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code) return;
    for (const p of products ?? []) {
      const v = p.variants.find((x) => x.sku.toUpperCase() === code || x.barcode.toUpperCase() === code);
      if (v) {
        add(v, p, "scan");
        setSelectedId(p.id);
        setColour(v.colour);
        return;
      }
    }
    const msg = `No item with code ${raw.trim()}`;
    setLastScan({ ok: false, text: msg });
    toast.error(msg);
  }

  // A sale was saved: clear the till, show the receipt.
  function onCompleted(r: Receipt) {
    setCart([]);
    setDiscount({ mode: "amount", value: "" });
    setCheckoutOpen(false);
    setCartSheetOpen(false);
    setReceipt(r);
  }

  const filtered = (products ?? []).filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.code.toLowerCase().includes(q) ||
      p.variants.some((v) => v.sku.toLowerCase().includes(q) || v.colour.toLowerCase().includes(q))
    );
  });

  const cartPanel = (
    <CartPanel
      lines={lines}
      subtotal={subtotal}
      discount={discount}
      setDiscount={setDiscount}
      discountPence={discountPence}
      total={total}
      setQty={setQty}
      clear={() => setCart([])}
      onCharge={() => setCheckoutOpen(true)}
    />
  );

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] md:h-dvh md:min-h-0">
      {/* ---------------- Left: find & pick ---------------- */}
      <section className="flex min-w-0 flex-1 flex-col md:overflow-y-auto">
        <div className="sticky top-14 z-20 border-b bg-background/95 px-4 py-3 backdrop-blur md:top-0 md:px-6">
          <div className="flex items-center gap-2">
            <Button size="lg" className="h-12 gap-2 px-4 text-base" onClick={() => setScannerOpen(true)}>
              <Camera className="size-5" /> Scan
            </Button>
            <form
              className="relative flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                const v = (codeInput.current?.value ?? "").trim().toUpperCase();
                // A scanner gun types the code + Enter. An exact SKU/barcode is added; other words just filter.
                const isCode = (products ?? []).some((p) => p.variants.some((x) => x.sku.toUpperCase() === v || x.barcode.toUpperCase() === v));
                if (isCode) {
                  handleCode(v);
                  setQuery("");
                  if (codeInput.current) codeInput.current.value = "";
                }
              }}
            >
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={codeInput}
                inputMode="search"
                placeholder="Search, or scan / type a SKU and press Enter"
                className="h-12 pl-11 text-base"
                onChange={(e) => setQuery(e.target.value)}
              />
            </form>
            <div className="hidden lg:block">
              <LiveBadge status={catalog.realtime} />
            </div>
          </div>
        </div>

        <div className="space-y-6 p-4 md:p-6">
          {catalog.error && <p className="rounded-lg bg-danger-soft p-3 text-sm text-destructive">{catalog.error}</p>}

          {/* Products */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {!products &&
              Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-2xl" />)}
            {filtered.map((p) => {
              const stock = p.variants.reduce((s, v) => s + v.stock, 0);
              const isSel = p.id === selectedId;
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setSelectedId(isSel ? null : p.id);
                    setColour(null);
                  }}
                  className={cn(
                    "group overflow-hidden rounded-2xl border bg-card text-left shadow-xs transition-all active:scale-[.98]",
                    isSel ? "border-primary ring-2 ring-primary" : "hover:border-primary/40",
                  )}
                >
                  <ProductThumb
                    src={imageFor(p, isSel ? activeColour : null)}
                    name={p.name}
                    colour={p.variants[0]?.colour}
                    className="aspect-[4/3] w-full"
                  />
                  <div className="p-3">
                    <div className="line-clamp-2 text-[15px] leading-tight font-semibold">{p.name}</div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-sm">
                      <span className="tabular font-semibold text-primary">{formatGBPShort(p.price_pence)}</span>
                      <span className={cn("tabular text-xs", stock === 0 ? "text-destructive" : "text-muted-foreground")}>
                        {stock === 0 ? "Sold out" : `${stock} in stock`}
                      </span>
                    </div>
                    <div className="mt-2 flex gap-1">
                      {coloursOf(p.variants).map((c) => (
                        <Swatch key={c} colour={c} />
                      ))}
                    </div>
                  </div>
                </button>
              );
            })}
            {products && filtered.length === 0 && (
              <p className="col-span-full py-10 text-center text-muted-foreground">Nothing matches “{query}”.</p>
            )}
          </div>

          {/* Colour > Size picker */}
          {selected && activeColour && (
            <div className="slide-in rounded-2xl border bg-card p-4 shadow-xs md:p-5">
              <div className="mb-4 flex items-start justify-between gap-3">
                <ProductThumb
                  src={imageFor(selected, activeColour)}
                  name={selected.name}
                  colour={activeColour}
                  className="size-20 shrink-0 rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium tracking-wider text-muted-foreground uppercase">{selected.code}</div>
                  <div className="font-heading text-xl font-semibold">{selected.name}</div>
                </div>
                <Button variant="ghost" size="icon-lg" onClick={() => setSelectedId(null)} aria-label="Close">
                  <X />
                </Button>
              </div>

              <div className="text-sm font-medium text-muted-foreground">Colour</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {coloursOf(selected.variants).map((c) => {
                  const left = selected.variants.filter((v) => v.colour === c).reduce((s, v) => s + v.stock, 0);
                  return (
                    <button
                      key={c}
                      onClick={() => setColour(c)}
                      className={cn(
                        "flex h-12 items-center gap-2.5 rounded-xl border px-4 text-[15px] font-medium transition-colors",
                        c === activeColour ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted",
                      )}
                    >
                      <Swatch colour={c} className="size-5" />
                      {c}
                      <span className="tabular text-xs text-muted-foreground">{left}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 text-sm font-medium text-muted-foreground">Size: tap to add</div>
              <div className="mt-2 grid grid-cols-5 gap-2">
                {SIZES.map((size) => {
                  const v = selected.variants.find((x) => x.colour === activeColour && x.size === size);
                  if (!v) return <div key={size} className="h-20 rounded-xl border border-dashed opacity-40" />;
                  const have = inCart(v.id);
                  const left = v.stock - have;
                  const out = v.stock === 0;
                  const low = !out && v.stock <= v.low_stock_threshold;
                  return (
                    <button
                      key={size}
                      disabled={out}
                      onClick={() => add(v, selected)}
                      className={cn(
                        "relative flex h-20 flex-col items-center justify-center rounded-xl border text-center transition-all active:scale-95",
                        out
                          ? "cursor-not-allowed bg-muted text-muted-foreground line-through decoration-2"
                          : "bg-background hover:border-primary hover:bg-primary/5",
                        bumped === v.id && "flash",
                      )}
                    >
                      <span className="text-xl font-semibold">{size}</span>
                      <span
                        className={cn(
                          "tabular text-xs no-underline",
                          out ? "text-destructive" : low || left <= 0 ? "text-amber-700" : "text-muted-foreground",
                        )}
                      >
                        {out ? "Sold out" : left <= 0 ? "All in cart" : `${left} left`}
                      </span>
                      {have > 0 && (
                        <span className="tabular absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                          {have}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ---------------- Right: cart (tablet / desktop) ---------------- */}
      <aside className="hidden w-[340px] shrink-0 border-l bg-card md:flex md:flex-col lg:w-[380px]">{cartPanel}</aside>

      {/* ---------------- Phone: cart bar + sheet ---------------- */}
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 p-3 md:hidden">
        <Button
          size="lg"
          className="h-14 w-full justify-between rounded-2xl px-5 text-base shadow-lg"
          onClick={() => setCartSheetOpen(true)}
          disabled={units === 0}
        >
          <span className="flex items-center gap-2">
            <ShoppingBag className="size-5" />
            {units === 0 ? "Cart is empty" : `${units} item${units === 1 ? "" : "s"}`}
          </span>
          <span className="tabular font-semibold">{formatGBP(total)}</span>
        </Button>
      </div>
      <Sheet open={cartSheetOpen} onOpenChange={setCartSheetOpen}>
        <SheetContent side="bottom" className="h-[85dvh] rounded-t-2xl p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Cart</SheetTitle>
          </SheetHeader>
          {cartPanel}
        </SheetContent>
      </Sheet>

      <ScannerDialog open={scannerOpen} onOpenChange={setScannerOpen} onScan={handleCode} lastResult={lastScan} />

      <CheckoutDialog
        open={checkoutOpen}
        onOpenChange={setCheckoutOpen}
        cart={cart}
        subtotal={subtotal}
        discountPence={discountPence}
        total={total}
        patchStock={catalog.patchStock}
        describe={(id) => {
          const e = variantIndex.get(id);
          return e ? `${e.product.name} · ${colourLabel(e.variant)}` : "Item";
        }}
        onCompleted={onCompleted}
      />

      <ReceiptDialog receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------

type Line = CartLine & { product: Product; variant: Variant };

function CartPanel({
  lines,
  subtotal,
  discount,
  setDiscount,
  discountPence,
  total,
  setQty,
  clear,
  onCharge,
}: {
  lines: Line[];
  subtotal: number;
  discount: Discount;
  setDiscount: (d: Discount) => void;
  discountPence: number;
  total: number;
  setQty: (variantId: string, qty: number) => void;
  clear: () => void;
  onCharge: () => void;
}) {
  const units = lines.reduce((s, l) => s + l.qty, 0);
  const discountInvalid =
    discount.value !== "" &&
    (discount.mode === "percent"
      ? !(Number(discount.value) >= 0 && Number(discount.value) <= 100)
      : parsePounds(discount.value) == null || (parsePounds(discount.value) ?? 0) > subtotal);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-5 py-4">
        <div>
          <h2 className="font-heading text-xl font-semibold">Current sale</h2>
          <p className="text-xs text-muted-foreground">
            {units} item{units === 1 ? "" : "s"}
          </p>
        </div>
        {lines.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clear} className="text-muted-foreground">
            Clear
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground">
            <ShoppingBag className="size-10 opacity-30" />
            <p className="text-sm">Scan a label or tap a product, colour and size.</p>
          </div>
        ) : (
          <ul className="divide-y">
            {lines.map((l) => (
              <li key={l.variantId} className="slide-in flex gap-3 px-5 py-3">
                <ProductThumb
                  src={l.variant.image_url ?? imageFor(l.product, l.variant.colour)}
                  name={l.product.name}
                  colour={l.variant.colour}
                  className="size-14 shrink-0 rounded-lg [&_span]:text-base"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{l.product.name}</div>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Swatch colour={l.variant.colour} className="size-3" />
                    {colourLabel(l.variant)} · {formatGBP(l.product.price_pence)}
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <div className="flex items-center rounded-lg border">
                      <Button variant="ghost" size="icon-lg" onClick={() => setQty(l.variantId, l.qty - 1)} aria-label="One less">
                        <Minus />
                      </Button>
                      <span className="tabular w-8 text-center font-semibold">{l.qty}</span>
                      <Button
                        variant="ghost"
                        size="icon-lg"
                        onClick={() => setQty(l.variantId, l.qty + 1)}
                        aria-label="One more"
                        className={cn(l.qty >= l.variant.stock && "opacity-40")}
                      >
                        <Plus />
                      </Button>
                    </div>
                    <span className="tabular font-semibold">{formatGBP(l.qty * l.product.price_pence)}</span>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setQty(l.variantId, 0)}
                  aria-label="Remove"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t bg-muted/40 px-5 py-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">Discount</span>
          <div className="ml-auto flex rounded-lg border bg-background p-0.5">
            {(["amount", "percent"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setDiscount({ mode: m, value: "" })}
                className={cn(
                  "h-8 w-9 rounded-md text-sm font-semibold",
                  discount.mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                )}
              >
                {m === "amount" ? "£" : "%"}
              </button>
            ))}
          </div>
          <Input
            inputMode="decimal"
            value={discount.value}
            onChange={(e) => setDiscount({ ...discount, value: e.target.value })}
            placeholder="0"
            aria-invalid={discountInvalid}
            className="tabular h-9 w-24 bg-background text-right"
          />
        </div>
        <div className="space-y-1 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <span>Subtotal</span>
            <span className="tabular">{formatGBP(subtotal)}</span>
          </div>
          {discountPence > 0 && (
            <div className="flex justify-between text-success">
              <span>Discount{discount.mode === "percent" ? ` (${discount.value}%)` : ""}</span>
              <span className="tabular">-{formatGBP(discountPence)}</span>
            </div>
          )}
          <div className="flex items-baseline justify-between pt-1">
            <span className="font-medium">Total</span>
            <span className="tabular font-heading text-3xl font-semibold">{formatGBP(total)}</span>
          </div>
        </div>
        <Button
          size="lg"
          className="h-14 w-full rounded-xl text-lg"
          disabled={lines.length === 0 || discountInvalid}
          onClick={onCharge}
        >
          Charge {formatGBP(total)}
        </Button>
      </div>
    </div>
  );
}
