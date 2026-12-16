"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Camera, Check, Loader2, Lock, Plus, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/app/page-header";
import { ProductThumb, Swatch } from "@/components/app/product-thumb";
import { getSupabase } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { PRESET_COLOURS, SIZES, makeSku } from "@/lib/catalog";
import { parsePounds, penceToInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Category, Size, Variant } from "@/lib/types";

type Form = {
  code: string;
  name: string;
  description: string;
  category_id: string;
  price: string;
  image_url: string | null;
};

/** Downscale a phone photo before upload: max 1400px, JPEG ~0.85. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read that photo"))), "image/jpeg", 0.85),
  );
}

export function ProductEditor({ id }: { id: string | null }) {
  const router = useRouter();
  const supabase = getSupabase();
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState<Form>({ code: "", name: "", description: "", category_id: "", price: "", image_url: null });
  const [existing, setExisting] = useState<Variant[]>([]);
  const [colours, setColours] = useState<string[]>([]);
  const [sizes, setSizes] = useState<Size[]>([...SIZES]);
  const [customColour, setCustomColour] = useState("");
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      const [{ data: cats }, product, { data: codes }] = await Promise.all([
        supabase.from("categories").select("id, name").order("name"),
        id
          ? supabase.from("products").select("*, variants(*)").eq("id", id).maybeSingle()
          : Promise.resolve({ data: null }),
        supabase.from("products").select("code"),
      ]);
      setCategories((cats as Category[]) ?? []);
      if (id && product.data) {
        const p = product.data;
        setForm({
          code: p.code,
          name: p.name,
          description: p.description ?? "",
          category_id: p.category_id ?? "",
          price: penceToInput(p.price_pence),
          image_url: p.image_url,
        });
        const vs = p.variants as Variant[];
        setExisting(vs);
        setColours([...new Set(vs.map((v) => v.colour))]);
        setSizes(SIZES.filter((s) => vs.some((v) => v.size === s)));
      } else if (id) {
        toast.error("Product not found");
        router.replace("/products");
        return;
      } else {
        // Suggest the next free design letter: ET-A, ET-B, ... ET-C
        const used = new Set(((codes as { code: string }[]) ?? []).map((c) => c.code));
        const next = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) => `ET-${l}`).find((c) => !used.has(c)) ?? "";
        setForm((f) => ({ ...f, code: next, category_id: (cats as Category[])?.[0]?.id ?? "" }));
      }
      setLoading(false);
    })();
  }, [id, router, supabase]);

  const lockedColours = useMemo(() => new Set(existing.map((v) => v.colour)), [existing]);
  const lockedSizes = useMemo(() => new Set(existing.map((v) => v.size)), [existing]);
  const codeLocked = existing.length > 0;

  const code = form.code.trim().toUpperCase();
  const planned = colours.flatMap((c) =>
    sizes.map((s) => ({
      colour: c,
      size: s,
      sku: makeSku(code || "ET-?", c, s),
      exists: existing.some((v) => v.colour === c && v.size === s),
    })),
  );
  const toCreate = planned.filter((p) => !p.exists);

  function toggleColour(c: string) {
    if (lockedColours.has(c)) return;
    setColours((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));
  }
  function addCustom() {
    const c = customColour.trim().replace(/\s+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
    if (!c) return;
    if (!colours.some((x) => x.toLowerCase() === c.toLowerCase())) setColours((cs) => [...cs, c]);
    setCustomColour("");
  }

  async function save() {
    const price = parsePounds(form.price);
    if (!/^[A-Z0-9][A-Z0-9-]{0,23}$/.test(code)) return toast.error("Code: capital letters, numbers and dashes, e.g. ET-C");
    if (!form.name.trim()) return toast.error("Give the product a name");
    if (price == null) return toast.error("Enter a price, e.g. 69 or 69.50");
    if (colours.length === 0 || sizes.length === 0) return toast.error("Pick at least one colour and one size");

    setSaving(true);
    try {
      const row = {
        code,
        name: form.name.trim(),
        description: form.description.trim() || null,
        category_id: form.category_id || null,
        price_pence: price,
      };
      const { data: saved, error } = id
        ? await supabase.from("products").update(row).eq("id", id).select("id").single()
        : await supabase.from("products").insert(row).select("id").single();
      if (error) throw error;
      const productId = saved.id as string;

      if (photo) {
        const blob = await shrink(photo.file);
        const path = `${productId}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await supabase.storage
          .from("product-images")
          .upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (upErr) throw upErr;
        const url = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
        const { error: imgErr } = await supabase.from("products").update({ image_url: url }).eq("id", productId);
        if (imgErr) throw imgErr;
      }

      if (toCreate.length) {
        // New variants start at 0 stock: stock only arrives through Stock in.
        const { error: vErr } = await supabase
          .from("variants")
          .insert(toCreate.map((v) => ({ product_id: productId, colour: v.colour, size: v.size, sku: v.sku })));
        if (vErr) throw vErr;
      }

      toast.success(id ? "Product saved" : "Product created", {
        description: toCreate.length ? `${toCreate.length} new variant${toCreate.length === 1 ? "" : "s"} with SKUs` : undefined,
      });
      if (!id) router.replace(`/products/${productId}`);
      else {
        setPhoto(null);
        router.refresh();
        const { data } = await supabase.from("variants").select("*").eq("product_id", productId);
        setExisting((data as Variant[]) ?? []);
      }
    } catch (e) {
      toast.error("Not saved", { description: friendlyError(e) });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={id ? form.name || "Edit product" : "New product"}
        description={
          <Link href="/products" className="inline-flex items-center gap-1 hover:underline">
            <ArrowLeft className="size-3.5" /> All products
          </Link>
        }
        actions={
          id && (
            <Button variant="outline" className="h-11" nativeButton={false} render={<Link href={`/products/labels?product=${id}`} />}>
              <Tags /> Print labels
            </Button>
          )
        }
      />

      <div className="grid gap-6 px-4 pb-32 md:px-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <section className="grid gap-4 rounded-2xl border bg-card p-5 sm:grid-cols-[160px_1fr]">
            <div>
              <button
                onClick={() => fileRef.current?.click()}
                className="group relative block aspect-square w-full overflow-hidden rounded-xl border"
              >
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo.preview} alt="" className="size-full object-cover" />
                ) : (
                  <ProductThumb src={form.image_url} name={form.name || "?"} colour={colours[0]} className="size-full" />
                )}
                <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-black/55 py-2 text-xs font-medium text-white">
                  <Camera className="size-4" /> {form.image_url || photo ? "Change photo" : "Add photo"}
                </span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setPhoto({ file, preview: URL.createObjectURL(file) });
                }}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Code" hint={codeLocked ? "Locked: SKUs already use it" : "Used in every SKU"}>
                <div className="relative">
                  <Input
                    value={form.code}
                    disabled={codeLocked}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    className="h-11 font-mono uppercase"
                  />
                  {codeLocked && <Lock className="absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />}
                </div>
              </Field>
              <Field label="Price (£)">
                <Input
                  inputMode="decimal"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  placeholder="69.00"
                  className="tabular h-11"
                />
              </Field>
              <Field label="Name" className="sm:col-span-2">
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Embroidered Suit - Design C"
                  className="h-11"
                />
              </Field>
              <Field label="Category">
                <select
                  value={form.category_id}
                  onChange={async (e) => {
                    if (e.target.value !== "__new") return setForm({ ...form, category_id: e.target.value });
                    const name = prompt("New category name")?.trim();
                    if (!name) return;
                    const { data, error } = await supabase.from("categories").insert({ name }).select("id, name").single();
                    if (error) return toast.error(friendlyError(error));
                    setCategories((c) => [...c, data as Category]);
                    setForm((f) => ({ ...f, category_id: data.id }));
                  }}
                  className="h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm"
                >
                  <option value="">No category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                  <option value="__new">+ New category…</option>
                </select>
              </Field>
              <Field label="Description" className="sm:col-span-2">
                <Textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={3}
                  placeholder="Fabric, embroidery, what's included"
                />
              </Field>
            </div>
          </section>

          <section className="space-y-5 rounded-2xl border bg-card p-5">
            <div>
              <h2 className="font-heading text-lg font-semibold">Colours</h2>
              <p className="text-sm text-muted-foreground">Tap to add or remove. Colours with existing stock history are locked.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {[...new Set([...PRESET_COLOURS, ...colours])].map((c) => {
                  const on = colours.includes(c);
                  const locked = lockedColours.has(c);
                  return (
                    <button
                      key={c}
                      onClick={() => toggleColour(c)}
                      className={cn(
                        "flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors",
                        on ? "border-primary bg-primary/5 ring-1 ring-primary" : "text-muted-foreground hover:bg-muted",
                        locked && "cursor-default",
                      )}
                    >
                      <Swatch colour={c} className="size-4" />
                      {c}
                      {locked ? <Lock className="size-3.5" /> : on && <Check className="size-3.5 text-primary" />}
                    </button>
                  );
                })}
              </div>
              <form
                className="mt-3 flex max-w-sm gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  addCustom();
                }}
              >
                <Input value={customColour} onChange={(e) => setCustomColour(e.target.value)} placeholder="Other colour, e.g. Dusty Rose" className="h-11" />
                <Button type="submit" variant="outline" className="h-11">
                  <Plus /> Add
                </Button>
              </form>
            </div>
            <div>
              <h2 className="font-heading text-lg font-semibold">Sizes</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {SIZES.map((s) => {
                  const on = sizes.includes(s);
                  const locked = lockedSizes.has(s);
                  return (
                    <button
                      key={s}
                      onClick={() => !locked && setSizes((xs) => (on ? xs.filter((x) => x !== s) : SIZES.filter((x) => xs.includes(x) || x === s)))}
                      className={cn(
                        "flex h-12 min-w-16 items-center justify-center gap-1.5 rounded-xl border px-4 text-base font-semibold",
                        on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {s}
                      {locked && <Lock className="size-3.5 opacity-70" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-3">
          <div className="rounded-2xl border bg-card p-5 lg:sticky lg:top-6">
            <h2 className="font-heading text-lg font-semibold">Variants</h2>
            <p className="text-sm text-muted-foreground">
              {planned.length} total
              {toCreate.length > 0 && (
                <>
                  {" · "}
                  <b className="text-success">{toCreate.length} new</b> will be created
                </>
              )}
            </p>
            <ul className="mt-3 max-h-[50dvh] space-y-1 overflow-y-auto pr-1 font-mono text-xs">
              {planned.map((v) => (
                <li key={v.sku} className={cn("flex items-center justify-between rounded-md px-2 py-1.5", v.exists ? "bg-muted/60" : "bg-success/10")}>
                  <span className="flex items-center gap-2">
                    <Swatch colour={v.colour} className="size-3" />
                    {v.sku}
                  </span>
                  <span className={v.exists ? "text-muted-foreground" : "text-success"}>{v.exists ? "exists" : "new"}</span>
                </li>
              ))}
              {planned.length === 0 && <li className="font-sans text-muted-foreground">Pick colours and sizes.</li>}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">New variants start at 0. Add stock on the Stock in screen.</p>
          </div>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 p-3 backdrop-blur md:bottom-0 md:left-60 lg:left-64">
        <div className="mx-auto flex max-w-5xl justify-end gap-2">
          <Button variant="ghost" className="h-12" nativeButton={false} render={<Link href="/products" />}>
            Cancel
          </Button>
          <Button size="lg" className="h-12 px-8 text-base" onClick={save} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            {id ? "Save changes" : "Create product"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
