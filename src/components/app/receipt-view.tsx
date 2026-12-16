import { Brand } from "./brand";
import { formatGBP } from "@/lib/money";
import { fmtFull } from "@/lib/utils";
import type { Receipt } from "@/lib/types";
import { cn } from "@/lib/utils";

const METHOD = { cash: "Cash", card: "Card", split: "Split (cash + card)" } as const;

/** Till receipt, sized like an 80mm roll; prints on its own via .print-area. */
export function ReceiptView({ receipt, className }: { receipt: Receipt; className?: string }) {
  return (
    <div className={cn("print-area mx-auto w-full max-w-[80mm] bg-white font-mono text-[12px] leading-snug text-black", className)}>
      <div className="flex flex-col items-center gap-1 pb-2 text-center">
        <Brand className="[&_div]:text-black" />
        <div className="text-[11px]">Thank you for shopping with us</div>
      </div>
      <div className="border-y border-dashed border-black/40 py-2">
        <Row l="Receipt" r={receipt.receipt_no} bold />
        <Row l="Date" r={fmtFull(receipt.created_at)} />
        <Row l="Served by" r={receipt.staff_name} />
        {receipt.customer_name && <Row l="Customer" r={receipt.customer_name} />}
        {receipt.customer_phone && <Row l="Phone" r={receipt.customer_phone} />}
      </div>
      <div className="space-y-1.5 py-2">
        {receipt.items.map((i) => (
          <div key={i.id}>
            <div className="font-sans text-[12.5px] font-medium">{i.product_name}</div>
            <Row
              l={`${i.colour} / ${i.size}  ${i.qty} × ${formatGBP(i.unit_price_pence)}`}
              r={formatGBP(i.line_total_pence)}
            />
            <div className="text-[10px] text-black/60">{i.sku}</div>
          </div>
        ))}
      </div>
      <div className="border-t border-dashed border-black/40 pt-2">
        <Row l="Subtotal" r={formatGBP(receipt.subtotal_pence)} />
        {receipt.discount_pence > 0 && <Row l="Discount" r={`-${formatGBP(receipt.discount_pence)}`} />}
        <Row l="TOTAL" r={formatGBP(receipt.total_pence)} bold big />
        <div className="mt-1.5">
          <Row l="Paid by" r={METHOD[receipt.payment_method]} />
          {receipt.cash_pence > 0 && <Row l="Cash" r={formatGBP(receipt.cash_pence)} />}
          {receipt.card_pence > 0 && <Row l="Card" r={formatGBP(receipt.card_pence)} />}
          {receipt.cash_tendered_pence != null && receipt.cash_pence > 0 && (
            <>
              <Row l="Cash given" r={formatGBP(receipt.cash_tendered_pence)} />
              <Row l="Change" r={formatGBP(receipt.change_pence)} bold />
            </>
          )}
        </div>
        {receipt.refunded_pence > 0 && <Row l="Refunded" r={`-${formatGBP(receipt.refunded_pence)}`} bold />}
      </div>
      <div className="mt-3 border-t border-dashed border-black/40 pt-2 text-center text-[10.5px]">
        Exchanges or refunds within 28 days with this receipt.
        <br />
        Items must be unworn with tags attached.
      </div>
    </div>
  );
}

function Row({ l, r, bold, big }: { l: string; r: string; bold?: boolean; big?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", bold && "font-bold", big && "text-[14px]")}>
      <span className="whitespace-pre-wrap">{l}</span>
      <span className="tabular shrink-0 text-right">{r}</span>
    </div>
  );
}
