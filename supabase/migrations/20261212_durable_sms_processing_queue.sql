-- Durable, resumable SMS parsing queue.
-- The SMS service uses the service role; the mobile app cannot read raw SMS rows.
-- Raw message text is retained only while queued/retrying and should be cleared
-- after successful extraction or after the retry-retention period expires.

CREATE TABLE IF NOT EXISTS public.sms_processing_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'review_ready', 'partial', 'failed', 'cancelled')),
  total_messages INTEGER NOT NULL DEFAULT 0 CHECK (total_messages >= 0),
  filtered_messages INTEGER NOT NULL DEFAULT 0 CHECK (filtered_messages >= 0),
  processed_messages INTEGER NOT NULL DEFAULT 0 CHECK (processed_messages >= 0),
  failed_messages INTEGER NOT NULL DEFAULT 0 CHECK (failed_messages >= 0),
  ignored_messages INTEGER NOT NULL DEFAULT 0 CHECK (ignored_messages >= 0),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  last_error TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delete_after TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days')
);

CREATE TABLE IF NOT EXISTS public.sms_processing_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.sms_processing_jobs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  source_message_id TEXT NOT NULL,
  sender TEXT NOT NULL DEFAULT '',
  -- Null this value immediately after successful extraction. It exists only to
  -- allow retry after provider/network failure and must never reach client APIs.
  sms_body TEXT,
  message_timestamp TIMESTAMPTZ NOT NULL,
  timezone_offset_minutes SMALLINT NOT NULL DEFAULT 0
    CHECK (timezone_offset_minutes BETWEEN -720 AND 840),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'review_ready', 'ignored', 'duplicate', 'retryable', 'failed')),
  extracted_candidate JSONB,
  token_estimate INTEGER CHECK (token_estimate IS NULL OR token_estimate >= 0),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  last_error_code TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delete_after TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  UNIQUE (job_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_sms_jobs_user_recent
  ON public.sms_processing_jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sms_jobs_worker
  ON public.sms_processing_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_sms_items_worker
  ON public.sms_processing_items(status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS idx_sms_items_job_status
  ON public.sms_processing_items(job_id, status);
CREATE INDEX IF NOT EXISTS idx_sms_items_retention
  ON public.sms_processing_items(delete_after);

ALTER TABLE public.sms_processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_processing_items ENABLE ROW LEVEL SECURITY;

-- Auth in this project is handled by the Express API, not Supabase Auth.
-- Therefore no authenticated-user policies are created. Only backend service
-- credentials may access these tables; raw SMS bodies are never client-readable.
REVOKE ALL ON public.sms_processing_jobs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.sms_processing_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sms_processing_jobs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sms_processing_items TO service_role;

CREATE OR REPLACE FUNCTION public.claim_sms_processing_items(p_job_id UUID, p_batch_size INTEGER DEFAULT 10)
RETURNS SETOF public.sms_processing_items
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH picked AS (
    SELECT id
    FROM public.sms_processing_items
    WHERE job_id = p_job_id
      AND (
        (status IN ('queued', 'retryable') AND next_attempt_at <= NOW())
        OR (status = 'processing' AND locked_at < NOW() - INTERVAL '5 minutes')
      )
    ORDER BY created_at, id
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(p_batch_size, 25))
  )
  UPDATE public.sms_processing_items AS item
  SET status = 'processing', locked_at = NOW(), attempt_count = item.attempt_count + 1,
      updated_at = NOW()
  FROM picked
  WHERE item.id = picked.id
  RETURNING item.*;
$$;
REVOKE ALL ON FUNCTION public.claim_sms_processing_items(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_sms_processing_items(UUID, INTEGER) TO service_role;

COMMENT ON TABLE public.sms_processing_jobs IS
  'Durable per-user SMS import jobs; parsed results remain pending user review.';
COMMENT ON TABLE public.sms_processing_items IS
  'Durable filtered SMS queue. sms_body is transient retry data and must be cleared after successful extraction.';
