from __future__ import annotations

import asyncio
import os
import unittest
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.config import get_groq_model
from app.groq_parser import GroqTemporarilyUnavailable, InvalidBatchOutput, parse_financial_sms
from app.main import _format_preview_job_response, _run_preview_job, app, authenticated_user
from app.prefilter import fast_prefilter
from app.recurrence_engine import detect_interval_frequency
from app.schemas import ExtractedFinancialEntity, SmsMessage
from app.service import compute_legacy_sms_fingerprint, compute_sms_fingerprint, preview_single_sms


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

    def test_single_sms_handles_invalid_output_and_provider_outage(self):
        from unittest.mock import AsyncMock, MagicMock, patch

        db = MagicMock()
        db.table.return_value.select.return_value.eq.return_value.in_.return_value.limit.return_value.execute.return_value.data = []
        msg = SmsMessage(id="m1", sender="HDFCBK", body="Rs. 250 debited at Coffee Day", timestamp=1730000000000)

        with patch("app.service.parse_financial_sms", AsyncMock(side_effect=InvalidBatchOutput("bad json"))):
            res = asyncio.run(preview_single_sms(db, "user-1", msg))
        self.assertEqual(res["status"], "retryable")
        self.assertEqual(res["error_code"], "invalid_output")
        self.assertTrue(res["used_llm"])

        with patch("app.service.parse_financial_sms", AsyncMock(side_effect=GroqTemporarilyUnavailable("429", retry_after=12.0))):
            outage = asyncio.run(preview_single_sms(db, "user-2", msg))
        self.assertEqual(outage["status"], "retryable")
        self.assertEqual(outage["error_code"], "provider_unavailable")
        self.assertEqual(outage["retry_after"], 12.0)

    def test_fingerprint_is_device_independent_and_catches_legacy_rows(self):
        from unittest.mock import MagicMock, patch

        a = SmsMessage(id="android-101", sender="HDFCBK", body="Rs. 250 debited", timestamp=1730000000000)
        b = SmsMessage(id="pasted-999", sender=" HDFCBK ", body="Rs.  250\ndebited", timestamp=1730000000000)
        self.assertEqual(compute_sms_fingerprint("u1", a), compute_sms_fingerprint("u1", b))

        legacy_digest = compute_legacy_sms_fingerprint("u1", a)
        db = MagicMock()
        db.table.return_value.select.return_value.eq.return_value.in_.return_value.limit.return_value.execute.return_value.data = [
            {"sms_fingerprint": legacy_digest}
        ]
        with patch("app.service.parse_financial_sms") as llm:
            res = asyncio.run(preview_single_sms(db, "u1", a))
        self.assertEqual(res["status"], "duplicate")
        self.assertFalse(res["used_llm"])
        llm.assert_not_called()

    @staticmethod
    def _make_fake_db(state):
        class _Query:
            def __init__(self, name):
                self.name = name
                self._op = "select"
                self._patch = None
                self._filters = []
                self._order = None
                self._limit = None

            def select(self, *_cols):
                self._op = "select"
                return self

            def update(self, patch):
                self._op = "update"
                self._patch = patch
                return self

            def delete(self):
                self._op = "delete"
                return self

            def eq(self, col, val):
                self._filters.append(("eq", col, val))
                return self

            def in_(self, col, vals):
                self._filters.append(("in", col, set(vals)))
                return self

            def lt(self, col, val):
                self._filters.append(("lt", col, val))
                return self

            def lte(self, col, val):
                self._filters.append(("lte", col, val))
                return self

            def order(self, col, desc=False):
                self._order = (col, desc)
                return self

            def limit(self, n):
                self._limit = n
                return self

            def execute(self):
                def _match(r):
                    for op, c, v in self._filters:
                        rv = r.get(c)
                        if op == "eq" and rv != v:
                            return False
                        if op == "in" and rv not in v:
                            return False
                        if op == "lt" and (rv is None or rv >= v):
                            return False
                        if op == "lte" and (rv is None or rv > v):
                            return False
                    return True

                rows = [r for r in state[self.name] if _match(r)]
                if self._op == "update":
                    for r in rows:
                        r.update(self._patch)
                    return type("Resp", (), {"data": [dict(r) for r in rows]})()
                if self._op == "delete":
                    state[self.name] = [r for r in state[self.name] if not _match(r)]
                    return type("Resp", (), {"data": [dict(r) for r in rows]})()
                if self._order:
                    col, desc = self._order
                    rows.sort(key=lambda r: r.get(col) or "", reverse=desc)
                if self._limit is not None:
                    rows = rows[: self._limit]
                return type("Resp", (), {"data": [dict(r) for r in rows]})()

        class _FakeDb:
            def table(self, name):
                return _Query(name)

            def rpc(self, name, params):
                assert name == "claim_sms_processing_items"
                now = datetime.now(timezone.utc)
                eligible = []
                for row in state["sms_processing_items"]:
                    if row["job_id"] != params["p_job_id"]:
                        continue
                    if row["status"] == "queued":
                        eligible.append(row)
                    elif row["status"] == "retryable":
                        due = row.get("next_attempt_at")
                        if not due or datetime.fromisoformat(due.replace("Z", "+00:00")) <= now:
                            eligible.append(row)
                claimed = eligible[: params["p_batch_size"]]
                for row in claimed:
                    row["status"] = "processing"
                    row["attempt_count"] = int(row.get("attempt_count") or 0) + 1
                data = [dict(r) for r in claimed]
                return type("Rpc", (), {"execute": lambda _self: type("Resp", (), {"data": data})()})()

        return _FakeDb()

    @staticmethod
    def _advancing_sleep(state, sleep_calls):
        from datetime import timedelta
        import app.main as main_mod

        async def _sleep(seconds):
            sleep_calls.append(seconds)
            past_iso = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
            for row in state["sms_processing_items"]:
                if row.get("status") == "retryable":
                    row["next_attempt_at"] = past_iso
            main_mod._next_llm_allowed_at = 0.0

        return _sleep

    def test_individual_queue_sends_one_sms_every_30s_and_retries_before_next(self):
        from datetime import timedelta
        from unittest.mock import AsyncMock, patch
        import app.main as main_mod

        base_ts = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
        state = {
            "sms_processing_jobs": [{
                "id": "job-1",
                "user_id": "user-1",
                "status": "queued",
                "ignored_messages": 0,
                "total_messages": 3,
            }],
            "sms_processing_items": [
                {
                    "id": f"item-{i}",
                    "job_id": "job-1",
                    "user_id": "user-1",
                    "source_message_id": f"m{i}",
                    "fingerprint": f"{i:064x}",
                    "sender": "HDFCBK",
                    "sms_body": f"Rs. {100 + i} debited",
                    "message_timestamp": (base_ts + timedelta(seconds=i)).isoformat(),
                    "timezone_offset_minutes": 0,
                    "status": "queued",
                    "attempt_count": 0,
                    "created_at": (base_ts + timedelta(seconds=i)).isoformat(),
                }
                for i in range(3)
            ],
            "transactions": [],
        }
        fake_db = self._make_fake_db(state)
        call_sequence: list[str] = []
        failed_m0_once = False

        async def fake_preview_single(_db, _uid, message, before_llm=None):
            nonlocal failed_m0_once
            if before_llm is not None:
                await before_llm()
            call_sequence.append(message.id)
            if message.id == "m0" and not failed_m0_once:
                failed_m0_once = True
                return {"status": "retryable", "error": "rate_limit", "error_code": "provider_unavailable", "retry_after": 30.0, "used_llm": True}
            return {
                "status": "candidate",
                "used_llm": True,
                "candidate": {"fingerprint": f"{int(message.id[1:]):064x}", "amount": 100.0},
            }

        sleep_calls: list[float] = []
        main_mod._next_llm_allowed_at = 0.0
        with (
            patch("app.main.supabase", return_value=fake_db),
            patch("app.service.supabase", return_value=fake_db),
            patch("app.main.preview_single_sms", side_effect=fake_preview_single),
            patch("app.main.SMS_QUEUE_INTERVAL_SECONDS", 30.0),
            patch("app.main.asyncio.sleep", side_effect=self._advancing_sleep(state, sleep_calls)),
        ):
            asyncio.run(_run_preview_job("job-1", "user-1"))
        main_mod._next_llm_allowed_at = 0.0

        # m0 retried and succeeded before moving to m1, then m2
        self.assertEqual(call_sequence, ["m0", "m0", "m1", "m2"])
        # 3 inter-SMS waits (retry m0->m0, m0->m1, m1->m2) >= 29s each; no trailing sleep after m2
        self.assertEqual(len(sleep_calls), 3)
        self.assertTrue(all(sec >= 29.0 for sec in sleep_calls))
        self.assertEqual(state["sms_processing_jobs"][0]["status"], "review_ready")
        self.assertEqual(state["sms_processing_jobs"][0]["processed_messages"], 3)

    def test_latest_preview_and_dismiss_endpoints(self):
        from unittest.mock import patch

        fp_ready = "a" * 64
        fp_committed = "b" * 64
        state = {
            "sms_processing_jobs": [{
                "id": "job-9",
                "user_id": "user-1",
                "status": "review_ready",
                "total_messages": 2,
                "ignored_messages": 0,
                "created_at": "2026-12-18T10:00:00+00:00",
            }],
            "sms_processing_items": [
                {
                    "id": "i1",
                    "job_id": "job-9",
                    "user_id": "user-1",
                    "fingerprint": fp_ready,
                    "status": "review_ready",
                    "message_timestamp": "2026-12-18T10:05:00+00:00",
                    "extracted_candidate": {"fingerprint": fp_ready, "amount": 250.0, "description": "Coffee"},
                    "last_error": None,
                },
                {
                    "id": "i2",
                    "job_id": "job-9",
                    "user_id": "user-1",
                    "fingerprint": fp_committed,
                    "status": "review_ready",
                    "message_timestamp": "2026-12-18T10:04:00+00:00",
                    "extracted_candidate": {"fingerprint": fp_committed, "amount": 99.0, "description": "Already committed"},
                    "last_error": None,
                },
            ],
            "transactions": [{"user_id": "user-1", "sms_fingerprint": fp_committed}],
        }

        fake_db = self._make_fake_db(state)
        client = TestClient(app)
        app.dependency_overrides[authenticated_user] = lambda: "user-1"
        try:
            with patch("app.main.supabase", return_value=fake_db):
                latest = client.get("/api/sms/preview/latest")
                self.assertEqual(latest.status_code, 200)
                body = latest.json()
                self.assertEqual(body["status"], "completed")
                self.assertEqual([c["fingerprint"] for c in body["result"]["candidates"]], [fp_ready])
                self.assertIsNotNone(body["last_processed_timestamp"])
                self.assertEqual(state["sms_processing_items"][1]["status"], "duplicate")

                dismiss = client.post("/api/sms/dismiss", json={"fingerprints": [fp_ready]})
                self.assertEqual(dismiss.status_code, 200)
                self.assertEqual(dismiss.json(), {"dismissed": 1})
                self.assertEqual(state["sms_processing_items"][0]["status"], "ignored")
                self.assertIsNone(state["sms_processing_items"][0]["extracted_candidate"])
        finally:
            app.dependency_overrides.clear()

    def test_recovers_orphaned_processing_and_skips_sleep_for_local_duplicates(self):
        from datetime import timedelta
        from unittest.mock import patch
        import app.main as main_mod

        base_ts = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
        stale_locked = (datetime.now(timezone.utc) - timedelta(seconds=300)).isoformat()
        state = {
            "sms_processing_jobs": [{
                "id": "job-sync",
                "user_id": "user-1",
                "status": "partial",
                "ignored_messages": 0,
                "total_messages": 3,
                "updated_at": stale_locked,
            }],
            "sms_processing_items": [
                {
                    "id": "item-orphan",
                    "job_id": "job-sync",
                    "user_id": "user-1",
                    "source_message_id": "m0",
                    "fingerprint": f"{0:064x}",
                    "sender": "HDFCBK",
                    "sms_body": "Rs. 100 debited",
                    "message_timestamp": base_ts.isoformat(),
                    "timezone_offset_minutes": 0,
                    "status": "processing",
                    "locked_at": stale_locked,
                    "attempt_count": 1,
                    "created_at": base_ts.isoformat(),
                },
                {
                    "id": "item-dup",
                    "job_id": "job-sync",
                    "user_id": "user-1",
                    "source_message_id": "m1",
                    "fingerprint": f"{99:064x}",
                    "sender": "HDFCBK",
                    "sms_body": "Rs. 99 debited",
                    "message_timestamp": (base_ts + timedelta(seconds=1)).isoformat(),
                    "timezone_offset_minutes": 0,
                    "status": "queued",
                    "attempt_count": 0,
                    "created_at": (base_ts + timedelta(seconds=1)).isoformat(),
                },
                {
                    "id": "item-2",
                    "job_id": "job-sync",
                    "user_id": "user-1",
                    "source_message_id": "m2",
                    "fingerprint": f"{2:064x}",
                    "sender": "HDFCBK",
                    "sms_body": "Rs. 102 debited",
                    "message_timestamp": (base_ts + timedelta(seconds=2)).isoformat(),
                    "timezone_offset_minutes": 0,
                    "status": "queued",
                    "attempt_count": 0,
                    "created_at": (base_ts + timedelta(seconds=2)).isoformat(),
                },
            ],
            "transactions": [{"user_id": "user-1", "sms_fingerprint": f"{99:064x}"}],
        }
        fake_db = self._make_fake_db(state)
        calls: list[str] = []
        sleep_calls: list[float] = []

        async def fake_preview_single(_db, _uid, message, before_llm=None):
            if before_llm is not None:
                await before_llm()
            calls.append(message.id)
            return {
                "status": "candidate",
                "used_llm": True,
                "candidate": {"fingerprint": f"{int(message.id[1:]):064x}", "amount": 100.0},
            }

        main_mod._next_llm_allowed_at = 0.0
        with (
            patch("app.main.supabase", return_value=fake_db),
            patch("app.service.supabase", return_value=fake_db),
            patch("app.main.preview_single_sms", side_effect=fake_preview_single),
            patch("app.main.SMS_QUEUE_INTERVAL_SECONDS", 30.0),
            patch("app.main.asyncio.sleep", side_effect=self._advancing_sleep(state, sleep_calls)),
        ):
            asyncio.run(_run_preview_job("job-sync", "user-1"))
        main_mod._next_llm_allowed_at = 0.0

        # m1 skipped locally without LLM call; m0 reclaimed first, then m2
        self.assertEqual(calls, ["m0", "m2"])
        self.assertEqual(state["sms_processing_items"][1]["status"], "duplicate")
        self.assertEqual(state["sms_processing_jobs"][0]["status"], "review_ready")
        self.assertEqual(len(sleep_calls), 1)
        self.assertGreaterEqual(sleep_calls[0], 29.0)

    def test_scan_recoverable_jobs_recovers_stale_processing_and_skips_fresh_running(self):
        from datetime import timedelta
        from unittest.mock import patch
        from app.main import _scan_recoverable_jobs

        now = datetime.now(timezone.utc)
        state = {
            "sms_processing_jobs": [
                {"id": "job-fresh-running", "user_id": "u1", "status": "running", "updated_at": now.isoformat(), "delete_after": (now + timedelta(days=1)).isoformat()},
                {"id": "job-partial-orphan", "user_id": "u1", "status": "partial", "updated_at": (now - timedelta(minutes=5)).isoformat(), "delete_after": (now + timedelta(days=1)).isoformat()},
            ],
            "sms_processing_items": [
                {"id": "p1", "job_id": "job-partial-orphan", "status": "processing", "locked_at": (now - timedelta(minutes=5)).isoformat()},
            ],
        }
        fake_db = self._make_fake_db(state)
        with patch("app.main.supabase", return_value=fake_db):
            ready = _scan_recoverable_jobs()
        self.assertEqual([j["id"] for j in ready], ["job-partial-orphan"])

    def test_retry_after_header_and_rate_limit_token_refund(self):
        from unittest.mock import AsyncMock, MagicMock, patch
        import groq
        import httpx
        from app.groq_parser import ProviderFailure, _call_groq, _retry_after_seconds, _usage_windows

        req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
        resp = httpx.Response(429, headers={"x-ratelimit-reset-tokens": "1m5.5s"}, request=req)
        err = groq.RateLimitError("Rate limit reached. Please try again in 8.4s.", response=resp, body=None)
        self.assertAlmostEqual(_retry_after_seconds(err), 65.5)

        _usage_windows["groq"].clear()
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(side_effect=err)
        with patch("app.groq_parser.get_client", return_value=mock_client):
            with self.assertRaises(ProviderFailure):
                asyncio.run(_call_groq("Rs. 10 debited", "SYS", 256, False))
        self.assertEqual(len(_usage_windows["groq"]), 0)

    def test_invalid_output_caps_retries_earlier_than_provider_outage(self):
        from datetime import timedelta
        from unittest.mock import AsyncMock, patch

        base_ts = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
        state = {
            "sms_processing_jobs": [{"id": "job-inv", "user_id": "u1", "status": "queued", "ignored_messages": 0, "total_messages": 1}],
            "sms_processing_items": [{
                "id": "i-inv",
                "job_id": "job-inv",
                "user_id": "u1",
                "source_message_id": "m0",
                "fingerprint": f"{1:064x}",
                "sender": "HDFCBK",
                "sms_body": "Malformed trigger",
                "message_timestamp": base_ts.isoformat(),
                "timezone_offset_minutes": 0,
                "status": "queued",
                "attempt_count": 0,
                "created_at": base_ts.isoformat(),
            }],
            "transactions": [],
        }
        fake_db = self._make_fake_db(state)
        preview_mock = AsyncMock(return_value={"status": "retryable", "error": "bad", "error_code": "invalid_output", "used_llm": True})
        sleep_calls: list[float] = []
        with (
            patch("app.main.supabase", return_value=fake_db),
            patch("app.service.supabase", return_value=fake_db),
            patch("app.main.preview_single_sms", preview_mock),
            patch("app.main.asyncio.sleep", side_effect=self._advancing_sleep(state, sleep_calls)),
        ):
            asyncio.run(_run_preview_job("job-inv", "u1"))
        self.assertEqual(preview_mock.await_count, 2)
        self.assertEqual(state["sms_processing_items"][0]["status"], "failed")
        self.assertEqual(state["sms_processing_jobs"][0]["status"], "partial")


if __name__ == "__main__":
    unittest.main()
