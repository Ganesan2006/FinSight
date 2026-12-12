from __future__ import annotations

import hashlib
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from supabase import Client

from app.groq_parser import parse_financial_sms, parse_financial_sms_batch
from app.prefilter import fast_prefilter
from app.schemas import SmsMessage

_preview_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_PREVIEW_CACHE_TTL_SECONDS = 600


def _cached_preview(key: str) -> dict[str, Any] | None:
    now = time.monotonic()
    cached = _preview_cache.get(key)
    if cached and cached[0] > now:
        return cached[1]
    _preview_cache.pop(key, None)
    return None


def _store_preview(key: str, value: dict[str, Any]) -> None:
    now = time.monotonic()
    if len(_preview_cache) > 2000:
        for stale_key, (expires_at, _) in list(_preview_cache.items()):
            if expires_at <= now:
                _preview_cache.pop(stale_key, None)
    if len(_preview_cache) < 5000:
        _preview_cache[key] = (now + _PREVIEW_CACHE_TTL_SECONDS, value)


def compute_sms_fingerprint(user_id: str, message: SmsMessage) -> str:
    """Create a stable deduplication key without persisting the SMS body."""
    material = f"{user_id}\0{message.id}\0{message.sender}\0{message.timestamp}\0{message.body}".encode("utf-8")
    return hashlib.sha256(material).hexdigest()


async def preview_single_sms(
    db: Client,
    user_id: str,
    message: SmsMessage,
    country_code: str = "IN",
) -> dict[str, Any]:
    """Regex-filter and parse a message for review; this function never writes finance data."""
    digest = compute_sms_fingerprint(user_id, message)
    cache_key = f"{user_id}:{digest}"

    # Only likely completed transactions reach either the database duplicate check or the LLM.
    should_ignore, reason = fast_prefilter(message.body, message.sender)
    if should_ignore:
        return {"status": "ignored", "reason": reason, "fingerprint": digest}

    existing_tx = (
        db.table("transactions")
        .select("id")
        .eq("user_id", user_id)
        .eq("sms_fingerprint", digest)
        .limit(1)
        .execute()
    )
    if existing_tx.data:
        return {"status": "duplicate", "fingerprint": digest}

    cached = _cached_preview(cache_key)
    if cached is not None:
        return cached

    message_tz = timezone(timedelta(minutes=message.timezone_offset_minutes))
    message_dt = datetime.fromtimestamp(message.timestamp / 1000, message_tz)
    extracted = await parse_financial_sms(
        sms_body=message.body,
        sender=message.sender,
        timestamp_iso=message_dt.isoformat(),
        country_code=country_code,
    )

    return _build_candidate(user_id, message, digest, extracted)


def _build_candidate(user_id: str, message: SmsMessage, digest: str, extracted) -> dict[str, Any]:
    cache_key = f"{user_id}:{digest}"
    message_tz = timezone(timedelta(minutes=message.timezone_offset_minutes))
    message_dt = datetime.fromtimestamp(message.timestamp / 1000, message_tz)
    if not extracted.is_financial or extracted.domain == "NON_FINANCIAL" or not extracted.amount or extracted.amount <= 0:
        result = {"status": "ignored", "reason": "not_financial_or_zero_amount", "fingerprint": digest}
        _store_preview(cache_key, result)
        return result
    if extracted.transaction_type not in ("DEBIT", "CREDIT", "REFUND"):
        result = {"status": "ignored", "reason": "not_a_classified_completed_transaction", "fingerprint": digest}
        _store_preview(cache_key, result)
        return result

    tx_type = "income" if extracted.transaction_type in ("CREDIT", "REFUND") else "expense"
    mask_digits = re.sub(r"\D", "", str(extracted.account_mask or ""))
    safe_mask = mask_digits[-4:] if len(mask_digits) >= 4 else None
    result = {
        "status": "candidate",
        "candidate": {
            "fingerprint": digest,
            "amount": round(extracted.amount, 2),
            "currency": (extracted.currency or "INR").upper(),
            "type": tx_type,
            "category": (extracted.category or "Other")[:100],
            "description": (extracted.merchant_clean or extracted.merchant_raw or "SMS transaction")[:100],
            "date": message_dt.date().isoformat(),
            "institution_name": (str(extracted.institution_name).strip()[:100] or None) if extracted.institution_name else None,
            "account_mask": safe_mask,
            "instrument_type": extracted.instrument_type or "bank",
        },
    }
    _store_preview(cache_key, result)
    return result


async def preview_sms_batch(db: Client, user_id: str, messages: list[SmsMessage]) -> list[dict[str, Any]]:
    """Check dedupe/cache, then parse remaining messages with one LLM call."""
    results: list[dict[str, Any] | None] = [None] * len(messages)
    pending: list[tuple[int, str, str, datetime, SmsMessage]] = []
    for index, message in enumerate(messages):
        digest = compute_sms_fingerprint(user_id, message)
        cache_key = f"{user_id}:{digest}"
        existing = db.table("transactions").select("id").eq("user_id", user_id).eq("sms_fingerprint", digest).limit(1).execute().data
        if existing:
            results[index] = {"status": "duplicate", "fingerprint": digest}
            continue
        cached = _cached_preview(cache_key)
        if cached is not None:
            results[index] = cached
            continue
        msg_tz = timezone(timedelta(minutes=message.timezone_offset_minutes))
        msg_dt = datetime.fromtimestamp(message.timestamp / 1000, msg_tz)
        pending.append((index, digest, cache_key, msg_dt, message))

    if pending:
        entities = await parse_financial_sms_batch([
            {"sender": msg.sender or "UNKNOWN", "timestamp": msg_dt.isoformat(), "country": "IN", "sms": msg.body}
            for _, _, _, msg_dt, msg in pending
        ])
        for (index, digest, _cache_key, _msg_dt, message), entity in zip(pending, entities):
            results[index] = _build_candidate(user_id, message, digest, entity)
    return [result or {"status": "retryable", "error": "Message was not processed."} for result in results]
