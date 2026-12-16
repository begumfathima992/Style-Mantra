import type { MetadataRoute } from "next";
import { isSimpleScanMode } from "@/lib/config";

// Read SIMPLE_SCAN_MODE at request time, so changing it on the host needs no rebuild.
export const dynamic = "force-dynamic";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Eastern Thread",
    short_name: "Eastern Thread",
    description: "Till and stock room for Eastern Thread",
    start_url: isSimpleScanMode() ? "/scan" : "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#fbf9f5",
    theme_color: "#6b1d2a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      isSimpleScanMode() ? { name: "Scan", url: "/scan" } : { name: "Sell", url: "/pos" },
      { name: "Stock in", url: "/stock-in" },
      { name: "Returns", url: "/returns" },
    ],
  };
}
