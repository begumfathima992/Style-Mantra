const gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const gbpWhole = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

/** 6900 -> "£69.00" */
export const formatGBP = (pence: number) => gbp.format(pence / 100);

/** 6900 -> "£69", 6950 -> "£69.50" */
export const formatGBPShort = (pence: number) =>
  pence % 100 === 0 ? gbpWhole.format(pence / 100) : gbp.format(pence / 100);

/** "69", "69.5", "£69.50" -> 6950. Returns null for anything that isn't a valid amount. */
export function parsePounds(input: string): number | null {
  const cleaned = input.replace(/[£,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export const penceToInput = (pence: number) => (pence / 100).toFixed(2);
