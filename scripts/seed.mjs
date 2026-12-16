#!/usr/bin/env node
/**
 * Eastern Thread: opening stock seed.
 *
 *   npm run seed -- --price 45          (price in £, reads .env.local)
 *   npm run seed -- --price 45 --force  (allow wiping even if sales exist)
 *
 * What it does:
 *   1. Creates (or resets the password of) one owner and one staff user and
 *      prints their logins. Override with SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD /
 *      SEED_STAFF_EMAIL / SEED_STAFF_PASSWORD.
 *   2. Wipes products, variants, sales, returns and stock movements, and resets
 *      receipt numbers to ET-0001. Refuses if any sales exist, unless --force.
 *   3. Creates the Casual category and the Casual Embroidery Kurta (ET-CE) in
 *      Black and White, S–XXL, with SKUs ET-CE-BLK-S … ET-CE-WHT-XXL. Each
 *      variant gets a database-generated barcode (printed as Code128 on labels).
 *   4. Uploads seed-images/black.jpg and white.jpg (if present) and attaches each
 *      to its colour.
 *   5. Signs in as the owner and adds the opening stock through receive_stock,
 *      so every variant has a "received" movement with reason "Opening stock".
 *
 * Keys come from the environment (.env.local) and are never printed.
 */
import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !publishable || !secret) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in .env.local.");
  process.exit(1);
}

const args = process.argv.slice(2);
const force = args.includes("--force");
const rawPrice = args.includes("--price") ? args[args.indexOf("--price") + 1] : process.env.SEED_PRICE;
const priceMatch = rawPrice ? String(rawPrice).replace(/^£/, "").match(/^(\d+)(?:\.(\d{1,2}))?$/) : null;
if (!priceMatch) {
  console.error("Give the kurta's price in pounds, e.g.  npm run seed -- --price 45   or  --price 44.99");
  process.exit(1);
}
const PRICE_PENCE = Number(priceMatch[1]) * 100 + Number((priceMatch[2] ?? "").padEnd(2, "0"));

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(url, secret, noSession);

const must = (res, what) => {
  if (res.error) {
    console.error(`✗ ${what}: ${res.error.message}`);
    process.exit(1);
  }
  return res.data;
};

const password = () => `Thread-${randomBytes(3).toString("hex")}-${randomBytes(3).toString("hex")}`;

// ---------------------------------------------------------------------------
// The real opening stock
// ---------------------------------------------------------------------------

const SIZES = ["S", "M", "L", "XL", "XXL"];
const CATEGORY = "Casual";
const PRODUCT = { code: "ET-CE", name: "Casual Embroidery Kurta", description: null };
const COLOURS = [
  { colour: "Black", sku: "BLK", image: "black", stock: { S: 10, M: 36, L: 16, XL: 9, XXL: 7 } },
  { colour: "White", sku: "WHT", image: "white", stock: { S: 4, M: 17, L: 15, XL: 7, XXL: 5 } },
];
const IMAGE_DIR = join(process.cwd(), "seed-images");

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

async function ensureUser({ email, name, role, pwd }) {
  const list = must(await db.auth.admin.listUsers({ page: 1, perPage: 1000 }), "list users");
  const existing = list.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  const attrs = { password: pwd, email_confirm: true, user_metadata: { name }, app_metadata: { role } };
  let id;
  if (existing) {
    must(await db.auth.admin.updateUserById(existing.id, attrs), `update ${email}`);
    id = existing.id;
  } else {
    id = must(await db.auth.admin.createUser({ email, ...attrs }), `create ${email}`).user.id;
  }
  // The auth trigger creates the profile for new users; upsert also covers existing ones.
  must(await db.from("profiles").upsert({ id, name, role }), `profile ${email}`);
  return id;
}

const owner = {
  email: process.env.SEED_OWNER_EMAIL || "owner@example.com",
  pwd: process.env.SEED_OWNER_PASSWORD || password(),
  name: "Shop Owner",
  role: "owner",
};
const staff = {
  email: process.env.SEED_STAFF_EMAIL || "staff@example.com",
  pwd: process.env.SEED_STAFF_PASSWORD || password(),
  name: "Shop Staff",
  role: "staff",
};

// ---------------------------------------------------------------------------

async function guard() {
  const { count, error } = await db.from("sales").select("id", { count: "exact", head: true });
  if (error) must({ error }, "check sales");
  if (count > 0 && !force) {
    console.error(`✗ ${count} sale(s) already recorded. Re-run with --force to wipe them along with the stock.`);
    process.exit(1);
  }
}

async function wipe() {
  for (const table of ["return_items", "returns", "stock_movements", "sale_items", "sales", "variants", "products", "categories"]) {
    must(await db.from(table).delete().not("id", "is", null), `wipe ${table}`);
  }
  must(await db.from("receipt_counter").update({ last_no: 0 }).eq("id", true), "reset receipt counter");
}

function findImage(base) {
  for (const ext of ["jpg", "jpeg", "png", "webp", "JPG", "JPEG", "PNG", "WEBP"]) {
    const file = join(IMAGE_DIR, `${base}.${ext}`);
    if (existsSync(file)) return { file, ext: ext.toLowerCase() };
  }
  return null;
}

async function uploadImage(productId, base) {
  const found = findImage(base);
  if (!found) return null;
  const type = found.ext === "png" ? "image/png" : found.ext === "webp" ? "image/webp" : "image/jpeg";
  const path = `${productId}/${base}-${randomUUID().slice(0, 8)}.${found.ext === "jpeg" ? "jpg" : found.ext}`;
  must(
    await db.storage
      .from("product-images")
      .upload(path, readFileSync(found.file), { contentType: type, cacheControl: "31536000" }),
    `upload ${base}`,
  );
  return db.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

async function seedCatalogue() {
  const category = must(await db.from("categories").insert({ name: CATEGORY }).select().single(), "category");
  const product = must(
    await db
      .from("products")
      .insert({ ...PRODUCT, price_pence: PRICE_PENCE, category_id: category.id })
      .select()
      .single(),
    "product",
  );

  const images = {};
  for (const c of COLOURS) {
    images[c.colour] = await uploadImage(product.id, c.image);
    console.log(
      images[c.colour] ? `✓ photo for ${c.colour}` : `! no seed-images/${c.image}.jpg: ${c.colour} has no photo yet`,
    );
  }
  const main = images[COLOURS[0].colour] ?? Object.values(images).find(Boolean) ?? null;
  if (main) must(await db.from("products").update({ image_url: main }).eq("id", product.id), "product photo");

  const variants = must(
    await db
      .from("variants")
      .insert(
        COLOURS.flatMap((c) =>
          SIZES.map((size) => ({
            product_id: product.id,
            colour: c.colour,
            size,
            sku: `${PRODUCT.code}-${c.sku}-${size}`,
            image_url: images[c.colour],
            stock: 0,
          })),
        ),
      )
      .select("id, colour, size, sku, barcode"),
    "variants",
  );
  return { product, variants };
}

async function receiveOpeningStock(variants) {
  // receive_stock records who did it, so it must be called as a signed-in member.
  const till = createClient(url, publishable, noSession);
  must(await till.auth.signInWithPassword({ email: owner.email, password: owner.pwd }), "sign in as owner");
  let units = 0;
  for (const v of variants) {
    const qty = COLOURS.find((c) => c.colour === v.colour).stock[v.size];
    if (!qty) continue;
    must(await till.rpc("receive_stock", { p_variant_id: v.id, p_qty: qty, p_reason: "Opening stock" }), `stock ${v.sku}`);
    units += qty;
  }
  await till.auth.signOut();
  return units;
}

// ---------------------------------------------------------------------------

await guard();
await ensureUser(owner);
await ensureUser(staff);
console.log("✓ owner and staff users");
await wipe();
console.log("✓ cleared old products, sales and stock movements");
const { variants } = await seedCatalogue();
console.log(`✓ ${PRODUCT.name} (${PRODUCT.code}) at £${(PRICE_PENCE / 100).toFixed(2)}: ${variants.length} variants`);
const units = await receiveOpeningStock(variants);
console.log(`✓ ${units} units received as "Opening stock"`);

const { data: check } = await db.from("variants").select("sku, barcode, stock").order("sku");
console.log("\n  SKU               Barcode          Stock");
for (const v of check ?? []) console.log(`  ${v.sku.padEnd(17)} ${v.barcode.padEnd(16)} ${String(v.stock).padStart(4)}`);

console.log(`
┌──────────────────────────────────────────────────────────┐
  Eastern Thread logins
  Owner  ${owner.email.padEnd(24)} ${owner.pwd}
  Staff  ${staff.email.padEnd(24)} ${staff.pwd}
└──────────────────────────────────────────────────────────┘
Running the seed again resets these passwords (unless set in .env.local).`);
