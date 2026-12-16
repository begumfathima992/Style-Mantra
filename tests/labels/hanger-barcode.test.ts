/**
 * Renders each rail SKU's hanger-label barcode at its printed size
 * (35.1 mm × 11.43 mm), rasterises it like a printer would (pure black/white at
 * a given dpi), and decodes it with ZXing.
 */
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from "@zxing/library";
import { BARCODE_WIDTH_MM, HANGER, QUIET_ZONE_MODULES, hangerBarcodeSvg } from "../../src/lib/hanger-label";

const SKUS = ["R1899", "R25", "R35"].flatMap((r) => ["S", "M", "L", "XL", "XXL"].map((s) => `${r}-${s}`));

async function decodeAt(sku: string, dpi: number) {
  const mmToPx = (mm: number) => Math.round((mm / 25.4) * dpi);
  const w = mmToPx(BARCODE_WIDTH_MM);
  const h = mmToPx(HANGER.barsHeightMm);
  const { svg } = hangerBarcodeSvg(sku, { width: w, height: h });
  // The label around it is white; give the reader a little extra white too.
  const { data, info } = await sharp(Buffer.from(svg))
    .flatten({ background: "#ffffff" })
    .extend({ top: 10, bottom: 10, left: 4, right: 4, background: "#ffffff" })
    .greyscale()
    .threshold(128) // a printer dot is either ink or paper
    .raw()
    .toBuffer({ resolveWithObject: true });

  const reader = new MultiFormatReader();
  const hints = new Map<DecodeHintType, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]],
    [DecodeHintType.TRY_HARDER, true],
  ]);
  reader.setHints(hints);
  const source = new RGBLuminanceSource(new Uint8ClampedArray(data), info.width, info.height);
  return reader.decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
}

describe("hanger label barcode", () => {
  it("keeps a 10-module quiet zone and fits the 1.5 in area", () => {
    for (const sku of SKUS) {
      const { svg, modules, moduleMm } = hangerBarcodeSvg(sku);
      expect(svg).toContain('preserveAspectRatio="none"');
      expect(modules).toBeGreaterThan(2 * QUIET_ZONE_MODULES);
      expect(modules * moduleMm).toBeCloseTo(BARCODE_WIDTH_MM, 5);
      expect(moduleMm).toBeGreaterThan(0.19); // ≥ 7.5 mil, readable by phone cameras and scanner guns
    }
  });

  for (const dpi of [300, 600]) {
    it(`decodes every rail SKU printed at ${dpi} dpi`, async () => {
      for (const sku of SKUS) expect(await decodeAt(sku, dpi)).toBe(sku);
    });
  }
});
