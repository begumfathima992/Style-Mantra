-- =============================================================================
-- Eastern Thread: in-store inventory + POS
--
-- Stock integrity rule: clients never write variants.stock. Every stock change
-- goes through one of the SECURITY DEFINER functions below, runs in a single
-- transaction and writes a stock_movements row.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Clean slate for leftovers from an earlier app in the same project.
-- Tables must already be gone; this only clears functions, the auth trigger and
-- storage policies whose names this migration reuses, so it can't fail halfway.
-- -----------------------------------------------------------------------------

drop trigger if exists on_auth_user_created on auth.users;

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (array[
        'generate_barcode', 'touch_updated_at', 'app_role', 'is_member', 'is_owner',
        'handle_new_user', '_require_member', '_format_gbp', 'complete_sale', 'sale_receipt',
        'receive_stock', 'receive_stock_batch', 'adjust_stock', 'return_items',
        'dashboard_stats', 'end_of_day_report'
      ])
  loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
end;
$$;

drop sequence if exists public.barcode_seq;

drop policy if exists "owner reads product images"   on storage.objects;
drop policy if exists "owner uploads product images" on storage.objects;
drop policy if exists "owner updates product images" on storage.objects;
drop policy if exists "owner deletes product images" on storage.objects;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null,
  role        text not null default 'staff' check (role in ('owner', 'staff')),
  created_at  timestamptz not null default now()
);

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(trim(name)) > 0),
  created_at  timestamptz not null default now()
);

create table public.products (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{0,23}$'),
  name         text not null check (length(trim(name)) > 0),
  description  text,
  category_id  uuid references public.categories (id) on delete set null,
  price_pence  integer not null check (price_pence >= 0),
  image_url    text,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- In-store EAN-13 barcodes: prefix "20" (restricted circulation range) + serial + check digit.
create sequence public.barcode_seq;

create or replace function public.generate_barcode()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_base text := '20' || lpad(nextval('public.barcode_seq')::text, 10, '0');
  v_sum  integer := 0;
  i      integer;
begin
  for i in 1..12 loop
    v_sum := v_sum + substr(v_base, i, 1)::integer * (case when i % 2 = 0 then 3 else 1 end);
  end loop;
  return v_base || ((10 - v_sum % 10) % 10)::text;
end;
$$;

create table public.variants (
  id                   uuid primary key default gen_random_uuid(),
  product_id           uuid not null references public.products (id) on delete cascade,
  colour               text not null check (length(trim(colour)) > 0),
  size                 text not null check (size in ('S', 'M', 'L', 'XL', 'XXL')),
  sku                  text not null unique,
  barcode              text not null unique default public.generate_barcode(),
  stock                integer not null default 0 check (stock >= 0),
  low_stock_threshold  integer not null default 2 check (low_stock_threshold >= 0),
  created_at           timestamptz not null default now(),
  unique (product_id, colour, size)
);

-- Single-row counter: gap-free receipt numbers (a sequence would leave gaps on rollback).
create table public.receipt_counter (
  id       boolean primary key default true check (id),
  last_no  integer not null default 0
);
insert into public.receipt_counter (id, last_no) values (true, 0);

create table public.sales (
  id                   uuid primary key default gen_random_uuid(),
  receipt_no           text not null unique,
  staff_id             uuid not null references public.profiles (id),
  subtotal_pence       integer not null check (subtotal_pence >= 0),
  discount_pence       integer not null default 0 check (discount_pence >= 0),
  total_pence          integer not null check (total_pence >= 0),
  payment_method       text not null check (payment_method in ('cash', 'card', 'split')),
  cash_pence           integer not null default 0 check (cash_pence >= 0),
  card_pence           integer not null default 0 check (card_pence >= 0),
  cash_tendered_pence  integer check (cash_tendered_pence >= 0),
  change_pence         integer not null default 0 check (change_pence >= 0),
  refunded_pence       integer not null default 0 check (refunded_pence >= 0),
  customer_name        text,
  customer_phone       text,
  status               text not null default 'completed'
                       check (status in ('completed', 'refunded', 'partially_refunded')),
  created_at           timestamptz not null default now(),
  check (total_pence = subtotal_pence - discount_pence),
  check (cash_pence + card_pence = total_pence),
  check (refunded_pence <= total_pence)
);

create table public.sale_items (
  id                uuid primary key default gen_random_uuid(),
  sale_id           uuid not null references public.sales (id) on delete cascade,
  variant_id        uuid not null references public.variants (id),
  qty               integer not null check (qty > 0),
  unit_price_pence  integer not null check (unit_price_pence >= 0),
  line_total_pence  integer not null check (line_total_pence >= 0),
  -- Snapshots so receipts and reports stay correct if the catalogue changes later.
  product_name      text not null,
  colour            text not null,
  size              text not null,
  sku               text not null,
  check (line_total_pence = qty * unit_price_pence)
);

create table public.returns (
  id             uuid primary key default gen_random_uuid(),
  sale_id        uuid not null references public.sales (id),
  staff_id       uuid not null references public.profiles (id),
  refund_pence   integer not null check (refund_pence >= 0),
  refund_method  text not null check (refund_method in ('cash', 'card')),
  reason         text,
  created_at     timestamptz not null default now()
);

create table public.return_items (
  id          uuid primary key default gen_random_uuid(),
  return_id   uuid not null references public.returns (id) on delete cascade,
  variant_id  uuid not null references public.variants (id),
  qty         integer not null check (qty > 0)
);

create table public.stock_movements (
  id             uuid primary key default gen_random_uuid(),
  variant_id     uuid not null references public.variants (id) on delete cascade,
  type           text not null check (type in ('received', 'sold', 'returned', 'adjusted')),
  qty_change     integer not null check (qty_change <> 0),
  stock_after    integer not null check (stock_after >= 0),
  reason         text,
  ref_sale_id    uuid references public.sales (id),
  ref_return_id  uuid references public.returns (id),
  staff_id       uuid references public.profiles (id),
  created_at     timestamptz not null default now()
);

create index variants_product_idx          on public.variants (product_id);
create index sales_created_idx             on public.sales (created_at desc);
create index sales_staff_idx               on public.sales (staff_id);
create index sale_items_sale_idx           on public.sale_items (sale_id);
create index sale_items_variant_idx        on public.sale_items (variant_id);
create index returns_sale_idx              on public.returns (sale_id);
create index returns_created_idx           on public.returns (created_at desc);
create index return_items_return_idx       on public.return_items (return_id);
create index stock_movements_variant_idx   on public.stock_movements (variant_id, created_at desc);
create index stock_movements_sale_idx      on public.stock_movements (ref_sale_id);

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Auth helpers
-- -----------------------------------------------------------------------------

create or replace function public.app_role()
returns text
language sql stable security definer set search_path = ''
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_member()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;

create or replace function public.is_owner()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner');
$$;

-- A profile is only created for users whose app_metadata.role was set by an admin
-- (app_metadata cannot be written by users). Self sign-ups get no profile and
-- therefore no access to any data.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.raw_app_meta_data ->> 'role' in ('owner', 'staff') then
    insert into public.profiles (id, name, role)
    values (
      new.id,
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1)),
      new.raw_app_meta_data ->> 'role'
    )
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Internal: who is calling, and are they allowed in at all?
create or replace function public._require_member()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'You are not signed in as shop staff' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function public._format_gbp(p_pence integer)
returns text
language sql immutable set search_path = ''
as $$
  select '£' || to_char(p_pence / 100.0, 'FM999999990.00');
$$;

-- -----------------------------------------------------------------------------
-- RPC: complete_sale
-- p_items: [{"variant_id": uuid, "qty": int}, ...]
-- Prices always come from the database, never from the client.
-- -----------------------------------------------------------------------------

create or replace function public.complete_sale(
  p_items                jsonb,
  p_discount_pence       integer default 0,
  p_payment_method       text    default 'card',
  p_cash_tendered_pence  integer default null,
  p_cash_pence           integer default null,
  p_card_pence           integer default null,
  p_customer_name        text    default null,
  p_customer_phone       text    default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := public._require_member();
  v_line      record;
  v_problems  text[] := '{}';
  v_subtotal  integer := 0;
  v_discount  integer := coalesce(p_discount_pence, 0);
  v_total     integer;
  v_cash      integer := 0;
  v_card      integer := 0;
  v_tendered  integer := null;
  v_change    integer := 0;
  v_no        integer;
  v_receipt   text;
  v_sale_id   uuid;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'The cart is empty' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(variant_id uuid, qty integer)
    where x.variant_id is null or x.qty is null or x.qty <= 0 or x.qty > 999
  ) then
    raise exception 'Every cart line needs an item and a quantity of at least 1' using errcode = '22023';
  end if;

  -- Lock every variant in the cart, in a fixed order so two tills can't deadlock.
  perform 1
  from public.variants v
  where v.id in (select (e ->> 'variant_id')::uuid from jsonb_array_elements(p_items) e)
  order by v.id
  for update;

  -- Check stock against the locked rows and price the cart from the database.
  for v_line in
    select r.variant_id, r.qty, v.stock, v.colour, v.size, p.price_pence, p.active, (v.id is not null) as found
    from (
      select x.variant_id, sum(x.qty)::integer as qty
      from jsonb_to_recordset(p_items) as x(variant_id uuid, qty integer)
      group by x.variant_id
    ) r
    left join public.variants v on v.id = r.variant_id
    left join public.products p on p.id = v.product_id
    order by v.colour, v.size
  loop
    if not v_line.found then
      raise exception 'An item in the cart no longer exists. Remove it and try again' using errcode = '22023';
    end if;
    if v_line.stock < v_line.qty then
      v_problems := v_problems || case
        when v_line.stock = 0 then format('%s / %s is sold out', v_line.colour, v_line.size)
        else format('Only %s left of %s / %s', v_line.stock, v_line.colour, v_line.size)
      end;
    end if;
    v_subtotal := v_subtotal + v_line.qty * v_line.price_pence;
  end loop;

  if array_length(v_problems, 1) > 0 then
    raise exception '%', array_to_string(v_problems, '; ')
      using errcode = 'P0001', hint = 'insufficient_stock';
  end if;

  if v_discount < 0 or v_discount > v_subtotal then
    raise exception 'Discount must be between £0.00 and %', public._format_gbp(v_subtotal) using errcode = '22023';
  end if;
  v_total := v_subtotal - v_discount;

  case p_payment_method
    when 'cash' then
      v_cash := v_total;
      v_tendered := coalesce(p_cash_tendered_pence, v_total);
      if v_tendered < v_total then
        raise exception 'Cash given (%) is less than the total (%)',
          public._format_gbp(v_tendered), public._format_gbp(v_total) using errcode = '22023';
      end if;
      v_change := v_tendered - v_total;
    when 'card' then
      v_card := v_total;
    when 'split' then
      v_cash := coalesce(p_cash_pence, 0);
      v_card := coalesce(p_card_pence, v_total - v_cash);
      if v_cash <= 0 or v_card <= 0 or v_cash + v_card <> v_total then
        raise exception 'Split payment must be part cash and part card, adding up to %',
          public._format_gbp(v_total) using errcode = '22023';
      end if;
      v_tendered := coalesce(p_cash_tendered_pence, v_cash);
      if v_tendered < v_cash then
        raise exception 'Cash given (%) is less than the cash part (%)',
          public._format_gbp(v_tendered), public._format_gbp(v_cash) using errcode = '22023';
      end if;
      v_change := v_tendered - v_cash;
    else
      raise exception 'Payment method must be cash, card or split' using errcode = '22023';
  end case;

  update public.receipt_counter set last_no = last_no + 1 where id returning last_no into v_no;
  v_receipt := 'ET-' || lpad(v_no::text, 4, '0');

  insert into public.sales (
    receipt_no, staff_id, subtotal_pence, discount_pence, total_pence, payment_method,
    cash_pence, card_pence, cash_tendered_pence, change_pence, customer_name, customer_phone
  ) values (
    v_receipt, v_uid, v_subtotal, v_discount, v_total, p_payment_method,
    v_cash, v_card, v_tendered, v_change,
    nullif(left(trim(p_customer_name), 120), ''), nullif(left(trim(p_customer_phone), 40), '')
  )
  returning id into v_sale_id;

  with req as (
    select x.variant_id, sum(x.qty)::integer as qty
    from jsonb_to_recordset(p_items) as x(variant_id uuid, qty integer)
    group by x.variant_id
  ),
  items as (
    insert into public.sale_items (sale_id, variant_id, qty, unit_price_pence, line_total_pence,
                                   product_name, colour, size, sku)
    select v_sale_id, v.id, req.qty, p.price_pence, req.qty * p.price_pence, p.name, v.colour, v.size, v.sku
    from req
    join public.variants v on v.id = req.variant_id
    join public.products p on p.id = v.product_id
    returning variant_id, qty
  ),
  dec as (
    update public.variants v
    set stock = v.stock - items.qty
    from items
    where v.id = items.variant_id
    returning v.id, v.stock, items.qty
  )
  insert into public.stock_movements (variant_id, type, qty_change, stock_after, reason, ref_sale_id, staff_id)
  select dec.id, 'sold', -dec.qty, dec.stock, 'Sale ' || v_receipt, v_sale_id, v_uid
  from dec;

  return public.sale_receipt(v_sale_id);
end;
$$;

-- Receipt payload used by the till and the returns screen.
create or replace function public.sale_receipt(p_sale_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public._require_member();
  select jsonb_build_object(
    'id', s.id,
    'receipt_no', s.receipt_no,
    'created_at', s.created_at,
    'staff_name', pr.name,
    'subtotal_pence', s.subtotal_pence,
    'discount_pence', s.discount_pence,
    'total_pence', s.total_pence,
    'payment_method', s.payment_method,
    'cash_pence', s.cash_pence,
    'card_pence', s.card_pence,
    'cash_tendered_pence', s.cash_tendered_pence,
    'change_pence', s.change_pence,
    'refunded_pence', s.refunded_pence,
    'customer_name', s.customer_name,
    'customer_phone', s.customer_phone,
    'status', s.status,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', si.id, 'variant_id', si.variant_id, 'product_name', si.product_name,
        'colour', si.colour, 'size', si.size, 'sku', si.sku, 'qty', si.qty,
        'unit_price_pence', si.unit_price_pence, 'line_total_pence', si.line_total_pence,
        'returned_qty', coalesce((
          select sum(ri.qty) from public.return_items ri
          join public.returns rt on rt.id = ri.return_id
          where rt.sale_id = s.id and ri.variant_id = si.variant_id
        ), 0)
      ) order by si.product_name, si.colour, si.size)
      from public.sale_items si where si.sale_id = s.id
    ), '[]'::jsonb),
    'returns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rt.id, 'refund_pence', rt.refund_pence, 'refund_method', rt.refund_method,
        'reason', rt.reason, 'created_at', rt.created_at, 'staff_name', rp.name
      ) order by rt.created_at)
      from public.returns rt join public.profiles rp on rp.id = rt.staff_id
      where rt.sale_id = s.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.sales s
  join public.profiles pr on pr.id = s.staff_id
  where s.id = p_sale_id;

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: receive_stock (+ batch version used by the Stock in grid)
-- -----------------------------------------------------------------------------

create or replace function public.receive_stock(
  p_variant_id  uuid,
  p_qty         integer,
  p_reason      text default null
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid    uuid := public._require_member();
  v_stock  integer;
begin
  if p_qty is null or p_qty <= 0 or p_qty > 10000 then
    raise exception 'Quantity received must be between 1 and 10000' using errcode = '22023';
  end if;

  update public.variants set stock = stock + p_qty
  where id = p_variant_id
  returning stock into v_stock;

  if v_stock is null then
    raise exception 'Variant not found' using errcode = '22023';
  end if;

  insert into public.stock_movements (variant_id, type, qty_change, stock_after, reason, staff_id)
  values (p_variant_id, 'received', p_qty, v_stock, nullif(trim(coalesce(p_reason, '')), ''), v_uid);

  return v_stock;
end;
$$;

-- p_items: [{"variant_id": uuid, "qty": int}, ...]. All lines succeed or none do.
create or replace function public.receive_stock_batch(p_items jsonb, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_line   record;
  v_lines  integer := 0;
  v_units  integer := 0;
begin
  perform public._require_member();
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Enter at least one quantity' using errcode = '22023';
  end if;

  for v_line in
    select x.variant_id, sum(x.qty)::integer as qty
    from jsonb_to_recordset(p_items) as x(variant_id uuid, qty integer)
    group by x.variant_id
    order by x.variant_id
  loop
    perform public.receive_stock(v_line.variant_id, v_line.qty, p_reason);
    v_lines := v_lines + 1;
    v_units := v_units + v_line.qty;
  end loop;

  return jsonb_build_object('lines', v_lines, 'units', v_units);
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: adjust_stock (owner only; stocktake)
-- -----------------------------------------------------------------------------

create or replace function public.adjust_stock(
  p_variant_id  uuid,
  p_new_count   integer,
  p_reason      text
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid      uuid := public._require_member();
  v_current  integer;
begin
  if not public.is_owner() then
    raise exception 'Only the owner can adjust stock' using errcode = '42501';
  end if;
  if p_new_count is null or p_new_count < 0 or p_new_count > 100000 then
    raise exception 'Counted stock must be 0 or more' using errcode = '22023';
  end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'Give a reason for the adjustment' using errcode = '22023';
  end if;

  select stock into v_current from public.variants where id = p_variant_id for update;
  if v_current is null then
    raise exception 'Variant not found' using errcode = '22023';
  end if;

  if p_new_count <> v_current then
    update public.variants set stock = p_new_count where id = p_variant_id;
    insert into public.stock_movements (variant_id, type, qty_change, stock_after, reason, staff_id)
    values (p_variant_id, 'adjusted', p_new_count - v_current, p_new_count, trim(p_reason), v_uid);
  end if;

  return p_new_count;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: return_items
-- p_items: [{"variant_id": uuid, "qty": int}, ...]
-- Refund is the paid price: line value scaled by the sale's discount.
-- -----------------------------------------------------------------------------

create or replace function public.return_items(
  p_sale_id        uuid,
  p_items          jsonb,
  p_refund_method  text,
  p_reason         text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid           uuid := public._require_member();
  v_sale          public.sales%rowtype;
  v_line          record;
  v_gross         integer := 0;
  v_refund        integer;
  v_return_id     uuid;
  v_all_returned  boolean;
begin
  if p_refund_method not in ('cash', 'card') then
    raise exception 'Refund method must be cash or card' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Choose at least one item to return' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(variant_id uuid, qty integer)
    where x.variant_id is null or x.qty is null or x.qty <= 0
  ) then
    raise exception 'Every returned line needs a quantity of at least 1' using errcode = '22023';
  end if;

  -- Lock the sale so two returns against it can't both pass the checks.
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then
    raise exception 'Sale not found' using errcode = '22023';
  end if;
  if v_sale.status = 'refunded' then
    raise exception 'Sale % has already been fully refunded', v_sale.receipt_no using errcode = '22023';
  end if;

  for v_line in
    select r.variant_id, r.qty,
           sold.qty as sold_qty, sold.unit_price_pence, sold.colour, sold.size,
           coalesce(prev.qty, 0) as returned_qty
    from (
      select x.variant_id, sum(x.qty)::integer as qty
      from jsonb_to_recordset(p_items) as x(variant_id uuid, qty integer)
      group by x.variant_id
    ) r
    left join (
      select si.variant_id, sum(si.qty)::integer as qty, max(si.unit_price_pence) as unit_price_pence,
             max(si.colour) as colour, max(si.size) as size
      from public.sale_items si where si.sale_id = p_sale_id
      group by si.variant_id
    ) sold on sold.variant_id = r.variant_id
    left join (
      select ri.variant_id, sum(ri.qty)::integer as qty
      from public.return_items ri
      join public.returns rt on rt.id = ri.return_id
      where rt.sale_id = p_sale_id
      group by ri.variant_id
    ) prev on prev.variant_id = r.variant_id
  loop
    if v_line.sold_qty is null then
      raise exception 'That item was not part of sale %', v_sale.receipt_no using errcode = '22023';
    end if;
    if v_line.qty > v_line.sold_qty - v_line.returned_qty then
      raise exception 'Only % of % / % can still be returned on %',
        v_line.sold_qty - v_line.returned_qty, v_line.colour, v_line.size, v_sale.receipt_no
        using errcode = '22023';
    end if;
    v_gross := v_gross + v_line.qty * v_line.unit_price_pence;
  end loop;

  insert into public.returns (sale_id, staff_id, refund_pence, refund_method, reason)
  values (p_sale_id, v_uid, 0, p_refund_method, nullif(trim(coalesce(p_reason, '')), ''))
  returning id into v_return_id;

  insert into public.return_items (return_id, variant_id, qty)
  select v_return_id, x.variant_id, sum(x.qty)::integer
  from jsonb_to_recordset(p_items) as x(variant_id uuid, qty integer)
  group by x.variant_id;

  -- Is everything on the sale now returned?
  select not exists (
    select 1
    from (select variant_id, sum(qty) as qty from public.sale_items where sale_id = p_sale_id group by variant_id) sold
    left join (
      select ri.variant_id, sum(ri.qty) as qty
      from public.return_items ri join public.returns rt on rt.id = ri.return_id
      where rt.sale_id = p_sale_id group by ri.variant_id
    ) ret on ret.variant_id = sold.variant_id
    where coalesce(ret.qty, 0) < sold.qty
  ) into v_all_returned;

  if v_all_returned then
    -- Final return refunds exactly what is left, so rounding never drifts.
    v_refund := v_sale.total_pence - v_sale.refunded_pence;
  elsif v_sale.subtotal_pence = 0 then
    v_refund := 0;
  else
    v_refund := least(
      round(v_gross::numeric * v_sale.total_pence / v_sale.subtotal_pence)::integer,
      v_sale.total_pence - v_sale.refunded_pence
    );
  end if;

  update public.returns set refund_pence = v_refund where id = v_return_id;

  update public.sales
  set refunded_pence = refunded_pence + v_refund,
      status = case when v_all_returned then 'refunded' else 'partially_refunded' end
  where id = p_sale_id;

  -- Put the stock back. Lock rows in the same fixed order complete_sale uses.
  perform 1
  from public.variants v
  where v.id in (select (e ->> 'variant_id')::uuid from jsonb_array_elements(p_items) e)
  order by v.id
  for update;

  with req as (
    select x.variant_id, sum(x.qty)::integer as qty
    from jsonb_to_recordset(p_items) as x(variant_id uuid, qty integer)
    group by x.variant_id
  ),
  inc as (
    update public.variants v
    set stock = v.stock + req.qty
    from req
    where v.id = req.variant_id
    returning v.id, v.stock, req.qty
  )
  insert into public.stock_movements (variant_id, type, qty_change, stock_after, reason, ref_sale_id, ref_return_id, staff_id)
  select inc.id, 'returned', inc.qty, inc.stock,
         coalesce('Return on ' || v_sale.receipt_no || ': ' || nullif(trim(coalesce(p_reason, '')), ''),
                  'Return on ' || v_sale.receipt_no),
         p_sale_id, v_return_id, v_uid
  from inc;

  return jsonb_build_object(
    'return_id', v_return_id,
    'refund_pence', v_refund,
    'status', case when v_all_returned then 'refunded' else 'partially_refunded' end,
    'receipt_no', v_sale.receipt_no
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Reporting (owner only). All "days" are shop days in Europe/London.
-- -----------------------------------------------------------------------------

create or replace function public.dashboard_stats(p_days integer default 1)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tz      constant text := 'Europe/London';
  v_from    timestamptz;
  v_result  jsonb;
begin
  if not public.is_owner() then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 366 then
    raise exception 'Range must be 1 to 366 days' using errcode = '22023';
  end if;

  v_from := (date_trunc('day', now() at time zone v_tz) - make_interval(days => p_days - 1)) at time zone v_tz;

  with s as (
    select * from public.sales where created_at >= v_from
  ),
  si as (
    select si.*, v.product_id
    from public.sale_items si
    join s on s.id = si.sale_id
    join public.variants v on v.id = si.variant_id
  ),
  r as (
    select * from public.returns where created_at >= v_from
  )
  select jsonb_build_object(
    'from', v_from,
    'days', p_days,
    'revenue_pence',  coalesce((select sum(total_pence) from s), 0),
    'discount_pence', coalesce((select sum(discount_pence) from s), 0),
    'sales_count',    (select count(*) from s),
    'units_sold',     coalesce((select sum(qty) from si), 0),
    'cash_pence',     coalesce((select sum(cash_pence) from s), 0),
    'card_pence',     coalesce((select sum(card_pence) from s), 0),
    'refunds_pence',  coalesce((select sum(refund_pence) from r), 0),
    'refunds_count',  (select count(*) from r),
    'series', case when p_days = 1 then (
        select jsonb_agg(jsonb_build_object(
          'key', h, 'label', lpad(h::text, 2, '0') || ':00',
          'revenue_pence', coalesce(x.rev, 0), 'sales', coalesce(x.cnt, 0)
        ) order by h)
        from generate_series(0, 23) h
        left join (
          select extract(hour from created_at at time zone v_tz)::integer as hr,
                 sum(total_pence) as rev, count(*) as cnt
          from s group by 1
        ) x on x.hr = h
      ) else (
        select jsonb_agg(jsonb_build_object(
          'key', d::date, 'label', to_char(d, 'Dy DD'),
          'revenue_pence', coalesce(x.rev, 0), 'sales', coalesce(x.cnt, 0)
        ) order by d)
        from generate_series(date_trunc('day', v_from at time zone v_tz), date_trunc('day', now() at time zone v_tz), interval '1 day') d
        left join (
          select (created_at at time zone v_tz)::date as dd, sum(total_pence) as rev, count(*) as cnt
          from s group by 1
        ) x on x.dd = d::date
      ) end,
    'top_products', coalesce((
      select jsonb_agg(t order by t.units desc, t.revenue_pence desc) from (
        select p.name, p.code, sum(si.qty)::integer as units, sum(si.line_total_pence)::integer as revenue_pence
        from si join public.products p on p.id = si.product_id
        group by p.id, p.name, p.code
        order by units desc limit 5
      ) t), '[]'::jsonb),
    'top_colours', coalesce((
      select jsonb_agg(t order by t.units desc) from (
        select si.colour as name, sum(si.qty)::integer as units
        from si group by si.colour order by units desc limit 5
      ) t), '[]'::jsonb),
    'top_sizes', coalesce((
      select jsonb_agg(t order by t.units desc) from (
        select si.size as name, sum(si.qty)::integer as units
        from si group by si.size order by units desc limit 5
      ) t), '[]'::jsonb),
    'staff', coalesce((
      select jsonb_agg(t order by t.revenue_pence desc) from (
        select pr.id, pr.name, count(*)::integer as sales, sum(s.total_pence)::integer as revenue_pence
        from s join public.profiles pr on pr.id = s.staff_id
        group by pr.id, pr.name
      ) t), '[]'::jsonb),
    'low_stock', coalesce((
      select jsonb_agg(t order by t.stock, t.product_name, t.colour, t.size_rank) from (
        select v.id, v.sku, v.colour, v.size, v.stock, v.low_stock_threshold, p.name as product_name,
               array_position(array['S','M','L','XL','XXL'], v.size) as size_rank
        from public.variants v join public.products p on p.id = v.product_id
        where p.active and v.stock <= v.low_stock_threshold
      ) t), '[]'::jsonb),
    'recent_sales', coalesce((
      select jsonb_agg(t order by t.created_at desc) from (
        select s2.id, s2.receipt_no, s2.total_pence, s2.payment_method, s2.status, s2.created_at,
               pr.name as staff_name,
               (select sum(qty)::integer from public.sale_items x where x.sale_id = s2.id) as units
        from public.sales s2 join public.profiles pr on pr.id = s2.staff_id
        order by s2.created_at desc limit 12
      ) t), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.end_of_day_report(p_date date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tz      constant text := 'Europe/London';
  v_day     date;
  v_from    timestamptz;
  v_to      timestamptz;
  v_result  jsonb;
begin
  if not public.is_owner() then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  v_day  := coalesce(p_date, (now() at time zone v_tz)::date);
  v_from := v_day::timestamp at time zone v_tz;
  v_to   := (v_day + 1)::timestamp at time zone v_tz;

  with s as (
    select * from public.sales where created_at >= v_from and created_at < v_to
  ),
  r as (
    select * from public.returns where created_at >= v_from and created_at < v_to
  ),
  totals as (
    select
      count(*)::integer                              as sales_count,
      coalesce(sum(subtotal_pence), 0)::integer      as gross_pence,
      coalesce(sum(discount_pence), 0)::integer      as discount_pence,
      coalesce(sum(total_pence), 0)::integer         as takings_pence,
      coalesce(sum(cash_pence), 0)::integer          as cash_pence,
      coalesce(sum(card_pence), 0)::integer          as card_pence,
      count(*) filter (where payment_method = 'cash')::integer  as cash_sales,
      count(*) filter (where payment_method = 'card')::integer  as card_sales,
      count(*) filter (where payment_method = 'split')::integer as split_sales
    from s
  ),
  refunds as (
    select
      count(*)::integer                                                   as refunds_count,
      coalesce(sum(refund_pence) filter (where refund_method = 'cash'), 0)::integer as cash_refunds_pence,
      coalesce(sum(refund_pence) filter (where refund_method = 'card'), 0)::integer as card_refunds_pence
    from r
  )
  select jsonb_build_object(
    'date', v_day,
    'sales_count', t.sales_count,
    'units_sold', coalesce((select sum(si.qty) from public.sale_items si join s on s.id = si.sale_id), 0),
    'gross_pence', t.gross_pence,
    'discount_pence', t.discount_pence,
    'takings_pence', t.takings_pence,
    'cash_pence', t.cash_pence,
    'card_pence', t.card_pence,
    'cash_sales', t.cash_sales,
    'card_sales', t.card_sales,
    'split_sales', t.split_sales,
    'refunds_count', f.refunds_count,
    'cash_refunds_pence', f.cash_refunds_pence,
    'card_refunds_pence', f.card_refunds_pence,
    'cash_to_count_pence', t.cash_pence - f.cash_refunds_pence,
    'card_net_pence', t.card_pence - f.card_refunds_pence,
    'net_pence', t.takings_pence - f.cash_refunds_pence - f.card_refunds_pence,
    'staff', coalesce((
      select jsonb_agg(x order by x.takings_pence desc) from (
        select pr.name, count(*)::integer as sales, sum(s.total_pence)::integer as takings_pence
        from s join public.profiles pr on pr.id = s.staff_id group by pr.id, pr.name
      ) x), '[]'::jsonb),
    'sales', coalesce((
      select jsonb_agg(x order by x.created_at) from (
        select s.receipt_no, s.created_at, s.total_pence, s.payment_method, s.cash_pence, s.card_pence,
               s.status, s.refunded_pence, pr.name as staff_name
        from s join public.profiles pr on pr.id = s.staff_id
      ) x), '[]'::jsonb),
    'refunds', coalesce((
      select jsonb_agg(x order by x.created_at) from (
        select sa.receipt_no, r.created_at, r.refund_pence, r.refund_method, r.reason, pr.name as staff_name
        from r join public.sales sa on sa.id = r.sale_id join public.profiles pr on pr.id = r.staff_id
      ) x), '[]'::jsonb)
  )
  into v_result
  from totals t cross join refunds f;

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------

alter table public.profiles         enable row level security;
alter table public.categories       enable row level security;
alter table public.products         enable row level security;
alter table public.variants         enable row level security;
alter table public.receipt_counter  enable row level security;
alter table public.sales            enable row level security;
alter table public.sale_items       enable row level security;
alter table public.returns          enable row level security;
alter table public.return_items     enable row level security;
alter table public.stock_movements  enable row level security;

create policy "members read profiles"        on public.profiles        for select to authenticated using (public.is_member());
create policy "members read categories"      on public.categories      for select to authenticated using (public.is_member());
create policy "members read products"        on public.products        for select to authenticated using (public.is_member());
create policy "members read variants"        on public.variants        for select to authenticated using (public.is_member());
create policy "members read sales"           on public.sales           for select to authenticated using (public.is_member());
create policy "members read sale items"      on public.sale_items      for select to authenticated using (public.is_member());
create policy "members read returns"         on public.returns         for select to authenticated using (public.is_member());
create policy "members read return items"    on public.return_items    for select to authenticated using (public.is_member());
create policy "members read movements"       on public.stock_movements for select to authenticated using (public.is_member());

create policy "owner inserts categories" on public.categories for insert to authenticated with check (public.is_owner());
create policy "owner updates categories" on public.categories for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner deletes categories" on public.categories for delete to authenticated using (public.is_owner());

create policy "owner inserts products" on public.products for insert to authenticated with check (public.is_owner());
create policy "owner updates products" on public.products for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner deletes products" on public.products for delete to authenticated using (public.is_owner());

-- New variants always start at 0; stock only arrives through receive_stock.
create policy "owner inserts variants" on public.variants for insert to authenticated with check (public.is_owner() and stock = 0);
create policy "owner updates variants" on public.variants for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner deletes variants" on public.variants for delete to authenticated using (public.is_owner());

-- -----------------------------------------------------------------------------
-- Grants. Explicit, so they hold whatever the project's default privileges are.
-- variants.stock is not in any column grant: even the owner can only change it
-- through the functions above.
-- -----------------------------------------------------------------------------

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to authenticated, service_role;

grant select on public.profiles, public.categories, public.products, public.variants,
                public.sales, public.sale_items, public.returns, public.return_items,
                public.stock_movements
  to authenticated;

grant insert, update, delete on public.categories, public.products to authenticated;
grant insert (product_id, colour, size, sku, barcode, low_stock_threshold) on public.variants to authenticated;
grant update (colour, sku, barcode, low_stock_threshold) on public.variants to authenticated;
grant delete on public.variants to authenticated;

grant execute on function
  public.generate_barcode(),
  public.app_role(),
  public.is_member(),
  public.is_owner(),
  public.complete_sale(jsonb, integer, text, integer, integer, integer, text, text),
  public.sale_receipt(uuid),
  public.receive_stock(uuid, integer, text),
  public.receive_stock_batch(jsonb, text),
  public.adjust_stock(uuid, integer, text),
  public.return_items(uuid, jsonb, text, text),
  public.dashboard_stats(integer),
  public.end_of_day_report(date)
  to authenticated;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- -----------------------------------------------------------------------------
-- Storage: product photos (public read, owner write)
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "owner reads product images" on storage.objects
  for select to authenticated using (bucket_id = 'product-images' and public.is_owner());
create policy "owner uploads product images" on storage.objects
  for insert to authenticated with check (bucket_id = 'product-images' and public.is_owner());
create policy "owner updates product images" on storage.objects
  for update to authenticated using (bucket_id = 'product-images' and public.is_owner());
create policy "owner deletes product images" on storage.objects
  for delete to authenticated using (bucket_id = 'product-images' and public.is_owner());

-- -----------------------------------------------------------------------------
-- Realtime
-- -----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.variants, public.sales, public.stock_movements;
  else
    create publication supabase_realtime for table public.variants, public.sales, public.stock_movements;
  end if;
end;
$$;
