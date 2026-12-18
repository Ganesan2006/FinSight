from __future__ import annotations

import asyncio
import logging
import os
import random
import re
import time
from collections import defaultdict, deque
from uuid import UUID, uuid4
from typing import Any
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import (
    get_jwt_secret,
    get_groq_model,
)
from app.prefilter import fast_prefilter
from app.groq_parser import GroqTemporarilyUnavailable, parse_financial_sms, provider_cooldown_remaining
from app.schemas import (
    ImportRequest,
    ParseTestRequest,
    PreviewResult,
    SmsCommitRequest,
    SmsDismissRequest,
    SmsMessage,
)
from app.service import (
    compute_legacy_sms_fingerprint,
    compute_sms_fingerprint,
    preview_sms_batch,
    reset_supabase_client,
    supabase,
)

logger = logging.getLogger(__name__)

app = FastAPI(
    title="FinSight Financial SMS Service",
    version="2.0.0",
    description="Regex-gated SMS transaction previews with reviewed, user-authorized imports.",
)

auth_scheme = HTTPBearer(auto_error=False)
_preview_rate_events: dict[str, deque[tuple[float, int]]] = defaultdict(deque)
_preview_rate_lock = asyncio.Lock()
_active_jobs: set[str] = set()
MAX_ITEM_ATTEMPTS = 5
INVALID_OUTPUT_MAX_ATTEMPTS = 2
STALE_LOCK_SECONDS = 120
SMS_CLAIM_BATCH_SIZE = 12
LLM_BATCH_TOKEN_BUDGET = 4500
LLM_BATCH_BASE_TOKENS = 1450
MAX_LLM_BATCH_ITEMS = 6
HEX_64_RE = re.compile(r"^[0-9a-f]{64}$")


def _is_transient_db_error(exc: Exception) -> bool:
    mod = type(exc).__module__ or ""
    return isinstance(exc, OSError) or mod.startswith(("httpx", "httpcore", "h2", "ssl"))


def _db_call(fn):
    try:
        return fn()
    except Exception as err:
        if not _is_transient_db_error(err):
            raise
        reset_supabase_client()
        return fn()


def _estimate_item_tokens(sender: str, body: str) -> int:
    # Include UTF-8 payload, JSON envelope, and per-item output budget.
    payload_bytes = len(sender.encode("utf-8")) + len(body.encode("utf-8")) + 90
    return max(1, payload_bytes // 3) + 120


def _build_token_batches(claimed: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    batches: list[list[dict[str, Any]]] = []
    batch: list[dict[str, Any]] = []
    token_count = LLM_BATCH_BASE_TOKENS
    for item in claimed:
        estimate = _estimate_item_tokens(item.get("sender") or "", item.get("sms_body") or "")
        if batch and (len(batch) >= MAX_LLM_BATCH_ITEMS or token_count + estimate > LLM_BATCH_TOKEN_BUDGET):
            batches.append(batch)
            batch, token_count = [], LLM_BATCH_BASE_TOKENS
        item["_token_estimate"] = estimate
        batch.append(item)
        token_count += estimate
    if batch:
        batches.append(batch)
    return batches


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


def _scan_recoverable_jobs() -> list[dict[str, Any]]:
    db = supabase()
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    stale_cutoff = (now - timedelta(seconds=STALE_LOCK_SECONDS)).isoformat()
    db.table("sms_processing_jobs").delete().lt("delete_after", now_iso).execute()
    rows = db.table("sms_processing_jobs").select("id,user_id,status,updated_at").in_("status", ["queued", "running", "partial"]).limit(50).execute().data or []
    ready: list[dict[str, Any]] = []
    for job in rows:
        if job["id"] in _active_jobs:
            continue
        updated_at = job.get("updated_at")
        if job.get("status") == "running" and updated_at and updated_at > stale_cutoff:
            continue
        if job.get("status") == "partial":
            has_queued = db.table("sms_processing_items").select("id").eq("job_id", job["id"]).eq("status", "queued").limit(1).execute().data or []
            has_due_retry = db.table("sms_processing_items").select("id").eq("job_id", job["id"]).eq("status", "retryable").lte("next_attempt_at", now_iso).limit(1).execute().data or []
            processing_rows = db.table("sms_processing_items").select("id,locked_at").eq("job_id", job["id"]).eq("status", "processing").limit(5).execute().data or []
            has_stale_processing = any(not row.get("locked_at") or row["locked_at"] <= stale_cutoff for row in processing_rows)
            if not (has_queued or has_due_retry or has_stale_processing):
                continue
        ready.append(job)
    return ready


async def _resume_durable_jobs() -> None:
    """Resume unfinished jobs after a process restart; DB rows are the source of truth."""
    while True:
        try:
            for job in await asyncio.to_thread(_scan_recoverable_jobs):
                if job["id"] not in _active_jobs:
                    asyncio.create_task(_run_preview_job(job["id"], job["user_id"]))
        except Exception:
            logger.exception("Durable SMS queue recovery scan failed")
        await asyncio.sleep(10)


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
        def _mark_running() -> None:
            now_iso = datetime.now(timezone.utc).isoformat()
            supabase().table("sms_processing_jobs").update({"status": "running", "started_at": now_iso, "updated_at": now_iso}).eq("id", job_id).execute()

        await asyncio.to_thread(lambda: _db_call(_mark_running))
        while True:
            def _claim_or_next_wait() -> tuple[list[dict[str, Any]], float | None]:
                db = supabase()
                now = datetime.now(timezone.utc)
                now_iso = now.isoformat()
                db.table("sms_processing_jobs").update({"status": "running", "updated_at": now_iso}).eq("id", job_id).execute()

                # Recover orphaned processing items left by a crashed/restarted worker before claiming newer items.
                processing_rows = (
                    db.table("sms_processing_items")
                    .select("id,locked_at,sms_body")
                    .eq("job_id", job_id)
                    .eq("status", "processing")
                    .order("created_at")
                    .limit(SMS_CLAIM_BATCH_SIZE)
                    .execute()
                    .data
                    or []
                )
                if processing_rows:
                    fresh_wait = 0.0
                    for prow in processing_rows:
                        locked_raw = prow.get("locked_at")
                        age = STALE_LOCK_SECONDS + 1.0
                        if locked_raw:
                            age = (now - datetime.fromisoformat(locked_raw.replace("Z", "+00:00"))).total_seconds()
                        if age < STALE_LOCK_SECONDS:
                            fresh_wait = max(fresh_wait, STALE_LOCK_SECONDS - age)
                        elif prow.get("sms_body"):
                            db.table("sms_processing_items").update({
                                "status": "retryable",
                                "next_attempt_at": now_iso,
                                "locked_at": None,
                            }).eq("id", prow["id"]).eq("status", "processing").execute()
                        else:
                            db.table("sms_processing_items").update({
                                "status": "failed",
                                "last_error": "Worker stopped before message could be saved.",
                                "locked_at": None,
                            }).eq("id", prow["id"]).eq("status", "processing").execute()
                    if fresh_wait > 0:
                        return [], min(30.0, fresh_wait)

                # Check if an earlier batch still has retryable items waiting on backoff before claiming the next 12.
                waiting = (
                    db.table("sms_processing_items")
                    .select("next_attempt_at")
                    .eq("job_id", job_id)
                    .eq("status", "retryable")
                    .order("next_attempt_at")
                    .limit(1)
                    .execute()
                    .data
                    or []
                )
                if waiting and waiting[0].get("next_attempt_at"):
                    due_at = datetime.fromisoformat(waiting[0]["next_attempt_at"].replace("Z", "+00:00"))
                    delay = (due_at - datetime.now(timezone.utc)).total_seconds()
                    if delay > 0:
                        return [], min(60.0, delay)
                rows = db.rpc("claim_sms_processing_items", {"p_job_id": job_id, "p_batch_size": SMS_CLAIM_BATCH_SIZE}).execute().data or []
                return rows, None

            claimed, wait_seconds = await asyncio.to_thread(lambda: _db_call(_claim_or_next_wait))
            if wait_seconds is not None:
                await asyncio.sleep(wait_seconds)
                continue
            if not claimed:
                break

            # Process this batch of up to 12 items completely before claiming the next batch of 12.
            pending_in_batch = list(claimed)
            while pending_in_batch:
                batches = _build_token_batches(pending_in_batch)
                next_retry_items: list[dict[str, Any]] = []
                max_backoff = 0.0

                for token_batch in batches:
                    def _filter_still_pending() -> list[dict[str, Any]]:
                        db = supabase()
                        ids = [it["id"] for it in token_batch]
                        live_rows = (
                            db.table("sms_processing_items")
                            .select("id,status,fingerprint")
                            .in_("id", ids)
                            .execute()
                            .data
                            or []
                        )
                        still_processing = {row["id"] for row in live_rows if row.get("status") == "processing"}
                        candidates = [it for it in token_batch if it["id"] in still_processing]
                        if not candidates:
                            return []
                        fps = [it.get("fingerprint") for it in candidates if it.get("fingerprint")]
                        already_done: set[str] = set()
                        if fps:
                            tx_rows = (
                                db.table("transactions")
                                .select("sms_fingerprint")
                                .eq("user_id", user_id)
                                .in_("sms_fingerprint", fps)
                                .execute()
                                .data
                                or []
                            )
                            item_rows = (
                                db.table("sms_processing_items")
                                .select("fingerprint,status")
                                .eq("user_id", user_id)
                                .in_("fingerprint", fps)
                                .in_("status", ["review_ready", "ignored", "duplicate"])
                                .execute()
                                .data
                                or []
                            )
                            already_done.update(row["sms_fingerprint"] for row in tx_rows if row.get("sms_fingerprint"))
                            already_done.update(row["fingerprint"] for row in item_rows if row.get("fingerprint"))
                        active_batch: list[dict[str, Any]] = []
                        for it in candidates:
                            if it.get("fingerprint") in already_done:
                                db.table("sms_processing_items").update({
                                    "status": "duplicate",
                                    "extracted_candidate": None,
                                    "sms_body": None,
                                    "last_error": None,
                                    "locked_at": None,
                                }).eq("id", it["id"]).eq("status", "processing").execute()
                            else:
                                active_batch.append(it)
                        return active_batch

                    active_token_batch = await asyncio.to_thread(lambda: _db_call(_filter_still_pending))
                    if not active_token_batch:
                        continue

                    cooldown_wait = provider_cooldown_remaining()
                    if cooldown_wait > 0:
                        await asyncio.to_thread(lambda: _db_call(lambda: supabase().table("sms_processing_jobs").update({"updated_at": datetime.now(timezone.utc).isoformat()}).eq("id", job_id).execute()))
                        await asyncio.sleep(min(120.0, cooldown_wait) + random.uniform(0.15, 0.5))

                    batch_messages = [SmsMessage(
                        id=item["source_message_id"], sender=item.get("sender") or "",
                        body=item["sms_body"] or "", timestamp=int(datetime.fromisoformat(item["message_timestamp"].replace("Z", "+00:00")).timestamp() * 1000),
                        timezone_offset_minutes=item.get("timezone_offset_minutes", 0),
                    ) for item in active_token_batch]
                    try:
                        results = await preview_sms_batch(None, user_id, batch_messages)
                    except Exception as err:
                        results = [{
                            "status": "retryable",
                            "error": "batch_failed",
                            "error_code": "provider_unavailable",
                            "retry_after": provider_cooldown_remaining() or None,
                        }] * len(active_token_batch)
                        logger.warning("SMS token batch failed (%s)", type(err).__name__)

                    def _persist_batch_results() -> tuple[list[dict[str, Any]], float]:
                        db = supabase()
                        retry_items: list[dict[str, Any]] = []
                        batch_wait = 0.0
                        for item, result in zip(active_token_batch, results):
                            try:
                                if result.get("status") == "candidate":
                                    update = {"status": "review_ready", "extracted_candidate": result["candidate"], "sms_body": None, "last_error": None, "last_error_code": None, "locked_at": None}
                                elif result.get("status") == "duplicate":
                                    update = {"status": "duplicate", "extracted_candidate": None, "sms_body": None, "last_error": None, "last_error_code": None, "locked_at": None}
                                elif result.get("status") == "ignored":
                                    update = {"status": "ignored", "extracted_candidate": None, "sms_body": None, "last_error": None, "last_error_code": None, "locked_at": None}
                                elif result.get("status") == "retryable":
                                    raise GroqTemporarilyUnavailable(
                                        result.get("error") or "Temporary parser error",
                                        retry_after=result.get("retry_after"),
                                    )
                                else:
                                    raise RuntimeError("Unexpected parser status")
                                db.table("sms_processing_items").update(update).eq("id", item["id"]).eq("status", "processing").execute()
                            except GroqTemporarilyUnavailable as err:
                                attempts = int(item.get("attempt_count") or 1)
                                error_code = result.get("error_code") or "provider_unavailable"
                                max_attempts = INVALID_OUTPUT_MAX_ATTEMPTS if error_code == "invalid_output" else MAX_ITEM_ATTEMPTS
                                terminal = attempts >= max_attempts
                                provider_wait = float(getattr(err, "retry_after", None) or 0.0)
                                backoff = 2.0 if error_code == "invalid_output" else max(
                                    provider_wait,
                                    provider_cooldown_remaining(),
                                    min(120.0, 15.0 * (2 ** max(0, attempts - 1))),
                                )
                                db.table("sms_processing_items").update({
                                    "status": "failed" if terminal else "retryable",
                                    "last_error_code": error_code,
                                    "last_error": "Temporary parser/provider error" if not terminal else "Retry limit reached; start a new scan to retry.",
                                    "sms_body": item.get("sms_body") if not terminal else None,
                                    "next_attempt_at": (datetime.now(timezone.utc) + timedelta(seconds=backoff)).isoformat(),
                                    "locked_at": None,
                                }).eq("id", item["id"]).eq("status", "processing").execute()
                                logger.warning("SMS queue item %s attempt %d failed (%s)", item["id"], attempts, error_code)
                                if not terminal:
                                    retry_items.append({**item, "attempt_count": attempts + 1})
                                    batch_wait = max(batch_wait, backoff)
                        return retry_items, batch_wait

                    failed_sub_items, sub_wait = await asyncio.to_thread(lambda: _db_call(_persist_batch_results))
                    next_retry_items.extend(failed_sub_items)
                    max_backoff = max(max_backoff, sub_wait)

                def _update_progress() -> None:
                    db = supabase()
                    job_row = db.table("sms_processing_jobs").select("ignored_messages").eq("id", job_id).limit(1).execute().data or []
                    base_ignored = int(job_row[0]["ignored_messages"]) if job_row else 0
                    counts = db.table("sms_processing_items").select("status").eq("job_id", job_id).execute().data or []
                    done_items = sum(1 for r in counts if r["status"] in ("review_ready", "ignored", "duplicate", "failed"))
                    db.table("sms_processing_jobs").update({
                        "processed_messages": base_ignored + done_items,
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                        "last_error": f"Rate limit reached; retrying {len(next_retry_items)} item(s) in {int(max_backoff)}s." if next_retry_items else None,
                    }).eq("id", job_id).execute()

                await asyncio.to_thread(lambda: _db_call(_update_progress))

                if not next_retry_items:
                    break

                await asyncio.sleep(max_backoff + random.uniform(0.25, 1.0))

                def _reclaim_current_batch() -> list[dict[str, Any]]:
                    db = supabase()
                    now_iso = datetime.now(timezone.utc).isoformat()
                    db.table("sms_processing_jobs").update({"updated_at": now_iso}).eq("id", job_id).execute()
                    reclaimed: list[dict[str, Any]] = []
                    for item in next_retry_items:
                        res = (
                            db.table("sms_processing_items")
                            .update({
                                "status": "processing",
                                "attempt_count": item["attempt_count"],
                                "locked_at": now_iso,
                            })
                            .eq("id", item["id"])
                            .eq("status", "retryable")
                            .execute()
                            .data
                            or []
                        )
                        reclaimed.extend(res)
                    return reclaimed

                pending_in_batch = await asyncio.to_thread(lambda: _db_call(_reclaim_current_batch))

        def _finalize_job() -> None:
            db = supabase()
            counts = db.table("sms_processing_items").select("status").eq("job_id", job_id).execute().data or []
            tally: dict[str, int] = defaultdict(int)
            for row in counts:
                tally[row["status"]] += 1
            retry_count = tally["retryable"]
            has_pending = (retry_count + tally["queued"] + tally["processing"]) > 0
            status = "partial" if (has_pending or tally["failed"]) else "review_ready"
            now_iso = datetime.now(timezone.utc).isoformat()
            db.table("sms_processing_jobs").update({
                "status": status,
                "processed_messages": tally["review_ready"] + tally["ignored"] + tally["duplicate"],
                "failed_messages": retry_count + tally["failed"],
                "retry_count": retry_count,
                "updated_at": now_iso,
                "completed_at": None if has_pending else now_iso,
                "last_error": "Retrying remaining messages automatically." if (retry_count or tally["queued"] or tally["processing"]) else ("Some messages failed after retries." if tally["failed"] else None),
            }).eq("id", job_id).execute()

        await asyncio.to_thread(lambda: _db_call(_finalize_job))
    except Exception:
        logger.exception("SMS preview job %s failed", job_id)
        try:
            await asyncio.to_thread(
                lambda: supabase().table("sms_processing_jobs").update({"status": "partial", "last_error": "Worker stopped; queued items will resume."}).eq("id", job_id).execute()
            )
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
    job_id = str(uuid4())
    candidates_to_check: list[tuple[SmsMessage, str, str]] = []
    seen_fingerprints: set[str] = set()
    ignored = 0
    for message in payload.messages:
        should_ignore, _reason = fast_prefilter(message.body, message.sender)
        if should_ignore:
            ignored += 1
            continue
        fingerprint = compute_sms_fingerprint(user_id, message)
        if fingerprint in seen_fingerprints:
            ignored += 1
            continue
        seen_fingerprints.add(fingerprint)
        candidates_to_check.append((message, fingerprint, compute_legacy_sms_fingerprint(user_id, message)))

    def _enqueue_job() -> tuple[list[dict[str, Any]], int]:
        db = supabase()
        queued_rows: list[dict[str, Any]] = []
        skipped_known = 0
        if candidates_to_check:
            lookup = list(dict.fromkeys([fp for _, fp, leg in candidates_to_check for fp in (fp, leg)]))
            committed_rows = (
                db.table("transactions")
                .select("sms_fingerprint")
                .eq("user_id", user_id)
                .in_("sms_fingerprint", lookup)
                .execute()
                .data
                or []
            )
            known_item_rows = (
                db.table("sms_processing_items")
                .select("fingerprint,status")
                .eq("user_id", user_id)
                .in_("fingerprint", lookup)
                .in_("status", ["queued", "processing", "retryable", "review_ready", "ignored", "duplicate"])
                .execute()
                .data
                or []
            )
            already_handled = {row["sms_fingerprint"] for row in committed_rows if row.get("sms_fingerprint")}
            already_handled.update(row["fingerprint"] for row in known_item_rows if row.get("fingerprint"))

            for message, fingerprint, legacy_fp in candidates_to_check:
                if fingerprint in already_handled or legacy_fp in already_handled:
                    skipped_known += 1
                    continue
                message_time = datetime.fromtimestamp(message.timestamp / 1000, timezone.utc).isoformat()
                queued_rows.append({
                    "job_id": job_id,
                    "user_id": user_id,
                    "fingerprint": fingerprint,
                    "source_message_id": message.id,
                    "sender": message.sender,
                    "sms_body": message.body,
                    "message_timestamp": message_time,
                    "timezone_offset_minutes": message.timezone_offset_minutes,
                    "token_estimate": _estimate_item_tokens(message.sender, message.body),
                    "status": "queued",
                })

        initial_status = "queued" if queued_rows else "review_ready"
        total_ignored = ignored + skipped_known
        db.table("sms_processing_jobs").insert({
            "id": job_id,
            "user_id": user_id,
            "status": initial_status,
            "total_messages": len(payload.messages),
            "filtered_messages": len(queued_rows),
            "ignored_messages": total_ignored,
            "processed_messages": total_ignored,
            **({"completed_at": datetime.now(timezone.utc).isoformat()} if not queued_rows else {}),
        }).execute()
        if queued_rows:
            db.table("sms_processing_items").insert(queued_rows).execute()
        return queued_rows, skipped_known

    try:
        filtered_rows, _skipped = await asyncio.to_thread(_enqueue_job)
    except Exception as exc:
        logger.exception("Could not persist SMS preview job for user %s", user_id)
        raise HTTPException(status_code=503, detail="Could not safely queue this SMS scan. Please retry.") from exc
    if filtered_rows:
        asyncio.create_task(_run_preview_job(job_id, user_id))
    return {"job_id": job_id, "status": "queued" if filtered_rows else "completed", "total": len(payload.messages)}


def _format_preview_job_response(job: dict[str, Any], items: list[dict[str, Any]]) -> dict[str, Any]:
    candidates = [row["extracted_candidate"] for row in items if row.get("status") == "review_ready" and row.get("extracted_candidate")]
    pending_retries = sum(1 for row in items if row.get("status") in ("queued", "processing", "retryable"))
    permanent_failures = sum(1 for row in items if row.get("status") == "failed")
    errors = list(dict.fromkeys(row["last_error"] for row in items if row.get("last_error")))
    done_status = job["status"] in ("review_ready", "failed", "cancelled") or (job["status"] == "partial" and pending_retries == 0)
    client_status = "completed" if done_status else ("running" if job["status"] == "partial" else job["status"])
    result = PreviewResult(
        scanned=job["total_messages"],
        duplicates=sum(1 for row in items if row.get("status") == "duplicate"),
        ignored=job["ignored_messages"] + sum(1 for row in items if row.get("status") == "ignored"),
        retryable=permanent_failures,
        errors=errors,
        candidates=candidates,
    ).model_dump() if done_status else None
    return {
        "job_id": job["id"],
        "status": client_status,
        "processed": job["ignored_messages"] + sum(1 for row in items if row.get("status") in ("review_ready", "ignored", "duplicate", "failed")),
        "total": job["total_messages"],
        "result": result,
        "error": job.get("last_error"),
    }


@app.get("/api/sms/preview/latest")
async def get_latest_preview(user_id: str = Depends(authenticated_user)) -> dict[str, Any]:
    """Return active scan progress or unreviewed candidates persisted across sessions."""
    def _load_latest() -> dict[str, Any]:
        db = supabase()
        jobs = (
            db.table("sms_processing_jobs")
            .select("*")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
            .data
            or []
        )
        last_processed = (
            db.table("sms_processing_items")
            .select("message_timestamp")
            .eq("user_id", user_id)
            .in_("status", ["review_ready", "ignored", "duplicate"])
            .order("message_timestamp", desc=True)
            .limit(1)
            .execute()
            .data
            or []
        )
        last_ts = None
        if last_processed and last_processed[0].get("message_timestamp"):
            last_ts = int(datetime.fromisoformat(last_processed[0]["message_timestamp"].replace("Z", "+00:00")).timestamp() * 1000)

        if jobs:
            latest_job = jobs[0]
            job_items = db.table("sms_processing_items").select("status,extracted_candidate,last_error").eq("job_id", latest_job["id"]).execute().data or []
            formatted = _format_preview_job_response(latest_job, job_items)
            if formatted["status"] in ("queued", "running"):
                return {**formatted, "last_processed_timestamp": last_ts}

        ready_rows = (
            db.table("sms_processing_items")
            .select("fingerprint,extracted_candidate")
            .eq("user_id", user_id)
            .eq("status", "review_ready")
            .order("message_timestamp", desc=True)
            .limit(100)
            .execute()
            .data
            or []
        )
        candidates = [row["extracted_candidate"] for row in ready_rows if row.get("extracted_candidate")]
        if candidates:
            fps = [row["fingerprint"] for row in ready_rows if row.get("fingerprint")]
            committed = (
                db.table("transactions")
                .select("sms_fingerprint")
                .eq("user_id", user_id)
                .in_("sms_fingerprint", fps)
                .execute()
                .data
                or []
            )
            committed_set = {row["sms_fingerprint"] for row in committed if row.get("sms_fingerprint")}
            if committed_set:
                db.table("sms_processing_items").update({"status": "duplicate", "extracted_candidate": None}).eq("user_id", user_id).in_("fingerprint", list(committed_set)).execute()
            candidates = [c for c in candidates if c.get("fingerprint") not in committed_set]

        if candidates:
            latest_job = jobs[0] if jobs else {"id": "persisted", "total_messages": len(candidates), "ignored_messages": 0}
            return {
                "job_id": latest_job["id"],
                "status": "completed",
                "processed": len(candidates),
                "total": len(candidates),
                "result": PreviewResult(
                    scanned=latest_job.get("total_messages", len(candidates)),
                    duplicates=0,
                    ignored=latest_job.get("ignored_messages", 0),
                    retryable=0,
                    errors=[],
                    candidates=candidates,
                ).model_dump(),
                "error": None,
                "last_processed_timestamp": last_ts,
            }

        return {
            "job_id": jobs[0]["id"] if jobs else None,
            "status": "none",
            "processed": 0,
            "total": 0,
            "result": None,
            "error": None,
            "last_processed_timestamp": last_ts,
        }

    return await asyncio.to_thread(_load_latest)


@app.get("/api/sms/preview/{job_id}")
async def get_preview_job(job_id: str, user_id: str = Depends(authenticated_user)) -> dict[str, Any]:
    def _load_job() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        db = supabase()
        rows = db.table("sms_processing_jobs").select("*").eq("id", job_id).eq("user_id", user_id).limit(1).execute().data or []
        if not rows:
            return [], []
        items = db.table("sms_processing_items").select("status,extracted_candidate,last_error").eq("job_id", job_id).execute().data or []
        return rows, items

    rows, items = await asyncio.to_thread(_load_job)
    if not rows:
        raise HTTPException(status_code=404, detail="SMS preview job not found.")
    return _format_preview_job_response(rows[0], items)


@app.post("/api/sms/preview/{job_id}/retry", status_code=202)
async def retry_preview_job(job_id: str, user_id: str = Depends(authenticated_user)) -> dict[str, Any]:
    def _requeue() -> bool:
        db = supabase()
        rows = db.table("sms_processing_jobs").select("id,status").eq("id", job_id).eq("user_id", user_id).limit(1).execute().data or []
        if not rows:
            return False
        db.table("sms_processing_items").update({
            "status": "queued", "attempt_count": 0, "next_attempt_at": datetime.now(timezone.utc).isoformat(),
            "last_error": None, "last_error_code": None, "locked_at": None,
        }).eq("job_id", job_id).in_("status", ["retryable", "failed"]).execute()
        db.table("sms_processing_jobs").update({"status": "queued", "last_error": None, "completed_at": None}).eq("id", job_id).execute()
        return True

    if not await asyncio.to_thread(_requeue):
        raise HTTPException(status_code=404, detail="SMS preview job not found.")
    asyncio.create_task(_run_preview_job(job_id, user_id))
    return {"job_id": job_id, "status": "queued"}


@app.post("/api/sms/commit")
async def commit_sms(payload: SmsCommitRequest, user_id: str = Depends(authenticated_user)) -> dict[str, Any]:
    for candidate in payload.transactions:
        if candidate.type not in ("income", "expense"):
            raise HTTPException(status_code=400, detail="Only reviewed income and expense messages can be imported.")

    def _commit_all() -> dict[str, Any]:
        db = supabase()
        imported = duplicates = 0
        created_accounts: list[dict[str, str]] = []
        errors: list[dict[str, str]] = []
        for candidate in payload.transactions:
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
                db.table("sms_processing_items").update({"status": "duplicate", "extracted_candidate": None, "sms_body": None}).eq("user_id", user_id).eq("fingerprint", candidate.fingerprint).execute()
            elif result_data:
                imported += 1
                db.table("sms_processing_items").update({"status": "duplicate", "extracted_candidate": None, "sms_body": None}).eq("user_id", user_id).eq("fingerprint", candidate.fingerprint).execute()
                if result_data.get("account_created") and result_data.get("account"):
                    account = result_data["account"]
                    created_accounts.append({"id": account["id"], "name": account["name"], "currency": account["currency"]})
            else:
                duplicates += 1
        return {"imported": imported, "duplicates": duplicates, "created_accounts": created_accounts, "errors": errors}

    return await asyncio.to_thread(_commit_all)


@app.post("/api/sms/dismiss")
async def dismiss_sms(payload: SmsDismissRequest, user_id: str = Depends(authenticated_user)) -> dict[str, int]:
    fps = [fp.lower() for fp in payload.fingerprints if HEX_64_RE.match(fp.lower())]
    if not fps:
        raise HTTPException(status_code=400, detail="Provide valid SMS fingerprints to dismiss.")

    def _dismiss() -> int:
        updated = (
            supabase()
            .table("sms_processing_items")
            .update({"status": "ignored", "extracted_candidate": None, "sms_body": None})
            .eq("user_id", user_id)
            .eq("status", "review_ready")
            .in_("fingerprint", fps)
            .execute()
            .data
            or []
        )
        return len(updated)

    return {"dismissed": await asyncio.to_thread(_dismiss)}


@app.post("/api/sms/import")
async def deprecated_sms_import() -> None:
    raise HTTPException(status_code=410, detail="Direct SMS import is disabled. Use preview, review, and commit.")
