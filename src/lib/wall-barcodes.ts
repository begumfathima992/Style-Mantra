import bwipjs from "bwip-js/browser";

/**
 * Wall barcodes: one big Code 128 per rail price, stuck on the wall by the rail.
 * Scanning one in /scan opens the size picker for that rail; the tapped size is
 * what gets sold. Shared by /products/wall-barcodes, /scan and the decode test.
 */
export const WALL_BARCODES = [
  { code: "RAIL1899", productCode: "R1899", name: "Rail £18.99", price: "£18.99", pricePence: 1899 },
  { code: "RAIL25", productCode: "R25", name: "Rail £25", price: "£25", pricePence: 2500 },
  { code: "RAIL35", productCode: "R35", name: "Rail £35", price: "£35", pricePence: 3500 },
] as const;

export const WALL = {
  barcodeWidthMm: 150, // includes the quiet zones
  barcodeHeightMm: 40,
  quietZoneModules: 10,
} as const;

/** "RAIL1899" → "R1899" (the rail product's code), or null if it isn't a wall barcode. */
export function railProductCode(scanned: string): string | null {
  const c = scanned.trim().toUpperCase();
  return WALL_BARCODES.find((w) => w.code === c)?.productCode ?? null;
}

/** Code 128 SVG, quiet zones built in, stretched to the size given. */
export function wallBarcodeSvg(text: string, size: { width: number | string; height: number | string }) {
  const raw = bwipjs.toSVG({
    bcid: "code128",
    text,
    scale: 1,
    height: 10,
    paddingwidth: WALL.quietZoneModules,
    includetext: false,
  });
  const modules = Number(raw.match(/viewBox="0 0 ([\d.]+)/)?.[1] ?? 0);
  const svg = raw.replace(
    "<svg ",
    `<svg width="${size.width}" height="${size.height}" preserveAspectRatio="none" shape-rendering="crispEdges" `,
  );
  return { svg, modules, moduleMm: WALL.barcodeWidthMm / modules };
}
