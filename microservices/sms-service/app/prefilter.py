from __future__ import annotations

from app.classifier import classify_sms
from app.normalizer import normalize_sms

_REASON_MAP = {
    "OTP": "otp_only",
    "FAILED_TXN": "failed_transaction",
    "PROMO": "marketing_promo",
    "LOAN_OFFER": "marketing_promo",
}


def fast_prefilter(body: str, sender: str = "") -> tuple[bool, str]:
    """Allow only likely completed transaction alerts through the quick prefilter."""
    norm = normalize_sms(body, sender)
    if len(norm.text) < 10:
        return True, "too_short"
    cls = classify_sms(norm)
    if cls.is_financial_movement:
        return False, "transaction_candidate"
    reason = _REASON_MAP.get(cls.classification, "no_completed_transaction_signal")
    if cls.classification == "PROMO" and "non_financial_text" in cls.reasons:
        return True, "no_completed_transaction_signal"
    return True, reason
