from __future__ import annotations

import asyncio
import hashlib
import json
import os
import threading
import time
import uuid
from collections import defaultdict
from collections.abc import Iterable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from supabase import Client, create_client

from app.classifier import classify_sms
from app.config import get_supabase_service_key, get_supabase_url
from app.normalizer import normalize_sms
from app.parser import parse_sms_record
from app.schemas import SmsMessage
from app.validator import (
    DEFAULT_CONFIDENCE_THRESHOLD,
    build_structured_record,
    validate_and_route,
)

_preview_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_PREVIEW_CACHE_TTL_SECONDS = 600
_thread_local = threading.local()
_client_epoch = 0
_epoch_lock = threading.Lock()
_clients_lock = threading.Lock()
_created_clients: list[Client] = []
BULK_CHUNK_SIZE = 2000
DEFAULT_EXPORT_DIR = Path(
    os.getenv("SMS_EXPORT_DIR", str(Path(__file__).resolve().parent.with_name("exports")))
)


def _close_client_quietly(client: Client | None) -> None:
    if client is None:
        return
    try:
        postgrest = getattr(client, "_postgrest", None)
        if postgrest is not None and hasattr(postgrest, "aclose"):
            postgrest.aclose()
    except Exception:
        pass


def supabase() -> Client:
    """Thread-local Supabase client so asyncio.to_thread DB calls never share an HTTP client across threads."""
    epoch = _client_epoch
    client = getattr(_thread_local, "supabase", None)
    if client is None or getattr(_thread_local, "epoch", -1) != epoch:
        if client is not None:
            _close_client_quietly(client)
        client = create_client(get_supabase_url(), get_supabase_service_key())
        _thread_local.supabase = client
        _thread_local.epoch = epoch
        with _clients_lock:
            _created_clients.append(client)
    return client


def reset_supabase_client() -> None:
    """Invalidate pooled HTTP clients across threads after a transient DNS/network/socket failure."""
    global _client_epoch
    with _epoch_lock:
        _client_epoch += 1
    client = getattr(_thread_local, "supabase", None)
    _thread_local.supabase = None
    _thread_local.epoch = -1
    _close_client_quietly(client)


def close_all_supabase_clients() -> None:
    """Close all created Supabase PostgREST HTTP sessions during shutdown."""
    global _client_epoch
    with _epoch_lock:
        _client_epoch += 1
    _thread_local.supabase = None
    _thread_local.epoch = -1
    with _clients_lock:
        clients = list(_created_clients)
        _created_clients.clear()
    for client in clients:
        _close_client_quietly(client)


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


def _to_finsight_candidate(record: dict[str, Any]) -> dict[str, Any]:
    institution = record.get("institution_name")
    desc = record.get("description") or (f"{institution} transaction" if institution else "Bank transaction")
    return {
        "fingerprint": record["fingerprint"],
        "amount": record["amount"],
        "currency": (record.get("currency") or "INR").upper(),
        "type": record["type"],
        "category": (record.get("category") or "Other")[:100],
        "description": str(desc)[:100],
        "date": record["date"],
        "institution_name": (str(institution).strip()[:100] or None) if institution else None,
        "account_mask": record.get("account_mask"),
        "instrument_type": record.get("instrument_type") or "bank",
        "reference_id": record.get("reference_id"),
        "balance_after": record.get("balance_after"),
        "outcome": record.get("outcome"),
        "confidence": record.get("confidence"),
        "is_recurring": bool(record.get("is_recurring")),
    }


def convert_single_sms_offline(
    user_id: str,
    message: SmsMessage,
    *,
    existing_digests: set[str] | None = None,
    confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
) -> dict[str, Any]:
    """Run the 100% offline 5-stage SMS -> JSON pipeline on a single message."""
    digest = compute_sms_fingerprint(user_id, message)
    legacy_digest = compute_legacy_sms_fingerprint(user_id, message)
    if existing_digests and (digest in existing_digests or legacy_digest in existing_digests):
        return {
            "status": "duplicate",
            "fingerprint": digest,
            "legacy_fingerprint": legacy_digest,
        }

    norm = normalize_sms(message.body, message.sender)
    cls = classify_sms(norm)
    parsed = parse_sms_record(norm, cls, message.timestamp, message.timezone_offset_minutes)
    validation = validate_and_route(norm, cls, parsed, confidence_threshold=confidence_threshold)
    record = build_structured_record(
        fingerprint=digest,
        source_message_id=message.id,
        sender=message.sender,
        norm=norm,
        cls=cls,
        parsed=parsed,
        validation=validation,
    )

    if validation.decision == "verified":
        return {
            "status": "candidate",
            "fingerprint": digest,
            "legacy_fingerprint": legacy_digest,
            "candidate": _to_finsight_candidate(record),
            "record": record,
        }
    if validation.decision == "excluded":
        return {
            "status": "ignored",
            "reason": cls.classification,
            "fingerprint": digest,
            "legacy_fingerprint": legacy_digest,
            "record": record,
        }
    return {
        "status": "review",
        "review_reason": validation.review_reason,
        "fingerprint": digest,
        "legacy_fingerprint": legacy_digest,
        "record": record,
    }


async def preview_single_sms(
    db: Client | None,
    user_id: str,
    message: SmsMessage,
    country_code: str = "IN",  # kept for interface parity
    confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
) -> dict[str, Any]:
    """Check DB/cache dedupe and parse one SMS offline; never writes financial data."""
    del country_code
    digest = compute_sms_fingerprint(user_id, message)
    legacy_digest = compute_legacy_sms_fingerprint(user_id, message)
    lookup_digests = list(dict.fromkeys([digest, legacy_digest]))
    cache_key = f"{user_id}:{digest}"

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
        return {"status": "duplicate", "fingerprint": digest}

    cached = _cached_preview(cache_key)
    if cached is not None:
        return cached

    outcome = convert_single_sms_offline(
        user_id,
        message,
        confidence_threshold=confidence_threshold,
    )
    if outcome["status"] in ("candidate", "ignored"):
        _store_preview(cache_key, outcome)
    return outcome


def convert_bulk_sms(
    messages: Iterable[SmsMessage],
    *,
    user_id: str = "bulk",
    existing_digests: Optional[set[str]] = None,
    confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
    write_review_file: bool = False,
    review_dir: Optional[Path] = None,
    include_records: bool = True,
) -> dict[str, Any]:
    """Stream 100 to 100,000+ SMS in bounded chunks with deduplication and optional review-file export."""
    started = time.perf_counter()
    seen: set[str] = set(existing_digests or ())
    verified: list[dict[str, Any]] = []
    review: list[dict[str, Any]] = []
    excluded_breakdown: dict[str, int] = defaultdict(int)
    verified_total = 0
    review_total = 0
    duplicates = 0
    total_scanned = 0
    confidence_sum = 0.0

    chunk: list[SmsMessage] = []

    def _process_chunk(batch: list[SmsMessage]) -> None:
        nonlocal duplicates, total_scanned, confidence_sum, verified_total, review_total
        for msg in batch:
            total_scanned += 1
            digest = compute_sms_fingerprint(user_id, msg)
            legacy_digest = compute_legacy_sms_fingerprint(user_id, msg)
            if digest in seen or legacy_digest in seen:
                duplicates += 1
                continue
            seen.add(digest)
            seen.add(legacy_digest)

            res = convert_single_sms_offline(
                user_id,
                msg,
                confidence_threshold=confidence_threshold,
            )
            record = res["record"]
            if res["status"] == "candidate":
                verified_total += 1
                confidence_sum += float(record["confidence"])
                if include_records:
                    verified.append(record)
            elif res["status"] == "review":
                review_total += 1
                if include_records:
                    review.append(record)
            else:
                excluded_breakdown[record["classification"]] += 1

    for msg in messages:
        chunk.append(msg)
        if len(chunk) >= BULK_CHUNK_SIZE:
            _process_chunk(chunk)
            chunk.clear()
    if chunk:
        _process_chunk(chunk)

    elapsed_ms = max(0.01, (time.perf_counter() - started) * 1000)
    excluded_count = sum(excluded_breakdown.values())

    review_file: Optional[str] = None
    if write_review_file and review:
        target_dir = Path(review_dir) if review_dir else DEFAULT_EXPORT_DIR
        target_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        out_path = target_dir / f"sms_review_{stamp}_{uuid.uuid4().hex[:8]}.json"
        out_path.write_text(
            json.dumps(
                {
                    "generated_at": datetime.now(timezone.utc).isoformat(),
                    "count": len(review),
                    "items": review,
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        review_file = str(out_path)

    return {
        "summary": {
            "total_scanned": total_scanned,
            "verified_count": verified_total,
            "review_count": review_total,
            "excluded_count": excluded_count,
            "duplicate_count": duplicates,
            "average_confidence": round(confidence_sum / verified_total, 3) if verified_total else 0.0,
            "processing_ms": round(elapsed_ms, 2),
            "throughput_per_sec": round(total_scanned / (elapsed_ms / 1000), 1),
        },
        "excluded_breakdown": dict(excluded_breakdown),
        "verified": verified,
        "review": review,
        "review_file": review_file,
    }
