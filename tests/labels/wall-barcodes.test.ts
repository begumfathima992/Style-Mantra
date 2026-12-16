/**
 * The three wall barcodes: decoded once as printed (300 dpi) and once as a phone
 * camera sees them on a laptop screen (screen pixels, blur, glare, small in frame).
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
import { WALL, WALL_BARCODES, railProductCode, wallBarcodeSvg } from "../../src/lib/wall-barcodes";

function decode(data: Buffer, width: number, height: number) {
  const reader = new MultiFormatReader();
  reader.setHints(
    new Map<DecodeHintType, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]],
      [DecodeHintType.TRY_HARDER, true],
    ]),
  );
  const source = new RGBLuminanceSource(new Uint8ClampedArray(data), width, height);
  return reader.decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
}

const px = (mm: number, dpi: number) => Math.round((mm / 25.4) * dpi);

describe("wall barcodes", () => {
  it("map to the three rail products", () => {
    expect(WALL_BARCODES.map((w) => w.code)).toEqual(["RAIL1899", "RAIL25", "RAIL35"]);
    expect(railProductCode("RAIL1899")).toBe("R1899");
    expect(railProductCode(" rail25 ")).toBe("R25");
    expect(railProductCode("RAIL35")).toBe("R35");
    expect(railProductCode("R25-M")).toBeNull();
  });

  it("are 15 cm wide with thick bars and a 10-module quiet zone", () => {
    for (const w of WALL_BARCODES) {
      const { modules, moduleMm } = wallBarcodeSvg(w.code, { width: 1, height: 1 });
      expect(modules).toBeGreaterThan(2 * WALL.quietZoneModules);
      expect(modules * moduleMm).toBeCloseTo(150, 5);
      expect(moduleMm).toBeGreaterThan(1); // > 1 mm per bar: readable from well back
    }
  });

  it("decode as printed at 300 dpi", async () => {
    for (const w of WALL_BARCODES) {
      const { svg } = wallBarcodeSvg(w.code, { width: px(WALL.barcodeWidthMm, 300), height: px(WALL.barcodeHeightMm, 300) });
      const { data, info } = await sharp(Buffer.from(svg)).flatten({ background: "#fff" }).greyscale().threshold(128).raw().toBuffer({ resolveWithObject: true });
      expect(decode(data, info.width, info.height)).toBe(w.code);
    }
  });

  it("decode from a laptop screen through a phone camera", async () => {
    for (const w of WALL_BARCODES) {
      // On screen at 100% zoom: 96 px per inch.
      const { svg } = wallBarcodeSvg(w.code, { width: px(WALL.barcodeWidthMm, 96), height: px(WALL.barcodeHeightMm, 96) });
      const screen = await sharp(Buffer.from(svg)).flatten({ background: "#fff" }).png().toBuffer();
      // Camera: barcode fills ~45% of a 1280 px frame, out of focus, washed out by glare, noisy.
      const { data, info } = await sharp(screen)
        .resize({ width: 576 })
        .blur(1.4)
        .linear(0.6, 60)
        .extend({ top: 200, bottom: 200, left: 352, right: 352, background: "#c8c8c8" })
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, data[i] + ((i * 7919) % 31) - 15));
      expect(decode(data, info.width, info.height)).toBe(w.code);
    }
  });
});
