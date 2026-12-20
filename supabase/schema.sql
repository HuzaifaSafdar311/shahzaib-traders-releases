-- Shahzaib Traders read-only mobile catalog.
-- The desktop app is the only writer. The mobile app uses the publishable key.

drop table if exists public.employee_pin_attempts;
drop table if exists public.employee_pins;

create table if not exists public.products (
  id text primary key,
  name text not null default '',
  urdu_title text not null default '',
  barcode text not null default '',
  category text not null default '',
  selling_price numeric(14,2) not null default 0,
  wholesale_price numeric(14,2) not null default 0,
  stock_qty numeric(14,2) not null default 0,
  unit text not null default '',
  min_stock numeric(14,2) not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.products
  add column if not exists wholesale_price numeric(14,2) not null default 0;

create index if not exists idx_products_name
  on public.products (name);

create index if not exists idx_products_barcode
  on public.products (barcode);

alter table public.products enable row level security;

grant usage on schema public to anon, authenticated;
grant select on table public.products to anon, authenticated;
grant insert, update, delete on table public.products to authenticated;

drop policy if exists products_select_authenticated on public.products;
drop policy if exists products_select_public on public.products;
drop policy if exists products_insert_sync_role on public.products;
drop policy if exists products_update_sync_role on public.products;
drop policy if exists products_delete_sync_role on public.products;
drop policy if exists "Allow authenticated users to read products" on public.products;
drop policy if exists "Allow sync role to write products" on public.products;

create or replace function public.is_sync_role()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
  (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'staff', 'sync'),
    false
  );
$$;

create policy products_select_public
  on public.products
  for select
  to public
  using (true);

create policy products_insert_sync_role
  on public.products
  for insert
  to authenticated
  with check (public.is_sync_role());

create policy products_update_sync_role
  on public.products
  for update
  to authenticated
  using (public.is_sync_role())
  with check (public.is_sync_role());

create policy products_delete_sync_role
  on public.products
  for delete
  to authenticated
  using (public.is_sync_role());

create or replace function public.upsert_products(p_products jsonb)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  affected_count integer := 0;
begin
  if p_products is null or jsonb_typeof(p_products) <> 'array' then
    raise exception 'p_products must be a JSON array';
  end if;

  insert into public.products (
    id,
    name,
    urdu_title,
    barcode,
    category,
    selling_price,
    wholesale_price,
    stock_qty,
    unit,
    min_stock,
    updated_at
  )
  select
    item.id,
    coalesce(item.name, ''),
    coalesce(item.urdu_title, ''),
    coalesce(item.barcode, ''),
    coalesce(item.category, ''),
    coalesce(item.selling_price, 0),
    coalesce(item.wholesale_price, 0),
    coalesce(item.stock_qty, 0),
    coalesce(item.unit, 'Piece'),
    coalesce(item.min_stock, 0),
    coalesce(item.updated_at, now())
  from jsonb_to_recordset(p_products) as item (
    id text,
    name text,
    urdu_title text,
    barcode text,
    category text,
    selling_price numeric,
    wholesale_price numeric,
    stock_qty numeric,
    unit text,
    min_stock numeric,
    updated_at timestamptz
  )
  on conflict (id) do update set
    name = coalesce(excluded.name, public.products.name),
    urdu_title = coalesce(excluded.urdu_title, public.products.urdu_title),
    barcode = coalesce(excluded.barcode, public.products.barcode),
    category = coalesce(excluded.category, public.products.category),
    selling_price = coalesce(excluded.selling_price, public.products.selling_price),
    wholesale_price = coalesce(excluded.wholesale_price, public.products.wholesale_price),
    stock_qty = coalesce(excluded.stock_qty, public.products.stock_qty),
    unit = coalesce(excluded.unit, public.products.unit),
    min_stock = coalesce(excluded.min_stock, public.products.min_stock),
    updated_at = excluded.updated_at
  where excluded.updated_at >= public.products.updated_at;

  get diagnostics affected_count = row_count;
  return affected_count;
end;
$$;

create or replace function public.delete_product_if_current(
  p_id text,
  p_updated_at timestamptz
)
returns boolean
language sql
security invoker
set search_path = public
as $$
  delete from public.products
  where id = p_id
    and updated_at <= p_updated_at
  returning true;
$$;

revoke all on function public.upsert_products(jsonb) from public;
grant execute on function public.upsert_products(jsonb) to authenticated;

revoke all on function public.delete_product_if_current(text, timestamptz) from public;
grant execute on function public.delete_product_if_current(text, timestamptz) to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'products'
  ) then
    alter publication supabase_realtime add table public.products;
  end if;
end;
$$;
