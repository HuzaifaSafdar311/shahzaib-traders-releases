-- Run after admin.sql. Grant app_metadata.role = 'admin' or 'staff' to
-- authorized Supabase Auth users before enabling this migration.

CREATE OR REPLACE FUNCTION public.is_accounts_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'staff'),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_sync_role()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'staff', 'sync'),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.is_accounts_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_accounts_staff() TO authenticated;
REVOKE ALL ON FUNCTION public.is_sync_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_sync_role() TO authenticated;

DO $$
DECLARE
  table_name text;
  policy_name text;
  target_tables text[] := ARRAY[
    'accounts', 'ledger_entries', 'cpv', 'crv',
    'sales', 'purchases', 'sales_returns',
    'sale_items', 'purchase_items', 'sale_return_items'
  ];
BEGIN
  FOREACH table_name IN ARRAY target_tables LOOP
    IF to_regclass(format('public.%I', table_name)) IS NULL THEN
      RAISE EXCEPTION 'Required shared table public.% is missing', table_name;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', table_name);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', table_name);

    FOR policy_name IN
      SELECT policyname
      FROM pg_policies AS policies
      WHERE policies.schemaname = 'public'
        AND policies.tablename = table_name
    LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', policy_name, table_name);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY accounts_staff_read ON public.%I '
      'FOR SELECT TO authenticated USING (public.is_accounts_staff())',
      table_name
    );
  END LOOP;
END;
$$;

CREATE TABLE IF NOT EXISTS public.account_voucher_counters (
  voucher_type text PRIMARY KEY CHECK (voucher_type IN ('CPV', 'CRV')),
  last_number bigint NOT NULL DEFAULT 0
);

REVOKE ALL ON TABLE public.account_voucher_counters FROM PUBLIC, anon, authenticated;

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.ledger_entries
  ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.cpv
  ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.crv
  ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false;

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_by text NOT NULL DEFAULT '';
ALTER TABLE public.purchases
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_by text NOT NULL DEFAULT '';
ALTER TABLE public.sales_returns
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_by text NOT NULL DEFAULT '';

DO $$
DECLARE
  v_table text;
  v_deleted_type text;
  shared_tables text[] := ARRAY[
    'accounts', 'ledger_entries', 'cpv', 'crv',
    'sales', 'purchases', 'sales_returns'
  ];
BEGIN
  FOREACH v_table IN ARRAY shared_tables LOOP
    SELECT c.data_type
      INTO v_deleted_type
    FROM information_schema.columns
      AS c
    WHERE c.table_schema = 'public'
      AND c.table_name = v_table
      AND c.column_name = 'deleted';

    IF v_deleted_type IS NULL THEN
      RAISE EXCEPTION 'Required column public.%.deleted is missing', v_table;
    ELSIF v_deleted_type IN ('smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision') THEN
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN deleted DROP DEFAULT',
        v_table
      );
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN deleted TYPE boolean USING coalesce(deleted <> 0, false)',
        v_table
      );
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN deleted SET DEFAULT false',
        v_table
      );
    ELSIF v_deleted_type IN ('text', 'character varying', 'character') THEN
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN deleted DROP DEFAULT',
        v_table
      );
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN deleted TYPE boolean USING coalesce(lower(trim(deleted)) IN (''1'', ''true'', ''t'', ''yes'', ''y''), false)',
        v_table
      );
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN deleted SET DEFAULT false',
        v_table
      );
    ELSIF v_deleted_type <> 'boolean' THEN
      RAISE EXCEPTION 'Unsupported type % for public.%.deleted', v_deleted_type, v_table;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.next_account_voucher_no(p_voucher_type text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_type text := upper(trim(p_voucher_type));
  v_max bigint := 0;
  v_next bigint;
  v_prefix text;
BEGIN
  IF NOT public.is_accounts_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF v_type NOT IN ('CPV', 'CRV') THEN
    RAISE EXCEPTION 'Voucher type must be CPV or CRV';
  END IF;

  v_prefix := v_type || '-';
  IF v_type = 'CPV' THEN
    SELECT coalesce(max(substring(voucher_no FROM 5)::bigint), 0)
      INTO v_max
      FROM public.cpv
      WHERE voucher_no ~ '^CPV-[0-9]+$';
  ELSE
    SELECT coalesce(max(substring(voucher_no FROM 5)::bigint), 0)
      INTO v_max
      FROM public.crv
      WHERE voucher_no ~ '^CRV-[0-9]+$';
  END IF;

  INSERT INTO public.account_voucher_counters (voucher_type, last_number)
  VALUES (v_type, v_max)
  ON CONFLICT (voucher_type) DO NOTHING;

  SELECT last_number INTO v_next
  FROM public.account_voucher_counters
  WHERE voucher_type = v_type
  FOR UPDATE;

  v_next := greatest(v_next, v_max) + 1;
  UPDATE public.account_voucher_counters
  SET last_number = v_next
  WHERE voucher_type = v_type;

  RETURN v_prefix || lpad(v_next::text, 4, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public._shared_field(p_row jsonb, p_camel text, p_snake text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(p_row ->> p_camel, p_row ->> p_snake)
$$;

CREATE OR REPLACE FUNCTION public._upsert_shared_row(p_table text, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_columns text;
  v_values text;
  v_updates text;
  v_sql text;
  v_result jsonb;
BEGIN
  IF p_table NOT IN (
    'sales', 'purchases', 'sales_returns',
    'sale_items', 'purchase_items', 'sale_return_items'
  ) THEN
    RAISE EXCEPTION 'Unsupported shared row table: %', p_table;
  END IF;

  SELECT
    string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position),
    string_agg(format('source.%I', column_name), ', ' ORDER BY ordinal_position),
    string_agg(
      format('target.%1$I = EXCLUDED.%1$I', column_name),
      ', ' ORDER BY ordinal_position
    )
  INTO v_columns, v_values, v_updates
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = p_table
    AND p_payload ? column_name;

  IF v_columns IS NULL OR NOT (p_payload ? 'id') THEN
    RAISE EXCEPTION 'Payload for % must include an id and known columns', p_table;
  END IF;

  v_updates := regexp_replace(v_updates, '(^|, )target\.id = EXCLUDED\.id', '', 'g');
  v_updates := btrim(v_updates, ', ');
  IF v_updates = '' THEN
    RAISE EXCEPTION 'Payload for % has no updatable columns', p_table;
  END IF;

  v_sql := format(
    'INSERT INTO public.%1$I AS target (%2$s) '
    'SELECT %3$s FROM jsonb_populate_record(NULL::public.%1$I, $1) AS source '
    'ON CONFLICT (id) DO UPDATE SET %4$s RETURNING to_jsonb(target)',
    p_table, v_columns, v_values, v_updates
  );
  EXECUTE v_sql USING p_payload INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public._recalculate_account_balance(p_account_id text)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_account public.accounts%ROWTYPE;
  v_supplier boolean;
  v_balance numeric(14, 2);
BEGIN
  SELECT * INTO v_account
  FROM public.accounts
  WHERE id = p_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  v_supplier :=
    lower(coalesce(v_account.party_type_name, '')) LIKE '%supplier%'
    OR lower(coalesce(v_account.party_type_name, '')) LIKE '%vendor%'
    OR lower(coalesce(v_account.party_type_id, '')) = 'pt-2';

  WITH running AS (
    SELECT
      id,
      v_account.opening_balance
      + sum(
          CASE WHEN v_supplier THEN credit - debit ELSE debit - credit END
        ) OVER (
          ORDER BY entry_date, created_at, id
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS balance
    FROM public.ledger_entries
    WHERE account_id = p_account_id
      AND NOT deleted
  )
  UPDATE public.ledger_entries AS entry
  SET balance = running.balance,
      updated_at = clock_timestamp()
  FROM running
  WHERE entry.id = running.id
    AND entry.balance IS DISTINCT FROM running.balance;

  SELECT coalesce(
    (
      SELECT balance
      FROM public.ledger_entries
      WHERE account_id = p_account_id AND NOT deleted
      ORDER BY entry_date DESC, created_at DESC, id DESC
      LIMIT 1
    ),
    v_account.opening_balance
  )
  INTO v_balance;

  UPDATE public.accounts
  SET current_balance = v_balance,
      updated_at = CASE
        WHEN current_balance IS DISTINCT FROM v_balance THEN clock_timestamp()
        ELSE updated_at
      END
  WHERE id = p_account_id;

  RETURN v_balance;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_shared_account(p_payload jsonb, p_expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id text := p_payload ->> 'id';
  v_existing public.accounts%ROWTYPE;
  v_result public.accounts%ROWTYPE;
BEGIN
  IF NOT public.is_accounts_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF nullif(trim(v_id), '') IS NULL OR nullif(trim(p_payload ->> 'name'), '') IS NULL THEN
    RAISE EXCEPTION 'Account id and name are required';
  END IF;

  SELECT * INTO v_existing
  FROM public.accounts
  WHERE id = v_id
  FOR UPDATE;

  IF FOUND AND p_expected_updated_at IS NOT NULL
     AND v_existing.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Account changed elsewhere; refresh before saving'
      USING ERRCODE = '40001';
  END IF;

  IF FOUND THEN
    UPDATE public.accounts
    SET name = p_payload ->> 'name',
        party_type_id = coalesce(p_payload ->> 'party_type_id', ''),
        party_type_name = coalesce(p_payload ->> 'party_type_name', ''),
        contact_person = coalesce(p_payload ->> 'contact_person', ''),
        phone = coalesce(p_payload ->> 'phone', ''),
        email = coalesce(p_payload ->> 'email', ''),
        province_id = coalesce(p_payload ->> 'province_id', ''),
        province_name = coalesce(p_payload ->> 'province_name', ''),
        area_id = coalesce(p_payload ->> 'area_id', ''),
        area_name = coalesce(p_payload ->> 'area_name', ''),
        city = coalesce(p_payload ->> 'city', ''),
        address = coalesce(p_payload ->> 'address', ''),
        ntn = coalesce(p_payload ->> 'ntn', ''),
        opening_balance = coalesce(nullif(p_payload ->> 'opening_balance', '')::numeric, opening_balance),
        status = coalesce(p_payload ->> 'status', status),
        deleted = coalesce((p_payload ->> 'deleted')::boolean, false),
        updated_at = clock_timestamp(),
        updated_by = auth.uid()::text
    WHERE id = v_id
    RETURNING * INTO v_result;
  ELSE
    INSERT INTO public.accounts (
      id, name, party_type_id, party_type_name, contact_person, phone, email,
      province_id, province_name, area_id, area_name, city, address, ntn,
      opening_balance, current_balance, status, created_at, updated_at, deleted, updated_by
    )
    VALUES (
      v_id, trim(p_payload ->> 'name'),
      coalesce(p_payload ->> 'party_type_id', ''),
      coalesce(p_payload ->> 'party_type_name', ''),
      coalesce(p_payload ->> 'contact_person', ''),
      coalesce(p_payload ->> 'phone', ''),
      coalesce(p_payload ->> 'email', ''),
      coalesce(p_payload ->> 'province_id', ''),
      coalesce(p_payload ->> 'province_name', ''),
      coalesce(p_payload ->> 'area_id', ''),
      coalesce(p_payload ->> 'area_name', ''),
      coalesce(p_payload ->> 'city', ''),
      coalesce(p_payload ->> 'address', ''),
      coalesce(p_payload ->> 'ntn', ''),
      coalesce(nullif(p_payload ->> 'opening_balance', '')::numeric, 0),
      coalesce(nullif(p_payload ->> 'opening_balance', '')::numeric, 0),
      coalesce(p_payload ->> 'status', 'Active'),
      coalesce(nullif(p_payload ->> 'created_at', '')::timestamptz, clock_timestamp()),
      clock_timestamp(),
      coalesce((p_payload ->> 'deleted')::boolean, false),
      auth.uid()::text
    )
    RETURNING * INTO v_result;
  END IF;

  PERFORM public._recalculate_account_balance(v_id);
  SELECT * INTO v_result FROM public.accounts WHERE id = v_id;
  RETURN to_jsonb(v_result);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_shared_voucher(
  p_voucher_type text,
  p_payload jsonb,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_type text := upper(trim(p_voucher_type));
  v_table text;
  v_id text := coalesce(nullif(p_payload ->> 'id', ''), gen_random_uuid()::text);
  v_row jsonb;
  v_existing jsonb;
  v_old_party text;
  v_party text := p_payload ->> 'party_id';
  v_old_delta numeric := 0;
  v_delta numeric;
  v_previous numeric;
  v_net numeric := coalesce(nullif(p_payload ->> 'net_amount', '')::numeric,
    coalesce(nullif(p_payload ->> 'amount', '')::numeric, 0)
    + coalesce(nullif(p_payload ->> 'discount', '')::numeric, 0));
  v_number text;
  v_account public.accounts%ROWTYPE;
  v_old_account public.accounts%ROWTYPE;
BEGIN
  IF NOT public.is_accounts_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF v_type NOT IN ('CPV', 'CRV') THEN
    RAISE EXCEPTION 'Voucher type must be CPV or CRV';
  END IF;
  IF nullif(v_party, '') IS NULL THEN
    RAISE EXCEPTION 'Voucher account is required';
  END IF;
  v_table := lower(v_type);

  EXECUTE format('SELECT to_jsonb(v) FROM public.%I v WHERE id = $1 FOR UPDATE', v_table)
    INTO v_existing USING v_id;
  IF v_existing IS NOT NULL THEN
    IF p_expected_updated_at IS NOT NULL
       AND (v_existing ->> 'updated_at')::timestamptz IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Voucher changed elsewhere; refresh before saving'
        USING ERRCODE = '40001';
    END IF;
    v_old_party := v_existing ->> 'party_id';
    IF NOT coalesce((v_existing ->> 'deleted')::boolean, false) THEN
      SELECT * INTO v_old_account FROM public.accounts WHERE id = v_old_party FOR UPDATE;
      IF FOUND THEN
        v_old_delta := CASE
          WHEN lower(coalesce(v_old_account.party_type_name, '')) LIKE '%supplier%'
            OR lower(coalesce(v_old_account.party_type_name, '')) LIKE '%vendor%'
            OR lower(coalesce(v_old_account.party_type_id, '')) = 'pt-2'
          THEN CASE WHEN v_type = 'CRV' THEN 1 ELSE -1 END
          ELSE CASE WHEN v_type = 'CRV' THEN -1 ELSE 1 END
        END * coalesce((v_existing ->> 'net_amount')::numeric, 0);
      END IF;
    END IF;
    v_number := v_existing ->> 'voucher_no';
  ELSE
    v_number := public.next_account_voucher_no(v_type);
  END IF;

  PERFORM public._recalculate_account_balance(v_party);
  SELECT * INTO v_account FROM public.accounts WHERE id = v_party FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account % was not found', v_party;
  END IF;

  v_previous := v_account.current_balance;
  IF v_existing IS NOT NULL AND v_old_party = v_party THEN
    v_previous := v_previous - v_old_delta;
  END IF;
  v_delta := CASE
    WHEN lower(coalesce(v_account.party_type_name, '')) LIKE '%supplier%'
      OR lower(coalesce(v_account.party_type_name, '')) LIKE '%vendor%'
      OR lower(coalesce(v_account.party_type_id, '')) = 'pt-2'
    THEN CASE WHEN v_type = 'CRV' THEN 1 ELSE -1 END
    ELSE CASE WHEN v_type = 'CRV' THEN -1 ELSE 1 END
  END * v_net;

  v_row := jsonb_build_object(
    'id', v_id,
    'voucher_type', v_type,
    'voucher_no', v_number,
    'manual_no', coalesce(p_payload ->> 'manual_no', ''),
    'entry_date', coalesce(p_payload ->> 'entry_date', current_date::text),
    'party_id', v_party,
    'party_title', coalesce(p_payload ->> 'party_title', v_account.name),
    'party_type', coalesce(p_payload ->> 'party_type', v_account.party_type_name),
    'phone', coalesce(p_payload ->> 'phone', v_account.phone, ''),
    'area_name', coalesce(p_payload ->> 'area_name', v_account.area_name, ''),
    'city', coalesce(p_payload ->> 'city', v_account.city, ''),
    'previous_balance', v_previous,
    'amount', coalesce(nullif(p_payload ->> 'amount', '')::numeric, 0),
    'discount', coalesce(nullif(p_payload ->> 'discount', '')::numeric, 0),
    'net_amount', v_net,
    'new_balance', v_previous + v_delta,
    'payment_mode', coalesce(p_payload ->> 'payment_mode', 'Cash'),
    'account_title', coalesce(p_payload ->> 'account_title', 'Main Cash Account'),
    'cheque_or_ref_no', coalesce(p_payload ->> 'cheque_or_ref_no', ''),
    'remarks', coalesce(p_payload ->> 'remarks', ''),
    'created_at', coalesce(
      nullif(p_payload ->> 'created_at', '')::timestamptz,
      nullif(v_existing ->> 'created_at', '')::timestamptz,
      clock_timestamp()
    ),
    'updated_at', clock_timestamp(),
    'deleted', false,
    'updated_by', auth.uid()::text
  );

  IF v_existing IS NOT NULL THEN
    v_row := v_row || jsonb_build_object('voucher_no', v_existing ->> 'voucher_no');
  END IF;

  EXECUTE format(
    'INSERT INTO public.%I (id, voucher_type, voucher_no, manual_no, entry_date, party_id, party_title, party_type, phone, area_name, city, previous_balance, amount, discount, net_amount, new_balance, payment_mode, account_title, cheque_or_ref_no, remarks, created_at, updated_at, deleted, updated_by) '
    'SELECT id, voucher_type, voucher_no, manual_no, entry_date, party_id, party_title, party_type, phone, area_name, city, previous_balance, amount, discount, net_amount, new_balance, payment_mode, account_title, cheque_or_ref_no, remarks, created_at, updated_at, deleted, updated_by '
    'FROM jsonb_populate_record(NULL::public.%I, $1) '
    'ON CONFLICT (id) DO UPDATE SET '
    'voucher_type = EXCLUDED.voucher_type, voucher_no = EXCLUDED.voucher_no, manual_no = EXCLUDED.manual_no, entry_date = EXCLUDED.entry_date, party_id = EXCLUDED.party_id, party_title = EXCLUDED.party_title, party_type = EXCLUDED.party_type, phone = EXCLUDED.phone, area_name = EXCLUDED.area_name, city = EXCLUDED.city, previous_balance = EXCLUDED.previous_balance, amount = EXCLUDED.amount, discount = EXCLUDED.discount, net_amount = EXCLUDED.net_amount, new_balance = EXCLUDED.new_balance, payment_mode = EXCLUDED.payment_mode, account_title = EXCLUDED.account_title, cheque_or_ref_no = EXCLUDED.cheque_or_ref_no, remarks = EXCLUDED.remarks, updated_at = EXCLUDED.updated_at, deleted = false, updated_by = EXCLUDED.updated_by '
    'RETURNING to_jsonb(%I)',
    v_table, v_table, v_table
  ) INTO v_row USING v_row;

  INSERT INTO public.ledger_entries (
    id, account_id, entry_date, voucher_no, entry_type, description,
    debit, credit, balance, created_at, updated_at, deleted, updated_by
  )
  VALUES (
    v_id, v_party, (v_row ->> 'entry_date')::date, v_number, v_type,
    coalesce(v_row ->> 'remarks', v_type),
    CASE WHEN v_type = 'CPV' THEN v_net ELSE 0 END,
    CASE WHEN v_type = 'CRV' THEN v_net ELSE 0 END,
    v_previous + v_delta, (v_row ->> 'created_at')::timestamptz,
    clock_timestamp(), false, auth.uid()::text
  )
  ON CONFLICT (id) DO UPDATE SET
    account_id = EXCLUDED.account_id,
    entry_date = EXCLUDED.entry_date,
    voucher_no = EXCLUDED.voucher_no,
    entry_type = EXCLUDED.entry_type,
    description = EXCLUDED.description,
    debit = EXCLUDED.debit,
    credit = EXCLUDED.credit,
    updated_at = EXCLUDED.updated_at,
    deleted = false,
    updated_by = EXCLUDED.updated_by;

  IF v_old_party IS NOT NULL AND v_old_party <> v_party THEN
    PERFORM public._recalculate_account_balance(v_old_party);
  END IF;
  PERFORM public._recalculate_account_balance(v_party);
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_shared_voucher(
  p_voucher_type text,
  p_id text,
  p_expected_updated_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_type text := upper(trim(p_voucher_type));
  v_table text;
  v_row jsonb;
  v_party text;
BEGIN
  IF NOT public.is_accounts_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF v_type NOT IN ('CPV', 'CRV') THEN
    RAISE EXCEPTION 'Voucher type must be CPV or CRV';
  END IF;
  v_table := lower(v_type);
  EXECUTE format('SELECT to_jsonb(v) FROM public.%I v WHERE id = $1 FOR UPDATE', v_table)
    INTO v_row USING p_id;
  IF v_row IS NULL THEN
    RAISE EXCEPTION 'Voucher % was not found', p_id;
  END IF;
  IF (v_row ->> 'updated_at')::timestamptz IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Voucher changed elsewhere; refresh before deleting'
      USING ERRCODE = '40001';
  END IF;
  v_party := v_row ->> 'party_id';

  EXECUTE format(
    'UPDATE public.%I SET deleted = true, updated_at = clock_timestamp(), updated_by = $2 WHERE id = $1 RETURNING to_jsonb(%I)',
    v_table, v_table
  ) INTO v_row USING p_id, auth.uid()::text;

  UPDATE public.ledger_entries
  SET deleted = true, updated_at = clock_timestamp(), updated_by = auth.uid()::text
  WHERE id = p_id;
  PERFORM public._recalculate_account_balance(v_party);
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_shared_ledger_entry(p_entry jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.ledger_entries%ROWTYPE;
  v_account_id text := p_entry ->> 'account_id';
  v_updated timestamptz := coalesce(nullif(p_entry ->> 'updated_at', '')::timestamptz, clock_timestamp());
BEGIN
  IF NOT public.is_accounts_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.ledger_entries (
    id, account_id, entry_date, voucher_no, entry_type, description,
    debit, credit, balance, created_at, updated_at, deleted, updated_by
  )
  VALUES (
    p_entry ->> 'id', v_account_id,
    coalesce(nullif(p_entry ->> 'entry_date', '')::date, current_date),
    coalesce(p_entry ->> 'voucher_no', ''),
    coalesce(p_entry ->> 'entry_type', ''),
    coalesce(p_entry ->> 'description', ''),
    coalesce(nullif(p_entry ->> 'debit', '')::numeric, 0),
    coalesce(nullif(p_entry ->> 'credit', '')::numeric, 0),
    coalesce(nullif(p_entry ->> 'balance', '')::numeric, 0),
    coalesce(nullif(p_entry ->> 'created_at', '')::timestamptz, clock_timestamp()),
    v_updated,
    coalesce((p_entry ->> 'deleted')::boolean, false),
    coalesce(p_entry ->> 'updated_by', auth.uid()::text)
  )
  ON CONFLICT (id) DO UPDATE SET
    account_id = EXCLUDED.account_id,
    entry_date = EXCLUDED.entry_date,
    voucher_no = EXCLUDED.voucher_no,
    entry_type = EXCLUDED.entry_type,
    description = EXCLUDED.description,
    debit = EXCLUDED.debit,
    credit = EXCLUDED.credit,
    balance = EXCLUDED.balance,
    updated_at = EXCLUDED.updated_at,
    deleted = EXCLUDED.deleted,
    updated_by = EXCLUDED.updated_by
  WHERE public.ledger_entries.updated_at <= EXCLUDED.updated_at
  RETURNING * INTO v_row;

  IF FOUND THEN
    PERFORM public._recalculate_account_balance(v_account_id);
    SELECT * INTO v_row FROM public.ledger_entries WHERE id = p_entry ->> 'id';
  ELSE
    SELECT * INTO v_row FROM public.ledger_entries WHERE id = p_entry ->> 'id';
  END IF;
  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public._apply_shared_stock_delta(
  p_kind text,
  p_old_items jsonb,
  p_new_items jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row jsonb;
  v_key text;
  v_qty numeric;
  v_effect numeric;
  v_deltas jsonb := '{}'::jsonb;
  v_product_id text;
  v_delta numeric;
  v_is_old boolean;
  v_item record;
BEGIN
  FOR v_item IN
    SELECT value, true AS is_old FROM jsonb_array_elements(coalesce(p_old_items, '[]'::jsonb))
    UNION ALL
    SELECT value, false AS is_old FROM jsonb_array_elements(coalesce(p_new_items, '[]'::jsonb))
  LOOP
    v_row := v_item.value;
    v_is_old := v_item.is_old;
    v_key := coalesce(
      nullif(public._shared_field(v_row, 'productId', 'product_id'), ''),
      nullif(public._shared_field(v_row, 'productCode', 'product_code'), '')
    );
    IF v_key IS NULL THEN
      CONTINUE;
    END IF;

    IF p_kind = 'sale' THEN
      v_qty := coalesce(nullif(public._shared_field(v_row, 'totalQty', 'total_qty'), '')::numeric,
        coalesce(nullif(public._shared_field(v_row, 'packQty', 'pack_qty'), '')::numeric, 0)
        * coalesce(nullif(public._shared_field(v_row, 'packSize', 'pack_size'), '')::numeric, 1)
        + coalesce(nullif(public._shared_field(v_row, 'unitQty', 'unit_qty'), '')::numeric, 0));
      v_effect := -v_qty;
    ELSIF p_kind = 'purchase' THEN
      v_qty :=
        coalesce(nullif(public._shared_field(v_row, 'packQty', 'pack_qty'), '')::numeric, 0)
        * coalesce(nullif(public._shared_field(v_row, 'packSize', 'pack_size'), '')::numeric, 1)
        + coalesce(nullif(public._shared_field(v_row, 'unitQty', 'unit_qty'), '')::numeric, 0)
        + coalesce(nullif(public._shared_field(v_row, 'bonus', 'bonus'), '')::numeric, 0);
      v_effect := v_qty;
    ELSE
      v_qty := coalesce(nullif(public._shared_field(v_row, 'totalQty', 'total_qty'), '')::numeric,
        coalesce(nullif(public._shared_field(v_row, 'packQty', 'pack_qty'), '')::numeric, 0)
        * coalesce(nullif(public._shared_field(v_row, 'packSize', 'pack_size'), '')::numeric, 1)
        + coalesce(nullif(public._shared_field(v_row, 'unitQty', 'unit_qty'), '')::numeric, 0));
      v_effect := v_qty;
    END IF;

    IF v_row ? 'deleted' AND (v_row ->> 'deleted')::boolean THEN
      v_effect := 0;
    END IF;
    IF p_kind = 'sale'
       AND coalesce(public._shared_field(v_row, 'billStatus', 'bill_status'), '') = 'Estimated' THEN
      v_effect := 0;
    END IF;

    v_delta := coalesce((v_deltas ->> v_key)::numeric, 0);
    IF v_is_old THEN
      v_delta := v_delta - v_effect;
    ELSE
      v_delta := v_delta + v_effect;
    END IF;
    v_deltas := jsonb_set(v_deltas, ARRAY[v_key], to_jsonb(v_delta), true);
  END LOOP;

  FOR v_key, v_delta IN
    SELECT key, value::numeric FROM jsonb_each_text(v_deltas)
  LOOP
    IF v_delta = 0 THEN
      CONTINUE;
    END IF;
    SELECT id INTO v_product_id
    FROM public.products
    WHERE id = v_key OR barcode = v_key
    ORDER BY (id = v_key) DESC
    LIMIT 1
    FOR UPDATE;
    IF v_product_id IS NULL THEN
      RAISE EXCEPTION 'Product % was not found while updating stock', v_key;
    END IF;
    UPDATE public.products
    SET stock_qty = stock_qty + v_delta,
        updated_at = clock_timestamp()
    WHERE id = v_product_id;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public._write_shared_transaction_ledger(
  p_kind text,
  p_row jsonb,
  p_deleted boolean
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id text := p_row ->> 'id';
  v_party text := coalesce(public._shared_field(p_row, 'partyId', 'party_id'), '');
  v_date date := coalesce(
    nullif(public._shared_field(p_row, 'entryDate', 'entry_date'), '')::date,
    current_date
  );
  v_created timestamptz := coalesce(
    nullif(public._shared_field(p_row, 'createdAt', 'created_at'), '')::timestamptz,
    clock_timestamp()
  );
  v_type text;
  v_voucher text;
  v_description text;
  v_debit numeric := 0;
  v_credit numeric := 0;
  v_deleted boolean := p_deleted;
BEGIN
  IF v_party = '' OR v_party = 'walk-in' THEN
    UPDATE public.ledger_entries
    SET deleted = true, updated_at = clock_timestamp(), updated_by = auth.uid()::text
    WHERE id = v_id;
    RETURN NULL;
  END IF;

  IF p_kind = 'sale' THEN
    v_type := 'Sale Bill';
    v_voucher := public._shared_field(p_row, 'voucherNo', 'voucher_no');
    v_description := coalesce(public._shared_field(p_row, 'description', 'description'), 'Sale');
    v_debit := coalesce(nullif(public._shared_field(p_row, 'netAmount', 'net_amount'), '')::numeric, 0);
    v_credit := coalesce(nullif(public._shared_field(p_row, 'paidAmount', 'paid_amount'), '')::numeric, 0);
    v_deleted := v_deleted OR public._shared_field(p_row, 'billStatus', 'bill_status') = 'Estimated';
  ELSIF p_kind = 'purchase' THEN
    v_type := 'Purchase Bill';
    v_voucher := public._shared_field(p_row, 'voucherNo', 'voucher_no');
    v_description := coalesce(public._shared_field(p_row, 'description', 'description'), 'Purchase');
    IF lower(coalesce(public._shared_field(p_row, 'paymentType', 'payment_type'), 'Credit')) <> 'cash' THEN
      v_credit := coalesce(nullif(public._shared_field(p_row, 'grandTotal', 'grand_total'), '')::numeric, 0);
    END IF;
  ELSE
    v_type := 'Sale Return';
    v_voucher := public._shared_field(p_row, 'returnNo', 'return_no');
    v_description := coalesce(public._shared_field(p_row, 'description', 'description'), 'Sales return');
    IF lower(coalesce(public._shared_field(p_row, 'refundMode', 'refund_mode'), 'Credit')) = 'credit' THEN
      v_credit := coalesce(nullif(public._shared_field(p_row, 'totalAmount', 'total_amount'), '')::numeric, 0);
    END IF;
  END IF;

  INSERT INTO public.ledger_entries (
    id, account_id, entry_date, voucher_no, entry_type, description,
    debit, credit, balance, created_at, updated_at, deleted, updated_by
  )
  VALUES (
    v_id, v_party, v_date, coalesce(v_voucher, ''), v_type, coalesce(v_description, ''),
    v_debit, v_credit, 0, v_created, clock_timestamp(), v_deleted, auth.uid()::text
  )
  ON CONFLICT (id) DO UPDATE SET
    account_id = EXCLUDED.account_id,
    entry_date = EXCLUDED.entry_date,
    voucher_no = EXCLUDED.voucher_no,
    entry_type = EXCLUDED.entry_type,
    description = EXCLUDED.description,
    debit = EXCLUDED.debit,
    credit = EXCLUDED.credit,
    updated_at = EXCLUDED.updated_at,
    deleted = EXCLUDED.deleted,
    updated_by = EXCLUDED.updated_by;

  RETURN v_party;
END;
$$;

DROP FUNCTION IF EXISTS public.save_shared_transaction(
  text, jsonb, jsonb, timestamptz, boolean
);

CREATE OR REPLACE FUNCTION public.save_shared_transaction(
  p_kind text,
  p_payload jsonb,
  p_items jsonb DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL,
  p_deleted boolean DEFAULT false,
  p_sync_stock boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kind text := lower(trim(p_kind));
  v_table text;
  v_items_table text;
  v_fk text;
  v_id text := coalesce(nullif(p_payload ->> 'id', ''), gen_random_uuid()::text);
  v_existing jsonb;
  v_result jsonb;
  v_old_items jsonb := '[]'::jsonb;
  v_stock_old_items jsonb := '[]'::jsonb;
  v_new_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_stock_new_items jsonb := '[]'::jsonb;
  v_old_party text;
  v_new_party text;
  v_ledger_party text;
  v_item jsonb;
BEGIN
  IF NOT public.is_accounts_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  CASE v_kind
    WHEN 'sale' THEN
      v_table := 'sales'; v_items_table := 'sale_items'; v_fk := 'saleId';
    WHEN 'purchase' THEN
      v_table := 'purchases'; v_items_table := 'purchase_items'; v_fk := 'purchaseId';
    WHEN 'return' THEN
      v_table := 'sales_returns'; v_items_table := 'sale_return_items'; v_fk := 'returnId';
    ELSE
      RAISE EXCEPTION 'Transaction kind must be sale, purchase, or return';
  END CASE;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Transaction items must be a JSON array';
  END IF;

  EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id = $1 FOR UPDATE', v_table)
    INTO v_existing USING v_id;
  IF v_existing IS NOT NULL THEN
    IF p_expected_updated_at IS NOT NULL
       AND (v_existing ->> 'updated_at')::timestamptz IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Transaction changed elsewhere; refresh before saving'
        USING ERRCODE = '40001';
    END IF;
    IF p_expected_updated_at IS NULL
       AND nullif(p_payload ->> 'updated_at', '') IS NOT NULL
       AND (v_existing ->> 'updated_at')::timestamptz
           > (p_payload ->> 'updated_at')::timestamptz THEN
      RAISE EXCEPTION 'A newer transaction version already exists'
        USING ERRCODE = '40001';
    END IF;

    v_old_party := coalesce(public._shared_field(v_existing, 'partyId', 'party_id'), '');
    EXECUTE format(
      'SELECT coalesce(jsonb_agg(to_jsonb(i)), ''[]''::jsonb) FROM public.%I i WHERE i.%I::text = $1',
      v_items_table, v_fk
    ) INTO v_old_items USING v_id;
    IF NOT coalesce((v_existing ->> 'deleted')::boolean, false)
       AND NOT (
         v_kind = 'sale'
         AND public._shared_field(v_existing, 'billStatus', 'bill_status') = 'Estimated'
       ) THEN
      v_stock_old_items := v_old_items;
    END IF;
  END IF;

  v_new_party := coalesce(
    public._shared_field(p_payload, 'partyId', 'party_id'),
    v_old_party,
    ''
  );
  IF NOT p_deleted AND v_new_party <> '' AND v_new_party <> 'walk-in'
     AND NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = v_new_party AND NOT deleted) THEN
    RAISE EXCEPTION 'Account % was not found or is deleted', v_new_party;
  END IF;

  IF p_deleted THEN
    v_new_items := '[]'::jsonb;
  ELSIF p_items IS NULL THEN
    v_new_items := v_old_items;
  END IF;
  v_result := public._upsert_shared_row(
    v_table,
    p_payload || jsonb_build_object(
      'id', v_id,
      'updated_at', clock_timestamp(),
      'deleted', p_deleted,
      'updated_by', auth.uid()::text
    )
  );
  IF NOT p_deleted
     AND NOT (
       v_kind = 'sale'
       AND public._shared_field(v_result, 'billStatus', 'bill_status') = 'Estimated'
     ) THEN
    v_stock_new_items := v_new_items;
  END IF;

  IF p_items IS NOT NULL AND NOT p_deleted THEN
    EXECUTE format('DELETE FROM public.%I WHERE %I::text = $1', v_items_table, v_fk)
      USING v_id;
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
      v_item := v_item || jsonb_build_object(v_fk, v_id);
      IF nullif(v_item ->> 'id', '') IS NULL THEN
        v_item := v_item || jsonb_build_object('id', gen_random_uuid()::text);
      END IF;
      PERFORM public._upsert_shared_row(v_items_table, v_item);
    END LOOP;
  END IF;

  IF p_sync_stock AND (p_items IS NOT NULL OR p_deleted) THEN
    PERFORM public._apply_shared_stock_delta(v_kind, v_stock_old_items, v_stock_new_items);
  END IF;

  v_ledger_party := public._write_shared_transaction_ledger(v_kind, v_result, p_deleted);
  IF v_old_party IS NOT NULL AND v_old_party <> '' AND v_old_party <> v_new_party THEN
    PERFORM public._recalculate_account_balance(v_old_party);
  END IF;
  IF v_ledger_party IS NOT NULL THEN
    PERFORM public._recalculate_account_balance(v_ledger_party);
  END IF;

  RETURN v_result;
END;
$$;

DO $$
DECLARE
  table_name text;
  target_tables text[] := ARRAY[
    'accounts', 'ledger_entries', 'cpv', 'crv',
    'sales', 'purchases', 'sales_returns',
    'sale_items', 'purchase_items', 'sale_return_items', 'products'
  ];
BEGIN
  FOREACH table_name IN ARRAY target_tables LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables AS publication_tables
      WHERE publication_tables.pubname = 'supabase_realtime'
        AND publication_tables.schemaname = 'public'
        AND publication_tables.tablename = table_name
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.next_account_voucher_no(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_account_voucher_no(text) TO authenticated;
REVOKE ALL ON FUNCTION public._shared_field(jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._upsert_shared_row(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._recalculate_account_balance(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._apply_shared_stock_delta(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._write_shared_transaction_ledger(text, jsonb, boolean) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.save_shared_account(jsonb, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_shared_account(jsonb, timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.save_shared_voucher(text, jsonb, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_shared_voucher(text, jsonb, timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.delete_shared_voucher(text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_shared_voucher(text, text, timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.upsert_shared_ledger_entry(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_shared_ledger_entry(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.save_shared_transaction(text, jsonb, jsonb, timestamptz, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_shared_transaction(text, jsonb, jsonb, timestamptz, boolean, boolean) TO authenticated;
