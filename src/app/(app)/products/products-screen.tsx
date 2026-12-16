"use client";

import Link from "next/link";
import { toast } from "sonner";
import { Pencil, Plus, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/app/page-header";
import { imageFor } from "@/lib/catalog";
import { ProductThumb, Swatch } from "@/components/app/product-thumb";
import { useCatalog } from "@/hooks/use-catalog";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { coloursOf } from "@/lib/catalog";
import { formatGBPShort } from "@/lib/money";
import { cn } from "@/lib/utils";

export function ProductsScreen() {
  const { products, reload, error } = useCatalog({ includeInactive: true });

  async function setActive(id: string, active: boolean) {
    const { error } = await getSupabase().from("products").update({ active }).eq("id", id);
    if (error) return toast.error(friendlyError(error));
    toast.success(active ? "Showing on the till" : "Hidden from the till");
    reload();
  }

  return (
    <div>
      <PageHeader
        title="Products"
        description="Create designs, generate their variants and SKUs, and print labels."
        actions={
          <>
            <Button variant="outline" className="h-11" nativeButton={false} render={<Link href="/products/labels" />}>
              <Tags /> Print all labels
            </Button>
            <Button className="h-11" nativeButton={false} render={<Link href="/products/new" />}>
              <Plus /> New product
            </Button>
          </>
        }
      />
      <div className="grid gap-4 px-4 pb-10 sm:grid-cols-2 md:px-8 xl:grid-cols-3">
        {error && <p className="col-span-full rounded-lg bg-danger-soft p-3 text-sm text-destructive">{error}</p>}
        {!products && Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-80 rounded-2xl" />)}
        {products?.map((p) => {
          const stock = p.variants.reduce((s, v) => s + v.stock, 0);
          return (
            <article key={p.id} className={cn("overflow-hidden rounded-2xl border bg-card shadow-xs", !p.active && "opacity-70")}>
              <ProductThumb src={imageFor(p)} name={p.name} colour={p.variants[0]?.colour} className="aspect-[16/9] w-full" />
              <div className="space-y-3 p-4">
                <div>
                  <div className="text-xs font-medium tracking-wider text-muted-foreground uppercase">{p.code}</div>
                  <h2 className="font-heading text-lg leading-tight font-semibold">{p.name}</h2>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="tabular text-lg font-semibold text-primary">{formatGBPShort(p.price_pence)}</span>
                  <span className="text-muted-foreground">
                    {p.variants.length} variants · {stock} in stock
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {coloursOf(p.variants).map((c) => (
                    <span key={c} className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs">
                      <Swatch colour={c} className="size-3" /> {c}
                    </span>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t pt-3">
                  <label className="flex items-center gap-2 text-sm">
                    <Switch checked={p.active} onCheckedChange={(v) => setActive(p.id, v)} />
                    On till
                  </label>
                  <div className="flex gap-1">
                    <Button variant="ghost" nativeButton={false} render={<Link href={`/products/labels?product=${p.id}`} />}>
                      <Tags /> Labels
                    </Button>
                    <Button variant="outline" nativeButton={false} render={<Link href={`/products/${p.id}`} />}>
                      <Pencil /> Edit
                    </Button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
