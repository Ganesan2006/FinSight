from __future__ import annotations

import html
import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Optional

_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\ufeff]")
_WHITESPACE_RE = re.compile(r"\s+")
_DLT_PREFIX_RE = re.compile(r"^(?:[A-Z0-9]{2}-)?([A-Z0-9]{3,16})(?:-[STPG])?$", re.IGNORECASE)

CURRENCY_MAP = {
    "₹": "INR",
    "rs": "INR",
    "inr": "INR",
    "$": "USD",
    "usd": "USD",
    "€": "EUR",
    "eur": "EUR",
    "£": "GBP",
    "gbp": "GBP",
    "aed": "AED",
    "sgd": "SGD",
    "cad": "CAD",
    "aud": "AUD",
}

# Ordered longest/most-specific prefix matches first via prefix scan.
SENDER_INSTITUTION_PREFIXES: tuple[tuple[str, str], ...] = (
    ("HDFCCC", "HDFC Bank"),
    ("HDFCBK", "HDFC Bank"),
    ("HDFC", "HDFC Bank"),
    ("ICICIB", "ICICI Bank"),
    ("ICICIC", "ICICI Bank"),
    ("ICICI", "ICICI Bank"),
    ("SBICRD", "SBI Card"),
    ("SBICARD", "SBI Card"),
    ("SBIINB", "SBI"),
    ("SBIPSG", "SBI"),
    ("CBSSBI", "SBI"),
    ("ATMSBI", "SBI"),
    ("SBI", "SBI"),
    ("AXISCC", "Axis Bank"),
    ("AXISBK", "Axis Bank"),
    ("AXIS", "Axis Bank"),
    ("KOTAKB", "Kotak Mahindra Bank"),
    ("KOTAK", "Kotak Mahindra Bank"),
    ("KMBL", "Kotak Mahindra Bank"),
    ("INDUSB", "IndusInd Bank"),
    ("INDUS", "IndusInd Bank"),
    ("YESBNK", "Yes Bank"),
    ("YESBK", "Yes Bank"),
    ("IDFCFB", "IDFC First Bank"),
    ("IDFCBK", "IDFC First Bank"),
    ("IDFC", "IDFC First Bank"),
    ("FEDBNK", "Federal Bank"),
    ("FEDBK", "Federal Bank"),
    ("FEDERA", "Federal Bank"),
    ("PNBSMS", "Punjab National Bank"),
    ("PNB", "Punjab National Bank"),
    ("PUNB", "Punjab National Bank"),
    ("BOBSMS", "Bank of Baroda"),
    ("BARODA", "Bank of Baroda"),
    ("BOB", "Bank of Baroda"),
    ("CANBNK", "Canara Bank"),
    ("CANARA", "Canara Bank"),
    ("UNIONB", "Union Bank of India"),
    ("UBOI", "Union Bank of India"),
    ("IOBCHN", "Indian Overseas Bank"),
    ("IOB", "Indian Overseas Bank"),
    ("INDBNK", "Indian Bank"),
    ("BOIIND", "Bank of India"),
    ("CENTBK", "Central Bank of India"),
    ("UCOBNK", "UCO Bank"),
    ("MAHABK", "Bank of Maharashtra"),
    ("RBLCRD", "RBL Bank"),
    ("RBLBNK", "RBL Bank"),
    ("RBL", "RBL Bank"),
    ("AUSFB", "AU Small Finance Bank"),
    ("AUBANK", "AU Small Finance Bank"),
    ("BANDHN", "Bandhan Bank"),
    ("BANDHA", "Bandhan Bank"),
    ("KVBSMS", "Karur Vysya Bank"),
    ("KVB", "Karur Vysya Bank"),
    ("CUBANK", "City Union Bank"),
    ("SOUBNK", "South Indian Bank"),
    ("DCBBAN", "DCB Bank"),
    ("DCBBK", "DCB Bank"),
    ("CSBBNK", "CSB Bank"),
    ("TMBANK", "Tamilnad Mercantile Bank"),
    ("JKBANK", "J&K Bank"),
    ("EQUTAS", "Equitas Small Finance Bank"),
    ("EQUITA", "Equitas Small Finance Bank"),
    ("UJJIVN", "Ujjivan Small Finance Bank"),
    ("FINOBK", "Fino Payments Bank"),
    ("FINO", "Fino Payments Bank"),
    ("AIRBNK", "Airtel Payments Bank"),
    ("AIRTEL", "Airtel Payments Bank"),
    ("JIOBNK", "Jio Payments Bank"),
    ("JIOPAY", "Jio Payments Bank"),
    ("IPPBNK", "India Post Payments Bank"),
    ("IPPB", "India Post Payments Bank"),
    ("NSDLPB", "NSDL Payments Bank"),
    ("AMEXIN", "American Express"),
    ("AMEX", "American Express"),
    ("HSBCIN", "HSBC"),
    ("HSBC", "HSBC"),
    ("CITIBK", "Citibank"),
    ("CITI", "Citibank"),
    ("STANCH", "Standard Chartered"),
    ("SCBL", "Standard Chartered"),
    ("DBSSMS", "DBS Bank"),
    ("DIGIBK", "DBS Bank"),
    ("ONECARD", "OneCard"),
    ("ONEC", "OneCard"),
    ("SLICE", "Slice"),
    ("PAYTMB", "Paytm Payments Bank"),
    ("PAYTM", "Paytm"),
    ("PYTM", "Paytm"),
    ("PHONEP", "PhonePe"),
    ("PHONPE", "PhonePe"),
    ("GPAY", "Google Pay"),
    ("APAY", "Amazon Pay"),
    ("AMAZNP", "Amazon Pay"),
    ("CREDPY", "CRED"),
    ("CRED", "CRED"),
    ("MOBIKW", "MobiKwik"),
    ("FREECH", "Freecharge"),
    ("JUPITR", "Jupiter"),
    ("FIMONY", "Fi Money"),
    ("NIYO", "Niyo"),
    ("LAZYPY", "LazyPay"),
    ("SIMPL", "Simpl"),
    ("BAJAJF", "Bajaj Finserv"),
    ("PLUXEE", "Pluxee"),
    ("SODEXO", "Pluxee"),
    ("CHASE", "Chase"),
)

BODY_INSTITUTION_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bhdfc\s*bank\b|\bhdfc\b", re.I), "HDFC Bank"),
    (re.compile(r"\bicici\s*bank\b|\bicici\b", re.I), "ICICI Bank"),
    (re.compile(r"\bsbi\s*card\b", re.I), "SBI Card"),
    (re.compile(r"\bstate\s+bank\s+of\s+india\b|\bsbi\b", re.I), "SBI"),
    (re.compile(r"\baxis\s*bank\b", re.I), "Axis Bank"),
    (re.compile(r"\bkotak\s*(?:mahindra)?\s*bank\b|\bkotak\b", re.I), "Kotak Mahindra Bank"),
    (re.compile(r"\bindusind\b", re.I), "IndusInd Bank"),
    (re.compile(r"\byes\s*bank\b", re.I), "Yes Bank"),
    (re.compile(r"\bidfc\s*first\b|\bidfc\b", re.I), "IDFC First Bank"),
    (re.compile(r"\bfederal\s*bank\b", re.I), "Federal Bank"),
    (re.compile(r"\bpunjab\s+national\s+bank\b|\bpnb\b", re.I), "Punjab National Bank"),
    (re.compile(r"\bbank\s+of\s+baroda\b|\bbob\b", re.I), "Bank of Baroda"),
    (re.compile(r"\bcanara\s*bank\b", re.I), "Canara Bank"),
    (re.compile(r"\bunion\s*bank\b", re.I), "Union Bank of India"),
    (re.compile(r"\bindian\s+overseas\s+bank\b|\biob\b", re.I), "Indian Overseas Bank"),
    (re.compile(r"\bindian\s+bank\b", re.I), "Indian Bank"),
    (re.compile(r"\bbank\s+of\s+india\b|\bboi\b", re.I), "Bank of India"),
    (re.compile(r"\brbl\s*bank\b|\brbl\b", re.I), "RBL Bank"),
    (re.compile(r"\bau\s*(?:small\s+finance)?\s*bank\b", re.I), "AU Small Finance Bank"),
    (re.compile(r"\bbandhan\s*bank\b", re.I), "Bandhan Bank"),
    (re.compile(r"\bamerican\s+express\b|\bamex\b", re.I), "American Express"),
    (re.compile(r"\bhsbc\b", re.I), "HSBC"),
    (re.compile(r"\bcitibank\b|\bciti\s*card\b", re.I), "Citibank"),
    (re.compile(r"\bstandard\s+chartered\b", re.I), "Standard Chartered"),
    (re.compile(r"\bdbs\b|\bdigibank\b", re.I), "DBS Bank"),
    (re.compile(r"\bonecard\b", re.I), "OneCard"),
    (re.compile(r"\bslice\b", re.I), "Slice"),
    (re.compile(r"\bpaytm\s+payments\s+bank\b", re.I), "Paytm Payments Bank"),
    (re.compile(r"\bpaytm\b", re.I), "Paytm"),
    (re.compile(r"\bphonepe\b", re.I), "PhonePe"),
    (re.compile(r"\bgoogle\s*pay\b|\bgpay\b", re.I), "Google Pay"),
    (re.compile(r"\bamazon\s*pay\b", re.I), "Amazon Pay"),
    (re.compile(r"\bmobikwik\b", re.I), "MobiKwik"),
    (re.compile(r"\bjupiter\b", re.I), "Jupiter"),
    (re.compile(r"\bfi\s*money\b", re.I), "Fi Money"),
    (re.compile(r"\bairtel\s+payments\s+bank\b", re.I), "Airtel Payments Bank"),
)

_DATE_MONTHS = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}

_ISO_DATE_RE = re.compile(r"\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b")
_DMY_ALPHA_RE = re.compile(
    r"\b(\d{1,2})[-/\s]([A-Za-z]{3,9})[-/,\s]*(\d{2,4})?\b",
    re.IGNORECASE,
)
_DMY_NUM_RE = re.compile(r"\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b")


@dataclass(frozen=True, slots=True)
class NormalizedSms:
    raw_body: str
    text: str
    lower: str
    sender_raw: str
    sender_code: str
    institution_hint: Optional[str]


def extract_sender_code(sender: str) -> str:
    clean = unicodedata.normalize("NFKC", sender or "").strip().upper()
    if not clean:
        return ""
    match = _DLT_PREFIX_RE.match(clean)
    if match:
        return match.group(1)
    alnum = re.sub(r"[^A-Z0-9]", "", clean)
    return alnum


def resolve_institution(sender_code: str, text: str) -> Optional[str]:
    if sender_code:
        for prefix, name in SENDER_INSTITUTION_PREFIXES:
            if sender_code.startswith(prefix):
                return name
    for pattern, name in BODY_INSTITUTION_PATTERNS:
        if pattern.search(text):
            return name
    return None


def normalize_sms(body: str, sender: str = "") -> NormalizedSms:
    decoded = html.unescape(body or "")
    text = unicodedata.normalize("NFKC", decoded)
    text = _ZERO_WIDTH_RE.sub("", text)
    text = text.replace("\u2013", "-").replace("\u2014", "-").replace("\u2212", "-")
    text = _WHITESPACE_RE.sub(" ", text).strip()
    sender_code = extract_sender_code(sender)
    return NormalizedSms(
        raw_body=body,
        text=text,
        lower=text.lower(),
        sender_raw=(sender or "").strip(),
        sender_code=sender_code,
        institution_hint=resolve_institution(sender_code, text),
    )


def parse_amount_value(raw: str) -> Optional[float]:
    cleaned = raw.replace(",", "").replace(" ", "").rstrip("/-")
    if not cleaned:
        return None
    try:
        value = float(cleaned)
    except ValueError:
        return None
    if value <= 0 or value > 100_000_000:
        return None
    return round(value, 2)


def _valid_date(year: int, month: int, day: int, max_future_date: date) -> Optional[date]:
    if year < 100:
        year += 2000
    if not (2000 <= year <= max_future_date.year + 1):
        return None
    try:
        parsed = date(year, month, day)
    except ValueError:
        return None
    if parsed > max_future_date:
        return None
    return parsed


def extract_transaction_date(
    text: str,
    fallback_timestamp_ms: Optional[int],
    timezone_offset_minutes: int = 0,
    max_future_days: int = 2,
) -> tuple[Optional[str], bool]:
    """Return (YYYY-MM-DD, extracted_from_text). Falls back cleanly to SMS device timestamp."""
    fallback_date: Optional[date] = None
    if fallback_timestamp_ms and fallback_timestamp_ms > 0:
        tz = timezone(timedelta(minutes=timezone_offset_minutes))
        fallback_date = datetime.fromtimestamp(fallback_timestamp_ms / 1000, tz).date()

    today = datetime.now(timezone.utc).date()
    reference_ceiling = max(fallback_date, today) if fallback_date else today
    ceiling = reference_ceiling + timedelta(days=max_future_days)

    if match := _ISO_DATE_RE.search(text):
        parsed = _valid_date(int(match.group(1)), int(match.group(2)), int(match.group(3)), ceiling)
        if parsed:
            return parsed.isoformat(), True

    for match in _DMY_ALPHA_RE.finditer(text):
        month = _DATE_MONTHS.get(match.group(2).lower())
        if not month:
            continue
        day = int(match.group(1))
        year_raw = match.group(3)
        year = int(year_raw) if year_raw else (fallback_date.year if fallback_date else datetime.now(timezone.utc).year)
        parsed = _valid_date(year, month, day, ceiling)
        if parsed:
            return parsed.isoformat(), True

    for match in _DMY_NUM_RE.finditer(text):
        first, second, year = int(match.group(1)), int(match.group(2)), int(match.group(3))
        # Ignore masked strings like card numbers or timestamps; Indian SMS default DD-MM-YY.
        parsed = _valid_date(year, second, first, ceiling) or _valid_date(year, first, second, ceiling)
        if parsed:
            return parsed.isoformat(), True

    if fallback_date and 2000 <= fallback_date.year <= datetime.now(timezone.utc).year + 1:
        return fallback_date.isoformat(), False
    return None, False
