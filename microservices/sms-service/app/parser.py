from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal, Optional

from app.classifier import ClassificationResult
from app.normalizer import (
    CURRENCY_MAP,
    NormalizedSms,
    extract_transaction_date,
    parse_amount_value,
)

_BALANCE_CLAUSE_RE = re.compile(
    r"(?:avl\.?\s*bal(?:ance)?|avail(?:able)?\.?\s*bal(?:ance)?|clear\s*bal(?:ance)?|closing\s*bal(?:ance)?"
    r"|bal(?:ance)?|avl\.?\s*lmt|avail(?:able)?\s*(?:credit\s*)?limit|min(?:imum)?\s*(?:amt\s+)?due|total\s*(?:amt\s+)?due)"
    r"\s*(?:is|of|:|-)?\s*(?P<cur>₹|\$|€|£|rs\.?|inr|usd|eur|gbp|aed|sgd)?\s*(?P<amt>[0-9][0-9,]*(?:\.\d{1,2})?)",
    re.I,
)
_CURRENCY_FIRST_RE = re.compile(
    r"(?P<cur>₹|\$|€|£|\brs\.?|\binr\b|\busd\b|\beur\b|\bgbp\b|\baed\b|\bsgd\b)\s*(?P<amt>[0-9][0-9,]*(?:\.\d{1,2})?)\b",
    re.I,
)
_AMOUNT_FIRST_RE = re.compile(
    r"\b(?P<amt>[0-9][0-9,]*(?:\.\d{1,2})?)\s*(?P<cur>inr|usd|eur|gbp|aed|sgd|rs\.?|/-)\b",
    re.I,
)
_VERB_AMOUNT_RE = re.compile(
    r"\b(?:debited|credited|spent|charged|paid|withdrawn|deducted|refunded|reversed)\b(?:\s+(?:by|for|of|with))?\s*(?P<amt>[0-9][0-9,]*(?:\.\d{1,2})?)\b",
    re.I,
)

_MASK_RE = re.compile(
    r"(?:a/c|acct|account|credit\s*card|debit\s*card|card(?:\s*no\.?)?|a/c\s*no\.?)\s*(?:ending(?:\s+(?:with|in))?|no\.?|is|#)?\s*[xX*\s-]*?(\d{4})\b"
    r"|\b[xX*]{2,}(\d{4})\b",
    re.I,
)
_REF_RE = re.compile(
    r"\b(?:upi\s*ref(?:\s*no\.?)?|imps\s*ref(?:\s*no\.?)?|neft\s*ref|utr|rrn|ref(?:\s*no\.?|#|:)?|txn\s*(?:id|no\.?)|transaction\s*id|auth\s*code)"
    r"\s*(?:is|no\.?|:|-|#)?\s*([A-Z0-9]{6,22})\b",
    re.I,
)
_VPA_RE = re.compile(
    r"\b(?:to\s+vpa|from\s+vpa|vpa)\s+([a-zA-Z0-9._-]+@[a-zA-Z0-9]+)"
    r"|\bupi/[^/\s]+/([a-zA-Z0-9._ -]{2,40})",
    re.I,
)
_MERCHANT_CLAUSE_RE = re.compile(
    r"\b(?:at|towards|paid\s+to|sent\s+to|credited\s+to|debited\s+for|neft\s+from|imps\s+from|received\s+from|info[:\s]+(?:upi|inb|bil|vps|ips)?[/:\s]*)\s+"
    r"([A-Za-z0-9][A-Za-z0-9 &*._'/@-]{1,45}?)"
    r"(?=\s*(?:\.|,|;|\bon\b|\bat\b|\bref\b|\butr\b|\bupi\b|\bavl\b|\bavail|\bbal\b|\bif\b|\bvia\b|\bnot\b|\bcall\b|\bhttp|$))",
    re.I,
)
_RECURRING_RE = re.compile(
    r"\b(?:standing\s+instruction|auto[- ]?debit(?:ed)?|e[- ]?mandate|recurring|subscription)\b",
    re.I,
)
_CREDIT_INSTRUMENT_RE = re.compile(
    r"\b(?:credit\s*card|cc\s*[xX*]|available\s*(?:credit\s*)?limit|avl\.?\s*lmt|amex|sbi\s*card|onecard|slice\s*card)\b",
    re.I,
)
_WALLET_INSTRUMENT_RE = re.compile(
    r"\b(?:paytm\s*wallet|amazon\s*pay\s*(?:balance|wallet)|phonepe\s*wallet|mobikwik\s*wallet|pluxee|sodexo|wallet)\b",
    re.I,
)

BRAND_ALIASES: tuple[tuple[str, str], ...] = (
    ("swiggy", "Swiggy"),
    ("zomato", "Zomato"),
    ("amzn", "Amazon"),
    ("amazon", "Amazon"),
    ("flipkart", "Flipkart"),
    ("myntra", "Myntra"),
    ("ajio", "Ajio"),
    ("nykaa", "Nykaa"),
    ("uber", "Uber"),
    ("ola", "Ola"),
    ("rapido", "Rapido"),
    ("netflix", "Netflix"),
    ("nflx", "Netflix"),
    ("spotify", "Spotify"),
    ("hotstar", "Disney+ Hotstar"),
    ("primevideo", "Prime Video"),
    ("youtube", "YouTube"),
    ("apple", "Apple"),
    ("bigbasket", "BigBasket"),
    ("blinkit", "Blinkit"),
    ("zepto", "Zepto"),
    ("instamart", "Swiggy Instamart"),
    ("dmart", "DMart"),
    ("starbucks", "Starbucks"),
    ("dominos", "Domino's"),
    ("mcdonald", "McDonald's"),
    ("kfc", "KFC"),
    ("airtel", "Airtel"),
    ("jio", "Jio"),
    ("vi ", "Vi"),
    ("bescom", "BESCOM"),
    ("irctc", "IRCTC"),
    ("makemytrip", "MakeMyTrip"),
    ("indigo", "IndiGo"),
    ("bookmyshow", "BookMyShow"),
    ("apollo", "Apollo Pharmacy"),
    ("pharmeasy", "PharmEasy"),
    ("1mg", "Tata 1mg"),
    ("cred", "CRED"),
    ("zerodha", "Zerodha"),
    ("groww", "Groww"),
)

CATEGORY_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (("swiggy", "zomato", "domino", "mcdonald", "kfc", "starbucks", "restaurant", "cafe", "bakery", "dining", "food"), "Food & Dining"),
    (("bigbasket", "blinkit", "zepto", "instamart", "dmart", "grocery", "supermarket", "kirana", "fresh"), "Groceries"),
    (("uber", "ola", "rapido", "metro", "petrol", "diesel", "fuel", "iocl", "bpcl", "hpcl", "fastag", "parking", "toll"), "Transport"),
    (("irctc", "indigo", "vistara", "airindia", "makemytrip", "goibibo", "yatra", "hotel", "taj hotel", "oyo", "flight"), "Travel"),
    (("amazon", "flipkart", "myntra", "ajio", "nykaa", "meesho", "croma", "reliance digital", "decathlon", "shopping"), "Shopping"),
    (("netflix", "spotify", "hotstar", "prime video", "youtube", "bookmyshow", "pvr", "inox", "gaming", "steam"), "Entertainment"),
    (("airtel", "jio", "vodafone", "vi ", "bescom", "electricity", "broadband", "gas", "water", "recharge", "bill", "postpaid", "dth"), "Bills & Utilities"),
    (("apollo", "pharmeasy", "1mg", "hospital", "clinic", "pharmacy", "medical", "diagnostic"), "Health"),
    (("atm", "cash withdrawal", "withdrawn"), "ATM & Cash"),
    (("zerodha", "groww", "mutual fund", "sip", "nps", "ppf"), "Investments"),
    (("salary", "payroll", "stipend", "bonus"), "Salary & Income"),
    (("refund", "reversal", "cashback"), "Refunds & Cashback"),
)

GENERIC_STOPWORDS = frozenset({
    "your", "the", "a/c", "ac", "account", "card", "bank", "upi", "imps", "neft", "rtgs",
    "rs", "inr", "date", "time", "bal", "avl", "info", "txn", "ref", "utr", "india", "this",
})


@dataclass(slots=True)
class ParsedSms:
    amount: Optional[float]
    currency: Optional[str]
    tx_type: Optional[Literal["income", "expense", "transfer"]]
    direction: Optional[str]
    outcome: str
    date: Optional[str]
    date_from_text: bool
    institution_name: Optional[str]
    account_mask: Optional[str]
    instrument_type: Optional[Literal["bank", "credit", "cash"]]
    merchant_raw: Optional[str]
    merchant_clean: Optional[str]
    category: str
    reference_id: Optional[str]
    balance_after: Optional[float]
    is_recurring: bool
    amount_candidates_count: int
    used_default_currency: bool


def _mask_balance_clauses(text: str) -> tuple[str, Optional[float], Optional[str]]:
    balance_after: Optional[float] = None
    bal_currency: Optional[str] = None

    def _replace(match: re.Match[str]) -> str:
        nonlocal balance_after, bal_currency
        val = parse_amount_value(match.group("amt"))
        if val is not None and balance_after is None:
            balance_after = val
            raw_cur = (match.group("cur") or "").rstrip(".").lower()
            bal_currency = CURRENCY_MAP.get(raw_cur)
        return " " * len(match.group(0))

    masked = _BALANCE_CLAUSE_RE.sub(_replace, text)
    return masked, balance_after, bal_currency


def _extract_primary_amount(masked_text: str, bal_currency: Optional[str]) -> tuple[Optional[float], Optional[str], int, bool]:
    candidates: list[tuple[float, Optional[str]]] = []

    for match in _CURRENCY_FIRST_RE.finditer(masked_text):
        amt = parse_amount_value(match.group("amt"))
        if amt is not None:
            cur = CURRENCY_MAP.get(match.group("cur").rstrip(".").lower())
            candidates.append((amt, cur))

    if not candidates:
        for match in _AMOUNT_FIRST_RE.finditer(masked_text):
            amt = parse_amount_value(match.group("amt"))
            if amt is not None:
                raw_cur = match.group("cur").rstrip(".").lower()
                cur = "INR" if raw_cur == "/-" else CURRENCY_MAP.get(raw_cur)
                candidates.append((amt, cur))

    if candidates:
        amt, cur = candidates[0]
        return amt, cur or bal_currency or "INR", len(candidates), cur is None

    verb_matches = list(_VERB_AMOUNT_RE.finditer(masked_text))
    for match in verb_matches:
        amt = parse_amount_value(match.group("amt"))
        if amt is not None:
            return amt, bal_currency or "INR", len(verb_matches), True

    return None, bal_currency, 0, False


_ACCOUNT_TOKEN_RE = re.compile(r"^(?:a/c|ac|acct|account|card|xx+\d+|\*+\d+|vpa)\b", re.I)


def _clean_merchant(raw: str) -> tuple[Optional[str], Optional[str]]:
    candidate = raw.strip(" .,-:;/")
    if not candidate or len(candidate) < 2 or _ACCOUNT_TOKEN_RE.match(candidate):
        return None, None
    lower = candidate.lower()
    if lower in GENERIC_STOPWORDS or lower.isdigit():
        return None, None
    if "@" in candidate:
        handle = candidate.split("@", 1)[0].strip("._-")
        if not handle or handle.isdigit():
            return candidate, None
        candidate_clean_base = re.sub(r"[._-]+", " ", handle)
    else:
        candidate_clean_base = candidate

    base_lower = candidate_clean_base.lower()
    for token, brand in BRAND_ALIASES:
        if token in base_lower:
            return candidate[:80], brand

    cleaned = re.sub(r"\b(?:pvt|ltd|private|limited|llp|inc|india)\b", "", candidate_clean_base, flags=re.I)
    cleaned = " ".join(cleaned.split()).strip(" .,-")
    if not cleaned or len(cleaned) < 2 or cleaned.lower() in GENERIC_STOPWORDS:
        return candidate[:80], None
    if cleaned.isupper() or cleaned.islower():
        cleaned = cleaned.title()
    return candidate[:80], cleaned[:80]


def _extract_merchant(text: str) -> tuple[Optional[str], Optional[str]]:
    if match := _VPA_RE.search(text):
        raw = (match.group(1) or match.group(2) or "").strip()
        raw_kept, clean = _clean_merchant(raw)
        if clean or raw_kept:
            return raw_kept, clean

    for match in _MERCHANT_CLAUSE_RE.finditer(text):
        raw = match.group(1).strip()
        raw_kept, clean = _clean_merchant(raw)
        if clean:
            return raw_kept, clean
    return None, None


def _extract_account_mask(text: str) -> Optional[str]:
    for match in _MASK_RE.finditer(text):
        digits = match.group(1) or match.group(2)
        if digits and len(digits) == 4:
            # Skip common toll-free / year numbers caught next to card labels.
            if digits in ("1800", "1860"):
                continue
            return digits
    return None


def _extract_reference(text: str) -> Optional[str]:
    for match in _REF_RE.finditer(text):
        ref = match.group(1).strip()
        if sum(ch.isdigit() for ch in ref) >= 4:
            return ref
    return None


def _infer_instrument(text: str, institution: Optional[str]) -> Optional[Literal["bank", "credit", "cash"]]:
    if _CREDIT_INSTRUMENT_RE.search(text) or institution in ("SBI Card", "OneCard", "American Express", "Slice"):
        return "credit"
    if _WALLET_INSTRUMENT_RE.search(text):
        return "cash"
    if re.search(r"\b(?:a/c|acct|account|upi|vpa|neft|imps|rtgs|debit\s*card|atm|bank)\b", text, re.I) or institution:
        return "bank"
    return None


def _infer_category(text: str, merchant_clean: Optional[str], tx_type: Optional[str], outcome: str, is_recurring: bool) -> str:
    if outcome in ("refunded", "reversed"):
        return "Refunds & Cashback"
    if tx_type == "transfer":
        return "Transfers"
    haystack = f"{merchant_clean or ''} {text}".lower()
    for keywords, category in CATEGORY_RULES:
        if any(kw in haystack for kw in keywords):
            return category
    if tx_type == "income":
        return "Salary & Income" if "salary" in haystack else "Other"
    if is_recurring:
        return "Subscriptions"
    return "Other"


def parse_sms_record(
    norm: NormalizedSms,
    cls: ClassificationResult,
    timestamp_ms: Optional[int],
    timezone_offset_minutes: int = 0,
) -> ParsedSms:
    masked_text, balance_after, bal_currency = _mask_balance_clauses(norm.text)
    amount, currency, amount_count, used_default_cur = _extract_primary_amount(masked_text, bal_currency)
    tx_date, date_from_text = extract_transaction_date(norm.text, timestamp_ms, timezone_offset_minutes)
    account_mask = _extract_account_mask(norm.text)
    reference_id = _extract_reference(norm.text)
    merchant_raw, merchant_clean = _extract_merchant(norm.text)
    instrument = _infer_instrument(norm.text, norm.institution_hint)
    is_recurring = bool(_RECURRING_RE.search(norm.text))

    tx_type: Optional[Literal["income", "expense", "transfer"]]
    if cls.direction_hint == "debit":
        tx_type = "expense"
    elif cls.direction_hint == "credit":
        tx_type = "income"
    elif cls.direction_hint == "transfer":
        tx_type = "transfer"
    else:
        tx_type = None

    category = _infer_category(norm.text, merchant_clean, tx_type, cls.outcome, is_recurring)
    return ParsedSms(
        amount=amount,
        currency=currency,
        tx_type=tx_type,
        direction=cls.direction_hint if cls.direction_hint != "unknown" else None,
        outcome=cls.outcome,
        date=tx_date,
        date_from_text=date_from_text,
        institution_name=norm.institution_hint,
        account_mask=account_mask,
        instrument_type=instrument,
        merchant_raw=merchant_raw,
        merchant_clean=merchant_clean,
        category=category,
        reference_id=reference_id,
        balance_after=balance_after,
        is_recurring=is_recurring,
        amount_candidates_count=amount_count,
        used_default_currency=used_default_cur,
    )
