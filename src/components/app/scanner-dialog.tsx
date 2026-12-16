"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Camera, CameraOff } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Camera barcode / QR scanner (html5-qrcode). Stays open for continuous
 * scanning; the same code is ignored for 1.5 s so one label isn't added twice.
 */
export function ScannerDialog({
  open,
  onOpenChange,
  onScan,
  lastResult,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScan: (code: string) => void;
  lastResult?: { ok: boolean; text: string; n: number } | null;
}) {
  const regionId = `scanner-${useId().replace(/:/g, "")}`;
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let scanner: import("html5-qrcode").Html5Qrcode | null = null;
    const recent = new Map<string, number>();

    (async () => {
      const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import("html5-qrcode");
      // Wait a frame so the dialog's region element exists.
      await new Promise((r) => requestAnimationFrame(r));
      if (stopped || !document.getElementById(regionId)) return;
      scanner = new Html5Qrcode(regionId, {
        verbose: false,
        formatsToSupport: [F.QR_CODE, F.CODE_128, F.EAN_13, F.EAN_8, F.UPC_A, F.CODE_39],
      });
      try {
        await scanner.start(
          { facingMode: "environment" },
          { fps: 12, qrbox: (w, h) => ({ width: Math.min(w, 320) * 0.85, height: Math.min(h, 240) * 0.7 }) },
          (text) => {
            const now = Date.now();
            if ((recent.get(text) ?? 0) > now - 1500) return;
            recent.set(text, now);
            navigator.vibrate?.(40);
            onScanRef.current(text.trim());
          },
          () => {},
        );
        if (stopped) await scanner.stop().catch(() => {});
      } catch (e) {
        setError(
          /permission|NotAllowed/i.test(String(e))
            ? "Camera permission was refused. Allow camera access in the browser settings."
            : "No camera available on this device. Use a USB scanner or type the SKU instead.",
        );
      }
    })();

    return () => {
      stopped = true;
      setError(null);
      if (scanner?.isScanning) scanner.stop().then(() => scanner?.clear()).catch(() => {});
    };
  }, [open, regionId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="size-5" /> Scan labels
          </DialogTitle>
          <DialogDescription>Point the camera at a QR code or barcode. Keep scanning; close when done.</DialogDescription>
        </DialogHeader>
        {error ? (
          <div className="flex flex-col items-center gap-2 rounded-xl bg-muted p-8 text-center text-sm">
            <CameraOff className="size-8 text-muted-foreground" />
            {error}
          </div>
        ) : (
          <div id={regionId} className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-black [&_video]:!h-full [&_video]:object-cover" />
        )}
        {lastResult && (
          <p
            key={lastResult.n}
            className={`slide-in rounded-lg px-3 py-2 text-sm font-medium ${lastResult.ok ? "bg-success/10 text-success" : "bg-danger-soft text-destructive"}`}
          >
            {lastResult.text}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
