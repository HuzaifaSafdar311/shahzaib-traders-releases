create table if not exists public.products (
  id text primary key,
  name text not null,
  urdu_title text not null default '',
  barcode text not null default '',
  category text not null default '',
  selling_price numeric not null default 0,
  wholesale_price numeric,
  stock_qty numeric not null default 0,
  unit text not null default 'Piece',
  min_stock numeric not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.products
  alter column wholesale_price drop not null;

alter table public.products enable row level security;

grant select, insert, update, delete on public.products to anon;

drop policy if exists "Anon can read products" on public.products;
create policy "Anon can read products"
  on public.products
  for select
  to anon
  using (true);

-- TEMPORARY, WEAK SETUP: anyone with the publishable key can modify products.
-- Replace these anon write policies with login-based policies before using
-- this catalog for private or security-sensitive data.
drop policy if exists "Anon can insert products" on public.products;
create policy "Anon can insert products"
  on public.products
  for insert
  to anon
  with check (true);

drop policy if exists "Anon can update products" on public.products;
create policy "Anon can update products"
  on public.products
  for update
  to anon
  using (true)
  with check (true);

drop policy if exists "Anon can delete products" on public.products;
create policy "Anon can delete products"
  on public.products
  for delete
  to anon
  using (true);
