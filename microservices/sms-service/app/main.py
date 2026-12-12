from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import time
from collections import defaultdict, deque
from uuid import UUID, uuid4
from typing import Any
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from supabase import Client, create_client

from app.config import (
    get_jwt_secret,
    get_supabase_service_key,
    get_supabase_url,
    get_groq_model,
)
from app.prefilter import fast_prefilter
from app.groq_parser import GroqTemporarilyUnavailable, parse_financial_sms
from app.schemas import (
    ImportRequest,
    ParseTestRequest,
    PreviewResult,
    SmsCommitRequest,
    SmsMessage,
)
from app.service import preview_sms_batch

logger = logging.getLogger(__name__)

app = FastAPI(
    title="FinSight Financial SMS Service",
    version="2.0.0",
    description="Regex-gated SMS transaction previews with reviewed, user-authorized imports.",
)

auth_scheme = HTTPBearer(auto_error=False)
_supabase: Client | None = None
_preview_rate_events: dict[str, deque[tuple[float, int]]] = defaultdict(deque)
_preview_rate_lock = asyncio.Lock()
_active_jobs: set[str] = set()
MAX_ITEM_ATTEMPTS = 5
LLM_BATCH_TOKEN_BUDGET = 5200


async def enforce_preview_limits(user_id: str, message_count: int) -> None:
    """Bound repeated scans per user (per service process)."""
    now = time.monotonic()
    async with _preview_rate_lock:
        events = _preview_rate_events[user_id]
        while events and events[0][0] <= now - 3600:
            events.popleft()
        minute_events = [event for event in events if event[0] > now - 60]
        hourly_messages = sum(count for _, count in events)
        if len(minute_events) >= 3 or hourly_messages + message_count > 300:
            limit_window = 60 if len(minute_events) >= 3 else 3600
            wait_seconds = max(1, int(limit_window - (now - events[0][0])))
            raise HTTPException(
                status_code=429,
                detail=f"SMS preview limit reached. Try again in about {wait_seconds} seconds.",
                headers={"Retry-After": str(wait_seconds)},
            )
        events.append((now, message_count))


def supabase() -> Client:
    global _supabase
    if _supabase is None:
        _supabase = create_client(get_supabase_url(), get_supabase_service_key())
    return _supabase


async def _resume_durable_jobs() -> None:
    """Resume unfinished jobs after a process restart; DB rows are the source of truth."""
    while True:
        try:
            db = supabase()
            db.table("sms_processing_jobs").delete().lt("delete_after", datetime.now(timezone.utc).isoformat()).execute()
            rows = db.table("sms_processing_jobs").select("id,user_id").in_("status", ["queued", "running", "partial"]).limit(50).execute().data or []
            for job in rows:
                if job.get("status") == "partial":
                    due = db.table("sms_processing_items").select("id").eq("job_id", job["id"]).eq("status", "retryable").lte("next_attempt_at", datetime.now(timezone.utc).isoformat()).limit(1).execute().data or []
                    if not due:
                        continue
                if job["id"] not in _active_jobs:
                    asyncio.create_task(_run_preview_job(job["id"], job["user_id"]))
        except Exception:
            logger.exception("Durable SMS queue recovery scan failed")
        await asyncio.sleep(30)


@app.on_event("startup")
async def start_durable_queue_recovery() -> None:
    asyncio.create_task(_resume_durable_jobs())


def authenticated_user(credentials: HTTPAuthorizationCredentials | None = Depends(auth_scheme)) -> str:
    """Validates the incoming JWT bearer session."""
    if credentials is None:
        raise HTTPException(status_code=401, detail="Missing bearer token")
    try:
        claims = jwt.decode(credentials.credentials, get_jwt_secret(), algorithms=["HS256"])
        return str(UUID(claims["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired session") from exc


@app.get("/health")
def health() -> dict[str, str]:
    configured = [name for name, key in (("groq", "GROQ_API_KEY"), ("gemini", "GEMINI_API_KEY")) if os.getenv(key, "").strip()]
    return {
        "status": "ok",
        "service": "sms-service",
        "model": get_groq_model(),
        "providers": ",".join(configured),
    }


@app.post("")
async def parse_test(
    payload: ParseTestRequest,
    _user_id: str = Depends(authenticated_user),
) -> dict[str, Any]:
    """
    Authenticated diagnostic endpoint. Apply the same regex gate as imports before
    sending any message body to the LLM; this endpoint never writes financial data.
    """
    should_ignore, reason = fast_prefilter(payload.sms_body, payload.sender)
    if should_ignore:
        return {"prefilter": {"should_ignore": True, "reason": reason}, "extracted": None}
    extracted = await parse_financial_sms(
        sms_body=payload.sms_body,
        sender=payload.sender,
        country_code=payload.country_code,
    )
    return {
        "prefilter": {"should_ignore": should_ignore, "reason": reason},
        "extracted": extracted.model_dump(),
    }


async def _run_preview_job(job_id: str, user_id: str) -> None:
    if job_id in _active_jobs:
        return
    _active_jobs.add(job_id)
    try:
        db = supabase()
        db.table("sms_processing_jobs").update({"status": "running", "started_at": datetime.now(timezone.utc).isoformat()}).eq("id", job_id).execute()
        while True:
            claimed = db.rpc("claim_sms_processing_items", {"p_job_id": job_id, "p_batch_size": 12}).execute().data or []
            if not claimed:
                break
            # Estimate conservatively (UTF-8 SMS can tokenize above 1 token/4 chars).
            batches: list[list[dict[str, Any]]] = []
            batch: list[dict[str, Any]] = []
            token_count = 1200  # fixed system/schema instructions plus JSON framing
            for item in claimed:
                estimate = max(1, (len(item.get("sms_body") or "") + 2) // 3)
                if batch and token_count + estimate > LLM_BATCH_TOKEN_BUDGET:
                    batches.append(batch)
                    batch, token_count = [], 1200
                item["_token_estimate"] = estimate
                batch.append(item)
                token_count += estimate
            if batch:
                batches.append(batch)

            for token_batch in batches:
                batch_messages = [SmsMessage(
                    id=item["source_message_id"], sender=item.get("sender") or "",
                    body=item["sms_body"] or "", timestamp=int(datetime.fromisoformat(item["message_timestamp"].replace("Z", "+00:00")).timestamp() * 1000),
                    timezone_offset_minutes=item.get("timezone_offset_minutes", 0),
                ) for item in token_batch]
                try:
                    results = await preview_sms_batch(db, user_id, batch_messages)
                except Exception as err:
                    results = [{"status": "retryable", "error": "batch_failed"}] * len(token_batch)
                    logger.warning("SMS token batch failed (%s)", type(err).__name__)
                for item, result in zip(token_batch, results):
                    try:
                        if result.get("status") == "candidate":
                            update = {"status": "review_ready", "extracted_candidate": result["candidate"], "sms_body": None, "last_error": None, "locked_at": None}
                        elif result.get("status") == "duplicate":
                            update = {"status": "duplicate", "extracted_candidate": None, "sms_body": None, "last_error": None, "locked_at": None}
                        elif result.get("status") == "ignored":
                            update = {"status": "ignored", "extracted_candidate": None, "sms_body": None, "last_error": None, "locked_at": None}
                        else:
                            raise RuntimeError("Unexpected parser status")
                        db.table("sms_processing_items").update(update).eq("id", item["id"]).execute()
                    except Exception as err:
                        attempts = int(item.get("attempt_count") or 1)
                        terminal = attempts >= MAX_ITEM_ATTEMPTS
                        retry_seconds = min(3600, 30 * (2 ** max(0, attempts - 1)))
                        db.table("sms_processing_items").update({
                            "status": "failed" if terminal else "retryable",
                            "last_error_code": type(err).__name__,
                            "last_error": "Temporary parser/provider error" if not terminal else "Retry limit reached; start a new scan to retry.",
                            "sms_body": item.get("sms_body"),
                            "next_attempt_at": (datetime.now(timezone.utc) + timedelta(seconds=retry_seconds)).isoformat(),
                            "locked_at": None,
                        }).eq("id", item["id"]).execute()
                        logger.warning("SMS queue item %s attempt %d failed (%s)", item["id"], attempts, type(err).__name__)

        counts = db.table("sms_processing_items").select("status").eq("job_id", job_id).execute().data or []
        tally: dict[str, int] = defaultdict(int)
        for row in counts:
            tally[row["status"]] += 1
        retry_count = tally["retryable"]
        status = "partial" if retry_count or tally["failed"] else "review_ready"
        db.table("sms_processing_jobs").update({
            "status": status,
            "processed_messages": tally["review_ready"] + tally["ignored"] + tally["duplicate"],
            "failed_messages": retry_count + tally["failed"],
            "retry_count": retry_count,
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "last_error": "Some messages need another retry." if retry_count else None,
        }).eq("id", job_id).execute()
    except Exception:
        logger.exception("SMS preview job %s failed", job_id)
        try:
            supabase().table("sms_processing_jobs").update({"status": "partial", "last_error": "Worker stopped; queued items will resume."}).eq("id", job_id).execute()
        except Exception:
            logger.exception("Could not mark SMS job %s for recovery", job_id)
    finally:
        _active_jobs.discard(job_id)


@app.post("/api/sms/preview", status_code=202)
async def preview_sms(
    payload: ImportRequest,
    user_id: str = Depends(authenticated_user),
) -> dict[str, Any]:
    """
    Reads and parses only after the user starts an import. This endpoint never
    creates accounts, transactions, bills, or subscriptions.
    """
    await enforce_preview_limits(user_id, len(payload.messages))
    db = supabase()
    job_id = str(uuid4())
    filtered_rows: list[dict[str, Any]] = []
    ignored = 0
    for message in payload.messages:
        should_ignore, _reason = fast_prefilter(message.body, message.sender)
        if should_ignore:
            ignored += 1
            continue
        fingerprint = hashlib.sha256(
            f"{user_id}\0{message.id}\0{message.sender}\0{message.timestamp}\0{message.body}".encode("utf-8")
        ).hexdigest()
        message_time = datetime.fromtimestamp(message.timestamp / 1000, timezone.utc).isoformat()
        filtered_rows.append({
            "job_id": job_id,
            "user_id": user_id,
            "fingerprint": fingerprint,
            "source_message_id": message.id,
            "sender": message.sender,
            "sms_body": message.body,
            "message_timestamp": message_time,
            "timezone_offset_minutes": message.timezone_offset_minutes,
            "token_estimate": max(1, (len(message.body) + 2) // 3),
            "status": "queued",
        })
    try:
        db.table("sms_processing_jobs").insert({
            "id": job_id,
            "user_id": user_id,
            "status": "queued",
            "total_messages": len(payload.messages),
            "filtered_messages": len(filtered_rows),
            "ignored_messages": ignored,
            "processed_messages": ignored,
        }).execute()
        if filtered_rows:
            db.table("sms_processing_items").insert(filtered_rows).execute()
    except Exception as exc:
        logger.exception("Could not persist SMS preview job for user %s", user_id)
        raise HTTPException(status_code=503, detail="Could not safely queue this SMS scan. Please retry.") from exc
    asyncio.create_task(_run_preview_job(job_id, user_id))
    return {"job_id": job_id, "status": "queued", "total": len(payload.messages)}


@app.get("/api/sms/preview/{job_id}")
async def get_preview_job(job_id: str, user_id: str = Depends(authenticated_user)) -> dict[str, Any]:
    db = supabase()
    rows = db.table("sms_processing_jobs").select("*").eq("id", job_id).eq("user_id", user_id).limit(1).execute().data or []
    if not rows:
        raise HTTPException(status_code=404, detail="SMS preview job not found.")
    job = rows[0]
    items = db.table("sms_processing_items").select("status,extracted_candidate,last_error").eq("job_id", job_id).execute().data or []
    candidates = [row["extracted_candidate"] for row in items if row.get("status") == "review_ready" and row.get("extracted_candidate")]
    retryable = sum(1 for row in items if row.get("status") in ("retryable", "failed"))
    errors = list(dict.fromkeys(row["last_error"] for row in items if row.get("last_error")))
    done_status = job["status"] in ("review_ready", "partial", "failed", "cancelled")
    result = PreviewResult(
        scanned=job["total_messages"],
        duplicates=sum(1 for row in items if row.get("status") == "duplicate"),
        ignored=job["ignored_messages"] + sum(1 for row in items if row.get("status") == "ignored"),
        retryable=retryable,
        errors=errors,
        candidates=candidates,
    ).model_dump() if done_status else None
    return {
        "job_id": job_id,
        "status": "completed" if done_status else job["status"],
        "processed": job["ignored_messages"] + sum(1 for row in items if row.get("status") in ("review_ready", "ignored", "duplicate", "retryable", "failed")),
        "total": job["total_messages"],
        "result": result,
        "error": job.get("last_error"),
    }


@app.post("/api/sms/preview/{job_id}/retry", status_code=202)
async def retry_preview_job(job_id: str, user_id: str = Depends(authenticated_user)) -> dict[str, Any]:
    db = supabase()
    rows = db.table("sms_processing_jobs").select("id,status").eq("id", job_id).eq("user_id", user_id).limit(1).execute().data or []
    if not rows:
        raise HTTPException(status_code=404, detail="SMS preview job not found.")
    db.table("sms_processing_items").update({
        "status": "queued", "attempt_count": 0, "next_attempt_at": datetime.now(timezone.utc).isoformat(),
        "last_error": None, "last_error_code": None, "locked_at": None,
    }).eq("job_id", job_id).in_("status", ["retryable", "failed"]).execute()
    db.table("sms_processing_jobs").update({"status": "queued", "last_error": None, "completed_at": None}).eq("id", job_id).execute()
    asyncio.create_task(_run_preview_job(job_id, user_id))
    return {"job_id": job_id, "status": "queued"}


@app.post("/api/sms/commit")
async def commit_sms(payload: SmsCommitRequest, user_id: str = Depends(authenticated_user)) -> dict[str, Any]:
    db = supabase()
    imported = duplicates = 0
    created_accounts: list[dict[str, str]] = []
    errors: list[dict[str, str]] = []
    for candidate in payload.transactions:
        if candidate.type not in ("income", "expense"):
            raise HTTPException(status_code=400, detail="Only reviewed income and expense messages can be imported.")
        try:
            result = db.rpc("commit_reviewed_sms_transaction_v3", {
                "p_user_id": user_id,
                "p_fingerprint": candidate.fingerprint,
                "p_account_id": candidate.account_id,
                "p_amount": candidate.amount,
                "p_currency": candidate.currency.upper(),
                "p_type": candidate.type,
                "p_category": candidate.category,
                "p_description": candidate.description,
                "p_date": candidate.date,
                "p_institution_name": candidate.institution_name,
                "p_account_mask": candidate.account_mask,
                "p_instrument_type": candidate.instrument_type or "bank",
            }).execute()
        except Exception as exc:
            detail = str(getattr(exc, "message", exc))
            if "More than one account matches this SMS" in detail:
                safe_error = "More than one saved account matches this suffix. Choose the account manually."
            elif "no safe account suffix" in detail:
                safe_error = "Choose an existing account because no safe account suffix was detected."
            elif "currency must match" in detail or "instrument type must match" in detail or "suffix does not match" in detail:
                safe_error = "The selected account does not match this transaction. Review the account, currency, and account type."
            elif "Account limit reached" in detail:
                safe_error = "Your account limit is reached. Delete an unused account before importing this transaction."
            else:
                safe_error = "This transaction could not be saved. Review its details and account, then try again."
            errors.append({"fingerprint": candidate.fingerprint, "error": safe_error})
            continue
        result_data = result.data if isinstance(result.data, dict) else {}
        if result_data.get("duplicate"):
            duplicates += 1
        elif result_data:
            imported += 1
            if result_data.get("account_created") and result_data.get("account"):
                account = result_data["account"]
                created_accounts.append({"id": account["id"], "name": account["name"], "currency": account["currency"]})
        else:
            duplicates += 1
    return {"imported": imported, "duplicates": duplicates, "created_accounts": created_accounts, "errors": errors}


@app.post("/api/sms/import")
async def deprecated_sms_import() -> None:
    raise HTTPException(status_code=410, detail="Direct SMS import is disabled. Use preview, review, and commit.")
