import datetime as dt
import unittest
import urllib.error
from unittest.mock import patch

import runpod_control as api
import runpod_cost_guard as guard
import runpod_frontier as frontier


class ControlTest(unittest.TestCase):
    def test_cursor_and_worker_shape(self) -> None:
        pages = {
            "/serverless": {"endpoints": [], "pagination": {"hasNextPage": True, "nextCursor": "a+b"}},
            "/serverless?cursor=a%2Bb": {
                "endpoints": [{"id": "id", "workers": {"min": 0, "max": 2}, "type": "QUEUE",
                               "scaling": {"type": "REQUEST_COUNT"}, "mounts": {"network": [{"volumeId": "vol"}]}}],
                "pagination": {"hasNextPage": False},
            },
        }
        result = api.control(lambda p, m, b: pages[p], "/endpoints", "GET", None)
        self.assertEqual(result[0]["workersMax"], 2)
        self.assertEqual(result[0]["networkVolumeIds"], ["vol"])
        self.assertFalse(result[0]["supportsIdle"])
        with self.assertRaises(ValueError):
            api.pages(lambda *args: pages["/serverless"], "/serverless", "endpoints")

    def test_minimal_writes_and_no_zero_on_dns_error(self) -> None:
        with patch.object(guard, "_request") as transport:
            guard.patch_endpoint("id", "key", {"workersMax": 0})
            transport.assert_called_once_with(api.BASE + "/serverless/id", "key", "PATCH",
                                              {"workers": {"max": 0, "min": 0}}, False)
            guard.request_json(guard.REST_BASE + "/pods/test/stop", "key", "POST")
            transport.assert_called_with(api.BASE + "/pods/test/action", "key", "POST", {"action": "stop"}, False)
        failure = urllib.error.URLError("DNS")
        with patch("urllib.request.urlopen", side_effect=failure), self.assertRaises(urllib.error.URLError):
            guard.fetch_daily_spend("key", dt.datetime.now(dt.timezone.utc))

    def test_billing_is_complete_or_errors(self) -> None:
        meta = {"totals": {"totalAmount": 1.5}, "recordCount": 1}
        endpoint = {"serverlessId": "ep", "startTime": "2026-12-11T00:00:00Z", "totalAmount": 1.5}
        with patch.object(guard, "_request", return_value={"metadata": meta, "records": [endpoint]}) as req:
            self.assertEqual(guard.fetch_daily_spend("key", dt.datetime(2026, 12, 11)), {"ep": 1.5})
            self.assertIn("/v2/billing/serverless?", req.call_args.args[0])
            meta["totals"]["totalAmount"] = 5
            with self.assertRaises(ValueError):
                guard.fetch_daily_spend("key", dt.datetime(2026, 12, 11))

    def test_volume_costs(self) -> None:
        self.assertAlmostEqual(guard.volume_usd({"size": 100, "type": "HIGH_PERFORMANCE"}), 14)
        self.assertAlmostEqual(guard.volume_usd({"size": 150}), 10.50)


class FrontierTest(unittest.TestCase):
    def test_replay_only_issues_verified_binding_and_never_writes(self) -> None:
        def inventory(key, rows):
            return {key: rows, "pagination": {"hasNextPage": False}}

        def invoice(rows):
            return {"records": rows, "metadata": {"recordCount": len(rows),
                    "totals": {"totalAmount": sum(r["totalAmount"] for r in rows)}}}

        ep = {"id": "ep", "name": "test", "workers": {"max": 0, "min": 0},
              "type": "QUEUE", "scaling": {"type": "REQUEST_COUNT"}}
        days = ["2026-12-0" + str(i) for i in (1, 2, 3)]
        gpu = {"id": "card", "pool": "96", "availability": "HIGH", "price": {"secure": 2, "serverless": 4}}
        invoices = [{"startTime": t, "serverlessId": "ep", "timeBilledMs": 9000000, "totalAmount": 10} for t in days]

        def fetch(url, key, method, payload, raw_auth):
            self.assertEqual((method, payload), ("GET", None))
            path = url.removeprefix(api.BASE).split("?")[0]
            if path == "/billing/serverless":
                return invoice([] if "bucketSize=hour" in url else invoices)
            return {
                "/serverless": inventory("endpoints", [ep]),
                "/network-volumes": inventory("networkVolumes", [
                    {"id": "cache", "dataCenter": "dc", "name": "approved", "size": 100}]),
                "/pods": inventory("pods", []),
                "/catalog/gpus": {"gpus": [gpu]},
                "/billing/network-volumes": invoice([]),
                "/billing/pods": invoice([]),
                "/serverless/ep/metrics/requests": inventory("records", [
                    {"time": t, "completed": 50, "failed": 0} for t in days]),
                "/serverless/ep/metrics/cold-starts": inventory("records", [
                    {"time": t, "count": 50, "durationMs": {"total": 6000000, "p95": 120000}} for t in days]),
            }[path]

        spec = {"volume": "cache", "image": "ghcr.io/org/h3-cog@sha256:" + "a" * 64,
                "saved_billed_seconds": 90, "endpoints": ["ep"], "verified": True}
        now = dt.datetime(2026, 12, 4, tzinfo=dt.timezone.utc)
        with patch.object(guard, "_request", side_effect=fetch):
            result = frontier.sample("key", now, {"ok": spec, "unknown": dict(spec, verified=False)}, {})
            self.assertEqual(list(result["caches"]), ["ok"])
            invoices.clear()
            self.assertEqual(frontier.sample("key", now, {"ok": spec}, result)["caches"], {})

    def test_no_work_burst_steady_and_slow_boot(self) -> None:
        self.assertEqual(frontier.placement([0] * 6, 1, 120), "scale_to_zero")
        self.assertEqual(frontier.placement([0] * 5 + [12], 1, 120), "serverless")
        self.assertEqual(frontier.placement([2] * 6, 1, 120), "review_dedicated")
        self.assertEqual(frontier.placement([1.2] * 6, 1, 2400), "serverless")

    def test_hub_tiers_are_advisory_and_need_verified_economics(self) -> None:
        spec = {"verified": True, "revision": "a" * 40, "repo": "owner/model"}

        def choose(days, cold, cost, recent=False):
            return frontier.origin_review(spec, days, cold, cost, cost * 1000000, recent)["choice"]

        self.assertEqual(choose(0, 0, 0), "huggingface")
        self.assertEqual(choose(0, 0, 0, True), "measure")
        self.assertEqual(choose(5, 400, 40), "measure")
        spec["measurements"] = {"r2": {"saved_billed_seconds": 30, "monthly_usd": 1},
                                "volume": {"saved_billed_seconds": 90, "monthly_usd": 14}}
        self.assertEqual(choose(5, 400, 40), "volume")
        self.assertEqual(choose(5, 80, 8), "r2")
        self.assertEqual(choose(5, 400, 0.25), "huggingface")
        self.assertEqual(choose(1, 400, 40), "huggingface")
        spec["revision"] = "main"
        self.assertEqual(choose(0, 0, 0), "verify_origin")

    def test_cost_per_clip_not_card_hour(self) -> None:
        ep = {"gpu": {"pools": ["96"], "excludedTypes": ["bad"]}}
        gpus = [{"id": c, "pool": "96"} for c in ("cheap", "fast", "bad", "untested")]
        out = frontier.hardware(ep, gpus, {"cheap": 2, "fast": 3, "bad": 1, "untested": 1},
                                {"cheap": 100, "fast": 55, "bad": 40})
        self.assertEqual([r["gpu"] for r in out], ["fast", "cheap"])

    def test_storage_hysteresis_and_zero_work(self) -> None:
        def choice(colds, spend, warm=False, days=5):
            return frontier.cache_choice(colds, spend, 3.60, 100, 10, warm, days)["choice"]
        self.assertEqual(choice(0, 0, True), "r2")
        self.assertEqual(choice(150, 15, days=1), "r2")
        self.assertEqual(choice(150, 5), "r2")
        self.assertEqual(choice(150, 15), "volume")
        self.assertEqual(choice(90, 15), "r2")
        self.assertEqual(choice(90, 15, True), "volume")
