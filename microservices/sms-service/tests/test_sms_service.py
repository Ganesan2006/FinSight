from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.config import get_engine_version
from app.main import _format_preview_job_response, _run_preview_job, _scan_recoverable_jobs, app, authenticated_user
from app.prefilter import fast_prefilter
from app.recurrence_engine import detect_interval_frequency
from app.schemas import SmsMessage
from app.service import (
    compute_legacy_sms_fingerprint,
    compute_sms_fingerprint,
    convert_bulk_sms,
    convert_single_sms_offline,
    preview_single_sms,
)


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
        result = detect_interval_frequency([30, 31, 29, 30])
        self.assertEqual(result, ("monthly", 30))

    def test_weekly_interval_detection(self):
        result = detect_interval_frequency([7, 7, 6, 8])
        self.assertEqual(result, ("weekly", 7))

    def test_irregular_interval_rejected(self):
        self.assertIsNone(detect_interval_frequency([3, 45, 12]))


class TestApiEndpoints(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_health_and_root_endpoints(self):
        for path in ("/", "/health"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertEqual(data["status"], "ok")
            self.assertEqual(data["engine"], get_engine_version())
            self.assertEqual(data["mode"], "offline")

    def test_endpoints_require_authentication(self):
        self.assertIn(self.client.post("/api/sms/preview", json={"messages": []}).status_code, (401, 403))
        self.assertIn(self.client.post("/api/sms/convert", json={"messages": []}).status_code, (401, 403))


class TestUniversalOfflineEngine(unittest.TestCase):
    def _convert(self, body: str, sender: str = "AD-HDFCBK", ts: int = 1730540000000):
        msg = SmsMessage(id="m1", sender=sender, body=body, timestamp=ts, timezone_offset_minutes=330)
        return convert_single_sms_offline("u1", msg)

    def test_upi_debit_with_credited_beneficiary_is_expense_not_income(self):
        res = self._convert(
            "Rs. 500.00 debited from A/c XX1234 on 02-Nov-26 and credited to VPA swiggy@icici (UPI Ref No 430712345678). Avl Bal: Rs 18,450.25.",
            sender="VK-ICICIB-S",
        )
        self.assertEqual(res["status"], "candidate")
        c = res["candidate"]
        self.assertEqual(c["type"], "expense")
        self.assertEqual(c["amount"], 500.0)
        self.assertEqual(c["currency"], "INR")
        self.assertEqual(c["institution_name"], "ICICI Bank")
        self.assertEqual(c["account_mask"], "1234")
        self.assertEqual(c["description"], "Swiggy")
        self.assertEqual(c["category"], "Food & Dining")
        self.assertEqual(c["date"], "2026-11-02")
        self.assertEqual(c["reference_id"], "430712345678")
        self.assertEqual(c["balance_after"], 18450.25)

    def test_neft_credit_extracts_income_and_ignores_account_token_as_merchant(self):
        res = self._convert(
            "INR 85,000.00 credited to A/c XX5544 on 01/11/2026 by NEFT from ACME CORP SALARY. Ref UTRHDFC99887766. Avl Bal INR 1,45,000.00.",
            sender="AD-HDFCBK",
        )
        self.assertEqual(res["status"], "candidate")
        c = res["candidate"]
        self.assertEqual(c["type"], "income")
        self.assertEqual(c["amount"], 85000.0)
        self.assertEqual(c["institution_name"], "HDFC Bank")
        self.assertEqual(c["account_mask"], "5544")
        self.assertNotIn("A/c", c["description"])
        self.assertEqual(c["date"], "2026-11-01")

    def test_credit_card_and_wallet_classification(self):
        cc = self._convert(
            "Spent Rs. 3,890.00 on Credit Card ending 9876 at AMAZON RETAIL on 12-Dec-26. Available limit: Rs. 1,45,000.00.",
            sender="JM-SBICRD",
        )
        self.assertEqual(cc["status"], "candidate")
        self.assertEqual(cc["candidate"]["instrument_type"], "credit")
        self.assertEqual(cc["candidate"]["institution_name"], "SBI Card")
        self.assertEqual(cc["candidate"]["description"], "Amazon")

        wallet = self._convert(
            "Rs. 240.00 paid from Paytm Wallet at Zomato on 14-Dec-26. Wallet Bal: Rs. 560.00.",
            sender="AX-PAYTMB",
        )
        self.assertEqual(wallet["status"], "candidate")
        self.assertEqual(wallet["candidate"]["instrument_type"], "cash")
        self.assertEqual(wallet["candidate"]["description"], "Zomato")

    def test_refund_reversal_failed_pending_scam_and_otp_with_amount(self):
        refund = self._convert("Refund of Rs. 499.00 from Amazon credited back to Card XX9876 on 10-Dec-26.", sender="HDFCCC")
        self.assertEqual(refund["status"], "candidate")
        self.assertEqual(refund["record"]["outcome"], "refunded")
        self.assertEqual(refund["candidate"]["type"], "income")

        reversal = self._convert("Rs. 1,200.00 reversed back to your A/c XX4321 on 11-Dec-26. Ref 65432198.", sender="SBIINB")
        self.assertEqual(reversal["status"], "candidate")
        self.assertEqual(reversal["record"]["outcome"], "reversed")
        self.assertEqual(reversal["candidate"]["type"], "income")

        failed = self._convert("Transaction of Rs. 2,500.00 on Card XX1122 failed due to insufficient funds.", sender="AXISBK")
        self.assertEqual(failed["status"], "review")
        self.assertEqual(failed["record"]["outcome"], "failed")

        pending = self._convert("PhonePe collect request of Rs. 800.00 pending approval from Rahul.", sender="PHONPE")
        self.assertEqual(pending["status"], "review")
        self.assertEqual(pending["record"]["outcome"], "pending")

        scam = self._convert("Dear user, your KYC expired and account will be blocked. Update via http://bit.ly/kyc-alert Rs 10.", sender="9876543210")
        self.assertEqual(scam["status"], "review")
        self.assertEqual(scam["record"]["classification"], "SCAM")

        otp = self._convert("OTP is 492810 for transaction of Rs. 1,999.00 at Flipkart. Valid for 5 mins. Do not share.", sender="HDFCBK")
        self.assertEqual(otp["status"], "ignored")
        self.assertEqual(otp["reason"], "OTP")

    def test_unknown_template_and_zero_fabrication_nulls(self):
        unknown_valid = self._convert("Acct *9981 spent INR 320.50 at Metro Rail on 12/11/2026", sender="NEWFIN")
        self.assertEqual(unknown_valid["status"], "candidate")
        self.assertEqual(unknown_valid["candidate"]["account_mask"], "9981")
        self.assertEqual(unknown_valid["candidate"]["amount"], 320.5)

        sparse = self._convert("Rs. 450 debited on 10-Nov-26", sender="UNKNOWN")
        self.assertEqual(sparse["status"], "review")
        self.assertIsNone(sparse["record"]["account_mask"])
        self.assertIsNone(sparse["record"]["reference_id"])
        self.assertIsNone(sparse["record"]["balance_after"])
        self.assertIsNone(sparse["record"]["institution_name"])


class TestBulkConvertAndScale(unittest.TestCase):
    def test_bulk_convert_10k_messages_exports_review_file_and_dedupes(self):
        base_ts = 1730000000000
        samples = [
            ("HDFCBK", "Rs. 450.00 debited from A/c XX1234 on 02-Nov-26 to VPA swiggy@icici. Avl Bal: Rs 12,000."),
            ("SBIINB", "INR 1,200.00 credited to A/c XX4321 on 03-Nov-26 by NEFT from ACME CORP. Ref UTR11223344."),
            ("VERIFY", "Your OTP is 849201 for Rs. 500 at Amazon. Do not share."),
            ("SCAMMR", "URGENT: Your account will be blocked today! Click http://bit.ly/fake-kyc immediately."),
            ("AXISBK", "Transaction of Rs. 999.00 on Card XX7788 declined due to insufficient balance."),
        ]
        msgs = [
            SmsMessage(id=f"m{i}", sender=samples[i % 5][0], body=samples[i % 5][1], timestamp=base_ts + i * 1000)
            for i in range(10000)
        ]
        # Inject an explicit exact duplicate of m0 with a different device ID
        msgs.append(SmsMessage(id="dup-device-id", sender=" HDFCBK ", body=samples[0][1], timestamp=base_ts))

        with tempfile.TemporaryDirectory() as tmpdir:
            res = convert_bulk_sms(msgs, user_id="u-scale", write_review_file=True, review_dir=Path(tmpdir))
            summary = res["summary"]
            self.assertEqual(summary["total_scanned"], 10001)
            self.assertEqual(summary["verified_count"], 4000)
            self.assertEqual(summary["review_count"], 4000)
            self.assertEqual(summary["excluded_count"], 2000)
            self.assertEqual(summary["duplicate_count"], 1)
            self.assertLess(summary["processing_ms"], 5000)
            self.assertIsNotNone(res["review_file"])
            saved = json.loads(Path(res["review_file"]).read_text(encoding="utf-8"))
            self.assertEqual(saved["count"], 4000)

    def test_convert_endpoints_work_authenticated(self):
        client = TestClient(app)
        app.dependency_overrides[authenticated_user] = lambda: "user-1"
        try:
            payload = {
                "messages": [
                    {"id": "1", "sender": "HDFCBK", "body": "Rs. 250 debited from A/c XX1234 on 02-Nov-26 to VPA zomato@hdfc.", "timestamp": 1730540000000},
                    {"id": "2", "sender": "OTP", "body": "Your OTP is 123456. Do not share.", "timestamp": 1730540001000},
                    {"id": "3", "sender": "AXISBK", "body": "Txn of Rs. 900 on Card XX1111 failed due to wrong pin.", "timestamp": 1730540002000},
                ]
            }
            resp = client.post("/api/sms/convert", json=payload)
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self.assertEqual(data["summary"]["verified_count"], 1)
            self.assertEqual(data["summary"]["review_count"], 1)
            self.assertEqual(data["summary"]["excluded_count"], 1)

            ndjson_body = "\n".join(json.dumps(m) for m in payload["messages"]).encode("utf-8")
            nd_resp = client.post("/api/sms/convert/ndjson", content=ndjson_body)
            self.assertEqual(nd_resp.status_code, 200)
            self.assertEqual(nd_resp.json()["summary"]["verified_count"], 1)
        finally:
            app.dependency_overrides.clear()


class TestQueueBatchAndRetry(unittest.TestCase):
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

    def test_fingerprint_is_device_independent_and_catches_legacy_rows(self):
        from unittest.mock import MagicMock

        a = SmsMessage(id="android-101", sender="HDFCBK", body="Rs. 250 debited from A/c XX1234", timestamp=1730000000000)
        b = SmsMessage(id="pasted-999", sender=" HDFCBK ", body="Rs.  250\ndebited from A/c XX1234", timestamp=1730000000000)
        self.assertEqual(compute_sms_fingerprint("u1", a), compute_sms_fingerprint("u1", b))

        legacy_digest = compute_legacy_sms_fingerprint("u1", a)
        db = MagicMock()
        db.table.return_value.select.return_value.eq.return_value.in_.return_value.limit.return_value.execute.return_value.data = [
            {"sms_fingerprint": legacy_digest}
        ]
        res = asyncio.run(preview_single_sms(db, "u1", a))
        self.assertEqual(res["status"], "duplicate")

    def test_offline_queue_worker_recovers_orphaned_rows_and_routes_uncertain_to_review(self):
        base_ts = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
        stale_locked = (datetime.now(timezone.utc) - timedelta(seconds=300)).isoformat()
        state = {
            "sms_processing_jobs": [{
                "id": "job-offline",
                "user_id": "user-1",
                "status": "partial",
                "ignored_messages": 0,
                "total_messages": 4,
                "updated_at": stale_locked,
            }],
            "sms_processing_items": [
                {
                    "id": "i0",
                    "job_id": "job-offline",
                    "user_id": "user-1",
                    "source_message_id": "m0",
                    "fingerprint": compute_sms_fingerprint("user-1", SmsMessage(id="m0", sender="HDFCBK", body="Rs. 450.00 debited from A/c XX1234 on 02-Nov-26 to VPA swiggy@icici.", timestamp=int(base_ts.timestamp() * 1000))),
                    "sender": "HDFCBK",
                    "sms_body": "Rs. 450.00 debited from A/c XX1234 on 02-Nov-26 to VPA swiggy@icici.",
                    "message_timestamp": base_ts.isoformat(),
                    "timezone_offset_minutes": 0,
                    "status": "processing",
                    "locked_at": stale_locked,
                    "attempt_count": 1,
                    "created_at": base_ts.isoformat(),
                },
                {
                    "id": "i1",
                    "job_id": "job-offline",
                    "user_id": "user-1",
                    "source_message_id": "m1",
                    "fingerprint": "9" * 64,
                    "sender": "HDFCBK",
                    "sms_body": "Rs. 99 debited from A/c XX1234",
                    "message_timestamp": (base_ts + timedelta(seconds=1)).isoformat(),
                    "timezone_offset_minutes": 0,
                    "status": "queued",
                    "attempt_count": 0,
                    "created_at": (base_ts + timedelta(seconds=1)).isoformat(),
                },
                {
                    "id": "i2",
                    "job_id": "job-offline",
                    "user_id": "user-1",
                    "source_message_id": "m2",
                    "fingerprint": "8" * 64,
                    "sender": "AXISBK",
                    "sms_body": "Transaction of Rs. 999.00 on Card XX1111 declined due to insufficient funds.",
                    "message_timestamp": (base_ts + timedelta(seconds=2)).isoformat(),
                    "timezone_offset_minutes": 0,
                    "status": "queued",
                    "attempt_count": 0,
                    "created_at": (base_ts + timedelta(seconds=2)).isoformat(),
                },
                {
                    "id": "i3",
                    "job_id": "job-offline",
                    "user_id": "user-1",
                    "source_message_id": "m3",
                    "fingerprint": "7" * 64,
                    "sender": "SCAM",
                    "sms_body": "Your account will be blocked today, update KYC http://bit.ly/fake Rs. 10",
                    "message_timestamp": (base_ts + timedelta(seconds=3)).isoformat(),
                    "timezone_offset_minutes": 0,
                    "status": "queued",
                    "attempt_count": 0,
                    "created_at": (base_ts + timedelta(seconds=3)).isoformat(),
                },
            ],
            "transactions": [{"user_id": "user-1", "sms_fingerprint": "9" * 64}],
        }
        fake_db = self._make_fake_db(state)
        with (
            patch("app.main.supabase", return_value=fake_db),
            patch("app.service.supabase", return_value=fake_db),
        ):
            asyncio.run(_run_preview_job("job-offline", "user-1"))

        statuses = {row["id"]: row["status"] for row in state["sms_processing_items"]}
        self.assertEqual(statuses, {"i0": "review_ready", "i1": "duplicate", "i2": "failed", "i3": "failed"})
        self.assertEqual(state["sms_processing_jobs"][0]["status"], "partial")

        client = TestClient(app)
        app.dependency_overrides[authenticated_user] = lambda: "user-1"
        try:
            with patch("app.main.supabase", return_value=fake_db):
                exported = client.get("/api/sms/preview/job-offline/export")
                self.assertEqual(exported.status_code, 200)
                exp_body = exported.json()
                self.assertEqual(exp_body["summary"]["verified_count"], 1)
                self.assertEqual(exp_body["summary"]["review_count"], 2)
                self.assertEqual(exp_body["summary"]["duplicate_count"], 1)
        finally:
            app.dependency_overrides.clear()

    def test_scan_recoverable_jobs_recovers_stale_processing_and_skips_fresh_running(self):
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

    def test_latest_preview_and_dismiss_endpoints(self):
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

    def test_transient_dns_failure_in_recovery_loop_and_endpoints_handled_cleanly(self):
        import httpx
        from app.main import _resume_durable_jobs

        sleep_calls: list[float] = []
        call_count = 0

        async def fake_sleep(seconds: float):
            sleep_calls.append(seconds)
            if len(sleep_calls) >= 4:
                raise asyncio.CancelledError

        def flaky_scan():
            nonlocal call_count
            call_count += 1
            if call_count <= 2:
                raise httpx.ConnectError("[Errno -2] Name or service not known")
            return []

        with (
            patch("app.main.asyncio.sleep", side_effect=fake_sleep),
            patch("app.main._scan_recoverable_jobs", side_effect=flaky_scan),
            patch("app.main.logger") as mock_logger,
        ):
            with self.assertRaises(asyncio.CancelledError):
                asyncio.run(_resume_durable_jobs())

        # Initial 5s startup wait + backed-off retries; logger.exception is never called for transient DNS errors
        self.assertGreaterEqual(len(sleep_calls), 3)
        self.assertEqual(mock_logger.exception.call_count, 0)
        self.assertEqual(mock_logger.warning.call_count, 1)

        client = TestClient(app, raise_server_exceptions=False)
        app.dependency_overrides[authenticated_user] = lambda: "user-1"
        try:
            class _FailingDb:
                def table(self, _name):
                    raise httpx.ConnectError("[Errno -2] Name or service not known")

            with patch("app.main.supabase", return_value=_FailingDb()):
                resp = client.get("/api/sms/preview/latest")
                self.assertEqual(resp.status_code, 503)
                self.assertIn("temporarily unreachable", resp.json()["detail"])
        finally:
            app.dependency_overrides.clear()


if __name__ == "__main__":
    unittest.main()
