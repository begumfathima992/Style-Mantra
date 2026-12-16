import bwipjs from "bwip-js/browser";

/**
 * Hanger label geometry (physical sizes, in mm) and its Code 128 barcode.
 * Shared by /products/hanger-labels and the decode test, so what is tested is
 * exactly what is printed.
 */
export const HANGER = {
  widthMm: 101.6, // 4 in
  heightMm: 19.05, // 0.75 in
  barcodeAreaMm: 38.1, // left 1.5 in
  sidePadMm: 1.5, // inside the barcode area, each side
  barsHeightMm: 11.43, // 0.45 in
  columns: 2,
  rows: 14,
  // A4 is 210 mm wide: two 101.6 mm labels leave 3.4 mm per side (10 mm won't fit).
  pageMarginTopMm: 10,
  pageMarginSideMm: (210 - 2 * 101.6) / 2,
} as const;

/** Width the barcode (including its quiet zones) is printed at. */
export const BARCODE_WIDTH_MM = HANGER.barcodeAreaMm - 2 * HANGER.sidePadMm; // 35.1 mm

/** Code 128 needs at least 10 modules of white on each side. */
export const QUIET_ZONE_MODULES = 10;

export const LABELS_PER_SHEET = HANGER.columns * HANGER.rows;

/**
 * Code 128 SVG with the quiet zones built in. It is drawn with
 * preserveAspectRatio="none" so it stretches to BARCODE_WIDTH_MM: every SKU
 * gets the thickest bars that fit. `modules` is the total width in modules.
 */
export function hangerBarcodeSvg(text: string, size?: { width: number | string; height: number | string }) {
  const raw = bwipjs.toSVG({
    bcid: "code128",
    text,
    scale: 1,
    height: 10,
    paddingwidth: QUIET_ZONE_MODULES,
    includetext: false,
  });
  const modules = Number(raw.match(/viewBox="0 0 ([\d.]+)/)?.[1] ?? 0);
  const w = size?.width ?? "100%";
  const h = size?.height ?? "100%";
  const svg = raw.replace(
    "<svg ",
    `<svg width="${w}" height="${h}" preserveAspectRatio="none" shape-rendering="crispEdges" `,
  );
  return { svg, modules, moduleMm: BARCODE_WIDTH_MM / modules };
}
