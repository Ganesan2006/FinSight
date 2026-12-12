# FinSight

FinSight is organized into modular services with separate dependencies:

```text
app/            Expo and React Native mobile app
backend/        Express API
microservices/
  sms-service/  FastAPI SMS parser
supabase/       Database schema and migrations
```

Project guides live in [`docs/README.md`](docs/README.md).

## Install and run

Each service maintains its own dependencies:

### 1. App (`app/`)
```sh
cd app
npm install
npm start          # Metro bundler
npm run android    # Android
npm run ios        # iOS
npm run web        # Web browser
```

Configure `app/.env.local` (copy from `app/.env.local.example`), then set
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and
`EXPO_PUBLIC_API_URL`. Use the computer's LAN IP for a physical Android device
or `http://10.0.2.2:4000` for the Android emulator.

### 2. Backend (`backend/`)
```sh
cd backend
npm install
npm run dev        # Watch mode
# or npm start
```

Configure `backend/.env` (copy from `backend/.env.example`). Set `SUPABASE_URL`,
`SUPABASE_SECRET_KEY`, and `JWT_SECRET`. For local development,
`SMS_SERVICE_URL` defaults to `http://127.0.0.1:8000`; in production set it to the
separately deployed SMS service base URL. The app should use the backend URL as
`EXPO_PUBLIC_API_URL`; it should never call the SMS service directly.

### 3. SMS Microservice (`microservices/sms-service/`)
```sh
cd microservices/sms-service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp env.example .env
uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
```

---

## Supabase setup

Run `supabase/schema.sql` and all dated migrations in timestamp order in the
Supabase SQL Editor, including `20261111_remove_bank_aggregation.sql`,
`20261112_finance_workflows.sql`, `20261117_sms_account_matching.sql`, and
`20261117_finance_product_quality.sql`, and
`20261119_fix_account_reconciliations_created_at.sql`, and
`20261212_durable_sms_processing_queue.sql`. These add currency-aware records,
budgets, bill occurrences, account reconciliation history, manual exchange
rates, reviewed import history, account recovery fields, and seven-day account
deletion scheduling. The durable SMS queue migration adds private per-user job
and filtered-message tables, with retention metadata; connect the SMS worker to
these tables before relying on cross-restart processing.

The app uses custom API sign-up and sign-in routes backed by Supabase Postgres.
New accounts verify their email and password recovery uses expiring email links
through Resend. Set `AUTH_PUBLIC_URL` to the public API origin, `RESEND_API_KEY`,
and a verified `AUTH_EMAIL_FROM` sender in `backend/.env`. Existing users are
preserved as verified when the migration is applied. Auth throttling is in-memory
per API process, so deployments with multiple API replicas should put a shared
rate-limit store in front of the service. The server uses a private Supabase key
and scopes finance queries to the authenticated user; the mobile app never
receives that key.

Exchange rates are entered by the user and only apply from their effective date;
FinSight does not fetch live rates. Without a saved rate, balances and spending
remain grouped by currency rather than being added together.

## Android SMS transaction import

SMS import is available from **Settings → Data & privacy → Review recent SMS**
on Android. The app requests `READ_SMS` at that point, reads up to 100 inbox
messages, and posts them to the authenticated Node API. The API forwards them
to the Python parser service.

Set `GROQ_API_KEY` in `microservices/sms-service/.env`. Configure
`SUPABASE_URL`, the server-only `SUPABASE_SECRET_KEY`, and `JWT_SECRET` in each
service's environment; the backend and SMS service must use the same JWT
secret. Use a Supabase secret key (`sb_secret_...`) or the legacy
`service_role` key, never a publishable key. In deployment, set
`SMS_SERVICE_URL` in the backend environment to the SMS service's reachable
base URL. Verify the connection with `GET /api/health/sms` on the backend.

The service verifies the signed-in app JWT and returns parsed candidates for
review. The user can edit candidates and choose an account before committing;
only committed ledger fields and a one-way SMS deduplication fingerprint are
stored. The raw SMS body is not written to Supabase. Keep LLM and Supabase
service keys on the server.

Bank accounts are managed with manual entry. This project does not include
account aggregation or automatic bank background sync. SMS import is optional,
explicitly user-triggered, and Android-only. Android and iOS both support manual
entry and transaction CSV import/export.
