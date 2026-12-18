from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import re
import time
from collections import deque
from typing import Any, Optional

from groq import AsyncGroq, BadRequestError, RateLimitError
from pydantic import ValidationError

from app.config import get_gemini_api_key, get_gemini_model, get_groq_api_key, get_groq_model
from app.schemas import ExtractedFinancialEntity

logger = logging.getLogger(__name__)

_groq_client: AsyncGroq | None = None
_gemini_client: Any = None
_provider_locks: dict[str, asyncio.Lock] = {"groq": asyncio.Lock(), "gemini": asyncio.Lock()}
_usage_lock = asyncio.Lock()
_usage_windows: dict[str, deque[tuple[float, int]]] = {"groq": deque(), "gemini": deque()}
_provider_cooldown: dict[str, float] = {"groq": 0.0, "gemini": 0.0}


class GroqTemporarilyUnavailable(Exception):
    """No configured AI provider could complete a valid parse."""
    def __init__(self, message: str, retry_after: float | None = None):
        super().__init__(message)
        self.retry_after = retry_after


class InvalidBatchOutput(GroqTemporarilyUnavailable):
    """At least one provider returned invalid or incomplete JSON output."""


class ProviderFailure(Exception):
    def __init__(self, message: str, retry_after: float | None = None):
        super().__init__(message)
        self.retry_after = retry_after


class InvalidModelOutput(Exception):
    pass


def _env_int(name: str, default: int, minimum: int = 1) -> int:
    try:
        return max(minimum, int(os.getenv(name, str(default))))
    except ValueError:
        return default


def get_client() -> AsyncGroq:
    global _groq_client
    if _groq_client is None:
        _groq_client = AsyncGroq(api_key=get_groq_api_key())
    return _groq_client


def _get_gemini_client():
    global _gemini_client
    if _gemini_client is None:
        from google import genai
        _gemini_client = genai.Client(api_key=get_gemini_api_key())
    return _gemini_client


SCHEMA_INSTRUCTION = """{
  "is_financial": boolean,
  "domain": "NET_BANKING" | "CREDIT_CARD" | "BILL_PAYMENT" | "SUBSCRIPTION" | "NON_FINANCIAL",
  "transaction_type": "DEBIT" | "CREDIT" | "REFUND" | "TRANSFER" | "BILL_ALERT" | "MANDATE_CREATED" | null,
  "amount": number | null,
  "currency": ISO 4217 currency code | null,
  "instrument_type": "bank" | "credit" | "cash" | null,
  "institution_name": string | null,
  "account_mask": string | null,
  "merchant_raw": string | null,
  "merchant_clean": string | null,
  "category": string | null,
  "reference_id": string | null,
  "balance_after": number | null,
  "due_date": "YYYY-MM-DD" | null,
  "is_recurring": boolean
}"""

SYSTEM_PROMPT = f"""You are a financial SMS parser. Return only a JSON object matching this schema:
{SCHEMA_INSTRUCTION}

Rules:
1. NET_BANKING covers completed bank-account debits, credits, UPI, NEFT, IMPS and RTGS; use instrument_type=bank.
2. CREDIT_CARD covers card charges; use instrument_type=credit. BILL_PAYMENT covers bill and due-date notices; use BILL_ALERT.
3. SUBSCRIPTION covers executed standing instructions and recurring debits; set is_recurring=true.
4. NON_FINANCIAL covers OTPs, spam and promotions; set is_financial=false.
5. Only completed movements are DEBIT, CREDIT, REFUND or TRANSFER. Pending, declined, failed, bill-generated and mandate-setup messages are not completed transactions.
6. REFUND means a merchant refund credited back. TRANSFER means movement between the user's own accounts, never a merchant payment.
7. amount must be positive. Do not guess missing values. account_mask is only the explicitly shown final four digits, or null.
8. Normalize due_date to YYYY-MM-DD. Clean merchant names (swiggy@icici to Swiggy, AMZN MKTP to Amazon, NFLX to Netflix).
"""


def _parse_duration_seconds(raw: Any) -> float | None:
    if raw is None:
        return None
    text = str(raw).strip().lower()
    if not text:
        return None
    try:
        return max(0.0, float(text))
    except ValueError:
        pass
    total = 0.0
    matched = False
    for amount, unit in re.findall(r"(\d+(?:\.\d+)?)\s*(ms|s|m|h)", text):
        matched = True
        val = float(amount)
        total += val / 1000.0 if unit == "ms" else val * (60.0 if unit == "m" else 3600.0 if unit == "h" else 1.0)
    return max(0.0, total) if matched else None


def _retry_after_seconds(exc: Exception) -> float | None:
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", {}) or {}
    for header_name in (
        "retry-after",
        "Retry-After",
        "x-ratelimit-reset-tokens",
        "x-ratelimit-reset-requests",
    ):
        parsed = _parse_duration_seconds(headers.get(header_name))
        if parsed is not None:
            return parsed
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        for key in ("retry_after", "retry_after_seconds"):
            parsed = _parse_duration_seconds(body.get(key))
            if parsed is not None:
                return parsed
    msg_match = re.search(r"try again in\s+([0-9hms.\s]+)", str(exc), re.IGNORECASE)
    if msg_match:
        parsed = _parse_duration_seconds(msg_match.group(1))
        if parsed is not None:
            return parsed
    return None


def _provider_error_code(exc: Exception) -> str | None:
    """SDK versions expose API error codes either as attributes or in the body."""
    code = getattr(exc, "code", None)
    if code:
        return str(code).lower()
    body = getattr(exc, "body", None)
    if isinstance(body, str):
        try:
            body = json.loads(body)
        except (TypeError, ValueError):
            body = None
    if isinstance(body, dict):
        error = body.get("error", body)
        if isinstance(error, dict) and error.get("code"):
            return str(error["code"]).lower()
    return None


def provider_cooldown_remaining() -> float:
    """Shortest remaining cooldown across configured providers, or 0 if one is ready."""
    providers = _configured_providers()
    if not providers:
        return 0.0
    now = time.monotonic()
    waits = [max(0.0, _provider_cooldown[p] - now) for p in providers]
    return min(waits) if waits else 0.0
def _configured_providers() -> list[str]:
    order = [item.strip().lower() for item in os.getenv("AI_PROVIDER_ORDER", "groq,gemini").split(",") if item.strip()]
    has_groq = bool(os.getenv("GROQ_API_KEY", "").strip())
    has_gemini = bool(os.getenv("GEMINI_API_KEY", "").strip())
    configured = {"groq": has_groq, "gemini": has_gemini}
    providers = [name for name in order if name in configured and configured[name]]
    for name in ("groq", "gemini"):
        if configured[name] and name not in providers:
            providers.append(name)
    return providers


async def _reserve_tokens(provider: str, estimated_tokens: int) -> tuple[float, int]:
    """Small process-local token window to smooth bursts; provider limits remain authoritative."""
    tpm = _env_int(f"{provider.upper()}_SAFE_TPM", 6500 if provider == "groq" else 20000)
    estimated_tokens = min(estimated_tokens, tpm)
    while True:
        async with _usage_lock:
            window = _usage_windows[provider]
            now = time.monotonic()
            while window and window[0][0] <= now - 60:
                window.popleft()
            used = sum(count for _, count in window)
            cooldown_wait = max(0.0, _provider_cooldown[provider] - now)
            if used + estimated_tokens <= tpm and cooldown_wait <= 0:
                entry = (now, estimated_tokens)
                window.append(entry)
                return entry
            window_wait = max(0.0, window[0][0] + 60 - now) if used + estimated_tokens > tpm and window else 0.0
            wait = max(cooldown_wait, window_wait, 0.25 if used + estimated_tokens > tpm else 0.0)
        await asyncio.sleep(wait + random.uniform(0.05, 0.3))


async def _release_tokens(provider: str, entry: tuple[float, int] | None) -> None:
    if not entry:
        return
    async with _usage_lock:
        try:
            _usage_windows[provider].remove(entry)
        except ValueError:
            pass


def _prompt_tokens(prompt: str) -> int:
    # Conservative approximation for mixed UTF-8 SMS, system instructions and JSON framing.
    return max(1, (len(prompt.encode("utf-8")) + len(SYSTEM_PROMPT) + 2) // 3 + 100)


async def _call_groq(prompt: str, system_prompt: str, output_tokens: int, json_mode: bool = False) -> tuple[str, Any]:
    reservation: tuple[float, int] | None = None
    try:
        reservation = await _reserve_tokens("groq", _prompt_tokens(prompt) + output_tokens)
        result = await get_client().chat.completions.create(
            model=get_groq_model(),
            messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": prompt}],
            temperature=0.0,
            **({"response_format": {"type": "json_object"}} if json_mode else {}),
            max_tokens=output_tokens,
            timeout=25.0,
        )
        content = result.choices[0].message.content or ""
        return content, getattr(result, "usage", None)
    except RateLimitError as exc:
        await _release_tokens("groq", reservation)
        raise ProviderFailure("groq rate limited", _retry_after_seconds(exc)) from exc
    except BadRequestError as exc:
        if _provider_error_code(exc) == "json_validate_failed" and json_mode:
            # Groq's legacy JSON mode can reject some model generations; retry plain text once,
            # then validate the decoded content locally before accepting it.
            logger.warning("Groq rejected JSON mode output; retrying without response_format")
            return await _call_groq(prompt + "\nReturn exactly one complete JSON object and no other text.", system_prompt, output_tokens, False)
        raise ProviderFailure("groq rejected the request") from exc
    except ProviderFailure:
        raise
    except Exception as exc:
        raise ProviderFailure(f"groq request failed: {type(exc).__name__}") from exc


async def _call_gemini(prompt: str, system_prompt: str, schema: dict[str, Any], output_tokens: int) -> tuple[str, Any]:
    try:
        from google.genai import types
        await _reserve_tokens("gemini", _prompt_tokens(prompt) + output_tokens)
        response = await _get_gemini_client().aio.models.generate_content(
            model=get_gemini_model(),
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=0,
                max_output_tokens=output_tokens,
                response_mime_type="application/json",
                response_schema=schema,
            ),
        )
        usage = getattr(response, "usage_metadata", None)
        return response.text or "", usage
    except Exception as exc:
        status = getattr(exc, "status_code", None) or getattr(exc, "code", None)
        retry_after = _retry_after_seconds(exc)
        raise ProviderFailure(f"gemini request failed ({status or type(exc).__name__})", retry_after) from exc


def _log_usage(provider: str, usage: Any, batch_size: int) -> None:
    prompt_tokens = getattr(usage, "prompt_tokens", None) or getattr(usage, "prompt_token_count", None)
    output_tokens = getattr(usage, "completion_tokens", None) or getattr(usage, "candidates_token_count", None)
    cached = getattr(getattr(usage, "prompt_tokens_details", None), "cached_tokens", None)
    logger.info("AI usage provider=%s prompt_tokens=%s output_tokens=%s cached_tokens=%s batch_size=%d", provider, prompt_tokens, output_tokens, cached, batch_size)


def _extract_json(content: str) -> Any:
    text = content.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:].lstrip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start >= 0 and end > start:
            return json.loads(text[start:end + 1])
        raise


def _validate_entity(data: Any) -> ExtractedFinancialEntity:
    if not isinstance(data, dict):
        raise InvalidModelOutput("entity is not a JSON object")
    unknown = set(data) - set(ExtractedFinancialEntity.model_fields)
    if unknown:
        raise InvalidModelOutput("entity contains fields outside the schema")
    return ExtractedFinancialEntity.model_validate(data)


async def _generate_and_validate(prompt: str, system_prompt: str, schema: dict[str, Any], output_tokens: int, batch_size: int, validator) -> tuple[Any, str]:
    providers = _configured_providers()
    if not providers:
        raise GroqTemporarilyUnavailable("Configure GROQ_API_KEY or GEMINI_API_KEY for SMS parsing.")
    errors: list[str] = []
    had_invalid_output = False
    for provider in providers:
        async with _provider_locks[provider]:
            now = time.monotonic()
            if _provider_cooldown[provider] > now:
                errors.append(f"{provider}:cooldown")
                continue
            for repair_attempt in range(3):
                request_prompt = prompt
                if repair_attempt:
                    request_prompt += "\nYour previous output was invalid. Repair it and return only one JSON object matching the required schema. Use null for unknown optional values."
                try:
                    call = _call_groq if provider == "groq" else _call_gemini
                    if provider == "groq":
                        use_groq_json_mode = os.getenv("GROQ_JSON_MODE", "false").strip().lower() in ("1", "true", "yes")
                        content, usage = await call(request_prompt, system_prompt, output_tokens, use_groq_json_mode)
                    else:
                        content, usage = await call(request_prompt, system_prompt, schema, output_tokens)
                    data = _extract_json(content)
                    validated = validator(data)
                    _log_usage(provider, usage, batch_size)
                    return validated, provider
                except (json.JSONDecodeError, ValidationError, InvalidModelOutput, ValueError, TypeError) as exc:
                    had_invalid_output = True
                    errors.append(f"{provider}:invalid_output")
                    logger.warning("AI output validation failed provider=%s attempt=%d error=%s", provider, repair_attempt + 1, type(exc).__name__)
                except ProviderFailure as exc:
                    errors.append(f"{provider}:unavailable")
                    retry_delay = exc.retry_after
                    is_throttled = "rate limited" in str(exc)
                    if repair_attempt < 2 and (retry_delay is None or retry_delay <= 3):
                        delay = retry_delay if retry_delay is not None else 0.5 * (2 ** repair_attempt)
                        delay = min(4.0, delay + random.uniform(0.1, 0.5))
                        logger.warning("Retrying AI provider provider=%s after %.1fs", provider, delay)
                        await asyncio.sleep(delay)
                        continue
                    if retry_delay is not None:
                        _provider_cooldown[provider] = max(_provider_cooldown[provider], time.monotonic() + min(120.0, retry_delay))
                    elif is_throttled:
                        _provider_cooldown[provider] = time.monotonic() + 2 ** (repair_attempt + 1) + random.uniform(0.1, 0.7)
                    logger.warning("AI provider unavailable provider=%s; considering failover", provider)
                    break
    logger.error("All configured AI providers failed (%s)", ",".join(errors))
    exc_cls = InvalidBatchOutput if had_invalid_output else GroqTemporarilyUnavailable
    cooldown = provider_cooldown_remaining()
    raise exc_cls(
        "All configured SMS parsing providers are temporarily unavailable. Retry shortly.",
        retry_after=cooldown if cooldown > 0 else None,
    )


def _batch_schema() -> dict[str, Any]:
    entity_schema = ExtractedFinancialEntity.model_json_schema()
    return {
        "type": "object",
        "properties": {"results": {"type": "array", "items": {
            "type": "object",
            "properties": {"index": {"type": "integer"}, **entity_schema.get("properties", {})},
            "required": ["index", *entity_schema.get("required", [])],
            "additionalProperties": False,
        }}},
        "required": ["results"],
        "additionalProperties": False,
    }


async def parse_financial_sms_batch(messages: list[dict[str, str]]) -> list[ExtractedFinancialEntity]:
    """Parse a token-bounded group, validating every item before returning any results."""
    batch_system = SYSTEM_PROMPT + "\nReturn one object with a `results` array, one item per input, each with its zero-based `index` and all schema fields."
    user_prompt = json.dumps({"messages": messages}, ensure_ascii=False, separators=(",", ":"))
    output_tokens = min(2048, max(512, 180 * len(messages)))
    def validate_batch(data: Any) -> list[ExtractedFinancialEntity]:
        rows = data.get("results") if isinstance(data, dict) else None
        if not isinstance(rows, list) or len(rows) != len(messages):
            raise InvalidModelOutput("incomplete batch")
        by_index = {row["index"]: row for row in rows if isinstance(row, dict) and isinstance(row.get("index"), int)}
        if set(by_index) != set(range(len(messages))):
            raise InvalidModelOutput("invalid batch indexes")
        entities = []
        for index in range(len(messages)):
            row = dict(by_index[index])
            row.pop("index", None)
            entities.append(_validate_entity(row))
        return entities

    entities, provider = await _generate_and_validate(
        user_prompt, batch_system, _batch_schema(), output_tokens, len(messages), validate_batch
    )
    try:
        logger.info("AI parse completed provider=%s batch_size=%d", provider, len(entities))
        return entities
    except Exception as exc:
        logger.warning("AI batch formatting failed (%s)", type(exc).__name__)
        raise GroqTemporarilyUnavailable("The SMS parser returned an invalid batch. Retry these messages shortly.") from exc


async def parse_financial_sms(
    sms_body: str,
    sender: str = "",
    timestamp_iso: Optional[str] = None,
    country_code: str = "IN",
) -> ExtractedFinancialEntity:
    user_prompt = f"Sender: {sender or 'UNKNOWN'}\nCountry: {country_code}\nTimestamp: {timestamp_iso or 'Unknown'}\nSMS: \"\"\"{sms_body}\"\"\""
    try:
        entity, provider = await _generate_and_validate(
            user_prompt, SYSTEM_PROMPT, ExtractedFinancialEntity.model_json_schema(), 512, 1,
            _validate_entity,
        )
        if entity.due_date and ("bill" in sms_body.lower() or entity.transaction_type == "BILL_ALERT"):
            entity.domain = "BILL_PAYMENT"
        logger.info("AI parse completed provider=%s", provider)
        return entity
    except GroqTemporarilyUnavailable:
        raise
    except (ValidationError, InvalidModelOutput, ValueError, TypeError) as exc:
        logger.warning("AI output failed strict local schema validation (%s)", type(exc).__name__)
        raise GroqTemporarilyUnavailable("The SMS parser could not produce valid structured output. Retry shortly.") from exc
