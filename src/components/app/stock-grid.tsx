"use client";

import { SIZES, coloursOf, stockLevel } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import type { Product, Variant } from "@/lib/types";
import { Swatch } from "./product-thumb";

/**
 * Colours (rows) × sizes (columns). `renderCell` lets Inventory show counts and
 * Stock in show inputs on the same layout.
 */
export function StockGrid({
  product,
  colours,
  renderCell,
  rowTotal,
  footer,
}: {
  product: Product;
  colours?: string[];
  renderCell: (v: Variant | undefined, colour: string, size: string) => React.ReactNode;
  rowTotal?: (variants: Variant[]) => React.ReactNode;
  footer?: React.ReactNode;
}) {
  const rows = colours ?? coloursOf(product.variants);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[460px] border-separate border-spacing-1.5 text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="w-32 text-left font-medium">Colour</th>
            {SIZES.map((s) => (
              <th key={s} className="font-medium">
                {s}
              </th>
            ))}
            {rowTotal && <th className="w-16 text-right font-medium">Total</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((colour) => {
            const vs = product.variants.filter((v) => v.colour === colour);
            return (
              <tr key={colour}>
                <th className="text-left font-medium">
                  <span className="flex items-center gap-2">
                    {vs.find((v) => v.image_url)?.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={vs.find((v) => v.image_url)!.image_url!}
                        alt=""
                        className="size-8 shrink-0 rounded-md object-cover ring-1 ring-black/10"
                      />
                    ) : (
                      <Swatch colour={colour} className="size-4" />
                    )}
                    {colour}
                  </span>
                </th>
                {SIZES.map((size) => (
                  <td key={size} className="p-0">
                    {renderCell(
                      vs.find((v) => v.size === size),
                      colour,
                      size,
                    )}
                  </td>
                ))}
                {rowTotal && <td className="tabular text-right font-semibold">{rowTotal(vs)}</td>}
              </tr>
            );
          })}
        </tbody>
        {footer}
      </table>
    </div>
  );
}

export function stockCellClass(v: Variant) {
  const level = stockLevel(v);
  return cn(
    "tabular flex h-12 w-full items-center justify-center rounded-lg border text-base font-semibold transition-colors",
    level === "out" && "border-destructive/30 bg-danger-soft text-destructive",
    level === "low" && "border-amber-300 bg-warning-soft text-amber-800",
    level === "ok" && "bg-background hover:bg-muted",
  );
}
