/**
 * Integration tests against a real Supabase project (local or hosted):
 *
 *   npm run test:integration
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and
 * SUPABASE_SECRET_KEY (read from .env.local if present). Creates two throwaway
 * staff users and a throwaway product, and deletes them afterwards. It does not
 * touch the seeded demo data.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const secret = process.env.SUPABASE_SECRET_KEY!;
const configured = Boolean(url && publishable && secret);

const tag = randomBytes(3).toString("hex").toUpperCase();
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

let admin: SupabaseClient;
let tillA: SupabaseClient;
let tillB: SupabaseClient;
const userIds: string[] = [];
let productId: string;
let lastOne: string; // variant with stock 1
let plenty: string; // variant with stock 10

async function staffClient(n: number) {
  const email = `it-${tag.toLowerCase()}-${n}@example.com`;
  const password = `It-${randomBytes(8).toString("hex")}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: `Test till ${n}` },
    app_metadata: { role: "staff" },
  });
  if (error) throw error;
  userIds.push(data.user.id);
  await admin.from("profiles").upsert({ id: data.user.id, name: `Test till ${n}`, role: "staff" });
  const client = createClient(url, publishable, noSession);
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return client;
}

const stockOf = async (id: string) =>
  (await admin.from("variants").select("stock").eq("id", id).single()).data!.stock as number;

describe.skipIf(!configured)("RPCs on a real Supabase", () => {
  beforeAll(async () => {
    admin = createClient(url, secret, noSession);
    tillA = await staffClient(1);
    tillB = await staffClient(2);

    const { data: product, error } = await admin
      .from("products")
      .insert({ code: `IT-${tag}`, name: `Integration test ${tag}`, price_pence: 5000, active: false })
      .select()
      .single();
    if (error) throw error;
    productId = product.id;

    const { data: variants, error: vErr } = await admin
      .from("variants")
      .insert([
        { product_id: productId, colour: "Test", size: "M", sku: `IT-${tag}-TEST-M` },
        { product_id: productId, colour: "Test", size: "L", sku: `IT-${tag}-TEST-L` },
      ])
      .select();
    if (vErr) throw vErr;
    lastOne = variants.find((v) => v.size === "M")!.id;
    plenty = variants.find((v) => v.size === "L")!.id;

    // Stock arrives the proper way, through the RPC.
    for (const [id, qty] of [[lastOne, 1], [plenty, 10]] as const) {
      const { error: rErr } = await tillA.rpc("receive_stock", { p_variant_id: id, p_qty: qty, p_reason: "IT" });
      if (rErr) throw rErr;
    }
  });

  afterAll(async () => {
    if (!admin) return;
    const { data: sales } = await admin.from("sales").select("id").in("staff_id", userIds);
    const saleIds = (sales ?? []).map((s) => s.id);
    if (saleIds.length) {
      const { data: rets } = await admin.from("returns").select("id").in("sale_id", saleIds);
      const retIds = (rets ?? []).map((r) => r.id);
      await admin.from("stock_movements").delete().in("variant_id", [lastOne, plenty]);
      if (retIds.length) {
        await admin.from("return_items").delete().in("return_id", retIds);
        await admin.from("returns").delete().in("id", retIds);
      }
      await admin.from("sale_items").delete().in("sale_id", saleIds);
      await admin.from("sales").delete().in("id", saleIds);
    }
    await admin.from("stock_movements").delete().in("variant_id", [lastOne, plenty]);
    await admin.from("products").delete().eq("id", productId);
    for (const id of userIds) await admin.auth.admin.deleteUser(id);
  });

  it("completes a normal sale", async () => {
    const before = await stockOf(plenty);
    const { data, error } = await tillA.rpc("complete_sale", {
      p_items: [{ variant_id: plenty, qty: 2 }],
      p_payment_method: "cash",
      p_cash_tendered_pence: 10000,
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ total_pence: 10000, change_pence: 0 });
    expect(data.receipt_no).toMatch(/^ET-\d{4,}$/);
    expect(await stockOf(plenty)).toBe(before - 2);
  });

  it("rejects insufficient stock", async () => {
    const before = await stockOf(plenty);
    const { error } = await tillA.rpc("complete_sale", {
      p_items: [{ variant_id: plenty, qty: before + 1 }],
      p_payment_method: "card",
    });
    expect(error?.message).toBe(`Only ${before} left of Test / L`);
    expect(await stockOf(plenty)).toBe(before);
  });

  it("sells the last item exactly once when two tills submit at the same moment", async () => {
    const attempt = (till: SupabaseClient) =>
      till.rpc("complete_sale", { p_items: [{ variant_id: lastOne, qty: 1 }], p_payment_method: "card" });
    const results = await Promise.all([attempt(tillA), attempt(tillB), attempt(tillA), attempt(tillB)]);

    const ok = results.filter((r) => !r.error);
    const failed = results.filter((r) => r.error);
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(3);
    for (const f of failed) expect(f.error!.message).toBe("Test / M is sold out");
    expect(await stockOf(lastOne)).toBe(0);

    const { data: moves } = await admin.from("stock_movements").select("type").eq("variant_id", lastOne);
    expect(moves!.map((m) => m.type).sort()).toEqual(["received", "sold"]);
  });

  it("returns items and restores stock", async () => {
    const { data: sale } = await tillB.rpc("complete_sale", {
      p_items: [{ variant_id: plenty, qty: 2 }],
      p_payment_method: "card",
    });
    const before = await stockOf(plenty);
    const { data, error } = await tillB.rpc("return_items", {
      p_sale_id: sale.id,
      p_items: [{ variant_id: plenty, qty: 1 }],
      p_refund_method: "card",
      p_reason: "Wrong size",
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ refund_pence: 5000, status: "partially_refunded" });
    expect(await stockOf(plenty)).toBe(before + 1);
  });

  it("blocks staff from writing prices and stock", async () => {
    await tillA.from("products").update({ price_pence: 1 }).eq("id", productId);
    const { data } = await admin.from("products").select("price_pence").eq("id", productId).single();
    expect(data!.price_pence).toBe(5000);

    const { error } = await tillA.from("variants").update({ stock: 999 }).eq("id", plenty);
    expect(error).not.toBeNull();
    const { error: adjErr } = await tillA.rpc("adjust_stock", { p_variant_id: plenty, p_new_count: 99, p_reason: "x" });
    expect(adjErr?.message).toBe("Only the owner can adjust stock");
  });
});
