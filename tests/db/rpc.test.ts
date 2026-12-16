import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDb, stockOf, type Db } from "./harness";

let db: Db;
let owner: string;
let staff: string;
let ids: Awaited<ReturnType<Db["seedCatalog"]>>;

beforeEach(async () => {
  db = await createDb();
  owner = await db.createUser("owner", "Owner");
  staff = await db.createUser("staff", "Staff");
  ids = await db.seedCatalog();
});
afterEach(async () => db.close());

type Receipt = {
  id: string;
  receipt_no: string;
  subtotal_pence: number;
  discount_pence: number;
  total_pence: number;
  change_pence: number;
  items: { variant_id: string; qty: number; unit_price_pence: number }[];
};

const sell = (user: string | null, items: { variant_id: string; qty: number }[], extra = "") =>
  db.as<{ r: Receipt }>(
    user,
    `select complete_sale($1::jsonb ${extra}) as r`,
    [JSON.stringify(items)],
  );

describe("complete_sale", () => {
  it("records a normal sale: prices from the DB, stock down, movements written", async () => {
    const [{ r }] = await db.as<{ r: Receipt }>(
      staff,
      `select complete_sale($1::jsonb, 1000, 'cash', 15000) as r`,
      [JSON.stringify([{ variant_id: ids.maroonL, qty: 2 }])],
    );

    expect(r.receipt_no).toBe("ET-0001");
    expect(r.subtotal_pence).toBe(13800);
    expect(r.discount_pence).toBe(1000);
    expect(r.total_pence).toBe(12800);
    expect(r.change_pence).toBe(2200);
    expect(r.items).toHaveLength(1);
    expect(await stockOf(db, ids.maroonL)).toBe(3);

    const moves = await db.q<{ type: string; qty_change: number; stock_after: number; staff_id: string }>(
      `select type, qty_change, stock_after, staff_id from stock_movements where variant_id = $1`,
      [ids.maroonL],
    );
    expect(moves).toEqual([{ type: "sold", qty_change: -2, stock_after: 3, staff_id: staff }]);

    const [{ r: second }] = await sell(staff, [{ variant_id: ids.maroonL, qty: 1 }], ", 0, 'card'");
    expect(second.receipt_no).toBe("ET-0002");
  });

  it("rejects insufficient stock with a readable message and changes nothing", async () => {
    await expect(
      sell(staff, [
        { variant_id: ids.maroonM, qty: 2 },
        { variant_id: ids.maroonL, qty: 1 },
      ]),
    ).rejects.toThrow("Only 1 left of Maroon / M");

    await expect(sell(staff, [{ variant_id: ids.emeraldS, qty: 1 }])).rejects.toThrow(
      "Emerald / S is sold out",
    );

    // Whole transaction rolled back: no partial decrement, no sale, receipt counter untouched.
    expect(await stockOf(db, ids.maroonL)).toBe(5);
    expect(await db.q(`select * from sales`)).toHaveLength(0);
    expect(await db.q(`select * from stock_movements`)).toHaveLength(0);
    const [{ r }] = await sell(staff, [{ variant_id: ids.maroonL, qty: 1 }]);
    expect(r.receipt_no).toBe("ET-0001");
  });

  it("sells the last item exactly once when two tills race for it", async () => {
    // Both tills built their carts while 1 was in stock. PGlite runs them one
    // after the other; the row lock makes Postgres do the same with real
    // concurrency (see tests/integration for the truly parallel version).
    const results = await Promise.allSettled([
      sell(staff, [{ variant_id: ids.maroonM, qty: 1 }]),
      sell(owner, [{ variant_id: ids.maroonM, qty: 1 }]),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(rejected.reason)).toContain("Maroon / M is sold out");
    expect(await stockOf(db, ids.maroonM)).toBe(0);
    expect(await db.q(`select * from sales`)).toHaveLength(1);
  });

  it("validates discount, payment and the caller", async () => {
    const one = [{ variant_id: ids.maroonL, qty: 1 }];
    await expect(sell(staff, one, ", 99999")).rejects.toThrow("Discount must be between");
    await expect(sell(staff, one, ", 0, 'cash', 500")).rejects.toThrow("less than the total");
    await expect(sell(staff, one, ", 0, 'split', null, 1000, 1000")).rejects.toThrow("Split payment");
    await expect(sell(staff, one, ", 0, 'bitcoin'")).rejects.toThrow("Payment method");
    await expect(sell(staff, [])).rejects.toThrow("cart is empty");
    await expect(sell(null, one)).rejects.toThrow(/permission denied|not signed in/);

    const [{ r }] = await sell(staff, one, ", 0, 'split', 4000, 4000, 2900");
    expect(r.total_pence).toBe(6900);
    expect(r.change_pence).toBe(0);
  });
});

describe("return_items", () => {
  async function saleOfThree() {
    const [{ r }] = await db.as<{ r: Receipt }>(
      staff,
      `select complete_sale($1::jsonb, 2070, 'card') as r`, // 10% off £207
      [JSON.stringify([{ variant_id: ids.maroonL, qty: 3 }])],
    );
    return r;
  }
  const ret = (saleId: string, qty: number, method = "cash") =>
    db.as<{ r: { refund_pence: number; status: string } }>(
      staff,
      `select return_items($1, $2::jsonb, $3, 'Wrong size') as r`,
      [saleId, JSON.stringify([{ variant_id: ids.maroonL, qty }]), method],
    );

  it("restocks, refunds the discounted price and tracks partial then full refund", async () => {
    const sale = await saleOfThree();
    expect(await stockOf(db, ids.maroonL)).toBe(2);

    const [{ r: first }] = await ret(sale.id, 1);
    expect(first).toMatchObject({ refund_pence: 6210, status: "partially_refunded" });
    expect(await stockOf(db, ids.maroonL)).toBe(3);

    const [{ r: last }] = await ret(sale.id, 2, "card");
    // Final return refunds exactly what is left of the £186.30 paid.
    expect(last).toMatchObject({ refund_pence: 18630 - 6210, status: "refunded" });
    expect(await stockOf(db, ids.maroonL)).toBe(5);

    const [s] = await db.q<{ status: string; refunded_pence: number }>(
      `select status, refunded_pence from sales where id = $1`,
      [sale.id],
    );
    expect(s).toEqual({ status: "refunded", refunded_pence: 18630 });

    const moves = await db.q<{ type: string; qty_change: number }>(
      `select type, qty_change from stock_movements where variant_id = $1 order by created_at, qty_change`,
      [ids.maroonL],
    );
    expect(moves.map((m) => `${m.type}:${m.qty_change}`).sort()).toEqual(
      ["returned:1", "returned:2", "sold:-3"].sort(),
    );
  });

  it("refuses to return more than was sold or items not on the sale", async () => {
    const sale = await saleOfThree();
    await expect(ret(sale.id, 4)).rejects.toThrow("Only 3 of Maroon / L can still be returned");
    await expect(
      db.as(staff, `select return_items($1, $2::jsonb, 'cash')`, [
        sale.id,
        JSON.stringify([{ variant_id: ids.maroonM, qty: 1 }]),
      ]),
    ).rejects.toThrow("not part of sale");
    await ret(sale.id, 3);
    await expect(ret(sale.id, 1)).rejects.toThrow("already been fully refunded");
    expect(await stockOf(db, ids.maroonL)).toBe(5);
  });
});

describe("stock functions and security", () => {
  it("receive_stock_batch adds stock atomically and logs movements", async () => {
    const [{ r }] = await db.as<{ r: { lines: number; units: number } }>(
      staff,
      `select receive_stock_batch($1::jsonb, 'Delivery #12') as r`,
      [JSON.stringify([{ variant_id: ids.maroonM, qty: 4 }, { variant_id: ids.emeraldS, qty: 6 }])],
    );
    expect(r).toEqual({ lines: 2, units: 10 });
    expect(await stockOf(db, ids.maroonM)).toBe(5);
    expect(await stockOf(db, ids.emeraldS)).toBe(6);

    await expect(
      db.as(staff, `select receive_stock_batch($1::jsonb)`, [
        JSON.stringify([{ variant_id: ids.maroonM, qty: 4 }, { variant_id: ids.emeraldS, qty: -1 }]),
      ]),
    ).rejects.toThrow("between 1 and 10000");
    expect(await stockOf(db, ids.maroonM)).toBe(5);
  });

  it("adjust_stock is owner only", async () => {
    await expect(
      db.as(staff, `select adjust_stock($1, 9, 'Stocktake')`, [ids.maroonL]),
    ).rejects.toThrow("Only the owner");
    await db.as(owner, `select adjust_stock($1, 9, 'Stocktake')`, [ids.maroonL]);
    expect(await stockOf(db, ids.maroonL)).toBe(9);
    const [m] = await db.q<{ type: string; qty_change: number }>(
      `select type, qty_change from stock_movements where variant_id = $1`,
      [ids.maroonL],
    );
    expect(m).toEqual({ type: "adjusted", qty_change: 4 });
  });

  it("staff cannot change prices or stock directly; owner cannot write stock either", async () => {
    await db.as(staff, `update products set price_pence = 1 where id = $1`, [ids.productId]);
    const [p] = await db.q<{ price_pence: number }>(`select price_pence from products`);
    expect(p.price_pence).toBe(6900); // RLS filtered the row out: 0 rows updated

    await expect(
      db.as(owner, `update variants set stock = 99 where id = $1`, [ids.maroonL]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(staff, `insert into sales (receipt_no, staff_id, subtotal_pence, total_pence, payment_method, card_pence) values ('X', $1, 1, 1, 'card', 1)`, [staff]),
    ).rejects.toThrow(/permission denied/);

    await db.as(owner, `update products set price_pence = 7500 where id = $1`, [ids.productId]);
    const [p2] = await db.q<{ price_pence: number }>(`select price_pence from products`);
    expect(p2.price_pence).toBe(7500);
  });

  it("users without a staff role see nothing", async () => {
    const stranger = crypto.randomUUID();
    await db.q(`insert into auth.users (id, email) values ($1, 'x@example.com')`, [stranger]);
    expect(await db.as(stranger, `select * from products`)).toHaveLength(0);
    await expect(
      db.as(stranger, `select complete_sale($1::jsonb)`, [JSON.stringify([{ variant_id: ids.maroonL, qty: 1 }])]),
    ).rejects.toThrow("not signed in as shop staff");
  });

  it("dashboard and end-of-day reports add up", async () => {
    await sell(staff, [{ variant_id: ids.maroonL, qty: 2 }], ", 0, 'cash', 20000");
    await sell(owner, [{ variant_id: ids.maroonM, qty: 1 }], ", 0, 'card'");
    await expect(db.as(staff, `select dashboard_stats(1)`)).rejects.toThrow("Owner access");

    const [{ d }] = await db.as<{ d: Record<string, unknown> }>(owner, `select dashboard_stats(1) as d`);
    expect(d).toMatchObject({ revenue_pence: 20700, sales_count: 2, units_sold: 3, cash_pence: 13800, card_pence: 6900 });
    expect((d.series as unknown[]).length).toBe(24);
    expect((d.low_stock as unknown[]).length).toBeGreaterThan(0);

    const [{ w }] = await db.as<{ w: { series: unknown[] } }>(owner, `select dashboard_stats(7) as w`);
    expect(w.series).toHaveLength(7);

    const [{ e }] = await db.as<{ e: Record<string, unknown> }>(owner, `select end_of_day_report() as e`);
    expect(e).toMatchObject({ sales_count: 2, cash_to_count_pence: 13800, card_net_pence: 6900, net_pence: 20700 });
  });
});
