import type { Size, Variant } from "./types";

export const SIZES: Size[] = ["S", "M", "L", "XL", "XXL"];

export const sizeRank = (s: string) => SIZES.indexOf(s as Size);

/** Swatch colours for common fabric colour names; anything else gets a neutral swatch. */
const SWATCHES: Record<string, string> = {
  maroon: "#7a1f2b",
  emerald: "#0f7a55",
  navy: "#1f2f5c",
  peach: "#f2b49b",
  black: "#1c1c1c",
  white: "#f6f4ef",
  ivory: "#efe6d2",
  cream: "#f0e4c8",
  mustard: "#d1a21f",
  gold: "#c9a227",
  rose: "#d77a8f",
  pink: "#e79bb4",
  teal: "#1f7a7a",
  red: "#b3262e",
  green: "#3d7a3a",
  blue: "#2f5fa8",
  grey: "#8a8a8a",
  lilac: "#b7a3d6",
  mint: "#a8dcc4",
  plum: "#5e2750",
  rust: "#a8471f",
  beige: "#d8c4a5",
};

export const swatch = (colour: string) => SWATCHES[colour.trim().toLowerCase()] ?? "#b8b2a7";

export const PRESET_COLOURS = ["Maroon", "Emerald", "Navy", "Peach", "Black", "Ivory", "Mustard", "Rose", "Teal", "Lilac"];

/** "Dusty Rose" -> "DUSTYROSE" */
export const colourCode = (colour: string) => colour.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");

export const makeSku = (productCode: string, colour: string, size: Size) =>
  `${productCode}-${colourCode(colour)}-${size}`;

export const colourLabel = (v: Pick<Variant, "colour" | "size">) => `${v.colour} / ${v.size}`;

export function stockLevel(v: Pick<Variant, "stock" | "low_stock_threshold">): "out" | "low" | "ok" {
  if (v.stock <= 0) return "out";
  if (v.stock <= v.low_stock_threshold) return "low";
  return "ok";
}

/** Unique colours of a product's variants, in first-seen order. */
/** Photo for a colour (any variant of it that has one), falling back to the product photo. */
export const imageFor = (
  product: { image_url: string | null; variants: Pick<Variant, "colour" | "image_url">[] },
  colour?: string | null,
) =>
  (colour ? product.variants.find((v) => v.colour === colour && v.image_url)?.image_url : null) ??
  product.image_url ??
  product.variants.find((v) => v.image_url)?.image_url ??
  null;

export const coloursOf = (variants: Pick<Variant, "colour">[]) => [...new Set(variants.map((v) => v.colour))];
