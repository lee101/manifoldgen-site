import unittest
from runpod_frontier import flex_plan, H3_SECONDS

class TestPlan(unittest.TestCase):
    def choose(self, jobs=60, hourly=3.5, failed=0, days=7, pod=2.69, boot=180, paid=30):
        card = list(H3_SECONDS)[1]
        return flex_plan({"gpu": {"pools": ["96"]}}, [{"pool": "96", "id": card}],
                         {card: 3.69}, {card: pod}, [hourly]*6, boot, 200, failed, days,
                         jobs if isinstance(jobs,list) else [jobs]*6, 200, paid, 30000000)

    def test_burst_and_failure(self):
        self.assertEqual(self.choose(hourly=0)["choice"], "scale_to_zero")
        for args in (dict(jobs=[0]*5+[400]), dict(failed=50), dict(days=1), dict(jobs=5),
                     dict(pod=4, hourly=20, jobs=500), dict(boot=6000)):
            self.assertEqual(self.choose(**args)["choice"], "serverless")

    def test_sustained(self):
        self.assertEqual(self.choose()["choice"], "review_dedicated")
        self.assertEqual(self.choose()["pod_candidates"][0]["break_even_native_5s_per_hour"],49)

    def test_cache_threshold(self):
        for args in (dict(paid=2), dict(days=1)):
            self.assertEqual(self.choose(**args)["cache"], "r2")
        tiers = self.choose()["cache_thresholds"]
        key = "required_billed_seconds_saved_per_cold"
        self.assertAlmostEqual(tiers["STANDARD"][key]*2, tiers["HIGH_PERFORMANCE"][key])

class TestIdle(unittest.TestCase):
    def test_active_only_after_real_traffic(self):
        from runpod_adaptive_idle import decide
        from unittest.mock import patch
        ep = {"id": "flex", "idleTimeout": 25}
        env = {"tau": 15, "down_checks": 3, "bounds": {}}
        prev, results = {}, []
        with patch.dict("os.environ", H3_FLEX_RUNPOD_ENDPOINT="flex"):
            for i, done in enumerate([0, 50, 50, 51, 53, 55, 55, 55, 55]):
                jobs = {"jobs":{"completed":done,"failed":i*10}}
                prev, _ = decide(ep, jobs, prev, i*120, env)
                results.append(prev["target"])
        self.assertEqual(results, [25,25,25,25,45,90,25,25,10])
