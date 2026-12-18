-- Fast cross-job deduplication and latest review-ready lookup per user.
CREATE INDEX IF NOT EXISTS idx_sms_items_user_fingerprint
  ON public.sms_processing_items(user_id, fingerprint);

CREATE INDEX IF NOT EXISTS idx_sms_items_user_review_ready
  ON public.sms_processing_items(user_id, message_timestamp DESC)
  WHERE status = 'review_ready';
