/**
 * Feature switches, read on the server from environment variables.
 *
 * SIMPLE_SCAN_MODE=true  → "scan = sold": the app opens on /scan, every scan
 *                           sells one unit for cash, and the cart/payment till
 *                           (/pos) is hidden. Unset or false → full till.
 */
export const isSimpleScanMode = () => process.env.SIMPLE_SCAN_MODE?.trim().toLowerCase() === "true";

/** How long staff stay signed in on a device (renewed whenever the token refreshes). */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
