from __future__ import annotations

import asyncio
import hashlib
import re
import threading
import time
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta, timezone
from typing import Any

from supabase import Client, create_client

from app.config import get_supabase_service_key, get_supabase_url
from app.groq_parser import (
    GroqTemporarilyUnavailable,
    InvalidBatchOutput,
    parse_financial_sms,
)
from app.prefilter import fast_prefilter
from app.schemas import SmsMessage

_preview_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_PREVIEW_CACHE_TTL_SECONDS = 600
_thread_local = threading.local()


def supabase() -> Client:
    """Thread-local Supabase client so asyncio.to_thread DB calls never share an HTTP client across threads."""
    client = getattr(_thread_local, "supabase", None)
    if client is None:
        client = create_client(get_supabase_url(), get_supabase_service_key())
        _thread_local.supabase = client
    return client


def reset_supabase_client() -> None:
    """Discard the current thread-local client after a dropped idle HTTP socket."""
    _thread_local.supabase = None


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
    """Stable ID-less key so dedupe survives phone changes, reinstalls, and manual paste."""
    normalized_sender = (message.sender or "").strip()
    normalized_body = " ".join((message.body or "").split())
    material = f"{user_id}\0{normalized_sender}\0{message.timestamp}\0{normalized_body}".encode("utf-8")
    return hashlib.sha256(material).hexdigest()


def compute_legacy_sms_fingerprint(user_id: str, message: SmsMessage) -> str:
    """Legacy key including message.id, checked during lookup so older imports stay deduplicated."""
    material = f"{user_id}\0{message.id}\0{message.sender}\0{message.timestamp}\0{message.body}".encode("utf-8")
    return hashlib.sha256(material).hexdigest()


async def preview_single_sms(
    db: Client | None,
    user_id: str,
    message: SmsMessage,
    country_code: str = "IN",
    before_llm: Callable[[], Awaitable[None]] | None = None,
) -> dict[str, Any]:
    """Regex-filter and parse one queued SMS for review; never writes financial data."""
    digest = compute_sms_fingerprint(user_id, message)
    legacy_digest = compute_legacy_sms_fingerprint(user_id, message)
    lookup_digests = list(dict.fromkeys([digest, legacy_digest]))
    cache_key = f"{user_id}:{digest}"

    should_ignore, reason = fast_prefilter(message.body, message.sender)
    if should_ignore:
        return {"status": "ignored", "reason": reason, "fingerprint": digest, "used_llm": False}

    def _fetch_existing() -> list[dict[str, Any]]:
        client = db or supabase()
        return (
            client.table("transactions")
            .select("sms_fingerprint")
            .eq("user_id", user_id)
            .in_("sms_fingerprint", lookup_digests)
            .limit(1)
            .execute()
            .data
            or []
        )

    if await asyncio.to_thread(_fetch_existing):
        return {"status": "duplicate", "fingerprint": digest, "used_llm": False}

    cached = _cached_preview(cache_key)
    if cached is not None:
        return {**cached, "used_llm": False}

    if before_llm is not None:
        await before_llm()

    message_tz = timezone(timedelta(minutes=message.timezone_offset_minutes))
    message_dt = datetime.fromtimestamp(message.timestamp / 1000, message_tz)
    try:
        extracted = await parse_financial_sms(
            sms_body=message.body,
            sender=message.sender,
            timestamp_iso=message_dt.isoformat(),
            country_code=country_code,
        )
    except InvalidBatchOutput as exc:
        return {
            "status": "retryable",
            "error": str(exc),
            "error_code": "invalid_output",
            "used_llm": True,
            **({"retry_after": exc.retry_after} if exc.retry_after is not None else {}),
        }
    except GroqTemporarilyUnavailable as exc:
        return {
            "status": "retryable",
            "error": str(exc),
            "error_code": "provider_unavailable",
            "used_llm": True,
            **({"retry_after": exc.retry_after} if exc.retry_after is not None else {}),
        }

    return {**_build_candidate(user_id, message, digest, extracted), "used_llm": True}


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
