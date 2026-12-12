from __future__ import annotations

import asyncio
import json
import logging
import random
import time
from typing import Any, Optional
from groq import AsyncGroq, BadRequestError, RateLimitError

from app.config import get_groq_api_key, get_groq_model
from app.schemas import ExtractedFinancialEntity

logger = logging.getLogger(__name__)

_groq_client: AsyncGroq | None = None
_groq_queue = asyncio.Lock()
_next_request_at = 0.0


class GroqTemporarilyUnavailable(Exception):
    """The request was throttled or failed transiently and can be retried later."""


def _retry_after_seconds(exc: RateLimitError) -> float | None:
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", {}) or {}
    value = headers.get("retry-after") or headers.get("Retry-After")
    if value:
        try:
            return max(0.0, float(value))
        except (TypeError, ValueError):
            pass
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        for key in ("retry_after", "retry_after_seconds"):
            try:
                if body.get(key) is not None:
                    return max(0.0, float(body[key]))
            except (TypeError, ValueError):
                pass
    return None


def get_client() -> AsyncGroq:
    global _groq_client
    if _groq_client is None:
        _groq_client = AsyncGroq(api_key=get_groq_api_key())
    return _groq_client


SCHEMA_INSTRUCTION = """{
  "is_financial": boolean,
  "domain": "NET_BANKING" | "CREDIT_CARD" | "BILL_PAYMENT" | "SUBSCRIPTION" | "NON_FINANCIAL",
  "transaction_type": "DEBIT" | "CREDIT" | "REFUND" | "TRANSFER" | "BILL_ALERT" | "MANDATE_CREATED" | null,
  "amount": number | null,
  "currency": ISO 4217 currency code | null,
  "instrument_type": "bank" | "credit" | "cash",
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

SYSTEM_PROMPT = f"""You are a financial SMS parser. Output only a valid JSON object matching this schema:
{SCHEMA_INSTRUCTION}

Rules:
1. domain:
   - "NET_BANKING": Debits, credits, transfers, UPI, NEFT, IMPS, RTGS on savings/checking accounts. Set instrument_type="bank".
   - "CREDIT_CARD": Swipes, charges, online card payments, card limits. Set instrument_type="credit".
   - "BILL_PAYMENT": Bill generated alerts, statement notices, due date reminders. Set transaction_type="BILL_ALERT".
   - "SUBSCRIPTION": Standing instructions (SI), e-mandates, recurring debits (Netflix, Spotify, Gym, AWS). Set is_recurring=true.
   - "NON_FINANCIAL": Pure OTPs without debits, spam, or promotional texts. Set is_financial=false.
2. Amount must be a positive number.
3. Clean messy merchants (e.g., 'swiggy@icici' -> 'Swiggy', 'AMZN MKTP' -> 'Amazon', 'NFLX' -> 'Netflix').
4. If due date is present, normalize to YYYY-MM-DD format.
5. Classify only a completed movement as DEBIT, CREDIT, REFUND, or TRANSFER. A pending, declined, failed, bill-generated, or mandate-setup message is not a completed transaction.
6. Use REFUND only when a merchant refund is credited back. Use TRANSFER for money moved between the user's own accounts; never label a payment to a merchant as a transfer.
7. account_mask must contain only the final four digits when the message explicitly shows an account/card suffix. Return null when absent or unclear; never return a full account number.
8. Use the issuer/bank named in the SMS or sender when clear. Do not guess an institution, account suffix, amount, or currency.
"""


async def _call_groq_with_retry(
    client: AsyncGroq,
    model: str,
    user_prompt: str,
    system_prompt: str = SYSTEM_PROMPT,
    max_tokens: int = 512,
):
    global _next_request_at
    prompt = user_prompt
    json_retried = False
    # One process-wide queue prevents a 100-message preview from bursting Groq.
    # A two-second spacing is a conservative 30 requests/minute ceiling.
    async with _groq_queue:
        for attempt in range(4):
            delay = max(0.0, _next_request_at - time.monotonic())
            if delay:
                await asyncio.sleep(delay)
            try:
                result = await client.chat.completions.create(
                    model=model,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": prompt},
                    ],
                    temperature=0.0,
                    response_format={"type": "json_object"},
                    max_tokens=max_tokens,
                    timeout=25.0,
                )
                _next_request_at = time.monotonic() + 2.0
                return result
            except RateLimitError as exc:
                retry_after = _retry_after_seconds(exc)
                if attempt >= 3:
                    raise GroqTemporarilyUnavailable("Groq rate limit is still active; retry the SMS preview shortly.") from exc
                backoff = retry_after if retry_after is not None else min(30.0, 2.0 ** attempt)
                # Jitter avoids clients/workers retrying together after a shared cooldown.
                delay = min(120.0, backoff + random.uniform(0.1, 0.8))
                _next_request_at = max(_next_request_at, time.monotonic() + delay)
                logger.warning("Groq rate limited a request; retrying after %.1f seconds (attempt %d/4)", delay, attempt + 1)
            except BadRequestError as exc:
                if getattr(exc, "code", None) == "json_validate_failed" and not json_retried:
                    json_retried = True
                    prompt = user_prompt + "\n\nReturn exactly one complete JSON object matching the schema. Do not include markdown, comments, or text before or after the object. Use null for unknown fields."
                    _next_request_at = time.monotonic() + 2.0
                    logger.warning("Groq JSON validation failed; retrying once with stricter output instructions")
                    continue
                raise GroqTemporarilyUnavailable("The SMS parser could not produce valid structured output. Retry this preview shortly.") from exc
            except Exception as exc:
                logger.warning("Groq request failed transiently: %s", type(exc).__name__)
                raise GroqTemporarilyUnavailable("The SMS parser is temporarily unavailable; retry this preview shortly.") from exc
    raise GroqTemporarilyUnavailable("The SMS parser is temporarily unavailable; retry this preview shortly.")


async def parse_financial_sms_batch(messages: list[dict[str, str]]) -> list[ExtractedFinancialEntity]:
    """Parse a token-bounded group in one provider request, preserving input order."""
    client = get_client()
    model = get_groq_model()
    batch_system = SYSTEM_PROMPT + "\nFor this request, return exactly one JSON object with a `results` array. Each result must contain its zero-based `index` and every field in the schema above. Return exactly one result for each input item, in the same order."
    user_prompt = json.dumps({"messages": messages}, ensure_ascii=False, separators=(",", ":"))
    try:
        completion = await _call_groq_with_retry(
            client, model, user_prompt, batch_system,
            max_tokens=min(4096, max(512, 180 * len(messages))),
        )
        content = completion.choices[0].message.content or "{}"
        parsed = json.loads(content)
        rows = parsed.get("results") if isinstance(parsed, dict) else None
        if not isinstance(rows, list) or len(rows) != len(messages):
            raise ValueError("Model returned an incomplete SMS batch")
        by_index = {int(row["index"]): row for row in rows if isinstance(row, dict) and "index" in row}
        if set(by_index) != set(range(len(messages))):
            raise ValueError("Model returned invalid SMS batch indexes")
        entities = []
        for index in range(len(messages)):
            row = dict(by_index[index])
            row.pop("index", None)
            entities.append(ExtractedFinancialEntity(**row))
        usage = getattr(completion, "usage", None)
        details = getattr(usage, "prompt_tokens_details", None)
        logger.info("Groq batch usage count=%d prompt_tokens=%s cached_tokens=%s", len(messages), getattr(usage, "prompt_tokens", None), getattr(details, "cached_tokens", 0) or 0)
        return entities
    except GroqTemporarilyUnavailable:
        raise
    except Exception as exc:
        logger.warning("Groq batch output invalid (%s); retryable batch failure", type(exc).__name__)
        raise GroqTemporarilyUnavailable("The SMS parser returned an incomplete batch. Retry these messages shortly.") from exc


async def parse_financial_sms(
    sms_body: str,
    sender: str = "",
    timestamp_iso: Optional[str] = None,
    country_code: str = "IN",
) -> ExtractedFinancialEntity:
    """
    Parses unstructured SMS text using Groq with the configured model.
    Includes automatic retry for rate limits.
    """
    client = get_client()
    model = get_groq_model()

    user_prompt = f"Sender: {sender or 'UNKNOWN'}\nCountry: {country_code}\nTimestamp: {timestamp_iso or 'Unknown'}\nSMS: \"\"\"{sms_body}\"\"\""

    try:
        completion = await _call_groq_with_retry(client, model, user_prompt)
        usage = getattr(completion, "usage", None)
        prompt_tokens = getattr(usage, "prompt_tokens", None)
        details = getattr(usage, "prompt_tokens_details", None)
        cached_tokens = getattr(details, "cached_tokens", 0) or 0
        if prompt_tokens is not None:
            logger.info(
                "Groq prompt usage model=%s prompt_tokens=%s cached_tokens=%s",
                model,
                prompt_tokens,
                cached_tokens,
            )
        content = completion.choices[0].message.content or "{}"
        data = json.loads(content)

        # Normalize domain if bill indicators exist
        if data.get("due_date") and ("bill" in sms_body.lower() or data.get("transaction_type") == "BILL_ALERT"):
            data["domain"] = "BILL_PAYMENT"

        return ExtractedFinancialEntity(**data)
    except GroqTemporarilyUnavailable:
        raise
    except Exception as exc:
        logger.warning("Groq parsing failed or produced invalid JSON: %s", exc)
        return ExtractedFinancialEntity(
            is_financial=False,
            domain="NON_FINANCIAL",
            transaction_type=None,
        )
