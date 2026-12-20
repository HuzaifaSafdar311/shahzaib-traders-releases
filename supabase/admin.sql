-- Authenticated admin data sync. Run after the catalog schema.

create table if not exists public.accounts (
  id text primary key,
  name text not null,
  party_type_id text not null default '',
  party_type_name text not null default '',
  contact_person text not null default '',
  phone text not null default '',
  email text not null default '',
  province_id text not null default '',
  province_name text not null default '',
  area_id text not null default '',
  area_name text not null default '',
  city text not null default '',
  address text not null default '',
  ntn text not null default '',
  opening_balance numeric(14,2) not null default 0,
  current_balance numeric(14,2) not null default 0,
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  updated_by text not null default ''
);

create table if not exists public.ledger_entries (
  id text primary key,
  account_id text not null,
  entry_date date not null,
  voucher_no text not null default '',
  entry_type text not null default '',
  description text not null default '',
  debit numeric(14,2) not null default 0,
  credit numeric(14,2) not null default 0,
  balance numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  updated_by text not null default ''
);

create table if not exists public.cpv (
  id text primary key,
  voucher_type text not null default 'CPV' check (voucher_type = 'CPV'),
  voucher_no text not null unique,
  manual_no text not null default '',
  entry_date date not null,
  party_id text not null,
  party_title text not null,
  party_type text not null default '',
  phone text not null default '',
  area_name text not null default '',
  city text not null default '',
  previous_balance numeric(14,2) not null default 0,
  amount numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  net_amount numeric(14,2) not null default 0,
  new_balance numeric(14,2) not null default 0,
  payment_mode text not null default 'Cash',
  account_title text not null default 'Main Cash Account',
  cheque_or_ref_no text not null default '',
  remarks text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  updated_by text not null default ''
);

create table if not exists public.crv (
  id text primary key,
  voucher_type text not null default 'CRV' check (voucher_type = 'CRV'),
  voucher_no text not null unique,
  manual_no text not null default '',
  entry_date date not null,
  party_id text not null,
  party_title text not null,
  party_type text not null default '',
  phone text not null default '',
  area_name text not null default '',
  city text not null default '',
  previous_balance numeric(14,2) not null default 0,
  amount numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  net_amount numeric(14,2) not null default 0,
  new_balance numeric(14,2) not null default 0,
  payment_mode text not null default 'Cash',
  account_title text not null default 'Main Cash Account',
  cheque_or_ref_no text not null default '',
  remarks text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  updated_by text not null default ''
);

create index if not exists idx_admin_ledger_account_date
  on public.ledger_entries (account_id, entry_date, created_at);
create index if not exists idx_admin_accounts_updated_at
  on public.accounts (updated_at);
create index if not exists idx_admin_cpv_updated_at on public.cpv (updated_at);
create index if not exists idx_admin_crv_updated_at on public.crv (updated_at);
create index if not exists idx_admin_ledger_updated_at
  on public.ledger_entries (updated_at);

create or replace function public.set_admin_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := greatest(
    clock_timestamp(),
    old.updated_at + interval '1 microsecond'
  );
  return new;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['accounts', 'ledger_entries', 'cpv', 'crv']
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on table public.%I from public, anon', table_name);
    execute format('grant select, insert, update on table public.%I to authenticated', table_name);
    execute format(
      'drop trigger if exists set_updated_at on public.%I',
      table_name
    );
    execute format(
      'create trigger set_updated_at before update on public.%I '
      'for each row execute function public.set_admin_updated_at()',
      table_name
    );
    execute format(
      'drop policy if exists admin_select_authenticated on public.%I',
      table_name
    );
    execute format(
      'drop policy if exists admin_insert_authenticated on public.%I',
      table_name
    );
    execute format(
      'drop policy if exists admin_update_authenticated on public.%I',
      table_name
    );
    execute format(
      'create policy admin_select_authenticated on public.%I '
      'for select to authenticated using (true)',
      table_name
    );
    execute format(
      'create policy admin_insert_authenticated on public.%I '
      'for insert to authenticated with check (true)',
      table_name
    );
    execute format(
      'create policy admin_update_authenticated on public.%I '
      'for update to authenticated using (true) with check (true)',
      table_name
    );
  end loop;
end;
$$;
