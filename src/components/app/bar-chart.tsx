"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

export type BarDatum = { key: string; label: string; value: number; detail?: string };

function niceMax(v: number) {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/**
 * Single-series column chart. One hue, thin rounded columns anchored to the
 * baseline, recessive grid, hover/focus tooltip on a full-height hit area,
 * and a table view so no value is hover-only.
 */
export function BarChart({
  data,
  format,
  height = 220,
  labelEvery = 1,
  title,
}: {
  data: BarDatum[];
  format: (v: number) => string;
  height?: number;
  labelEvery?: number;
  title: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const ticks = [max, max / 2, 0];

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button onClick={() => setTable((t) => !t)} className="text-xs font-medium text-muted-foreground hover:text-foreground">
          {table ? "Show chart" : "Show table"}
        </button>
      </div>
      {table ? (
        <div className="max-h-[260px] overflow-y-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{title}</caption>
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 text-left font-medium">Period</th>
                <th className="py-1 text-right font-medium">Revenue</th>
                <th className="py-1 text-right font-medium">Detail</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.key} className="border-t">
                  <td className="py-1.5">{d.label}</td>
                  <td className="tabular py-1.5 text-right font-medium">{format(d.value)}</td>
                  <td className="tabular py-1.5 text-right text-muted-foreground">{d.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-2" role="img" aria-label={title}>
          <div className="tabular flex shrink-0 flex-col justify-between pb-6 text-right text-[11px] text-muted-foreground" style={{ height }}>
            {ticks.map((t) => (
              <span key={t} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">
                {format(t)}
              </span>
            ))}
          </div>
          <div className="relative min-w-0 flex-1">
            <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height: height - 24 }}>
              {ticks.map((t) => (
                <div key={t} className={cn("border-t", t === 0 ? "border-foreground/25" : "border-dashed border-border")} />
              ))}
            </div>
            <div className="relative flex items-end gap-[2px]" style={{ height: height - 24 }}>
              {data.map((d, i) => {
                const h = (d.value / max) * 100;
                return (
                  <div
                    key={d.key}
                    tabIndex={0}
                    aria-label={`${d.label}: ${format(d.value)}${d.detail ? `, ${d.detail}` : ""}`}
                    onPointerEnter={() => setHover(i)}
                    onPointerLeave={() => setHover((x) => (x === i ? null : x))}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    className="group relative flex h-full min-w-0 flex-1 items-end justify-center outline-none"
                  >
                    <div
                      className={cn(
                        "w-full max-w-9 rounded-t-[4px] bg-primary transition-[height,opacity] duration-500",
                        hover !== null && hover !== i && "opacity-45",
                        d.value === 0 && "bg-transparent",
                      )}
                      style={{ height: `${h}%` }}
                    />
                    {hover === i && (
                      <div className="pointer-events-none absolute z-10 rounded-lg border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-md"
                        style={{ bottom: `calc(${Math.min(h, 85)}% + 4px)` }}>
                        <div className="tabular text-sm font-semibold">{format(d.value)}</div>
                        <div className="text-muted-foreground">
                          {d.label}
                          {d.detail && ` · ${d.detail}`}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex h-6 gap-[2px] pt-1.5">
              {data.map((d, i) => (
                <div key={d.key} className="tabular min-w-0 flex-1 truncate text-center text-[10.5px] text-muted-foreground">
                  {i % labelEvery === 0 ? d.label : ""}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
