"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Banknote, CreditCard, Download, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/app/page-header";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { formatGBP } from "@/lib/money";
import { cn, downloadFile, fmtTime, londonToday, toCsv } from "@/lib/utils";

type Eod = {
  date: string;
  sales_count: number;
  units_sold: number;
  gross_pence: number;
  discount_pence: number;
  takings_pence: number;
  cash_pence: number;
  card_pence: number;
  cash_sales: number;
  card_sales: number;
  split_sales: number;
  refunds_count: number;
  cash_refunds_pence: number;
  card_refunds_pence: number;
  cash_to_count_pence: number;
  card_net_pence: number;
  net_pence: number;
  staff: { name: string; sales: number; takings_pence: number }[];
  sales: { receipt_no: string; created_at: string; total_pence: number; payment_method: string; status: string; staff_name: string }[];
  refunds: { receipt_no: string; created_at: string; refund_pence: number; refund_method: string; reason: string | null; staff_name: string }[];
};

const pounds = (p: number) => (p / 100).toFixed(2);
/** London-local midnight for a YYYY-MM-DD, as an ISO instant. */
const londonMidnight = (day: string) => {
  const guess = new Date(`${day}T00:00:00Z`);
  const offset = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", timeZoneName: "shortOffset" })
    .formatToParts(guess)
    .find((p) => p.type === "timeZoneName")?.value; // "GMT" or "GMT+1"
  const hours = Number(offset?.replace("GMT", "") || 0);
  return new Date(guess.getTime() - hours * 3_600_000).toISOString();
};
const nextDay = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export function ReportsScreen() {
  const today = londonToday();
  const [day, setDay] = useState(today);
  const [eod, setEod] = useState<Eod | null>(null);
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(today);
  const [exporting, setExporting] = useState<"sales" | "stock" | null>(null);

  const load = useCallback(async () => {
    setEod(null);
    const { data, error } = await getSupabase().rpc("end_of_day_report", { p_date: day });
    if (error) return toast.error(friendlyError(error));
    setEod(data as Eod);
  }, [day]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function exportSales() {
    setExporting("sales");
    const { data, error } = await getSupabase()
      .from("sales")
      .select(
        "receipt_no, created_at, subtotal_pence, discount_pence, total_pence, payment_method, cash_pence, card_pence, refunded_pence, status, customer_name, staff:profiles(name), sale_items(sku, product_name, colour, size, qty, unit_price_pence, line_total_pence)",
      )
      .gte("created_at", londonMidnight(from))
      .lt("created_at", londonMidnight(nextDay(to)))
      .order("created_at");
    setExporting(null);
    if (error) return toast.error(friendlyError(error));
    type Row = {
      receipt_no: string; created_at: string; subtotal_pence: number; discount_pence: number; total_pence: number;
      payment_method: string; cash_pence: number; card_pence: number; refunded_pence: number; status: string;
      customer_name: string | null; staff: { name: string } | null;
      sale_items: { sku: string; product_name: string; colour: string; size: string; qty: number; unit_price_pence: number; line_total_pence: number }[];
    };
    const rows = (data as unknown as Row[]).flatMap((s) =>
      s.sale_items.map((i) => ({
        receipt_no: s.receipt_no,
        date_time: new Date(s.created_at).toLocaleString("en-GB", { timeZone: "Europe/London" }),
        staff: s.staff?.name ?? "",
        sku: i.sku,
        product: i.product_name,
        colour: i.colour,
        size: i.size,
        qty: i.qty,
        unit_price_gbp: pounds(i.unit_price_pence),
        line_total_gbp: pounds(i.line_total_pence),
        sale_subtotal_gbp: pounds(s.subtotal_pence),
        sale_discount_gbp: pounds(s.discount_pence),
        sale_total_gbp: pounds(s.total_pence),
        payment_method: s.payment_method,
        cash_gbp: pounds(s.cash_pence),
        card_gbp: pounds(s.card_pence),
        refunded_gbp: pounds(s.refunded_pence),
        status: s.status,
        customer: s.customer_name ?? "",
      })),
    );
    if (!rows.length) return toast.info("No sales in that range");
    downloadFile(`eastern-thread-sales_${from}_to_${to}.csv`, toCsv(rows));
    toast.success(`Exported ${rows.length} sale lines`);
  }

  async function exportStock() {
    setExporting("stock");
    const { data, error } = await getSupabase()
      .from("variants")
      .select("sku, barcode, colour, size, stock, low_stock_threshold, product:products(code, name, price_pence, active)")
      .order("sku");
    setExporting(null);
    if (error) return toast.error(friendlyError(error));
    type Row = { sku: string; barcode: string; colour: string; size: string; stock: number; low_stock_threshold: number; product: { code: string; name: string; price_pence: number; active: boolean } };
    const rows = (data as unknown as Row[]).map((v) => ({
      product_code: v.product.code,
      product: v.product.name,
      sku: v.sku,
      barcode: v.barcode,
      colour: v.colour,
      size: v.size,
      stock: v.stock,
      status: v.stock === 0 ? "sold out" : v.stock <= v.low_stock_threshold ? "low" : "ok",
      price_gbp: pounds(v.product.price_pence),
      retail_value_gbp: pounds(v.product.price_pence * v.stock),
      on_till: v.product.active ? "yes" : "no",
    }));
    downloadFile(`eastern-thread-stock_${today}.csv`, toCsv(rows));
    toast.success(`Exported ${rows.length} variants`);
  }

  return (
    <div>
      <PageHeader title="Reports" description="End-of-day cash up and exports for your accountant." />
      <div className="grid gap-6 px-4 pb-10 md:px-8 xl:grid-cols-[1fr_360px]">
        <section className="print-area rounded-2xl border bg-card p-5 shadow-xs md:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-heading text-2xl font-semibold">End of day</h2>
              <p className="text-sm text-muted-foreground">
                {new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
              </p>
            </div>
            <div className="no-print flex items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="day" className="text-xs">Day</Label>
                <Input id="day" type="date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} className="h-10" />
              </div>
              <Button variant="outline" className="h-10" onClick={() => window.print()} disabled={!eod}>
                <Printer /> Print
              </Button>
            </div>
          </div>

          {!eod ? (
            <Skeleton className="mt-6 h-72" />
          ) : (
            <div className="mt-6 space-y-6">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border-2 border-primary/30 bg-primary/5 p-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-primary">
                    <Banknote className="size-4" /> Cash to count in the drawer
                  </div>
                  <div className="tabular mt-1 font-heading text-4xl font-semibold">{formatGBP(eod.cash_to_count_pence)}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {formatGBP(eod.cash_pence)} cash taken − {formatGBP(eod.cash_refunds_pence)} cash refunds (plus your opening float)
                  </div>
                </div>
                <div className="rounded-2xl border p-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                    <CreditCard className="size-4" /> Card total (check against terminal)
                  </div>
                  <div className="tabular mt-1 font-heading text-4xl font-semibold">{formatGBP(eod.card_pence)}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {formatGBP(eod.card_refunds_pence)} refunded to card · net {formatGBP(eod.card_net_pence)}
                  </div>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                <Stat k="Sales" v={String(eod.sales_count)} />
                <Stat k="Units sold" v={String(eod.units_sold)} />
                <Stat k="Gross (before discounts)" v={formatGBP(eod.gross_pence)} />
                <Stat k="Discounts" v={`−${formatGBP(eod.discount_pence)}`} />
                <Stat k="Takings" v={formatGBP(eod.takings_pence)} />
                <Stat k={`Refunds (${eod.refunds_count})`} v={`−${formatGBP(eod.cash_refunds_pence + eod.card_refunds_pence)}`} />
                <Stat k="Payment mix" v={`${eod.cash_sales} cash · ${eod.card_sales} card · ${eod.split_sales} split`} />
                <Stat k="Net takings" v={formatGBP(eod.net_pence)} strong />
              </dl>

              {eod.staff.length > 0 && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold">By staff</h3>
                  <table className="w-full text-sm">
                    <tbody>
                      {eod.staff.map((s) => (
                        <tr key={s.name} className="border-t">
                          <td className="py-1.5">{s.name}</td>
                          <td className="tabular py-1.5 text-right text-muted-foreground">{s.sales} sales</td>
                          <td className="tabular py-1.5 text-right font-medium">{formatGBP(s.takings_pence)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <h3 className="mb-2 text-sm font-semibold">Transactions</h3>
                {eod.sales.length === 0 && eod.refunds.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No transactions on this day.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="text-xs text-muted-foreground">
                      <tr>
                        <th className="py-1 text-left font-medium">Time</th>
                        <th className="py-1 text-left font-medium">Receipt</th>
                        <th className="hidden py-1 text-left font-medium sm:table-cell">Staff</th>
                        <th className="py-1 text-left font-medium">Method</th>
                        <th className="py-1 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        ...eod.sales.map((s) => ({ t: s.created_at, r: s.receipt_no, staff: s.staff_name, m: s.payment_method, a: s.total_pence, refund: false })),
                        ...eod.refunds.map((s) => ({ t: s.created_at, r: s.receipt_no, staff: s.staff_name, m: `${s.refund_method} refund`, a: -s.refund_pence, refund: true })),
                      ]
                        .sort((a, b) => a.t.localeCompare(b.t))
                        .map((x, i) => (
                          <tr key={i} className="border-t">
                            <td className="tabular py-1.5">{fmtTime(x.t)}</td>
                            <td className="py-1.5 font-mono">{x.r}</td>
                            <td className="hidden py-1.5 sm:table-cell">{x.staff}</td>
                            <td className="py-1.5 capitalize">{x.m}</td>
                            <td className={cn("tabular py-1.5 text-right font-medium", x.refund && "text-destructive")}>
                              {x.refund ? `−${formatGBP(-x.a)}` : formatGBP(x.a)}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </section>

        <aside className="no-print space-y-4">
          <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-xs">
            <div>
              <h2 className="font-heading text-lg font-semibold">Export sales (CSV)</h2>
              <p className="text-sm text-muted-foreground">One row per item sold, with payment details.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="from" className="text-xs">From</Label>
                <Input id="from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-10" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="to" className="text-xs">To</Label>
                <Input id="to" type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="h-10" />
              </div>
            </div>
            <Button className="h-11 w-full" onClick={exportSales} disabled={!!exporting}>
              {exporting === "sales" ? <Loader2 className="animate-spin" /> : <Download />} Download sales CSV
            </Button>
          </section>
          <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-xs">
            <div>
              <h2 className="font-heading text-lg font-semibold">Export stock (CSV)</h2>
              <p className="text-sm text-muted-foreground">Current count, status and retail value of every variant.</p>
            </div>
            <Button variant="outline" className="h-11 w-full" onClick={exportStock} disabled={!!exporting}>
              {exporting === "stock" ? <Loader2 className="animate-spin" /> : <Download />} Download stock CSV
            </Button>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Stat({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="border-t pt-2">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className={cn("tabular font-medium", strong && "text-lg font-semibold text-primary")}>{v}</dd>
    </div>
  );
}
