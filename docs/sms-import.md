# Android SMS import

SMS import is available in the mobile app under **Settings → Data & privacy →
Review recent SMS**. The app requests Android's `READ_SMS` permission when the
user starts an import and reads up to 100 inbox messages.

## Service flow

1. The user explicitly starts an import. Android requests `READ_SMS` permission
   then reads up to 100 inbox messages on demand; there is no background reader.
2. The app sends those messages to `POST /api/sms/preview`. The API forwards
   them to the FastAPI parser, which immediately returns a job ID. The app polls
   `GET /api/sms/preview/:jobId` for progress and the final result. Regex rules
   discard messages without a completed transaction signal and a monetary
   amount before any LLM request. The parser returns candidates without saving
   them.
3. The user reviews and edits candidates, including transaction direction,
   issuer, and last-four digits when extraction needs correction. FinSight matches the issuer, currency,
   account type, and last four digits against the user's own saved accounts. A
   unique match is selected automatically; if none exists and a four-digit
   suffix is available, the review offers a masked account and asks for
   confirmation before creating it during the selected transaction commit. Ambiguous matches require a
   manual account choice. If the SMS has no suffix, choose an existing account.

Raw SMS bodies are processed for extraction and are not written to the ledger.
The database stores only the last four account digits and a one-way message
fingerprint; it does not store a full account number or raw SMS body. The SMS
transaction and any new masked account are committed together. iOS does not
expose SMS inbox access; use manual entry or CSV import there.

## Configure and run

The app calls only the backend. The backend calls the parser using
`SMS_SERVICE_URL`, so the backend and parser can run on separate hosts. In
production, set `SMS_SERVICE_URL` in the backend environment to the parser's
base URL (for example, `https://sms.example.com`, without `/api`). The backend
requires this value in production; it must be reachable from the backend host.
Do not put the parser URL or server keys in the mobile app environment.

For separate deployments, configure the SMS service with at least one of
`GROQ_API_KEY` or `GEMINI_API_KEY`, plus `SUPABASE_URL`, `SUPABASE_SECRET_KEY`,
and `JWT_SECRET`. By default, Groq is primary and Gemini is the automatic
fallback; set `AI_PROVIDER_ORDER` to change that order. Set `JWT_SECRET` to the
same value in the backend and SMS service. Set the backend's `EXPO_PUBLIC_API_URL`
on the app build to the backend's public base URL. The SMS service itself does
not need to be reachable from the mobile app.

```sh
cd microservices/sms-service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp env.example .env
# Fill in the SMS service environment values before starting it.
uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
```

After deployment, verify the SMS service at `https://<sms-service-host>/health`,
then verify the backend-to-service connection at
`https://<backend-host>/api/health/sms`. The latter returns HTTP 200 when the
parser is reachable and HTTP 503 otherwise. The backend accepts an optional
`SMS_SERVICE_TIMEOUT_MS` value from 1000 to 300000 milliseconds; its default is
120000 milliseconds.

## Model rate limits and retries

The parser serializes model calls and maintains a conservative per-provider
tokens-per-minute window in each service process (`GROQ_SAFE_TPM`, default 6500;
`GEMINI_SAFE_TPM`, default 20000). Provider 429 responses honor `Retry-After`
when present, apply jittered cooldowns, and switch to the next configured
provider. Groq JSON mode is off by default because its server-side generation
validator is rejecting responses with `json_validate_failed`; the parser instead
validates generated JSON locally. Set `GROQ_JSON_MODE=true` only if you want to
opt back into the API's JSON mode. If it is enabled and rejected, the parser
retries without `response_format`. Malformed or schema-invalid output gets repair
attempts before provider failover. Every
accepted response is validated against the local Pydantic schema, including
batch indexes. If all providers fail, the item remains retryable and is not
counted as an ignored SMS. Successfully parsed previews are cached in memory for ten
minutes by user-scoped SMS fingerprint, so retrying a partially completed scan
does not need to spend model quota again for the successful messages. Raw SMS
bodies are not cached. Groq prompt caching is automatic for the configured
GPT-OSS models. The parser keeps the fixed schema and instructions in the first
system message and puts sender, time, country, and SMS text in the following
user message to preserve a reusable exact prefix. Logs record prompt and cached
token counts only, never message text; check `cached_tokens` to confirm hits.

Each user may start up to three preview requests per minute and submit at most
300 messages for preview per hour. These limits, usage windows, and request queue
are per-process; run a single SMS service instance unless a shared queue/cache/rate
limiter is configured across replicas. If many messages qualify, processing is
intentionally paced and may take longer than a normal API call. Configure provider
keys in the service host's secret manager; never put them in the app.

Preview jobs and regex-approved message bodies are persisted in the restricted
`sms_processing_jobs` and `sms_processing_items` tables. Workers claim items
with `FOR UPDATE SKIP LOCKED`, estimate tokens conservatively, and recover stale
claims after a restart. Extracted candidates are durable and remain pending user
review; raw SMS bodies are cleared on success and expired jobs are purged after
seven days. Failed items can be retried from their job status endpoint. The
items are parsed in small multi-SMS requests within token-bounded claim batches.

The worker, cache, and rate limiter are still process-local. The database
provides cross-restart persistence and safe item claims, but multi-replica
deployments should use a shared queue/rate limiter before scaling out. For
completion alerts, the Android app stores only the active job ID locally and
registers an OS background-fetch task. When Android next runs that task, it
checks the job status, stores the parsed review candidates on-device, and
displays a local notification. Opening the SMS review restores those candidates
for review; they are cleared after logout or a successful commit. The app does
not send SMS text or auth tokens to a notification provider. Android may delay
background fetch according to battery policy; notifications require the user
to allow them. A completed job remains available from the app's foreground poll
even if background execution is delayed.

Claimed messages are packed into LLM requests below a conservative 5200-token
input estimate, reserving room for the fixed prompt and output. A batch response
must contain one valid result for every input index; otherwise the whole batch
is retried, avoiding partial or misaligned candidate mappings.
