from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

from app.normalizer import NormalizedSms

ClassificationLabel = Literal[
    "TRANSACTION",
    "OTP",
    "PROMO",
    "LOAN_OFFER",
    "SCAM",
    "BILL_ALERT",
    "MANDATE_ALERT",
    "FAILED_TXN",
    "PENDING_TXN",
    "UNKNOWN",
]
TransactionOutcome = Literal[
    "successful",
    "failed",
    "pending",
    "refunded",
    "reversed",
    "non_transaction",
    "unknown",
]
DirectionHint = Literal["debit", "credit", "transfer", "unknown"]

_OTP_RE = re.compile(
    r"\b(?:otp|one[- ]time\s+password|verification\s+code|security\s+code|login\s+code|2fa\s+code|auth\s+code|secret\s+code|mpin|pin\s+is)\b"
    r"|do\s+not\s+share\s+(?:this|it|otp|code)\s+with\s+anyone",
    re.I,
)
_OTP_PENDING_ACTION_RE = re.compile(
    r"\b(?:is\s+your\s+otp|use\s+otp|enter\s+otp|otp\s+(?:is|:)|valid\s+for\s+\d+\s*(?:min|sec))\b",
    re.I,
)

_SCAM_THREAT_RE = re.compile(
    r"\b(?:account\s+(?:will\s+be|has\s+been|is)\s+(?:blocked|suspended|frozen|deactivated|closed)"
    r"|kyc\s+(?:expired|pending|blocked|suspended)|pan\s+(?:card\s+)?(?:update|blocked)"
    r"|electricity\s+will\s+be\s+disconnected)\b",
    re.I,
)
_SHORT_URL_RE = re.compile(
    r"https?://(?:bit\.ly|tinyurl\.com|cutt\.ly|rb\.gy|is\.gd|t\.co|ow\.ly|tiny\.cc)/\S+",
    re.I,
)
_LOTTERY_RE = re.compile(
    r"\b(?:congratulations[,!]?\s+(?:you\s+have\s+)?won|lottery\s+winner|lucky\s+draw\s+winner|claim\s+your\s+(?:prize|cash\s+reward))\b",
    re.I,
)

_LOAN_OFFER_RE = re.compile(
    r"\b(?:pre[- ]?approved\s+(?:personal\s+|business\s+|home\s+)?loan|instant\s+(?:personal\s+)?loan|apply\s+for\s+(?:instant\s+)?loan"
    r"|lowest\s+interest\s+rate|zero\s+processing\s+fee|loan\s+up\s+to|eligible\s+for\s+(?:a\s+)?loan)\b",
    re.I,
)
_PROMO_RE = re.compile(
    r"\b(?:exclusive\s+offer|special\s+(?:discount|offer)|use\s+coupon|promo\s*code|flat\s+\d+%\s+off|save\s+up\s+to"
    r"|upgrade\s+your\s+(?:credit\s+)?card|credit\s+limit\s+increase|apply\s+now|shop\s+now|grab\s+now"
    r"|limited\s+period\s+offer|no[- ]cost\s+emi\s+offer|start\s+(?:a\s+)?sip|unsubscribe|opt[- ]out)\b",
    re.I,
)

_FAILED_RE = re.compile(
    r"\b(?:transaction|payment|purchase|txn|upi|transfer|debit|auto[- ]?debit)\b.{0,45}\b(?:declined|failed|unsuccessful|not\s+completed|rejected|timed\s+out|cancelled|canceled)\b"
    r"|\b(?:declined|failed|unsuccessful|rejected|cancelled|canceled)\b.{0,35}\b(?:transaction|payment|purchase|txn|card|upi)\b"
    r"|\b(?:insufficient\s+(?:funds|balance)|wrong\s+pin|incorrect\s+pin|exceeded\s+(?:card|daily)\s+limit)\b",
    re.I,
)
_PENDING_RE = re.compile(
    r"\b(?:collect\s+request|payment\s+request|has\s+requested|approve\s+the\s+(?:upi\s+)?request"
    r"|transaction\s+(?:initiated|pending|in\s+progress)|payment\s+(?:initiated|pending|under\s+process)"
    r"|will\s+be\s+(?:credited|debited)|upcoming\s+auto[- ]?debit|scheduled\s+(?:to\s+be\s+)?debited)\b",
    re.I,
)
_BILL_RE = re.compile(
    r"\b(?:bill\s+(?:of|for).{0,30}(?:generated|is\s+due)|statement\s+(?:for|generated)|total\s+(?:amt|amount)\s+due|min(?:imum)?\s+(?:amt\s+)?due|payment\s+due\s+on|due\s+date\s*[:\-])\b",
    re.I,
)
_MANDATE_SETUP_RE = re.compile(
    r"\b(?:e[- ]?mandate|mandate|autopay|standing\s+instruction)\b.{0,40}\b(?:created|registered|approved|set\s*up|modified|revoked|paused|cancelled)\b",
    re.I,
)

_REFUND_RE = re.compile(
    r"\brefund(?:ed)?\b.{0,45}\b(?:credited|processed|received|initiated\s+to\s+account|completed|deposited|to\s+your)\b"
    r"|\b(?:credited|received|processed)\b.{0,35}\brefund\b",
    re.I,
)
_REVERSAL_RE = re.compile(
    r"\brevers(?:ed|al)\b.{0,45}\b(?:credited|a/c|acct|account|card|wallet|rs\.?|inr|₹)\b"
    r"|\b(?:rs\.?|inr|₹).{0,30}\brevers(?:ed|al)\b",
    re.I,
)

_DEBIT_EVENT_RE = re.compile(
    r"\b(?:debited|spent|charged|withdrawn|deducted|auto[- ]?debited)\b"
    r"|\bpaid\s+(?:from|to|towards|for|at|via|using|on)\b"
    r"|\bpaid\b.{0,15}(?:₹|\brs\.?|\binr\b|\busd\b|\$)"
    r"|\bsent\b.{0,40}\bto\b"
    r"|\bstanding\s+instruction\b.{0,90}\bexecuted\b"
    r"|\b(?:purchase|txn|transaction|payment)\s+(?:of|for)\b.{0,45}\b(?:made|at|on|using|successful|completed|approved)\b"
    r"|\btransferred\b.{0,35}\b(?:from\s+(?:your\s+)?a/c|to)\b",
    re.I,
)
_CREDIT_EVENT_RE = re.compile(
    r"\bcredited\b"
    r"|\breceived\b.{0,40}\b(?:in\s+(?:your\s+)?a/c|from)\b"
    r"|\bdeposited\s+(?:in|into|to)\b"
    r"|\b(?:salary|cashback|dividend|interest)\b.{0,25}\bcredited\b",
    re.I,
)
_TRANSFER_OWN_RE = re.compile(
    r"\bself[- ]?transfer\b|\btransferred\s+between\s+your\s+accounts\b",
    re.I,
)
_FINANCIAL_CONTEXT_RE = re.compile(
    r"(?:₹|\brs\.?|\binr\b|\busd\b|\$)\s*\d|\b(?:a/c|acct|account|card|upi|vpa|neft|imps|rtgs|wallet)\b",
    re.I,
)


@dataclass(frozen=True, slots=True)
class ClassificationResult:
    classification: ClassificationLabel
    outcome: TransactionOutcome
    direction_hint: DirectionHint
    is_financial_movement: bool
    is_suspicious: bool
    reasons: tuple[str, ...]


def classify_sms(norm: NormalizedSms) -> ClassificationResult:
    text = norm.text
    if len(text) < 10:
        return ClassificationResult("UNKNOWN", "non_transaction", "unknown", False, False, ("too_short",))

    has_debit = bool(_DEBIT_EVENT_RE.search(text))
    has_credit = bool(_CREDIT_EVENT_RE.search(text))
    has_refund = bool(_REFUND_RE.search(text))
    has_reversal = bool(_REVERSAL_RE.search(text))

    # 1. Phishing / Scam gate first so dangerous texts never become transactions.
    if (_LOTTERY_RE.search(text) and not _LOAN_OFFER_RE.search(text)) or (_SCAM_THREAT_RE.search(text) and (_SHORT_URL_RE.search(text) or "http" in norm.lower)):
        return ClassificationResult("SCAM", "non_transaction", "unknown", False, True, ("scam_or_phishing_pattern",))
    if _SHORT_URL_RE.search(text) and _FINANCIAL_CONTEXT_RE.search(text) and not (has_debit or has_credit):
        return ClassificationResult("SCAM", "non_transaction", "unknown", False, True, ("suspicious_short_url",))

    # 2. OTP gate (including "OTP ... for txn of Rs X" which is NOT completed movement).
    if _OTP_RE.search(text) and (_OTP_PENDING_ACTION_RE.search(text) or not (has_debit or has_credit)):
        return ClassificationResult("OTP", "non_transaction", "unknown", False, False, ("otp_verification",))

    # 3. Failed / Pending before completed verbs because failed SMS often say "debit failed".
    if _FAILED_RE.search(text):
        direction: DirectionHint = "debit" if has_debit else ("credit" if has_credit else "unknown")
        return ClassificationResult("FAILED_TXN", "failed", direction, False, False, ("failed_or_declined_transaction",))

    if _PENDING_RE.search(text) and not (has_debit or has_credit or has_refund or has_reversal):
        return ClassificationResult("PENDING_TXN", "pending", "unknown", False, False, ("pending_or_collect_request",))

    # 4. Loan offers & marketing promos (keep "cashback credited" allowed!).
    if _LOAN_OFFER_RE.search(text) and not (has_debit or has_credit):
        return ClassificationResult("LOAN_OFFER", "non_transaction", "unknown", False, False, ("loan_offer",))
    if _PROMO_RE.search(text) and not (has_debit or has_credit or has_refund):
        return ClassificationResult("PROMO", "non_transaction", "unknown", False, False, ("promotional_message",))

    # 5. Bill reminders & mandate registrations without execution.
    if _BILL_RE.search(text) and not (has_debit or has_credit):
        return ClassificationResult("BILL_ALERT", "non_transaction", "unknown", False, False, ("bill_statement_notice",))
    if _MANDATE_SETUP_RE.search(text) and not re.search(r"\bexecuted\b|\bdebited\b", text, re.I):
        return ClassificationResult("MANDATE_ALERT", "non_transaction", "unknown", False, False, ("mandate_setup_notice",))

    # 6. Refund & Reversal (separate outcomes!).
    if has_refund:
        return ClassificationResult("TRANSACTION", "refunded", "credit", True, False, ("refund_credited",))
    if has_reversal:
        return ClassificationResult("TRANSACTION", "reversed", "credit", True, False, ("reversal_credited",))

    # 7. Completed Debit / Credit / Transfer.
    if has_debit or has_credit:
        if _TRANSFER_OWN_RE.search(text):
            return ClassificationResult("TRANSACTION", "successful", "transfer", True, False, ("self_transfer",))
        # Indian UPI alerts commonly write: "Rs 500 debited from A/c XX1234 and credited to swiggy@icici".
        if has_debit and has_credit:
            debit_pos = _DEBIT_EVENT_RE.search(text).start()  # type: ignore[union-attr]
            credit_pos = _CREDIT_EVENT_RE.search(text).start()  # type: ignore[union-attr]
            direction_hint: DirectionHint = "debit" if debit_pos <= credit_pos else "credit"
        elif has_debit:
            direction_hint = "debit"
        else:
            direction_hint = "credit"
        return ClassificationResult("TRANSACTION", "successful", direction_hint, True, False, (f"completed_{direction_hint}",))

    if _FINANCIAL_CONTEXT_RE.search(text):
        return ClassificationResult("UNKNOWN", "unknown", "unknown", False, False, ("ambiguous_financial_template",))
    return ClassificationResult("PROMO", "non_transaction", "unknown", False, False, ("non_financial_text",))
