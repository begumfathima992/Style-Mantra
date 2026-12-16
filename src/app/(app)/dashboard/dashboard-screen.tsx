"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, Crown, PackageX, Receipt as ReceiptIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { LiveBadge, PageHeader } from "@/components/app/page-header";
import { BarChart } from "@/components/app/bar-chart";
import { Swatch } from "@/components/app/product-thumb";
import { useRealtime } from "@/hooks/use-realtime";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { formatGBP, formatGBPShort } from "@/lib/money";
import { cn, relativeTime } from "@/lib/utils";
import type { PaymentMethod, SaleStatus, Size } from "@/lib/types";

type Ranked = { name: string; units: number; code?: string; revenue_pence?: number };
type RecentSale = {
  id: string;
  receipt_no: string;
  total_pence: number;
  payment_method: PaymentMethod;
  status: SaleStatus;
  created_at: string;
  staff_name: string;
  units: number | null;
};
type Stats = {
  days: number;
  revenue_pence: number;
  discount_pence: number;
  sales_count: number;
  units_sold: number;
  cash_pence: number;
  card_pence: number;
  refunds_pence: number;
  refunds_count: number;
  series: { key: string; label: string; revenue_pence: number; sales: number }[];
  top_products: Ranked[];
  top_colours: Ranked[];
  top_sizes: Ranked[];
  staff: { id: string; name: string; sales: number; revenue_pence: number }[];
  low_stock: { id: string; sku: string; colour: string; size: Size; stock: number; low_stock_threshold: number; product_name: string }[];
  recent_sales: RecentSale[];
};

const RANGES = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

export function DashboardScreen() {
  const [days, setDays] = useState(1);
  const [stats, setStats] = useState<Stats | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [, tick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const staffNames = useRef(new Map<string, string>());

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().rpc("dashboard_stats", { p_days: days });
    if (error) return toast.error(friendlyError(error));
    setStats(data as Stats);
  }, [days]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  useEffect(() => {
    getSupabase()
      .from("profiles")
      .select("id, name")
      .then(({ data }) => data?.forEach((p) => staffNames.current.set(p.id, p.name)));
    const id = setInterval(() => tick((n) => n + 1), 30_000); // keep "2 min ago" honest
    return () => clearInterval(id);
  }, []);

  const refreshSoon = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(load, 350);
  };

  const status = useRealtime([{ table: "sales" }, { table: "variants", event: "UPDATE" }], (table, payload) => {
    if (table === "sales" && payload.eventType === "INSERT") {
      const s = payload.new as unknown as RecentSale & { staff_id: string };
      const staff = staffNames.current.get(s.staff_id) ?? "Staff";
      // Show it instantly; the full refresh follows a moment later.
      setStats((prev) =>
        prev && !prev.recent_sales.some((r) => r.id === s.id)
          ? { ...prev, recent_sales: [{ ...s, staff_name: staff, units: null }, ...prev.recent_sales].slice(0, 12) }
          : prev,
      );
      setFresh(s.id);
      toast(`New sale ${s.receipt_no}`, { description: `${formatGBP(s.total_pence)} · ${staff}`, icon: "🧵" });
    }
    refreshSoon();
  });

  const s = stats;
  const avg = s && s.sales_count ? Math.round(s.revenue_pence / s.sales_count) : 0;
  const series = s?.series ?? [];
  const chartData =
    s?.days === 1
      ? series.filter((d, i) => (i >= 8 && i <= 20) || d.revenue_pence > 0)
      : series;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Updates by itself the moment a sale is made at any till."
        actions={
          <>
            <LiveBadge status={status} />
            <div className="flex rounded-xl border bg-card p-1" role="tablist" aria-label="Date range">
              {RANGES.map((r) => (
                <button
                  key={r.days}
                  role="tab"
                  aria-selected={days === r.days}
                  onClick={() => setDays(r.days)}
                  className={cn(
                    "h-9 rounded-lg px-4 text-sm font-medium transition-colors",
                    days === r.days ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </>
        }
      />

      {!s ? (
        <div className="grid gap-4 px-4 md:px-8 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className={cn("h-32 rounded-2xl", i > 3 && "lg:col-span-2 h-64")} />
          ))}
        </div>
      ) : (
        <div className="space-y-4 px-4 pb-10 md:px-8">
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi
              label="Revenue"
              value={formatGBP(s.revenue_pence)}
              hero
              sub={s.refunds_pence ? `${formatGBP(s.refunds_pence)} refunded · net ${formatGBP(s.revenue_pence - s.refunds_pence)}` : "No refunds"}
            />
            <Kpi label="Sales" value={String(s.sales_count)} sub={s.discount_pence ? `${formatGBP(s.discount_pence)} in discounts` : "No discounts"} />
            <Kpi label="Units sold" value={String(s.units_sold)} sub={s.sales_count ? `${(s.units_sold / s.sales_count).toFixed(1)} per sale` : "–"} />
            <Kpi label="Average sale" value={formatGBP(avg)} sub="per transaction" />
            <CashCard cash={s.cash_pence} card={s.card_pence} className="col-span-2 lg:col-span-1" />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title={s.days === 1 ? "Sales by hour" : "Sales by day"} className="lg:col-span-2">
              <BarChart
                title={s.days === 1 ? "Revenue by hour today" : `Revenue by day, last ${s.days} days`}
                data={chartData.map((d) => ({
                  key: String(d.key),
                  label: d.label,
                  value: d.revenue_pence,
                  detail: `${d.sales} sale${d.sales === 1 ? "" : "s"}`,
                }))}
                format={(v) => formatGBPShort(Math.round(v))}
                labelEvery={s.days === 30 ? 5 : 1}
              />
            </Card>

            <Card title="Recent sales" action={<span className="text-xs text-muted-foreground">all tills</span>}>
              <ul className="-mx-1 max-h-[280px] space-y-1 overflow-y-auto">
                {s.recent_sales.length === 0 && <li className="p-2 text-sm text-muted-foreground">No sales yet.</li>}
                {s.recent_sales.map((r) => (
                  <li
                    key={r.id}
                    className={cn("flex items-center gap-3 rounded-xl px-2 py-2", r.id === fresh && "slide-in bg-accent")}
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                      <ReceiptIcon className="size-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-sm font-semibold">{r.receipt_no}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {r.staff_name} · {r.payment_method}
                        {r.units != null && ` · ${r.units} item${r.units === 1 ? "" : "s"}`}
                        {r.status !== "completed" && " · refunded"}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="tabular font-semibold">{formatGBP(r.total_pence)}</div>
                      <div className="text-[11px] text-muted-foreground">{relativeTime(r.created_at)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Card title="Best-selling product">
              <Top items={s.top_products} render={(x) => x.name.replace("Embroidered ", "")} />
            </Card>
            <Card title="Best colour">
              <Top items={s.top_colours} render={(x) => <span className="flex items-center gap-2"><Swatch colour={x.name} />{x.name}</span>} />
            </Card>
            <Card title="Best size">
              <Top items={s.top_sizes} render={(x) => x.name} />
            </Card>
            <Card title="Staff leaderboard">
              {s.staff.length === 0 && <p className="text-sm text-muted-foreground">No sales yet.</p>}
              <ol className="space-y-3">
                {s.staff.map((p, i) => (
                  <li key={p.id}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-1.5 font-medium">
                        {i === 0 && <Crown className="size-4 text-gold" />}
                        {p.name}
                      </span>
                      <span className="tabular font-semibold">{formatGBPShort(p.revenue_pence)}</span>
                    </div>
                    <Meter value={p.revenue_pence} max={s.staff[0].revenue_pence} />
                    <div className="mt-0.5 text-xs text-muted-foreground">{p.sales} sales</div>
                  </li>
                ))}
              </ol>
            </Card>
          </div>

          <Card
            title="Low & out of stock"
            action={
              <Link href="/stock-in" className="text-sm font-medium text-primary hover:underline">
                Stock in →
              </Link>
            }
          >
            {s.low_stock.length === 0 ? (
              <p className="text-sm text-muted-foreground">Everything is well stocked.</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {s.low_stock.map((v) => (
                  <li key={v.id} className="flex items-center gap-3 rounded-xl border p-3">
                    {v.stock === 0 ? (
                      <PackageX className="size-5 shrink-0 text-destructive" />
                    ) : (
                      <AlertTriangle className="size-5 shrink-0 text-amber-600" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-sm font-semibold">
                        <Swatch colour={v.colour} className="size-3" />
                        {v.colour} / {v.size}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{v.product_name}</div>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs font-semibold",
                        v.stock === 0 ? "bg-danger-soft text-destructive" : "bg-warning-soft text-amber-800",
                      )}
                    >
                      {v.stock === 0 ? "Sold out" : `${v.stock} left`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function Card({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-2xl border bg-card p-4 shadow-xs md:p-5", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Kpi({ label, value, sub, hero }: { label: string; value: string; sub?: string; hero?: boolean }) {
  return (
    <div className={cn("rounded-2xl border p-4 shadow-xs", hero ? "bg-primary text-primary-foreground" : "bg-card")}>
      <div className={cn("text-xs font-medium", hero ? "opacity-80" : "text-muted-foreground")}>{label}</div>
      <div key={value} className="tabular slide-in mt-1 font-heading text-3xl font-semibold tracking-tight">
        {value}
      </div>
      {sub && <div className={cn("mt-1 truncate text-xs", hero ? "opacity-75" : "text-muted-foreground")}>{sub}</div>}
    </div>
  );
}

/** Cash vs card: one stacked bar, two validated series colours, direct labels + legend. */
function CashCard({ cash, card, className }: { cash: number; card: number; className?: string }) {
  const total = cash + card;
  const cashPct = total ? (cash / total) * 100 : 0;
  return (
    <div className={cn("rounded-2xl border bg-card p-4 shadow-xs", className)}>
      <div className="text-xs font-medium text-muted-foreground">Cash vs card</div>
      <div className="mt-3 flex h-3 gap-[2px] overflow-hidden rounded-full bg-muted" role="img" aria-label={`Cash ${formatGBP(cash)}, card ${formatGBP(card)}`}>
        {cash > 0 && <div className="h-full rounded-l-full" style={{ width: `${cashPct}%`, background: "var(--series-cash)" }} />}
        {card > 0 && <div className="h-full flex-1 rounded-r-full" style={{ background: "var(--series-card)" }} />}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2.5 rounded-sm" style={{ background: "var(--series-cash)" }} /> Cash
          </div>
          <div className="tabular font-semibold">{formatGBP(cash)}</div>
        </div>
        <div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2.5 rounded-sm" style={{ background: "var(--series-card)" }} /> Card
          </div>
          <div className="tabular font-semibold">{formatGBP(card)}</div>
        </div>
      </div>
    </div>
  );
}

function Meter({ value, max }: { value: number; max: number }) {
  return (
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </div>
  );
}

function Top({ items, render }: { items: Ranked[]; render: (x: Ranked) => React.ReactNode }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No sales yet.</p>;
  const [first, ...rest] = items;
  return (
    <div>
      <div className="font-heading text-xl font-semibold">{render(first)}</div>
      <div className="tabular text-sm text-muted-foreground">{first.units} sold</div>
      <ol className="mt-3 space-y-2">
        {rest.slice(0, 3).map((x) => (
          <li key={x.name}>
            <div className="flex justify-between text-sm">
              <span className="truncate">{render(x)}</span>
              <span className="tabular text-muted-foreground">{x.units}</span>
            </div>
            <Meter value={x.units} max={first.units} />
          </li>
        ))}
      </ol>
    </div>
  );
}
