#!/usr/bin/env node
/**
 * Adds the rail-test stock WITHOUT wiping anything (the Kurta and any sales stay).
 *
 *   npm run seed:rails          (reads .env.local)
 *
 * - Category "Rails"; products R1899 (£18.99), R25 (£25), R35 (£35)
 * - One colour, "Standard", sizes S–XXL: SKUs R1899-S … R35-XXL (15 variants)
 * - variants.barcode = the SKU, printed as Code 128 on hanger labels
 * - Opening stock via receive_stock, reason "Opening stock":
 *   S 20, M 30, L 30, XL 10, XXL 10 per rail
 *
 * Safe to re-run: existing products/variants are kept, and stock is only added
 * to variants that don't already have an "Opening stock" movement.
 * receive_stock records who did it, so the script signs in as the owner using a
 * one-time sign-in link generated with the secret key (no password needed).
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !publishable || !secret) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in .env.local.");
  process.exit(1);
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(url, secret, noSession);
const must = (res, what) => {
  if (res.error) {
    console.error(`✗ ${what}: ${res.error.message}`);
    process.exit(1);
  }
  return res.data;
};

const SIZES = ["S", "M", "L", "XL", "XXL"];
const OPENING = { S: 20, M: 30, L: 30, XL: 10, XXL: 10 };
const RAILS = [
  { code: "R1899", name: "Rail £18.99", price_pence: 1899 },
  { code: "R25", name: "Rail £25", price_pence: 2500 },
  { code: "R35", name: "Rail £35", price_pence: 3500 },
];
const COLOUR = "Standard";

// ---- category ----
let category = must(await db.from("categories").select("id").eq("name", "Rails").maybeSingle(), "find category");
category ??= must(await db.from("categories").insert({ name: "Rails" }).select("id").single(), "create category");

// ---- products + variants ----
const variants = [];
for (const r of RAILS) {
  let product = must(await db.from("products").select("id").eq("code", r.code).maybeSingle(), `find ${r.code}`);
  if (!product) {
    product = must(
      await db
        .from("products")
        .insert({ code: r.code, name: r.name, price_pence: r.price_pence, category_id: category.id })
        .select("id")
        .single(),
      `create ${r.code}`,
    );
    console.log(`✓ created ${r.name} (${r.code})`);
  } else {
    console.log(`· ${r.code} already exists, keeping it`);
  }
  const rows = SIZES.map((size) => {
    const sku = `${r.code}-${size}`;
    return { product_id: product.id, colour: COLOUR, size, sku, barcode: sku, stock: 0 };
  });
  // onConflict sku: re-runs keep existing rows (and their stock) untouched.
  must(await db.from("variants").upsert(rows, { onConflict: "sku", ignoreDuplicates: true }), `variants ${r.code}`);
  const saved = must(
    await db.from("variants").select("id, sku, size, barcode, stock").eq("product_id", product.id),
    `read ${r.code}`,
  );
  for (const v of saved) {
    if (v.barcode !== v.sku) must(await db.from("variants").update({ barcode: v.sku }).eq("id", v.id), `barcode ${v.sku}`);
    variants.push({ ...v, barcode: v.sku });
  }
}

// ---- sign in as the owner without a password ----
const ownerProfile = must(await db.from("profiles").select("id").eq("role", "owner").limit(1).maybeSingle(), "find owner");
if (!ownerProfile) {
  console.error("✗ No owner user. Run `npm run seed -- --price …` first.");
  process.exit(1);
}
const ownerUser = must(await db.auth.admin.getUserById(ownerProfile.id), "owner user").user;
const link = must(await db.auth.admin.generateLink({ type: "magiclink", email: ownerUser.email }), "sign-in link");
const till = createClient(url, publishable, noSession);
must(await till.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token }), "owner sign-in");

// ---- opening stock (skip variants that already have it) ----
const done = new Set(
  must(
    await db
      .from("stock_movements")
      .select("variant_id")
      .eq("type", "received")
      .eq("reason", "Opening stock")
      .in("variant_id", variants.map((v) => v.id)),
    "existing opening stock",
  ).map((m) => m.variant_id),
);
let units = 0;
for (const v of variants) {
  if (done.has(v.id)) continue;
  must(await till.rpc("receive_stock", { p_variant_id: v.id, p_qty: OPENING[v.size], p_reason: "Opening stock" }), `stock ${v.sku}`);
  units += OPENING[v.size];
}
await till.auth.signOut();
console.log(units ? `✓ ${units} units received as "Opening stock"` : "· opening stock already recorded, nothing added");

const check = must(
  await db.from("variants").select("sku, barcode, stock").in("id", variants.map((v) => v.id)),
  "check",
);
const order = (sku) => [RAILS.findIndex((r) => sku.startsWith(`${r.code}-`)), SIZES.indexOf(sku.split("-")[1])];
check.sort((a, b) => order(a.sku)[0] - order(b.sku)[0] || order(a.sku)[1] - order(b.sku)[1]);
console.log("\n  SKU          Barcode      Stock");
for (const v of check) console.log(`  ${v.sku.padEnd(12)} ${v.barcode.padEnd(12)} ${String(v.stock).padStart(5)}`);
console.log(`  ${"".padEnd(25)} ${String(check.reduce((s, v) => s + v.stock, 0)).padStart(5)} total`);
