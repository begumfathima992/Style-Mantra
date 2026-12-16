"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import JsBarcode from "jsbarcode";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/app/page-header";
import { Swatch } from "@/components/app/product-thumb";
import { useCatalog } from "@/hooks/use-catalog";
import { formatGBPShort } from "@/lib/money";
import type { Product, Variant } from "@/lib/types";

// Avery L7160-style sheet: 3 × 7 labels of 63.5 × 38.1 mm on A4.
const PER_SHEET = 21;

export function LabelsScreen() {
  const params = useSearchParams();
  const only = params.get("product");
  const { products } = useCatalog({ includeInactive: true });
  const [copies, setCopies] = useState<Record<string, number>>({});
  const [skip, setSkip] = useState(0);
  const [showPrice, setShowPrice] = useState(true);

  const list = useMemo(() => (products ?? []).filter((p) => !only || p.id === only), [products, only]);

  // Default: one label per unit in stock (min 1), so a fresh delivery can be tagged in one go.
  const countFor = (v: Variant) => copies[v.id] ?? Math.max(1, v.stock);

  const labels: { product: Product; variant: Variant }[] = [];
  for (const p of list) for (const v of p.variants) for (let i = 0; i < countFor(v); i++) labels.push({ product: p, variant: v });
  const cells: ({ product: Product; variant: Variant } | null)[] = [...Array(skip).fill(null), ...labels];
  const sheets = Array.from({ length: Math.max(1, Math.ceil(cells.length / PER_SHEET)) }, (_, i) =>
    cells.slice(i * PER_SHEET, (i + 1) * PER_SHEET),
  );

  return (
    <div>
      <style>{`@media print { @page { size: A4; margin: 0; } }`}</style>
      <PageHeader
        title="Print labels"
        description={
          <Link href="/products" className="inline-flex items-center gap-1 hover:underline">
            <ArrowLeft className="size-3.5" /> Products
          </Link>
        }
        actions={
          <Button size="lg" className="h-11" onClick={() => window.print()} disabled={labels.length === 0}>
            <Printer /> Print {labels.length} label{labels.length === 1 ? "" : "s"} ({sheets.length} sheet{sheets.length === 1 ? "" : "s"})
          </Button>
        }
      />

      <div className="grid gap-6 px-4 pb-10 md:px-8 xl:grid-cols-[360px_1fr]">
        <div className="no-print space-y-4">
          <div className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
            <label className="flex items-center justify-between gap-2">
              Show price on label
              <Switch checked={showPrice} onCheckedChange={setShowPrice} />
            </label>
            <label className="flex items-center justify-between gap-2">
              Skip used labels on first sheet
              <Input
                type="number"
                min={0}
                max={20}
                value={skip}
                onChange={(e) => setSkip(Math.max(0, Math.min(20, Number(e.target.value) || 0)))}
                className="h-9 w-20 text-right"
              />
            </label>
            <p className="text-xs text-muted-foreground">
              A4 sheets of 21 (63.5 × 38.1 mm, e.g. Avery L7160). Print at 100% / “Actual size”.
            </p>
          </div>
          {list.map((p) => (
            <div key={p.id} className="rounded-2xl border bg-card p-4">
              <div className="mb-2 font-semibold">{p.name}</div>
              <div className="space-y-1">
                {p.variants.map((v) => (
                  <div key={v.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2">
                      <Swatch colour={v.colour} className="size-3" />
                      {v.colour} / {v.size}
                      <span className="text-xs text-muted-foreground">({v.stock} in stock)</span>
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={200}
                      value={countFor(v)}
                      onChange={(e) => setCopies({ ...copies, [v.id]: Math.max(0, Math.min(200, Number(e.target.value) || 0)) })}
                      className="h-8 w-16 text-right"
                      aria-label={`Labels for ${v.colour} ${v.size}`}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="print-area space-y-6 overflow-x-auto">
          {sheets.map((sheet, si) => (
            <div
              key={si}
              className="mx-auto bg-white shadow-md print:shadow-none"
              style={{
                width: "210mm",
                height: "297mm",
                padding: "15.15mm 7.25mm",
                display: "grid",
                gridTemplateColumns: "repeat(3, 63.5mm)",
                gridAutoRows: "38.1mm",
                columnGap: "2.5mm",
                breakAfter: si < sheets.length - 1 ? "page" : "auto",
                boxSizing: "border-box",
              }}
            >
              {sheet.map((cell, i) =>
                cell ? (
                  <Label key={i} product={cell.product} variant={cell.variant} showPrice={showPrice} />
                ) : (
                  <div key={i} className="rounded-md border border-dashed border-black/10 print:border-0" />
                ),
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const qrCache = new Map<string, string>();

function Label({ product, variant, showPrice }: { product: Product; variant: Variant; showPrice: boolean }) {
  const [qr, setQr] = useState(qrCache.get(variant.sku) ?? "");
  const barRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (qrCache.has(variant.sku)) return;
    QRCode.toString(variant.sku, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).then((svg) => {
      qrCache.set(variant.sku, svg);
      setQr(svg);
    });
  }, [variant.sku]);

  useEffect(() => {
    if (!barRef.current) return;
    JsBarcode(barRef.current, variant.barcode, {
      format: "CODE128",
      height: 26,
      width: 1.2,
      fontSize: 9,
      margin: 0,
      textMargin: 1,
      flat: true,
    });
  }, [variant.barcode]);

  return (
    <div className="flex h-full items-center gap-[2.5mm] overflow-hidden rounded-md border border-black/10 px-[3mm] text-black print:border-0">
      <div className="w-[21mm] shrink-0 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
      <div className="flex min-w-0 flex-1 flex-col justify-center leading-tight">
        <div className="truncate text-[7.5pt] font-medium">{product.name}</div>
        <div className="flex items-baseline justify-between gap-1">
          <span className="text-[11pt] font-bold">
            {variant.colour} / {variant.size}
          </span>
          {showPrice && <span className="text-[10pt] font-bold">{formatGBPShort(product.price_pence)}</span>}
        </div>
        <svg ref={barRef} className="mt-[1mm] h-[12mm] w-full" preserveAspectRatio="none" />
        <div className="truncate font-mono text-[6.5pt]">{variant.sku}</div>
      </div>
    </div>
  );
}
