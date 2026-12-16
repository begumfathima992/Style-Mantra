"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page-header";
import { WALL, WALL_BARCODES, wallBarcodeSvg } from "@/lib/wall-barcodes";

const mm = (n: number) => `${n}mm`;

/** One A4 page: the three rail prices, each with a 15 × 4 cm barcode. */
export function WallBarcodesScreen() {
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
        title="Wall barcodes"
        description="One per rail price. Scan one in Scan, then tap the size to sell it."
        actions={
          <Button size="lg" className="h-12 px-6 text-base" onClick={() => window.print()}>
            <Printer /> Print 1 page
          </Button>
        }
      />
      <div className="no-print px-4 pb-4 md:px-8">
        <div className="max-w-2xl rounded-xl border bg-card p-4 text-sm">
          <div className="font-semibold">Before printing</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
            <li>Paper: A4. Scale: 100% (or &ldquo;Actual size&rdquo;), not &ldquo;Fit to page&rdquo;.</li>
            <li>Turn off &ldquo;Headers and footers&rdquo;. Margins: None or Default.</li>
            <li>Each barcode should measure 15 cm wide. Check with a ruler.</li>
          </ul>
        </div>
      </div>

      <div className="print-area overflow-x-auto px-4 pb-10 md:px-8 print:p-0">
        <div
          className="mx-auto flex flex-col items-center justify-evenly bg-white text-black shadow-md print:shadow-none"
          style={{ width: "210mm", height: "297mm", padding: "12mm 0", boxSizing: "border-box" }}
        >
          {WALL_BARCODES.map((w) => {
            const { svg } = wallBarcodeSvg(w.code, { width: "100%", height: "100%" });
            return (
              <div key={w.code} className="flex flex-col items-center" style={{ breakInside: "avoid" }}>
                <div className="font-black leading-none tabular-nums" style={{ fontSize: "26mm" }}>
                  {w.price}
                </div>
                <div
                  aria-label={`Barcode ${w.code}`}
                  style={{ width: mm(WALL.barcodeWidthMm), height: mm(WALL.barcodeHeightMm), marginTop: "4mm" }}
                  dangerouslySetInnerHTML={{ __html: svg }}
                />
                <div className="font-mono font-bold" style={{ fontSize: "6mm", letterSpacing: "1.5mm", marginTop: "2mm" }}>
                  {w.code}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
