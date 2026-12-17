-- Production hardening:
-- 1. Atomic goal creation with plan-limit advisory lock.
-- 2. Clear exchange_rate when a transfer is edited into income/expense.
-- 3. Align commit_reviewed_sms_transaction_v2 with unlimited account plans.
-- 4. Drop superseded v1 SMS transaction RPCs.

CREATE OR REPLACE FUNCTION public.create_limited_goal(
  p_user_id UUID,
  p_name TEXT,
  p_target_amount NUMERIC,
  p_current_amount NUMERIC,
  p_currency TEXT,
  p_target_date DATE,
  p_priority public.goal_priority
)
RETURNS public.goals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  plan_name TEXT;
  goal_limit INTEGER;
  goal_count INTEGER;
  created_goal public.goals;
BEGIN
  IF p_user_id IS NULL OR NULLIF(BTRIM(p_name), '') IS NULL OR p_target_amount IS NULL OR p_target_amount <= 0
    OR p_current_amount IS NULL OR p_current_amount < 0 OR p_currency !~ '^[A-Z]{3}$' OR p_target_date IS NULL THEN
    RAISE EXCEPTION 'Enter valid goal details';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::TEXT || ':goal_limit', 3));
  SELECT COALESCE((SELECT s.plan FROM public.subscriptions s WHERE s.user_id = p_user_id), 'free') INTO plan_name;
  goal_limit := CASE plan_name WHEN 'free' THEN 3 WHEN 'plus' THEN 20 ELSE NULL END;
  IF goal_limit IS NOT NULL THEN
    SELECT COUNT(*) INTO goal_count FROM public.goals WHERE user_id = p_user_id;
    IF goal_count >= goal_limit THEN
      RAISE EXCEPTION 'PLAN_LIMIT_REACHED:%', goal_limit;
    END IF;
  END IF;

  INSERT INTO public.goals (user_id, name, target_amount, current_amount, currency, target_date, priority)
  VALUES (p_user_id, BTRIM(LEFT(p_name, 100)), p_target_amount, p_current_amount, p_currency, p_target_date, COALESCE(p_priority, 'important'))
  RETURNING * INTO created_goal;

  RETURN created_goal;
END;
$$;
REVOKE ALL ON FUNCTION public.create_limited_goal(UUID, TEXT, NUMERIC, NUMERIC, TEXT, DATE, public.goal_priority) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_limited_goal(UUID, TEXT, NUMERIC, NUMERIC, TEXT, DATE, public.goal_priority) TO service_role;

CREATE OR REPLACE FUNCTION public.mutate_financial_transaction(
  p_user_id UUID,
  p_transaction_id UUID,
  p_action TEXT,
  p_row JSONB DEFAULT NULL
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  old_row public.transactions;
  result_row public.transactions;
  source_account public.accounts;
  destination_account public.accounts;
  source_id UUID;
  destination_id UUID;
  amount_value NUMERIC(15,4);
  destination_amount NUMERIC(15,4);
  currency_value TEXT;
  destination_currency TEXT;
  exchange_rate_value NUMERIC(20,10);
  kind_value public.transaction_type;
BEGIN
  IF p_user_id IS NULL OR p_action NOT IN ('create', 'update', 'delete') THEN
    RAISE EXCEPTION 'Invalid transaction operation';
  END IF;
  IF p_action IN ('update', 'delete') THEN
    SELECT * INTO old_row FROM public.transactions
      WHERE id = p_transaction_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Transaction was not found'; END IF;
    IF old_row.type = 'income' THEN
      UPDATE public.accounts SET balance = balance - old_row.amount WHERE id = old_row.account_id AND user_id = p_user_id;
    ELSIF old_row.type = 'expense' THEN
      UPDATE public.accounts SET balance = balance + old_row.amount WHERE id = old_row.account_id AND user_id = p_user_id;
    ELSE
      UPDATE public.accounts SET balance = balance + old_row.amount WHERE id = old_row.account_id AND user_id = p_user_id;
      IF old_row.to_account_id IS NOT NULL THEN
        UPDATE public.accounts SET balance = balance - COALESCE(old_row.to_amount, old_row.amount) WHERE id = old_row.to_account_id AND user_id = p_user_id;
      END IF;
    END IF;
    IF p_action = 'delete' THEN
      DELETE FROM public.transactions WHERE id = old_row.id AND user_id = p_user_id;
      RETURN old_row;
    END IF;
  END IF;
  IF p_row IS NULL THEN RAISE EXCEPTION 'Transaction details are required'; END IF;
  source_id := NULLIF(p_row->>'account_id', '')::UUID;
  destination_id := NULLIF(p_row->>'to_account_id', '')::UUID;
  amount_value := NULLIF(p_row->>'amount', '')::NUMERIC;
  kind_value := (p_row->>'type')::public.transaction_type;
  IF source_id IS NULL OR amount_value IS NULL OR amount_value <= 0 OR p_row->>'date' IS NULL THEN
    RAISE EXCEPTION 'Enter a valid account, amount, and date';
  END IF;
  SELECT * INTO source_account FROM public.accounts WHERE id = source_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an account that belongs to this profile'; END IF;
  currency_value := COALESCE(NULLIF(p_row->>'currency', ''), source_account.currency);
  IF currency_value <> source_account.currency THEN RAISE EXCEPTION 'Transaction currency must match its account'; END IF;
  IF kind_value = 'transfer' THEN
    IF destination_id IS NULL OR destination_id = source_id THEN RAISE EXCEPTION 'Choose a different destination account'; END IF;
    SELECT * INTO destination_account FROM public.accounts WHERE id = destination_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose a destination account that belongs to this profile'; END IF;
    destination_currency := destination_account.currency;
    destination_amount := COALESCE(NULLIF(p_row->>'to_amount', '')::NUMERIC, amount_value);
    IF destination_amount <= 0 THEN RAISE EXCEPTION 'Enter a positive amount received'; END IF;
    IF destination_currency = currency_value THEN
      destination_amount := amount_value;
      exchange_rate_value := NULL;
    ELSE
      exchange_rate_value := NULLIF(p_row->>'exchange_rate', '')::NUMERIC;
      IF COALESCE(exchange_rate_value, 0) <= 0 THEN
        RAISE EXCEPTION 'Enter the exchange rate for this cross-currency transfer';
      END IF;
    END IF;
  ELSE
    destination_id := NULL;
    destination_amount := NULL;
    destination_currency := NULL;
    exchange_rate_value := NULL;
  END IF;

  IF p_action = 'create' THEN
    INSERT INTO public.transactions (user_id, account_id, to_account_id, type, amount, currency, to_amount, to_currency, exchange_rate, category, description, note, date, source)
    VALUES (p_user_id, source_id, destination_id, kind_value, amount_value, currency_value, destination_amount, destination_currency,
      exchange_rate_value, COALESCE(NULLIF(p_row->>'category', ''), 'Other'),
      COALESCE(NULLIF(p_row->>'description', ''), ''), COALESCE(p_row->>'note', ''), (p_row->>'date')::DATE,
      COALESCE(NULLIF(p_row->>'source', ''), 'manual'))
    RETURNING * INTO result_row;
  ELSE
    UPDATE public.transactions SET account_id = source_id, to_account_id = destination_id, type = kind_value,
      amount = amount_value, currency = currency_value, to_amount = destination_amount, to_currency = destination_currency,
      exchange_rate = exchange_rate_value,
      category = COALESCE(NULLIF(p_row->>'category', ''), 'Other'), description = COALESCE(p_row->>'description', ''),
      note = COALESCE(p_row->>'note', ''), date = (p_row->>'date')::DATE, updated_at = NOW()
    WHERE id = p_transaction_id AND user_id = p_user_id RETURNING * INTO result_row;
  END IF;

  IF kind_value = 'income' THEN
    UPDATE public.accounts SET balance = balance + amount_value WHERE id = source_id AND user_id = p_user_id;
  ELSIF kind_value = 'expense' THEN
    UPDATE public.accounts SET balance = balance - amount_value WHERE id = source_id AND user_id = p_user_id;
  ELSE
    UPDATE public.accounts SET balance = balance - amount_value WHERE id = source_id AND user_id = p_user_id;
    UPDATE public.accounts SET balance = balance + destination_amount WHERE id = destination_id AND user_id = p_user_id;
  END IF;
  RETURN result_row;
END;
$$;
REVOKE ALL ON FUNCTION public.mutate_financial_transaction(UUID, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mutate_financial_transaction(UUID, UUID, TEXT, JSONB) TO service_role;

-- Keep v2 callable without enforcing legacy 3/10 account caps when v3 delegates to it.
CREATE OR REPLACE FUNCTION public.commit_reviewed_sms_transaction_v2(
  p_user_id UUID,
  p_fingerprint TEXT,
  p_account_id UUID,
  p_amount NUMERIC,
  p_currency TEXT,
  p_type public.transaction_type,
  p_category TEXT,
  p_description TEXT,
  p_date DATE,
  p_institution_name TEXT,
  p_account_mask TEXT,
  p_instrument_type TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  account_row public.accounts;
  transaction_row public.transactions;
  account_kind public.account_type;
  account_digits TEXT;
  last_four TEXT;
  institution TEXT;
  match_count INTEGER;
  was_created BOOLEAN := FALSE;
BEGIN
  IF p_user_id IS NULL OR p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$'
    OR p_amount IS NULL OR p_amount <= 0 OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$'
    OR p_type IS NULL OR p_type NOT IN ('income', 'expense') OR p_date IS NULL
    OR p_instrument_type IS NULL OR p_instrument_type NOT IN ('bank', 'credit', 'cash') THEN
    RAISE EXCEPTION 'Invalid reviewed SMS transaction';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::TEXT || ':' || p_fingerprint, 0));
  SELECT * INTO transaction_row FROM public.transactions
    WHERE user_id = p_user_id AND sms_fingerprint = p_fingerprint LIMIT 1;
  IF FOUND THEN
    SELECT * INTO account_row FROM public.accounts
      WHERE id = transaction_row.account_id AND user_id = p_user_id;
    RETURN jsonb_build_object('duplicate', TRUE, 'transaction', to_jsonb(transaction_row), 'account', to_jsonb(account_row), 'account_created', FALSE);
  END IF;

  institution := NULLIF(BTRIM(LEFT(COALESCE(p_institution_name, ''), 100)), '');
  account_digits := RIGHT(REGEXP_REPLACE(COALESCE(p_account_mask, ''), '[^0-9]', '', 'g'), 4);
  last_four := CASE WHEN LENGTH(account_digits) = 4 THEN account_digits ELSE NULL END;
  account_kind := CASE WHEN p_instrument_type = 'credit' THEN 'credit'::public.account_type
                       WHEN p_instrument_type = 'cash' THEN 'cash'::public.account_type
                       ELSE 'bank'::public.account_type END;

  IF p_account_id IS NOT NULL THEN
    SELECT * INTO account_row FROM public.accounts
      WHERE id = p_account_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose an account that belongs to this profile'; END IF;
    IF account_row.currency <> p_currency THEN RAISE EXCEPTION 'SMS transaction currency must match the selected account'; END IF;
    IF account_row.type <> account_kind THEN RAISE EXCEPTION 'SMS instrument type must match the selected account'; END IF;
    IF last_four IS NOT NULL AND account_row.account_mask IS NOT NULL AND account_row.account_mask <> last_four THEN
      RAISE EXCEPTION 'The SMS account suffix does not match the selected account';
    END IF;
  ELSE
    IF last_four IS NULL THEN
      RAISE EXCEPTION 'Choose an existing account because this SMS has no safe account suffix';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(
      p_user_id::TEXT || ':' || p_currency || ':' || account_kind::TEXT || ':' || last_four, 1));
    SELECT COUNT(*) INTO match_count FROM public.accounts a
      WHERE a.user_id = p_user_id AND a.currency = p_currency AND a.type = account_kind
        AND a.account_mask = last_four
        AND (institution IS NULL OR a.institution_name IS NULL
          OR LOWER(a.institution_name) = LOWER(institution)
          OR POSITION(LOWER(institution) IN LOWER(a.institution_name)) > 0
          OR POSITION(LOWER(a.institution_name) IN LOWER(institution)) > 0);
    IF match_count > 1 THEN RAISE EXCEPTION 'More than one account matches this SMS; choose the account manually'; END IF;
    IF match_count = 1 THEN
      SELECT * INTO account_row FROM public.accounts a
        WHERE a.user_id = p_user_id AND a.currency = p_currency AND a.type = account_kind
          AND a.account_mask = last_four
          AND (institution IS NULL OR a.institution_name IS NULL
            OR LOWER(a.institution_name) = LOWER(institution)
            OR POSITION(LOWER(institution) IN LOWER(a.institution_name)) > 0
            OR POSITION(LOWER(a.institution_name) IN LOWER(institution)) > 0)
        ORDER BY a.created_at LIMIT 1 FOR UPDATE;
    ELSE
      INSERT INTO public.accounts (user_id, name, type, balance, currency, institution_name, account_mask)
      VALUES (
        p_user_id,
        COALESCE(institution, CASE WHEN account_kind = 'credit' THEN 'Credit card'
                                  WHEN account_kind = 'cash' THEN 'Cash account'
                                  ELSE 'Bank account' END),
        account_kind, 0, p_currency, institution, last_four
      ) RETURNING * INTO account_row;
      was_created := TRUE;
    END IF;
  END IF;

  IF (account_row.account_mask IS NULL AND last_four IS NOT NULL)
    OR (account_row.institution_name IS NULL AND institution IS NOT NULL) THEN
    UPDATE public.accounts SET
      account_mask = COALESCE(account_mask, last_four),
      institution_name = COALESCE(institution_name, institution),
      updated_at = NOW()
    WHERE id = account_row.id AND user_id = p_user_id
    RETURNING * INTO account_row;
  END IF;

  INSERT INTO public.transactions (
    user_id, account_id, type, amount, currency, category, description, note, date, source, sms_fingerprint
  ) VALUES (
    p_user_id, account_row.id, p_type, p_amount, p_currency,
    COALESCE(NULLIF(p_category, ''), 'Other'), COALESCE(NULLIF(p_description, ''), 'SMS transaction'),
    'Reviewed and imported by the user', p_date, 'sms', p_fingerprint
  ) ON CONFLICT (user_id, sms_fingerprint) WHERE sms_fingerprint IS NOT NULL DO NOTHING
  RETURNING * INTO transaction_row;

  IF NOT FOUND THEN
    IF was_created THEN
      DELETE FROM public.accounts WHERE id = account_row.id AND user_id = p_user_id;
      was_created := FALSE;
      account_row := NULL;
    END IF;
    RETURN jsonb_build_object('duplicate', TRUE, 'transaction', NULL, 'account', to_jsonb(account_row), 'account_created', was_created);
  END IF;

  UPDATE public.accounts SET balance = balance + CASE WHEN p_type = 'income' THEN p_amount ELSE -p_amount END,
    updated_at = NOW() WHERE id = account_row.id AND user_id = p_user_id;
  SELECT * INTO account_row FROM public.accounts WHERE id = account_row.id;
  RETURN jsonb_build_object('duplicate', FALSE, 'transaction', to_jsonb(transaction_row), 'account', to_jsonb(account_row), 'account_created', was_created);
END;
$$;
REVOKE ALL ON FUNCTION public.commit_reviewed_sms_transaction_v2(UUID, TEXT, UUID, NUMERIC, TEXT, public.transaction_type, TEXT, TEXT, DATE, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_reviewed_sms_transaction_v2(UUID, TEXT, UUID, NUMERIC, TEXT, public.transaction_type, TEXT, TEXT, DATE, TEXT, TEXT, TEXT) TO service_role;

DROP FUNCTION IF EXISTS public.insert_sms_transaction(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, DATE);
DROP FUNCTION IF EXISTS public.commit_reviewed_sms_transaction(UUID, TEXT, UUID, NUMERIC, TEXT, public.transaction_type, TEXT, TEXT, DATE);
