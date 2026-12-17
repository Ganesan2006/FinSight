from __future__ import annotations

import asyncio
import os
import unittest
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.config import get_groq_model
from app.groq_parser import GroqTemporarilyUnavailable, InvalidBatchOutput, parse_financial_sms
from app.main import MAX_LLM_BATCH_ITEMS, _build_token_batches, _format_preview_job_response, app
from app.prefilter import fast_prefilter
from app.recurrence_engine import detect_interval_frequency
from app.schemas import ExtractedFinancialEntity, SmsMessage
from app.service import compute_legacy_sms_fingerprint, compute_sms_fingerprint, preview_sms_batch


class TestPrefilter(unittest.TestCase):
    def test_rejects_pure_otp(self):
        body = "Your one-time password (OTP) is 749201. Valid for 5 minutes. Do not share with anyone."
        ignore, reason = fast_prefilter(body)
        self.assertTrue(ignore)
        self.assertEqual(reason, "otp_only")

    def test_rejects_marketing_promo(self):
        body = "Congratulations! You have won a pre-approved personal loan of Rs 5,00,000 at lowest interest rate. Apply now!"
        ignore, reason = fast_prefilter(body)
        self.assertTrue(ignore)
        self.assertEqual(reason, "marketing_promo")

    def test_rejects_delivery_updates(self):
        body = "Your Amazon package has been delivered to your front door. Track your shipment here: bit.ly/test"
        ignore, reason = fast_prefilter(body)
        self.assertTrue(ignore)
        self.assertEqual(reason, "no_completed_transaction_signal")

    def test_accepts_net_banking_transaction(self):
        body = "Rs. 1,450.00 debited from A/c XX1234 on 02-Nov-26 to VPA swiggy@icici. Avl Bal: Rs 42,100.00."
        ignore, reason = fast_prefilter(body)
        self.assertFalse(ignore)
        self.assertEqual(reason, "transaction_candidate")

    def test_accepts_credit_card_charge(self):
        body = "Spent Rs. 3,890.00 on Credit Card ending 9876 at AMAZON RETAIL. Available limit: Rs. 1,45,000.00."
        ignore, reason = fast_prefilter(body)
        self.assertFalse(ignore)
        self.assertEqual(reason, "transaction_candidate")

    def test_rejects_bill_statement_without_completed_transaction(self):
        body = "Bill of Rs. 4,120.00 generated for Card XX9876. Payment due on 15-Nov-26. Min due: Rs. 500."
        ignore, reason = fast_prefilter(body)
        self.assertTrue(ignore)
        self.assertEqual(reason, "no_completed_transaction_signal")

    def test_accepts_subscription_mandate(self):
        body = "Standing instruction of Rs. 649.00 executed on Card XX9876 towards NETFLIX. Next debit: 02-Dec-26."
        ignore, reason = fast_prefilter(body)
        self.assertFalse(ignore)
        self.assertEqual(reason, "transaction_candidate")


class TestRecurrenceIntervals(unittest.TestCase):
    def test_monthly_interval_detection(self):
        intervals = [30, 31, 29, 30]
        result = detect_interval_frequency(intervals)
        self.assertIsNotNone(result)
        self.assertEqual(result[0], "monthly")
        self.assertEqual(result[1], 30)

    def test_weekly_interval_detection(self):
        intervals = [7, 7, 6, 8]
        result = detect_interval_frequency(intervals)
        self.assertIsNotNone(result)
        self.assertEqual(result[0], "weekly")
        self.assertEqual(result[1], 7)

    def test_irregular_interval_rejected(self):
        intervals = [3, 45, 12]
        result = detect_interval_frequency(intervals)
        self.assertIsNone(result)


class TestGroqParserIntegration(unittest.TestCase):
    def setUp(self):
        # Grace period for Groq free-tier TPM limit
        import time
        time.sleep(1.0)
    def test_groq_net_banking(self):
        sms = "Rs. 1,450.00 debited from A/c XX1234 on 02-Nov-26 to VPA swiggy@icici. Avl Bal: Rs 42,100.00."
        entity = asyncio.run(parse_financial_sms(sms, sender="HDFCBK", country_code="IN"))
        self.assertTrue(entity.is_financial)
        self.assertEqual(entity.domain, "NET_BANKING")
        self.assertEqual(entity.instrument_type, "bank")
        self.assertAlmostEqual(entity.amount, 1450.0)

    def test_groq_credit_card(self):
        sms = "Spent Rs. 3,890.00 on Credit Card ending 9876 at AMAZON RETAIL. Available limit: Rs. 1,45,000.00."
        entity = asyncio.run(parse_financial_sms(sms, sender="ICICIB", country_code="IN"))
        self.assertTrue(entity.is_financial)
        self.assertEqual(entity.domain, "CREDIT_CARD")
        self.assertEqual(entity.instrument_type, "credit")
        self.assertAlmostEqual(entity.amount, 3890.0)

    def test_groq_bill_payment(self):
        sms = "Bill of Rs. 4,120.00 generated for Card XX9876. Payment due on 15-Nov-26. Min due: Rs. 500."
        entity = asyncio.run(parse_financial_sms(sms, sender="SBICRD", country_code="IN"))
        self.assertTrue(entity.is_financial)
        self.assertEqual(entity.domain, "BILL_PAYMENT")
        self.assertAlmostEqual(entity.amount, 4120.0)
        self.assertIsNotNone(entity.due_date)

    def test_groq_subscription(self):
        sms = "Standing instruction of Rs. 649.00 executed on Card XX9876 towards NETFLIX. Next debit: 02-Dec-26."
        entity = asyncio.run(parse_financial_sms(sms, sender="HDFCBK", country_code="IN"))
        self.assertTrue(entity.is_financial)
        self.assertTrue(entity.is_recurring or entity.domain == "SUBSCRIPTION")
        self.assertAlmostEqual(entity.amount, 649.0)


class TestApiEndpoints(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_health_endpoint(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["model"], get_groq_model())

    def test_sms_preview_requires_authentication(self):
        response = self.client.post("/api/sms/preview", json={"messages": []})
        self.assertIn(response.status_code, (401, 403))


class TestQueueBatchAndRetry(unittest.TestCase):
    def test_partial_job_stays_running_while_retryable_items_exist(self):
        job = {"id": "j1", "status": "partial", "total_messages": 4, "ignored_messages": 1, "last_error": "Retrying"}
        items = [
            {"status": "review_ready", "extracted_candidate": {"amount": 100}, "last_error": None},
            {"status": "retryable", "extracted_candidate": None, "last_error": "Temporary"},
            {"status": "ignored", "extracted_candidate": None, "last_error": None},
        ]
        res = _format_preview_job_response(job, items)
        self.assertEqual(res["status"], "running")
        self.assertIsNone(res["result"])
        self.assertEqual(res["processed"], 3)

        items[1]["status"] = "failed"
        done = _format_preview_job_response(job, items)
        self.assertEqual(done["status"], "completed")
        self.assertEqual(done["result"]["retryable"], 1)
        self.assertEqual(len(done["result"]["candidates"]), 1)

    def test_token_batch_caps_items_and_token_budget(self):
        small = [{"sender": "HDFCBK", "sms_body": "Rs. 50 debited"} for _ in range(10)]
        batches = _build_token_batches(small)
        self.assertEqual([len(b) for b in batches], [MAX_LLM_BATCH_ITEMS, 4])

        large = [{"sender": "BANK", "sms_body": "x" * 4500} for _ in range(3)]
        self.assertEqual([len(b) for b in _build_token_batches(large)], [1, 1, 1])

    def test_batch_bisects_poison_pill_only_on_invalid_output(self):
        from unittest.mock import AsyncMock, MagicMock, patch

        db = MagicMock()
        db.table.return_value.select.return_value.eq.return_value.in_.return_value.execute.return_value.data = []
        msgs = [
            SmsMessage(id=f"m{i}", sender="HDFCBK", body=f"Rs. {100 + i} debited" if i != 1 else "POISON", timestamp=1730000000000 + i)
            for i in range(3)
        ]

        async def fake_batch(items):
            if any(it["sms"] == "POISON" for it in items):
                raise InvalidBatchOutput("bad json")
            return [
                ExtractedFinancialEntity(is_financial=True, domain="NET_BANKING", transaction_type="DEBIT", amount=100.0)
                for _ in items
            ]

        with patch("app.service.parse_financial_sms_batch", side_effect=fake_batch):
            results = asyncio.run(preview_sms_batch(db, "user-1", msgs))
        self.assertEqual([r["status"] for r in results], ["candidate", "retryable", "candidate"])
        self.assertEqual(db.table.call_count, 1)

        outage = AsyncMock(side_effect=GroqTemporarilyUnavailable("429"))
        with patch("app.service.parse_financial_sms_batch", outage):
            outage_results = asyncio.run(preview_sms_batch(db, "user-2", msgs))
        self.assertEqual([r["status"] for r in outage_results], ["retryable", "retryable", "retryable"])
        self.assertEqual(outage.call_count, 1)

    def test_fingerprint_is_device_independent_and_catches_legacy_rows(self):
        from unittest.mock import MagicMock, patch

        a = SmsMessage(id="android-101", sender="HDFCBK", body="Rs. 250 debited", timestamp=1730000000000)
        b = SmsMessage(id="pasted-999", sender=" HDFCBK ", body="Rs.  250\ndebited", timestamp=1730000000000)
        self.assertEqual(compute_sms_fingerprint("u1", a), compute_sms_fingerprint("u1", b))

        legacy_digest = compute_legacy_sms_fingerprint("u1", a)
        db = MagicMock()
        db.table.return_value.select.return_value.eq.return_value.in_.return_value.execute.return_value.data = [
            {"sms_fingerprint": legacy_digest}
        ]
        with patch("app.service.parse_financial_sms_batch") as llm:
            res = asyncio.run(preview_sms_batch(db, "u1", [a]))
        self.assertEqual(res[0]["status"], "duplicate")
        llm.assert_not_called()


if __name__ == "__main__":
    unittest.main()
