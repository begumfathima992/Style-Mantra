"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CameraOff, LayoutGrid, Loader2, RotateCcw, Undo2, X } from "lucide-react";
import { useCatalog } from "@/hooks/use-catalog";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { feedback, unlockAudio } from "@/lib/feedback";
import { imageFor, sizeRank, swatch } from "@/lib/catalog";
import { formatGBP } from "@/lib/money";
import { railProductCode } from "@/lib/wall-barcodes";
import { cn } from "@/lib/utils";
import type { Product, Receipt, Variant } from "@/lib/types";

const SAME_CODE_MS = 3000; // ignore the same label for 3 s after it was last seen
const RESULT_MS = 2000; // ✅ / ❌ screen
const UNDO_MS = 10_000; // undo window after a sale

type Result =
  | { kind: "ok"; product: Product; variant: Variant; left: number; receiptNo: string }
  | { kind: "undone"; product: Product; variant: Variant; left: number }
  | { kind: "soldout"; product: Product; variant: Variant }
  | { kind: "unknown"; code: string }
  | { kind: "error"; message: string };

type LastSale = { saleId: string; product: Product; variant: Variant; until: number };

/**
 * "Scan = sold". Every good scan sells one unit for cash straight away,
 * shows a big confirmation for 2 seconds, and offers UNDO for 10 seconds.
 *
 * Wall barcodes (RAIL1899, RAIL25, RAIL35) stand for a whole rail: scanning one
 * opens a size picker, and tapping a size sells one of that size.
 */
export function ScanScreen() {
  useWakeLock();
  const { products, patchStock, realtime } = useCatalog();
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastSale, setLastSale] = useState<LastSale | null>(null);
  const [undoLeft, setUndoLeft] = useState(0);
  const [undoing, setUndoing] = useState(false);
  const [camera, setCamera] = useState<"starting" | "on" | "error">("starting");
  const [cameraError, setCameraError] = useState("");
  const [cameraKey, setCameraKey] = useState(0);
  const [pickerId, setPickerId] = useState<string | null>(null); // rail product waiting for a size

  const pausedRef = useRef(false); // true while selling or showing a result
  const seenRef = useRef(new Map<string, number>());
  const resultTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const productsRef = useRef<Product[] | null>(null);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  const show = useCallback((r: Result) => {
    setResult(r);
    pausedRef.current = true;
    if (resultTimer.current) clearTimeout(resultTimer.current);
    resultTimer.current = setTimeout(() => {
      setResult(null);
      pausedRef.current = false;
    }, RESULT_MS);
  }, []);

  const dismiss = () => {
    if (resultTimer.current) clearTimeout(resultTimer.current);
    setResult(null);
    pausedRef.current = false;
  };

  const closePicker = () => {
    setPickerId(null);
    pausedRef.current = false;
  };

  const lookup = (code: string) => {
    const c = code.trim().toUpperCase();
    for (const p of productsRef.current ?? []) {
      const v = p.variants.find((x) => x.sku.toUpperCase() === c || x.barcode.toUpperCase() === c);
      if (v) return { product: p, variant: v };
    }
    return null;
  };

  async function stockOf(variantId: string, fallback: number) {
    const { data } = await getSupabase().from("variants").select("stock").eq("id", variantId).maybeSingle();
    return (data?.stock as number | undefined) ?? fallback;
  }

  const sellOne = useCallback(
    async (product: Product, variant: Variant) => {
      if (variant.stock <= 0) {
        feedback("error");
        return show({ kind: "soldout", product, variant });
      }

      pausedRef.current = true;
      setBusy(true);
      patchStock({ [variant.id]: -1 }); // optimistic; Realtime confirms
      const { data, error } = await getSupabase().rpc("complete_sale", {
        p_items: [{ variant_id: variant.id, qty: 1 }],
        p_payment_method: "cash",
      });
      setBusy(false);

      if (error) {
        patchStock({ [variant.id]: 1 });
        feedback("error");
        return show(
          /sold out|left of/i.test(error.message)
            ? { kind: "soldout", product, variant }
            : { kind: "error", message: friendlyError(error) },
        );
      }
      const receipt = data as Receipt;
      const left = await stockOf(variant.id, variant.stock - 1);
      feedback("ok");
      show({ kind: "ok", product, variant, left, receiptNo: receipt.receipt_no });
      setLastSale({ saleId: receipt.id, product, variant, until: Date.now() + UNDO_MS });
    },
    [patchStock, show],
  );

  const handleCode = useCallback(
    (code: string) => {
      const railCode = railProductCode(code);
      if (railCode) {
        const rail = productsRef.current?.find((p) => p.code.toUpperCase() === railCode);
        if (!rail) {
          feedback("error");
          return show({ kind: "unknown", code });
        }
        pausedRef.current = true; // camera ignores codes until a size is tapped or ✕
        feedback("tap");
        return setPickerId(rail.id);
      }
      const hit = lookup(code);
      if (!hit) {
        feedback("error");
        return show({ kind: "unknown", code });
      }
      void sellOne(hit.product, hit.variant);
    },
    [sellOne, show],
  );

  const pickSize = (product: Product, variant: Variant) => {
    unlockAudio();
    setPickerId(null);
    void sellOne(product, variant); // stays paused until the ✅ screen closes
  };

  const onCode = useCallback(
    (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      const now = Date.now();
      const last = seenRef.current.get(code) ?? 0;
      // Refresh on every sighting, so a label left in front of the camera is never sold twice.
      seenRef.current.set(code, now);
      if (now - last < SAME_CODE_MS || pausedRef.current) return;
      handleCode(code);
    },
    [handleCode],
  );
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  // ---- camera: starts by itself ----
  useEffect(() => {
    let stopped = false;
    let scanner: import("html5-qrcode").Html5Qrcode | null = null;
    (async () => {
      const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import("html5-qrcode");
      if (stopped) return;
      scanner = new Html5Qrcode("scan-camera", {
        verbose: false,
        formatsToSupport: [F.QR_CODE, F.CODE_128, F.EAN_13, F.CODE_39],
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      });
      try {
        await scanner.start(
          { facingMode: "environment" },
          { fps: 15, qrbox: (w, h) => ({ width: Math.round(Math.min(w, h) * 0.8), height: Math.round(Math.min(w, h) * 0.55) }) },
          (text) => onCodeRef.current(text),
          () => {},
        );
        if (stopped) await scanner.stop().catch(() => {});
        else setCamera("on");
      } catch (e) {
        setCamera("error");
        setCameraError(
          /permission|NotAllowed/i.test(String(e))
            ? "Allow camera access, then tap to retry"
            : "Camera not available. Tap to retry",
        );
      }
    })();
    return () => {
      stopped = true;
      if (scanner?.isScanning) scanner.stop().then(() => scanner?.clear()).catch(() => {});
    };
  }, [cameraKey]);

  // ---- USB / Bluetooth scanner guns type the code then Enter ----
  useEffect(() => {
    let buf = "";
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const now = Date.now();
      if (now - last > 80) buf = "";
      last = now;
      if (e.key === "Enter") {
        if (buf.length >= 4) onCodeRef.current(buf);
        buf = "";
      } else if (e.key.length === 1) {
        buf += e.key;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- undo countdown ----
  useEffect(() => {
    if (!lastSale) return;
    const tick = () => {
      const ms = lastSale.until - Date.now();
      if (ms <= 0) {
        setLastSale(null);
        setUndoLeft(0);
      } else setUndoLeft(Math.ceil(ms / 1000));
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [lastSale]);

  async function undo() {
    if (!lastSale || undoing) return;
    unlockAudio();
    const sale = lastSale;
    setUndoing(true);
    const { error } = await getSupabase().rpc("return_items", {
      p_sale_id: sale.saleId,
      p_items: [{ variant_id: sale.variant.id, qty: 1 }],
      p_refund_method: "cash",
      p_reason: "Undo scan",
    });
    setUndoing(false);
    if (error) {
      feedback("error");
      return show({ kind: "error", message: friendlyError(error) });
    }
    setLastSale(null);
    patchStock({ [sale.variant.id]: 1 });
    const left = await stockOf(sale.variant.id, sale.variant.stock);
    feedback("undo");
    show({ kind: "undone", product: sale.product, variant: sale.variant, left });
  }

  // Live product from the catalog, so the stock on each button stays current.
  const pickerProduct = pickerId ? (products ?? []).find((p) => p.id === pickerId) ?? null : null;

  return (
    <main
      className="fixed inset-0 overflow-hidden bg-stone-950 text-white select-none"
      onPointerDown={unlockAudio}
    >
      {/* Camera */}
      <div key={cameraKey} id="scan-camera" className="absolute inset-0 [&_video]:!h-full [&_video]:!w-full [&_video]:object-cover" />

      {camera === "starting" && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="size-16 animate-spin opacity-60" />
        </div>
      )}
      {camera === "error" && (
        <button
          onClick={() => {
            setCamera("starting");
            setCameraKey((k) => k + 1);
          }}
          className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center"
        >
          <CameraOff className="size-24 opacity-70" />
          <span className="max-w-xs text-xl">{cameraError}</span>
          <RotateCcw className="size-12" />
        </button>
      )}

      {/* Top corners: status + menu */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-[max(env(safe-area-inset-top),12px)_12px_12px]">
        <span
          aria-label={realtime === "live" ? "Online" : "Offline"}
          className={cn(
            "mt-4 ml-2 size-4 rounded-full ring-4 ring-black/30",
            realtime === "live" ? "bg-emerald-400" : realtime === "offline" ? "bg-red-500" : "bg-stone-400",
          )}
        />
        <Link
          href="/inventory"
          aria-label="Menu"
          className="pointer-events-auto flex size-16 items-center justify-center rounded-2xl bg-black/50 backdrop-blur"
        >
          <LayoutGrid className="size-8" />
        </Link>
      </div>

      {busy && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50">
          <Loader2 className="size-24 animate-spin" />
        </div>
      )}

      {/* Rail size picker (after a wall barcode) */}
      {pickerProduct && <SizePicker product={pickerProduct} onPick={pickSize} onCancel={closePicker} />}

      {/* ✅ / ❌ result */}
      {result && <ResultScreen result={result} onTap={dismiss} />}

      {/* UNDO */}
      {lastSale && undoLeft > 0 && (
        <button
          onClick={undo}
          disabled={undoing}
          className="absolute inset-x-4 bottom-[max(env(safe-area-inset-bottom),16px)] z-30 flex h-24 items-center justify-center gap-4 rounded-3xl bg-red-600 text-4xl font-black tracking-wide shadow-2xl active:scale-[.98] disabled:opacity-70"
        >
          {undoing ? <Loader2 className="size-10 animate-spin" /> : <Undo2 className="size-12" strokeWidth={3} />}
          UNDO
          <span className="tabular flex size-14 items-center justify-center rounded-full bg-black/25 text-3xl">{undoLeft}</span>
        </button>
      )}
    </main>
  );
}

/** Five huge size buttons for a rail. 0 stock = greyed out and can't be tapped. */
function SizePicker({
  product,
  onPick,
  onCancel,
}: {
  product: Product;
  onPick: (product: Product, variant: Variant) => void;
  onCancel: () => void;
}) {
  const variants = [...product.variants].sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
  return (
    <div className="slide-in absolute inset-0 z-20 flex flex-col bg-stone-950 p-4 pt-[max(env(safe-area-inset-top),16px)] pb-36">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="truncate text-3xl font-black">{product.name}</div>
          <div className="text-xl opacity-70">Tap the size sold · {formatGBP(product.price_pence)}</div>
        </div>
        <button
          onClick={onCancel}
          aria-label="Cancel"
          className="flex size-20 shrink-0 items-center justify-center rounded-3xl bg-white/15 active:scale-95"
        >
          <X className="size-12" strokeWidth={3} />
        </button>
      </div>
      <div className="mt-4 grid flex-1 grid-cols-2 gap-3 [&>*:last-child:nth-child(odd)]:col-span-2">
        {variants.map((v) => {
          const out = v.stock <= 0;
          return (
            <button
              key={v.id}
              disabled={out}
              onClick={() => onPick(product, v)}
              aria-label={`${v.size}, ${v.stock} left`}
              className={cn(
                "flex min-h-24 flex-col items-center justify-center rounded-3xl font-black active:scale-[.97]",
                out ? "bg-stone-800 text-stone-500" : "bg-white text-stone-950",
              )}
            >
              <span className="leading-none" style={{ fontSize: "min(16vw, 6rem)" }}>{v.size}</span>
              <span className="tabular mt-1 text-2xl font-bold opacity-70">{out ? "0 left" : `${v.stock} left`}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Rails etc. are sold in one "Standard" colour: no colour circle for those. */
const hasColour = (colour: string) => !/^(standard|default|one colour|n\/a)$/i.test(colour.trim());

function ResultScreen({ result, onTap }: { result: Result; onTap: () => void }) {
  if (result.kind === "ok" || result.kind === "undone") {
    const { product, variant, left } = result;
    const ok = result.kind === "ok";
    return (
      <button
        onClick={onTap}
        className={cn(
          "slide-in absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 p-6 pb-32",
          ok ? "bg-emerald-600" : "bg-sky-700",
        )}
      >
        <div className="text-8xl leading-none">{ok ? "✅" : "↩"}</div>
        <div className="flex items-center gap-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={variant.image_url ?? imageFor(product, variant.colour) ?? ""}
            alt=""
            className={cn("h-[30vh] max-h-72 w-auto rounded-3xl object-cover shadow-2xl ring-4 ring-white/80", !(variant.image_url ?? imageFor(product, variant.colour)) && "hidden")}
          />
          <div className="flex flex-col items-center gap-3">
            {hasColour(variant.colour) && (
              <span
                aria-label={variant.colour}
                className="size-20 rounded-full ring-4 ring-white shadow-lg"
                style={{ backgroundColor: swatch(variant.colour) }}
              />
            )}
            <span className="font-black leading-none" style={{ fontSize: "min(28vw, 11rem)" }}>
              {variant.size}
            </span>
          </div>
        </div>
        <div className="max-w-full truncate text-3xl font-semibold opacity-90">{product.name}</div>
        <div className="tabular text-4xl font-bold">
          Stock left: <span className="text-6xl font-black">{left}</span>
        </div>
      </button>
    );
  }

  return (
    <button onClick={onTap} className="slide-in absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-red-700 p-6 pb-32 text-center">
      <div className="text-9xl leading-none">❌</div>
      {result.kind === "soldout" && (
        <>
          <div className="flex items-center gap-5">
            {hasColour(result.variant.colour) && (
              <span className="size-16 rounded-full ring-4 ring-white" style={{ backgroundColor: swatch(result.variant.colour) }} />
            )}
            <span className="text-8xl font-black">{result.variant.size}</span>
          </div>
          <div className="text-5xl font-black">0 LEFT</div>
        </>
      )}
      {result.kind === "unknown" && (
        <>
          <div className="text-9xl font-black">?</div>
          <div className="max-w-full truncate font-mono text-2xl opacity-80">{result.code}</div>
        </>
      )}
      {result.kind === "error" && <div className="max-w-md text-2xl font-semibold">{result.message}</div>}
    </button>
  );
}
