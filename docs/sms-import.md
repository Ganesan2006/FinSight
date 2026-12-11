# Android SMS import

SMS import is available in the mobile app under **Settings → Data & privacy →
Review recent SMS**. The app requests Android's `READ_SMS` permission when the
user starts an import and reads up to 100 inbox messages.

## Service flow

1. The user explicitly starts an import. Android requests `READ_SMS` permission
   then reads up to 100 inbox messages on demand; there is no background reader.
2. The app sends those messages to `POST /api/sms/preview`. The API forwards
   them to the FastAPI parser. Regex rules discard messages without a completed
   transaction signal and a monetary amount before any LLM request. The parser
   returns candidates without saving them.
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

For separate deployments, configure the SMS service with `GROQ_API_KEY`,
`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `JWT_SECRET`. Set `JWT_SECRET` to the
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
