/**
 * Offline database harness: runs the real migration on PGlite (Postgres compiled
 * to WASM) after creating the minimal pieces of Supabase it relies on
 * (auth schema + auth.uid(), storage tables, API roles). No Docker or network.
 *
 * PGlite has a single connection, so it cannot run two transactions at once.
 * True concurrency is covered by tests/integration against a real Supabase.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  raw_app_meta_data jsonb default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (
  id text primary key, name text, public boolean,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;

-- Supabase's default: API roles get everything in public, RLS does the filtering.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
`;

export type Db = Awaited<ReturnType<typeof createDb>>;

export async function createDb() {
  const pg = new PGlite();
  await pg.exec(SUPABASE_STUB);
  const dir = join(__dirname, "../../supabase/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(readFileSync(join(dir, file), "utf8"));
  }

  async function createUser(role: "owner" | "staff", name: string) {
    const id = randomUUID();
    await pg.query(
      `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3, $4)`,
      [id, `${name.toLowerCase()}@example.com`, { name }, { role }],
    );
    return id;
  }

  /** Run a statement as an authenticated API user (RLS + grants apply). */
  async function as<T = Record<string, unknown>>(userId: string | null, sql: string, params: unknown[] = []) {
    return pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ""]);
      await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  /** Superuser query, for fixtures and assertions. */
  async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return (await pg.query<T>(sql, params)).rows;
  }

  async function seedCatalog() {
    const [cat] = await q<{ id: string }>(`insert into categories (name) values ('Embroidery') returning id`);
    const [a] = await q<{ id: string }>(
      `insert into products (code, name, category_id, price_pence) values ('ET-A', 'Embroidered Suit - Design A', $1, 6900) returning id`,
      [cat.id],
    );
    const variant = async (colour: string, size: string, stock: number) =>
      (
        await q<{ id: string }>(
          `insert into variants (product_id, colour, size, sku, stock) values ($1, $2, $3, $4, $5) returning id`,
          [a.id, colour, size, `ET-A-${colour.toUpperCase()}-${size}`, stock],
        )
      )[0].id;
    return {
      productId: a.id,
      maroonM: await variant("Maroon", "M", 1),
      maroonL: await variant("Maroon", "L", 5),
      emeraldS: await variant("Emerald", "S", 0),
    };
  }

  return { pg, createUser, as, q, seedCatalog, close: () => pg.close() };
}

export async function stockOf(db: Db, variantId: string) {
  const [row] = await db.q<{ stock: number }>(`select stock from variants where id = $1`, [variantId]);
  return row.stock;
}
