"use client";

import { CheckCircle2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReceiptView } from "@/components/app/receipt-view";
import { formatGBP } from "@/lib/money";
import type { Receipt } from "@/lib/types";

export function ReceiptDialog({ receipt, onClose }: { receipt: Receipt | null; onClose: () => void }) {
  return (
    <Dialog open={!!receipt} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-md">
        {receipt && (
          <>
            <DialogHeader className="no-print items-center text-center">
              <CheckCircle2 className="size-12 text-success" />
              <DialogTitle className="font-heading text-2xl">Sale complete</DialogTitle>
              <DialogDescription>
                {receipt.receipt_no} · {formatGBP(receipt.total_pence)}
                {receipt.change_pence > 0 && (
                  <span className="mt-2 block text-base font-semibold text-success">
                    Change: {formatGBP(receipt.change_pence)}
                  </span>
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-xl border bg-white p-4 shadow-inner">
              <ReceiptView receipt={receipt} />
            </div>
            <div className="no-print grid grid-cols-2 gap-2">
              <Button variant="outline" size="lg" className="h-12" onClick={() => window.print()}>
                <Printer /> Print receipt
              </Button>
              <Button size="lg" className="h-12" onClick={onClose} autoFocus>
                New sale
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
