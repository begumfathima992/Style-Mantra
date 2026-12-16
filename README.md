# Eastern Thread: till & stock room

In-store point of sale and inventory for a shop selling embroidered outfits.
Staff only: there is no online shop or customer-facing site.

**Stack:** Next.js 16 (App Router, TypeScript) · Tailwind 4 · shadcn/ui (Base UI) · Supabase (Postgres, Auth, Storage, Realtime, RLS) · installable PWA. Money is GBP, stored as integer pence.

| Screen | Who | What |
|---|---|---|
| `/pos` Sell | everyone | Scan with the camera or a USB scanner, or tap Product › Colour › Size. Cart, discount (£ or %), cash / card / split, receipt. |
| `/returns` | everyone | Find by receipt number, pick items, refund cash or card. Stock goes back up. |
| `/stock-in` | everyone | Colour × size grid, saved in one transaction. |
| `/inventory` | everyone (read-only for staff) | Live stock grid (amber = low, red = 0), search, per-cell movement history. Owner can correct counts. |
| `/dashboard` | owner | Live KPIs, sales by hour/day, best sellers, staff leaderboard, low stock, recent-sales feed. |
| `/products` | owner | Create/edit, photo upload, colour and size chips that auto-generate variants and SKUs, A4 QR/barcode label sheets. |
| `/reports` | owner | End-of-day cash-up (cash to count, card total, refunds), CSV export of sales and stock. |

---

## Setup (about 10 minutes)

### 1. Create a Supabase project

At [supabase.com](https://supabase.com), create a project. Then go to **Project Settings › API Keys** and copy:

- the **Project URL**
- a **publishable key** (`sb_publishable_…`)
- a **secret key** (`sb_secret_…`)

This app uses the new publishable/secret keys, not the legacy `anon`/`service_role` keys.

### 2. Configure the app

```bash
cp .env.example .env.local    # then paste the three values
npm install
```

`SUPABASE_SECRET_KEY` is server-side only. The seed script and integration tests use it; the browser never sees it.

### 3. Create the database

Run the two files in `supabase/migrations/`, **in order**, either way:

- **Dashboard:** open SQL Editor, paste each file, then click Run.
- **CLI:** `npx supabase link --project-ref <ref>`, then `npx supabase db push`.

1. `20261215000000_eastern_thread.sql` creates:
   - the tables
   - the RLS policies and column grants
   - the stock RPCs
   - the `product-images` storage bucket
   - Realtime publication of `variants`, `sales` and `stock_movements`
2. `20261215010000_colour_images.sql` adds a photo per colour (`variants.image_url`).

### 4. Lock down sign-ups

Go to **Authentication › Sign In / Providers** and turn off **Allow new users to sign up**. The data stays safe even with sign-ups on, because self-registered users get no profile and see nothing. Turning them off keeps the user list clean.

### 5. Seed the opening stock and logins

Put the colour photos in `seed-images/` as `black.jpg` and `white.jpg` (`.png` and `.webp` also work), then run:

```bash
npm run seed -- --price 45      # the kurta's price in £
```

This creates:

- the **Casual** category
- **Casual Embroidery Kurta** (`ET-CE`) in Black and White, S–XXL: 10 variants, SKUs `ET-CE-BLK-S` … `ET-CE-WHT-XXL`, each with its own barcode (printed as Code128)
- a photo for each colour, uploaded to Storage
- the opening stock, added through `receive_stock` so each variant has a "received" movement with the reason *Opening stock*:

  | | S | M | L | XL | XXL | Total |
  |---|---|---|---|---|---|---|
  | Black | 10 | 36 | 16 | 9 | 7 | 78 |
  | White | 4 | 17 | 15 | 7 | 5 | 48 |

- an **owner** and a **staff** user, whose emails and passwords are printed at the end

There are **no sales**: the dashboard starts at zero and the first receipt is `ET-0001`.

⚠️ Running the seed again wipes products, sales, returns and stock movements and resets the passwords. It refuses if any sales exist unless you add `--force`. Set `SEED_*_PASSWORD` in `.env.local` to keep the passwords fixed.

### 6. Run

```bash
npm run dev          # http://localhost:3000
```

Open the app on a tablet on the same network with `http://<your-computer-ip>:3000`. **Camera scanning needs HTTPS**, except on localhost. Either deploy the app (Vercel works out of the box: add the three env vars) or use `next dev --experimental-https`.

**Install as an app:** the PWA install prompt appears in production builds (`npm run build && npm start`, or a deployment). On a tablet, use **Add to Home Screen**.

---

## 2-minute demo script

Use two devices or windows: **A** signed in as the **owner** on `/dashboard` (all zeros), and **B** signed in as **staff** on `/pos`. Print a label sheet first (`/products › Labels`), or show the codes on a second screen.

1. **Receive stock (B: Stock in, 20 s).** Pick the *Casual Embroidery Kurta*. Enter `2` under **White / S**. Save. Toast: *"Received 2 units"*. Inventory goes from 4 to 6, live on every screen.
2. **Sell by scanning (B: Sell, 40 s).**
   - Tap **Scan** and scan the *ET-CE-BLK-M* label (QR or Code128). It goes into the cart.
   - Tap *Kurta › White › XXL* five times, then once more: *"Only 5 left of White / XXL"*.
   - Take it back down to 1. Apply a **10 %** discount, then **Charge › Cash**, tap a note and show the change.
   - **Complete sale.** Receipt **ET-0001**; **Print** if you want.
3. **The dashboard updates live (A, 20 s).** Without a refresh: a *"New sale ET-0001"* toast, the sale slides into Recent sales, and Revenue, Sales, Units, the hourly chart, best colour and size, and the staff leaderboard all fill in.
4. **Return (B: Returns, 30 s).** Type `1` and press **Find**. Return the White / XXL with reason *Wrong size*, refunding to cash. The refund is the discounted price actually paid.
5. **Stock restored (A or B: Inventory, 10 s).** White / XXL is back to 5 and the cell flashes. Tap it to see its history: *Received (Opening stock) → Sold → Returned*, with who did it and the receipt number.

Bonus for the owner:

- On `/reports`, show **cash to count** for today, and download the stock CSV.

## Simple scan mode ("scan = sold")

Set `SIMPLE_SCAN_MODE=true` on the host (Render: Environment, then redeploy or restart) to turn the app into a one-screen scanner for staff:

- **Start screen:** the installed app opens on `/scan`. The camera starts by itself and the screen stays awake (Wake Lock, needs HTTPS). Staff stay signed in for 30 days on that device.
- **Each scan:** a QR code, a Code128 label, or a USB/Bluetooth scanner gun **sells 1 unit for cash at the product price** via `complete_sale`. Stock drops by one and the dashboard updates live.
- **After a sale:** the screen shows a big ✅, the colour photo and colour circle, a huge size letter and **Stock left: N** for 2 seconds, with a beep and a vibration.
- **Repeats:** the same code is ignored until it has been out of view for 3 seconds, so an item isn't sold twice by accident.
- **↩ UNDO:** the red button stays up for 10 seconds after each sale. It returns the item to stock through `return_items` (recorded as a cash refund with reason "Undo scan", so the audit trail stays intact).
- **Problems:** a sold-out item or an unknown code shows a red ❌ screen with a buzz, and nothing is sold.
- **Full till:** the cart/payment till (`/pos`) is still in the code. In this mode it redirects to `/scan`. Unset the variable to bring it back.

The owner still gets the dashboard, products and reports. The ⊞ button on the scan screen opens Inventory and the rest of the menu.

## Rails and hanger labels

```bash
npm run seed:rails     # adds stock without wiping anything; safe to re-run
```

- **Products:** category **Rails**. *Rail £18.99* (`R1899`), *Rail £25* (`R25`) and *Rail £35* (`R35`), each in colour "Standard", sizes S–XXL. That's 15 SKUs, `R1899-S` … `R35-XXL`.
- **Barcodes:** `variants.barcode` = the SKU, so scanning a hanger label at `/scan` (or into the till's search box) finds the variant.
- **Opening stock:** added through `receive_stock` with reason "Opening stock": S 20, M 30, L 30, XL 10, XXL 10 per rail, 300 in total.

**Printing:** open **`/products/hanger-labels`** (owner menu › Hanger labels).

- **Label size:** each label is 4 × 0.75 in (101.6 × 19.05 mm) with a thin grey cut border.
- **Left 1.5 in:** a Code 128 barcode (bwip-js) with 10-module quiet zones built in, stretched to the widest bars that fit. The bars are 0.45 in tall, with the SKU and "£18.99 · M" underneath.
- **Right 2.5 in:** blank fold/glue area, behind a dashed line.
- **A4 layout:** 2 columns × 14 rows = 28 per sheet, 10 mm top margin. Side margins are **3.4 mm**, because two 4 in labels (203.2 mm) can't fit inside 10 mm side margins on a 210 mm page. If the printer can't reach that close to the edge, it only loses white quiet zone or the blank glue area.
- **Quantities:** the default is one label per unit in stock (300). Filter by rail and size, and override any quantity.
- **Order:** labels run rail by rail, then by size, down the left column and then the right.
- **Print settings:** A4, Scale **100%** (Actual size), Margins **None**. Measure the first sheet: a label must be 4 in wide.

`npm test` renders every rail barcode at its printed size, rasterises it at 300 and 600 dpi and decodes it with ZXing.

### Wall barcodes (one per rail price)

Open **Wall barcodes** in the owner menu (`/products/wall-barcodes`). It prints one A4 page with three 15 × 4 cm Code 128 barcodes, each with its price in large text above it:

| Barcode | Rail product | Price |
|---|---|---|
| `RAIL1899` | Rail £18.99 (R1899) | £18.99 |
| `RAIL25` | Rail £25 (R25) | £25 |
| `RAIL35` | Rail £35 (R35) | £35 |

To print, use A4 at 100% scale with headers and footers off.

In `/scan`, scanning a wall barcode opens five size buttons (S, M, L, XL, XXL), each showing the stock left. Sizes with no stock are greyed out. One tap sells 1 unit of that size, then shows ✅, beeps and returns to the camera. ✕ cancels and sells nothing. The 3-second repeat-scan guard and the 10-second UNDO work the same as for a normal scan. `npm run seed:rails` creates the rail products and stock if they are missing.

## Staying signed in (30 days per phone)

Staff sign in once on each phone and stay signed in for 30 days from their last use.

- `src/proxy.ts` runs on every page and API request. Static files, the manifest and `sw.js` are skipped. It calls `supabase.auth.getUser()`, which refreshes an expired token, and writes the session back as a persistent cookie: `Max-Age` 30 days, `Secure`, `SameSite=Lax`, `Path=/`.
- Sign-in runs on the server (`src/app/login/actions.ts`), so the cookie arrives as a real `Set-Cookie`. Safari limits cookies written by page scripts to 7 days.
- A network error or a Supabase outage never signs anyone out. Staff see a "Try again" screen instead. The app goes to `/login` only when Supabase says the session is invalid, for example when it was revoked.
- **Sign out** signs out that phone only. Other phones on the same account stay signed in.
- The service worker never caches or intercepts `/login`, `/auth/*`, `/api/*`, pages or Supabase requests.
- On iPhone, the installed home-screen app keeps its own cookies, separate from Safari. Sign in inside the installed app.
- In Supabase (Authentication → Sessions), leave "Time-box user sessions" and "Inactivity timeout" off, or set them to 30 days or more.

Test: sign in on the installed app, close it fully, reopen it after 2 hours. It should open straight on the scan screen. `tests/auth/proxy.test.ts` checks the cookie attributes and the redirect rules.

## How stock integrity works

The client **never** writes `variants.stock`. Every change goes through a Postgres function that runs in **one transaction** and writes a `stock_movements` row (`received`, `sold`, `returned` or `adjusted`, plus `stock_after`):

| RPC | Who | Notes |
|---|---|---|
| `complete_sale(p_items, p_discount_pence, p_payment_method, p_cash_tendered_pence, p_cash_pence, p_card_pence, p_customer_name, p_customer_phone)` | staff | Details below. |
| `receive_stock(variant_id, qty, reason)` / `receive_stock_batch(items, reason)` | staff | The batch version is all-or-nothing. |
| `return_items(sale_id, items, refund_method, reason)` | staff | Locks the sale. Refuses to return more than was sold minus what was already returned. Refunds the discounted price pro rata; the final return refunds exactly what's left. Sets the sale to `partially_refunded` or `refunded`. |
| `adjust_stock(variant_id, new_count, reason)` | **owner** | Stocktake. A reason is required. |
| `dashboard_stats(days)`, `end_of_day_report(date)` | **owner** | Uses Europe/London shop days. |

`complete_sale`, step by step:

1. Locks every variant in the cart with `SELECT … FOR UPDATE`, in id order so two tills can't deadlock.
2. Rejects the sale if any line is short, e.g. *"Only 5 left of White / XXL"*.
3. Prices the cart from the database (client prices are ignored) and validates the discount and payment.
4. Allocates a gap-free receipt number (`ET-0001`…).
5. Inserts the sale and sale items, decrements stock, writes the `sold` movements and returns the receipt.

**Security layers:**

- All functions are `SECURITY DEFINER`, check the caller's role, and have `EXECUTE` revoked from `anon`.
- RLS lets only people with a profile read anything.
- Only the owner can write products, prices, categories and variants.
- `variants.stock` is in **no** column grant, so even the owner can't `UPDATE` it directly.
- Sales, returns and movements can't be written from the client at all.
- `CHECK (stock >= 0)` is the final backstop.

**Optimistic UI:** the till takes stock off the screen the moment you tap **Complete**. If the RPC rejects the sale, the stock is put back and a toast explains why. Realtime then brings every screen into line.

## Tests

```bash
npm test                  # 11 DB tests, offline: the real migrations on PGlite (Postgres in WASM)
npm run test:integration  # against your Supabase project (uses .env.local)
```

- **Offline (`tests/db`):** normal sale; insufficient stock (full rollback, receipt counter untouched); two tills racing for the last item; discount, payment and auth validation; `return_items` (partial then full, discount pro rata, over-return refused); batch stock-in; owner-only adjust; RLS (staff can't change prices; nobody can write stock or sales directly; non-staff see nothing); report totals. PGlite has a single connection, so here the "race" runs one transaction after the other.
- **Integration (`tests/integration`):** creates throwaway users and a hidden product, then fires **four `complete_sale` calls in parallel** at the last unit. It asserts exactly one succeeds and three fail with *"Test / M is sold out"*. Also covers a normal sale, insufficient stock, a return with restock, and RLS. It cleans up after itself.

Other checks: `npm run typecheck`, `npm run lint`, `npm run build`.

## Project layout

```
supabase/migrations/   schema, RLS, grants, RPCs, storage, realtime; then per-colour photos
scripts/seed.mjs       owner/staff logins + Casual Embroidery Kurta opening stock
seed-images/           black.jpg / white.jpg for the seed
src/proxy.ts           session refresh + redirect to /login (Next 16 "proxy", formerly middleware)
src/lib/auth.ts        server-side role checks for owner-only pages
src/hooks/             useCatalog (live stock via Realtime), useRealtime
src/app/(app)/         pos, returns, stock-in, inventory, dashboard, products, reports
public/sw.js           service worker: static assets only, Supabase data is never cached
tests/                 db (offline) and integration suites
```

## Notes

- Time zone: "today", the hourly chart and end of day all use **Europe/London**.
- Barcodes: each variant gets a unique numeric in-store code (prefix `20`). Labels carry a QR code of the SKU and the same code as **Code128** bars, so a phone camera, a cheap 1D USB scanner or typing the SKU all work.
- Labels: A4, 3 × 7 (63.5 × 38.1 mm, Avery L7160 compatible). Print at 100 %. The default is one label per unit in stock, and you can skip labels already used on a partial sheet.
- Inactive products are hidden from the till but stay in inventory and reports.
