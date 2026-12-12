-- SMS completion status is polled by Android and surfaced as a local notification.
-- Remove the columns used by the earlier server-push design, if that migration
-- was already applied in a remote environment.
ALTER TABLE IF EXISTS public.sms_processing_jobs
  DROP COLUMN IF EXISTS expo_push_token,
  DROP COLUMN IF EXISTS notification_status;
