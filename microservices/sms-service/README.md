# SMS parser service

This FastAPI service classifies and extracts transactions from SMS messages
received through the authenticated Express API. For environment setup,
permissions, and the complete request flow, see the
[SMS import guide](../../docs/sms-import.md).

Run it from this directory with `uvicorn app.main:app --host 0.0.0.0 --port
${PORT:-8000}` after installing `requirements.txt` and configuring `.env` from
`env.example`. Deployment platforms can provide `PORT` automatically.

If an existing launcher uses `uvicorn server:app`, `server.py` is provided as a
compatibility entry point. In either case, start Uvicorn from this directory so
the `app` package can be imported. Set `JWT_SECRET`, `SUPABASE_URL`,
`SUPABASE_SECRET_KEY`, and at least one AI provider key (`GROQ_API_KEY` or
`GEMINI_API_KEY`) in this service's environment. Groq is tried first by
default; Gemini is the automatic fallback when its key is configured. The JWT
secret must exactly match the backend's value.
