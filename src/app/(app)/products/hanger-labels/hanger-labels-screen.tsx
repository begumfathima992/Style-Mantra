"use client";

import { useEffect, useMemo, useState } from "react";
import { Printer, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/app/page-header";
import { useCatalog } from "@/hooks/use-catalog";
import { getSupabase } from "@/lib/supabase/client";
import { SIZES, sizeRank } from "@/lib/catalog";
import { formatGBP, formatGBPShort } from "@/lib/money";
import { HANGER, LABELS_PER_SHEET, hangerBarcodeSvg } from "@/lib/hanger-label";
import { cn } from "@/lib/utils";
import type { Product, Size, Variant } from "@/lib/types";

type Label = { product: Product; variant: Variant };

const mm = (n: number) => `${n}mm`;

export function HangerLabelsScreen() {
  const { products } = useCatalog({ includeInactive: true });
  const [railsCategory, setRailsCategory] = useState<string | null | undefined>(undefined);
  const [railFilter, setRailFilter] = useState<Set<string> | null>(null); // null = all
  const [sizeFilter, setSizeFilter] = useState<Set<Size>>(new Set(SIZES));
  const [qty, setQty] = useState<Record<string, number>>({});

  useEffect(() => {
    getSupabase()
      .from("categories")
      .select("id")
      .eq("name", "Rails")
      .maybeSingle()
      .then(({ data }) => setRailsCategory(data?.id ?? null));
  }, []);

  // Rails only, cheapest first (R1899, R25, R35).
  const rails = useMemo(
    () =>
      (products ?? [])
        .filter((p) => railsCategory && p.category_id === railsCategory)
        .sort((a, b) => a.price_pence - b.price_pence || a.code.localeCompare(b.code)),
    [products, railsCategory],
  );

  const countFor = (v: Variant) => qty[v.id] ?? Math.max(0, v.stock);
  const railOn = (p: Product) => !railFilter || railFilter.has(p.id);

  // Rail by rail, then size: easy to sort after cutting.
  const labels: Label[] = [];
  for (const p of rails) {
    if (!railOn(p)) continue;
    for (const v of [...p.variants].sort((a, b) => sizeRank(a.size) - sizeRank(b.size))) {
      if (!sizeFilter.has(v.size)) continue;
      for (let i = 0; i < countFor(v); i++) labels.push({ product: p, variant: v });
    }
  }
  const sheets: Label[][] = [];
  for (let i = 0; i < labels.length; i += LABELS_PER_SHEET) sheets.push(labels.slice(i, i + LABELS_PER_SHEET));

  // One SVG per SKU, reused for every copy.
  const svgs = useMemo(() => {
    const out = new Map<string, string>();
    for (const p of rails) for (const v of p.variants) out.set(v.id, hangerBarcodeSvg(v.barcode || v.sku).svg);
    return out;
  }, [rails]);

  const toggle = <T,>(set: Set<T>, item: T) => {
    const next = new Set(set);
    if (next.has(item)) next.delete(item);
    else next.add(item);
    return next;
  };

  return (
    <div>
      <style>{`
        @media print {
          @page { size: A4; margin: 0; }
          html, body { margin: 0 !important; padding: 0 !important; height: auto !important; }
          main { padding: 0 !important; }
        }
      `}</style>
      <PageHeader
        title="Hanger labels"
        description="4 × 0.75 in labels, 28 per A4 sheet. Barcode on the left, fold/glue area on the right."
        actions={
          <Button size="lg" className="h-12 px-6 text-base" onClick={() => window.print()} disabled={labels.length === 0}>
            <Printer /> Print {labels.length} labels · {sheets.length} sheet{sheets.length === 1 ? "" : "s"}
          </Button>
        }
      />

      <div className="no-print space-y-4 px-4 pb-6 md:px-8">
        {railsCategory === null && (
          <p className="rounded-lg bg-warning-soft p-3 text-sm">No “Rails” category yet. Run <code>npm run seed:rails</code>.</p>
        )}
        {!products && <Skeleton className="h-40 rounded-2xl" />}

        {rails.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
            <section className="space-y-3 rounded-2xl border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-12 text-sm font-medium text-muted-foreground">Rail</span>
                {rails.map((p) => (
                  <Chip
                    key={p.id}
                    on={railOn(p)}
                    onClick={() => setRailFilter(toggle(railFilter ?? new Set(rails.map((r) => r.id)), p.id))}
                  >
                    {p.code} · {formatGBPShort(p.price_pence)}
                  </Chip>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-12 text-sm font-medium text-muted-foreground">Size</span>
                {SIZES.map((s) => (
                  <Chip key={s} on={sizeFilter.has(s)} onClick={() => setSizeFilter(toggle(sizeFilter, s))}>
                    {s}
                  </Chip>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1 text-left font-medium">Labels per size</th>
                      {SIZES.map((s) => (
                        <th key={s} className="py-1 font-medium">
                          {s}
                        </th>
                      ))}
                      <th className="py-1 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rails.map((p) => (
                      <tr key={p.id} className={cn("border-t", !railOn(p) && "opacity-40")}>
                        <td className="py-1.5 font-medium">{p.code}</td>
                        {SIZES.map((s) => {
                          const v = p.variants.find((x) => x.size === s);
                          if (!v) return <td key={s} />;
                          const overridden = v.id in qty;
                          return (
                            <td key={s} className="px-1 py-1.5 text-center">
                              <input
                                type="number"
                                min={0}
                                max={999}
                                inputMode="numeric"
                                aria-label={`${v.sku} labels`}
                                value={countFor(v)}
                                disabled={!sizeFilter.has(s) || !railOn(p)}
                                onChange={(e) =>
                                  setQty({ ...qty, [v.id]: Math.max(0, Math.min(999, Number(e.target.value) || 0)) })
                                }
                                className={cn(
                                  "tabular h-10 w-16 rounded-lg border bg-background text-center",
                                  overridden && "border-primary font-semibold text-primary",
                                )}
                              />
                              <div className="text-[10px] text-muted-foreground">stock {v.stock}</div>
                            </td>
                          );
                        })}
                        <td className="tabular py-1.5 text-right font-semibold">
                          {railOn(p)
                            ? p.variants.filter((v) => sizeFilter.has(v.size)).reduce((s, v) => s + countFor(v), 0)
                            : 0}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {Object.keys(qty).length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setQty({})}>
                  <RotateCcw /> Reset to stock counts
                </Button>
              )}
            </section>

            <aside className="max-w-sm space-y-2 rounded-2xl border bg-card p-4 text-sm">
              <div className="font-semibold">Before printing</div>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                <li>
                  Paper <b>A4</b>, Scale <b>100%</b> (“Actual size”). Never “Fit to page”.
                </li>
                <li>
                  Margins <b>None</b> (the sheet has its own margins).
                </li>
                <li>Print one test sheet and check a label measures 4 in (101.6 mm).</li>
                <li>Labels run down the left column, then the right: cut the middle line first to keep them in order.</li>
              </ul>
            </aside>
          </div>
        )}
      </div>

      {/* Sheets: exact physical size, printed alone */}
      <div className="print-area space-y-6 overflow-x-auto px-4 pb-10 md:px-8 print:space-y-0 print:p-0">
        {sheets.map((sheet, si) => (
          <div
            key={si}
            className="mx-auto bg-white text-black shadow-md print:shadow-none"
            style={{
              width: "210mm",
              height: "296mm", // a hair under 297 so no browser adds a blank page
              boxSizing: "border-box",
              padding: `${mm(HANGER.pageMarginTopMm)} ${mm(HANGER.pageMarginSideMm)}`,
              display: "grid",
              gridTemplateColumns: `repeat(${HANGER.columns}, ${mm(HANGER.widthMm)})`,
              gridTemplateRows: `repeat(${HANGER.rows}, ${mm(HANGER.heightMm)})`,
              gridAutoFlow: "column",
              breakAfter: si < sheets.length - 1 ? "page" : "auto",
              overflow: "hidden",
            }}
          >
            {sheet.map((l, i) => (
              <HangerLabel key={i} label={l} svg={svgs.get(l.variant.id) ?? ""} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function HangerLabel({ label, svg }: { label: Label; svg: string }) {
  const { product, variant } = label;
  return (
    <div
      style={{
        width: mm(HANGER.widthMm),
        height: mm(HANGER.heightMm),
        boxSizing: "border-box",
        border: "0.15mm solid #9ca3af",
        display: "flex",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: mm(HANGER.barcodeAreaMm),
          padding: `0.7mm ${mm(HANGER.sidePadMm)} 0`,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        <div style={{ width: "100%", height: mm(HANGER.barsHeightMm) }} dangerouslySetInnerHTML={{ __html: svg }} />
        <div style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: "5.5pt", lineHeight: 1.15, marginTop: "0.4mm" }}>
          {variant.sku}
        </div>
        <div style={{ fontSize: "8pt", fontWeight: 800, lineHeight: 1.1 }}>
          {formatGBP(product.price_pence)} · {variant.size}
        </div>
      </div>
      {/* Right 2.5 in: blank fold / glue area */}
      <div style={{ flex: 1, borderLeft: "0.2mm dashed #9ca3af" }} />
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "h-10 rounded-full border px-4 text-sm font-semibold transition-colors",
        on ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}
