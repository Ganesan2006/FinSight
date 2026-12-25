-- FinSight Super App Migration:
-- 1. Idempotently ensure profiles columns (theme, onboarding, AI consent, biometric lock, privacy).
-- 2. Upgrade transactions (merchant, tags, status, is_recurring, attachment_note) and pending-safe balance RPC.
-- 3. Add 'etf' investment type, bill previous_amount price-change tracking, net_worth_snapshots, and security_audit_logs.
-- 4. Notify PostgREST to reload schema cache so newly added columns take effect immediately.

-- 1. Profiles completeness & privacy/consent flags
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS phone_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'dark',
  ADD COLUMN IF NOT EXISTS monthly_income NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS monthly_income_currency TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ai_assistant_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS biometric_lock_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS privacy_hide_balances BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Investment types: add 'etf'
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'investment_type') THEN
    ALTER TYPE public.investment_type ADD VALUE IF NOT EXISTS 'etf';
  END IF;
END
$$;

-- 3. Transactions enrichment (merchant, tags, pending/completed status, recurring flag, attachment note)
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS merchant TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed',
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS attachment_note TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'transactions_status_check'
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_status_check CHECK (status IN ('completed', 'pending'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_transactions_user_status_date
  ON public.transactions(user_id, status, date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_user_merchant
  ON public.transactions(user_id, merchant) WHERE merchant <> '';

-- 4. Subscription price-change tracking on bills
ALTER TABLE public.bills
  ADD COLUMN IF NOT EXISTS previous_amount NUMERIC(15,2);

-- 5. Security audit logs (RLS-protected, user-scoped)
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own audit logs" ON public.security_audit_logs;
CREATE POLICY "Users can view own audit logs"
  ON public.security_audit_logs FOR SELECT
  USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_user_date
  ON public.security_audit_logs(user_id, created_at DESC);

-- 6. Historical Net Worth snapshots (RLS-protected, user-scoped)
CREATE TABLE IF NOT EXISTS public.net_worth_snapshots (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  snapshot_date DATE NOT NULL DEFAULT CURRENT_DATE,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  total_assets NUMERIC(15,2) NOT NULL DEFAULT 0,
  total_liabilities NUMERIC(15,2) NOT NULL DEFAULT 0,
  net_worth NUMERIC(15,2) NOT NULL DEFAULT 0,
  breakdown JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, snapshot_date)
);
ALTER TABLE public.net_worth_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can CRUD own net worth snapshots" ON public.net_worth_snapshots;
CREATE POLICY "Users can CRUD own net worth snapshots"
  ON public.net_worth_snapshots FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_net_worth_snapshots_user_date
  ON public.net_worth_snapshots(user_id, snapshot_date DESC);

-- 7. Update mutate_financial_transaction to support pending status, merchant, tags, is_recurring, attachment_note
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
  next_status TEXT;
  next_merchant TEXT;
  next_tags TEXT[];
  next_is_recurring BOOLEAN;
  next_attachment_note TEXT;
BEGIN
  IF p_user_id IS NULL OR p_action NOT IN ('create', 'update', 'delete') THEN
    RAISE EXCEPTION 'Invalid transaction operation';
  END IF;

  IF p_action IN ('update', 'delete') THEN
    SELECT * INTO old_row FROM public.transactions
      WHERE id = p_transaction_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Transaction was not found'; END IF;

    -- Only reverse balance impact if the old transaction was completed
    IF COALESCE(old_row.status, 'completed') = 'completed' THEN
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
  next_status := COALESCE(NULLIF(p_row->>'status', ''), 'completed');
  IF next_status NOT IN ('completed', 'pending') THEN
    RAISE EXCEPTION 'Choose a valid transaction status';
  END IF;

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

  next_merchant := LEFT(COALESCE(NULLIF(BTRIM(p_row->>'merchant'), ''), ''), 120);
  next_is_recurring := COALESCE((p_row->>'is_recurring')::BOOLEAN, FALSE);
  next_attachment_note := LEFT(COALESCE(p_row->>'attachment_note', ''), 500);
  IF p_row ? 'tags' AND jsonb_typeof(p_row->'tags') = 'array' THEN
    SELECT COALESCE(ARRAY_AGG(LEFT(BTRIM(val), 40)), '{}')
    INTO next_tags
    FROM jsonb_array_elements_text(p_row->'tags') AS val
    WHERE BTRIM(val) <> '';
  ELSE
    next_tags := '{}';
  END IF;

  IF p_action = 'create' THEN
    INSERT INTO public.transactions (
      user_id, account_id, to_account_id, type, amount, currency, to_amount, to_currency, exchange_rate,
      category, description, note, date, source, merchant, tags, status, is_recurring, attachment_note
    )
    VALUES (
      p_user_id, source_id, destination_id, kind_value, amount_value, currency_value, destination_amount, destination_currency,
      exchange_rate_value, COALESCE(NULLIF(p_row->>'category', ''), 'Other'),
      COALESCE(NULLIF(p_row->>'description', ''), ''), COALESCE(p_row->>'note', ''), (p_row->>'date')::DATE,
      COALESCE(NULLIF(p_row->>'source', ''), 'manual'),
      next_merchant, COALESCE(next_tags, '{}'), next_status, next_is_recurring, next_attachment_note
    )
    RETURNING * INTO result_row;
  ELSE
    UPDATE public.transactions SET
      account_id = source_id,
      to_account_id = destination_id,
      type = kind_value,
      amount = amount_value,
      currency = currency_value,
      to_amount = destination_amount,
      to_currency = destination_currency,
      exchange_rate = exchange_rate_value,
      category = COALESCE(NULLIF(p_row->>'category', ''), 'Other'),
      description = COALESCE(p_row->>'description', ''),
      note = COALESCE(p_row->>'note', ''),
      date = (p_row->>'date')::DATE,
      merchant = next_merchant,
      tags = COALESCE(next_tags, '{}'),
      status = next_status,
      is_recurring = next_is_recurring,
      attachment_note = next_attachment_note,
      updated_at = NOW()
    WHERE id = p_transaction_id AND user_id = p_user_id
    RETURNING * INTO result_row;
  END IF;

  -- Only apply balance impact when the resulting transaction is completed
  IF next_status = 'completed' THEN
    IF kind_value = 'income' THEN
      UPDATE public.accounts SET balance = balance + amount_value WHERE id = source_id AND user_id = p_user_id;
    ELSIF kind_value = 'expense' THEN
      UPDATE public.accounts SET balance = balance - amount_value WHERE id = source_id AND user_id = p_user_id;
    ELSE
      UPDATE public.accounts SET balance = balance - amount_value WHERE id = source_id AND user_id = p_user_id;
      UPDATE public.accounts SET balance = balance + destination_amount WHERE id = destination_id AND user_id = p_user_id;
    END IF;
  END IF;

  RETURN result_row;
END;
$$;
REVOKE ALL ON FUNCTION public.mutate_financial_transaction(UUID, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mutate_financial_transaction(UUID, UUID, TEXT, JSONB) TO service_role;

-- Reload PostgREST schema cache so newly added columns are immediately visible
NOTIFY pgrst, 'reload schema';
