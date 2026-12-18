from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal, Optional

from app.classifier import ClassificationResult
from app.normalizer import NormalizedSms
from app.parser import ParsedSms

DEFAULT_CONFIDENCE_THRESHOLD = 0.70

RouteDecision = Literal["verified", "review", "excluded"]


@dataclass(frozen=True, slots=True)
class ValidationOutcome:
    decision: RouteDecision
    confidence: float
    validation_errors: tuple[str, ...]
    warnings: tuple[str, ...]
    review_reason: Optional[str]


def compute_confidence(cls: ClassificationResult, parsed: ParsedSms) -> tuple[float, tuple[str, ...], tuple[str, ...]]:
    errors: list[str] = []
    warnings: list[str] = []

    if cls.classification in ("OTP", "PROMO", "LOAN_OFFER", "BILL_ALERT", "MANDATE_ALERT"):
        return 0.95, (), ()
    if cls.classification == "SCAM":
        return 0.15, ("scam_or_suspicious_content",), ()
    if cls.classification == "FAILED_TXN":
        return 0.85, ("transaction_failed_or_declined",), ()
    if cls.classification == "PENDING_TXN":
        return 0.65, ("transaction_pending_not_completed",), ()

    score = 0.0
    if cls.is_financial_movement and cls.outcome in ("successful", "refunded", "reversed"):
        score += 0.30
    else:
        errors.append("no_confirmed_money_movement")

    if parsed.amount is not None and parsed.amount > 0:
        score += 0.15 if parsed.used_default_currency else 0.25
    else:
        errors.append("missing_or_invalid_amount")

    if parsed.tx_type in ("income", "expense", "transfer"):
        score += 0.15
    else:
        errors.append("unknown_transaction_direction")

    if parsed.date is not None:
        score += 0.10 if parsed.date_from_text else 0.05
        if not parsed.date_from_text:
            warnings.append("date_from_device_timestamp")
    else:
        errors.append("missing_or_invalid_date")

    if parsed.institution_name or parsed.account_mask:
        score += 0.10
    else:
        score -= 0.15
        warnings.append("missing_bank_and_account_mask")

    if parsed.merchant_clean or parsed.reference_id or parsed.balance_after is not None:
        score += 0.10

    if parsed.amount_candidates_count > 1:
        score -= 0.20
        warnings.append("multiple_candidate_amounts_in_sms")

    if parsed.tx_type == "transfer":
        # Own-account transfers should be reviewed rather than auto-imported as expense/income.
        warnings.append("self_transfer_requires_review")

    bounded = round(max(0.0, min(1.0, score)), 2)
    return bounded, tuple(errors), tuple(warnings)


def validate_and_route(
    norm: NormalizedSms,
    cls: ClassificationResult,
    parsed: ParsedSms,
    confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
) -> ValidationOutcome:
    confidence, errors, warnings = compute_confidence(cls, parsed)

    if cls.classification in ("OTP", "PROMO", "LOAN_OFFER", "BILL_ALERT", "MANDATE_ALERT"):
        return ValidationOutcome("excluded", confidence, errors, warnings, None)

    if cls.classification == "SCAM":
        return ValidationOutcome("review", confidence, errors, warnings, "suspicious_or_scam_sms")

    if cls.classification == "FAILED_TXN":
        return ValidationOutcome("review", confidence, errors, warnings, "failed_or_declined_transaction")

    if cls.classification == "PENDING_TXN":
        return ValidationOutcome("review", confidence, errors, warnings, "pending_or_unconfirmed_transaction")

    if cls.classification == "UNKNOWN":
        return ValidationOutcome("review", confidence, errors, warnings, "unknown_template_requires_review")

    if parsed.tx_type == "transfer":
        return ValidationOutcome("review", confidence, errors, warnings, "transfer_requires_account_confirmation")

    if errors or confidence < confidence_threshold:
        reason = errors[0] if errors else "low_extraction_confidence"
        return ValidationOutcome("review", confidence, errors, warnings, reason)

    return ValidationOutcome("verified", confidence, (), warnings, None)


def build_structured_record(
    *,
    fingerprint: str,
    source_message_id: str,
    sender: str,
    norm: NormalizedSms,
    cls: ClassificationResult,
    parsed: ParsedSms,
    validation: ValidationOutcome,
) -> dict[str, Any]:
    """Produce a zero-fabrication JSON record (missing optional fields stay None)."""
    fallback_desc = (
        parsed.merchant_clean
        or parsed.merchant_raw
        or (f"{parsed.institution_name} transaction" if parsed.institution_name else None)
    )
    return {
        "fingerprint": fingerprint,
        "source_message_id": source_message_id,
        "sender": norm.sender_code or sender,
        "classification": cls.classification,
        "outcome": parsed.outcome,
        "decision": validation.decision,
        "confidence": validation.confidence,
        "review_reason": validation.review_reason,
        "validation_errors": list(validation.validation_errors),
        "warnings": list(validation.warnings),
        "amount": parsed.amount,
        "currency": parsed.currency,
        "type": parsed.tx_type,
        "category": parsed.category if parsed.amount is not None else None,
        "description": fallback_desc,
        "date": parsed.date,
        "institution_name": parsed.institution_name,
        "account_mask": parsed.account_mask,
        "instrument_type": parsed.instrument_type,
        "reference_id": parsed.reference_id,
        "balance_after": parsed.balance_after,
        "is_recurring": parsed.is_recurring,
    }
