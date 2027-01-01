"""GET-only RunPod cost and demand sampler. No model contents or customer inputs."""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import pathlib
import re
import urllib.parse
from collections import defaultdict

import runpod_control as api
import runpod_cost_guard as guard

DAYS = 28
HOURS = 6
# Measured Pika 6 native 5s, results/h3-flex-bench/fleet; not interchangeable with HD.
H3_SECONDS = {
    "NVIDIA RTX PRO 6000 Blackwell Workstation Edition": 52.9,
    "NVIDIA RTX PRO 6000 Blackwell Server Edition": 55,
    "NVIDIA H100 PCIe": 91.4,
    "NVIDIA H100 80GB HBM3": 92,
}


def stock(gpus: list[dict], product: str) -> dict[str, float]:
    result = {}
    for gpu in gpus:
        price = (gpu.get("price") or {}).get(product)
        if (gpu.get("availability") in ("HIGH", "MEDIUM", "LOW") and price and
                math.isfinite(price) and price > 0):
            result[gpu["id"]] = price
    if not result:
        raise ValueError("no eligible RunPod GPU prices")
    return result


def hardware(endpoint: dict, catalog: list[dict], prices: dict, seconds: dict) -> list[dict]:
    config = endpoint.get("gpu") or {}
    choices = []
    for row in catalog:
        card = row["id"]
        if (row.get("pool") not in config.get("pools", []) or card in (config.get("excludedTypes") or [])
                or card not in prices or card not in seconds):
            continue
        cost = prices[card] * seconds[card] / 3600
        choices.append({"gpu": card, "warm_s": seconds[card], "warm_usd": round(cost, 5)})
    return sorted(choices, key=lambda row: row["warm_usd"])


def placement(hourly: list[float], pod: float, boot_s: float) -> str:
    if not any(hourly):
        return "scale_to_zero"
    if (len(hourly) == HOURS and pod > 0 and min(hourly) > 1.15 * pod * (1 + boot_s / (HOURS * 3600))):
        return "review_dedicated"
    return "serverless"


def cache_choice(cold_count: int, paid_usd: float, hourly: float, saved_s: float,
                 monthly: float, existing: bool, active_days: int) -> dict:
    # A cold worker is not a download receipt. Require a measured *billable*
    # time delta, capped by all actual spend. R2 remains the source of truth.
    benefit = min(paid_usd, cold_count * hourly * saved_s / 3600) * 30 / DAYS
    enough = monthly > 0 and active_days >= 3 and benefit >= monthly * (0.8 if existing else 1.25)
    return {"choice": "volume" if enough else "r2", "monthly_saving_upper_usd": round(benefit, 4),
            "monthly_rent_usd": round(monthly, 2),
            "break_even_colds_month": math.ceil(3600 * monthly / (hourly * saved_s)) if hourly * saved_s else None}


def origin_review(spec: dict, days: int, cold: int, paid: float, ms: float, recent: bool) -> dict:
    """Advisory only. Compare each paid cache independently against the pinned origin."""
    if (spec.get("verified") is not True or not re.fullmatch(r"[0-9a-f]{40}", spec.get("revision", ""))
            or not re.fullmatch(r"[\w.-]+/[\w.-]+", spec.get("repo", ""))):
        return {"choice": "verify_origin"}
    result = {"choice": "huggingface", "days_active": days, "cold_starts": cold,
              "source": spec["repo"] + "@" + spec["revision"]}
    if not (days or cold or paid or recent):
        return result
    if not paid or not ms or not spec.get("measurements"):
        return dict(result, choice="measure")
    if days < 3:
        return result
    best = 0.0
    for tier, quote in spec["measurements"].items():
        rent, delta = float(quote["monthly_usd"]), float(quote["saved_billed_seconds"])
        if tier not in ("r2", "volume") or not (0 < rent < math.inf and 0 < delta <= 3600):
            raise ValueError("invalid origin cost measurement")
        saving = min(paid, cold * paid * 1000 * delta / ms) * 30 / DAYS
        result[tier + "_net_upper_usd"] = round(saving - rent, 4)
        if saving >= 1.25 * rent and saving - rent > best:
            result["choice"], best = tier, saving - rent
    return result


def flex_plan(endpoint, catalog, rates, secure, hourly, boot, completed, failed, active_days,
              recent_completions, cold_count, paid, billed_ms):
    """Compare one steady worker with Flex spillover, using like-for-like throughput.

    The maximum avoidable cost of one worker is one hour of equivalent
    serverless output, even if a large backlog uses several GPUs. A slow
    GPU cannot capture the whole lane's spend. No writes or new rentals.
    """
    cards = hardware(endpoint, catalog, rates, H3_SECONDS)
    result = {"choice": "scale_to_zero" if not any(hourly) else "serverless",
              "pod_candidates": [], "cache": "measure_first"}
    if not cards:
        return dict(result, choice="check_capacity")
    best = cards[0]["warm_usd"]
    floor = min(hourly) if len(hourly) == HOURS else 0
    stable = (completed > 0 and active_days >= 3 and failed <= completed * 0.1
              and len(recent_completions) == HOURS and min(recent_completions) > 0)
    for item in cards:
        card = item["gpu"]
        if card not in secure:
            continue
        cost = secure[card] * (1 + boot / (3600 * HOURS))
        capacity = 3600 / item["warm_s"]
        # Standard 5s equivalents are a planning scenario. Do not rent on a
        # mixed-resolution workload without actual per-clip measurements.
        covered = min(floor, capacity * best, min(recent_completions, default=0) * best)
        result["pod_candidates"].append({
            "gpu": card, "hourly_with_boot": round(cost, 4),
            "break_even_native_5s_per_hour": math.ceil(cost / best),
            "native_5s_capacity_per_hour": math.floor(capacity),
            "net_hourly_at_floor": round(covered - cost, 4),
            "eligible": stable and covered > cost * 1.15})
    result["pod_candidates"].sort(key=lambda x: x["net_hourly_at_floor"], reverse=True)
    if any(x["eligible"] for x in result["pod_candidates"]):
        result["choice"] = "review_dedicated"
    # Quote the smallest practical 60 GB model mirror. Show the measured
    # improvement required, without counting unbilled queue latency.
    result["cache_thresholds"] = {}
    for tier in ("STANDARD", "HIGH_PERFORMANCE"):
        rent = guard.volume_usd({"type": tier, "size": 60})
        cost_s = paid * 1000 / billed_ms if billed_ms else 0
        needed = rent * 1.25 * DAYS / 30
        feasible = active_days >= 3 and cold_count > 0 and cost_s > 0 and paid >= needed
        result["cache_thresholds"][tier] = {
            "rent_month": round(rent, 2),
            "required_billed_seconds_saved_per_cold": (
                round(needed / (cold_count * cost_s), 2) if feasible else None)}
        if feasible:
            result["cache"] = "benchmark_volume"
    if result["cache"] == "measure_first":
        result["cache"] = "r2"
    return result


def sample(key: str, now: dt.datetime, config: dict, old: dict, origins: dict | None = None) -> dict:
    def fetch(path: str, method: str = "GET", body: dict | None = None) -> dict:
        if method != "GET" or body is not None:
            raise ValueError("read-only sampler")
        return guard._request(api.BASE + path, key, method, body, False)

    def inventory(path: str) -> list[dict]:
        return api.control(fetch, path, "GET", None)

    def bill(resource: str, group: str, query: str) -> list[dict]:
        return api.billing(fetch("/billing/" + resource + "?" + query), group)

    endpoints = {r["id"]: r for r in inventory("/endpoints")}
    volumes = {r["id"]: r for r in inventory("/networkvolumes")}
    mounted = {vid for pod in inventory("/pods") for vid in pod["networkVolumeIds"]}
    pod_catalog = fetch("/catalog/gpus?include=AVAILABILITY&product=POD")["gpus"]
    catalog = fetch("/catalog/gpus?include=AVAILABILITY&product=SERVERLESS")["gpus"]
    secure = stock(pod_catalog, "secure")
    rates = stock(catalog, "serverless")
    pools = {}
    for gpu in catalog:
        if gpu["id"] in rates and gpu.get("pool"):
            pool = gpu["pool"]
            pools[pool] = min(pools.get(pool, math.inf), rates[gpu["id"]])

    end = now.replace(hour=0, minute=0, second=0, microsecond=0)
    start = end - dt.timedelta(days=DAYS)
    window = urllib.parse.urlencode({"startTime": start.isoformat(), "endTime": end.isoformat()})
    charges = bill("serverless", "serverlessId", "bucketSize=day&" + window)
    storage = bill("network-volumes", "networkVolumeId", "bucketSize=day&" + window)
    pods = bill("pods", "podId", "bucketSize=day&" + window)
    hours = bill("serverless", "serverlessId", f"bucketSize=hour&lastN={HOURS + 1}")
    totals = defaultdict(float)
    paid_ms = defaultdict(float)
    recent = defaultdict(lambda: [0.0] * HOURS)
    for row in charges:
        totals[row["serverlessId"]] += row["amount"]
        paid_ms[row["serverlessId"]] += row["timeBilledMs"]
    for row in hours:
        at = dt.datetime.fromisoformat(row["startTime"].replace("Z", "+00:00"))
        offset = int((now.replace(minute=0, second=0, microsecond=0) - at).total_seconds() / 3600)
        if 1 <= offset <= HOURS:
            recent[row["serverlessId"]][-offset] += row["amount"]

    lanes = {}
    stats = {}
    for eid, ep in endpoints.items():
        if not (totals.get(eid) or any(recent[eid]) or ep["name"] == "cog-manifold-h3-flex"):
            continue
        stats[eid] = {}
        for kind in ("cold-starts", "requests"):
            path = "/serverless/" + urllib.parse.quote(eid, safe="") + "/metrics/" + kind + "?interval=1d&" + window
            stats[eid][kind] = api.pages(fetch, path, "records")
        requests = stats[eid]["requests"]
        cold = stats[eid]["cold-starts"]
        gpu = ep.get("gpu") or {}
        allowed = [secure[r["id"]] for r in catalog if r.get("pool") in (gpu.get("pools") or [])
                   and r["id"] in secure and r["id"] not in (gpu.get("excludedTypes") or [])]
        boot = max((r["durationMs"]["p95"] / 1000 for r in cold if r["count"]), default=0)
        items = {
            "name": ep["name"], "completed": sum(r["completed"] for r in requests),
            "failed": sum(r["failed"] for r in requests),
            "cold_starts": sum(r["count"] for r in cold),
            "cold_seconds": round(sum(r["durationMs"]["total"] for r in cold if r["count"]) / 1000, 2),
            "paid_usd": round(totals[eid], 4),
            "placement": placement(recent[eid], min(allowed, default=0) * gpu.get("count", 1), boot),
            "last_complete_hours_usd": recent[eid],
        }
        if ep["name"] == "cog-manifold-h3-flex":
            items["warm_5s_candidates"] = hardware(ep, catalog, rates, H3_SECONDS)
            end_hour = now.replace(minute=0, second=0, microsecond=0)
            q = urllib.parse.urlencode({"startTime": (end_hour - dt.timedelta(hours=HOURS)).isoformat(),
                                       "endTime": end_hour.isoformat(), "interval": "1h"})
            counts = [0] * HOURS
            for row in api.pages(fetch, "/serverless/" + eid + "/metrics/requests?" + q, "records"):
                stamp = dt.datetime.fromisoformat(row["time"].replace("Z", "+00:00"))
                offset = math.floor((end_hour - stamp).total_seconds() / 3600)
                if 1 <= offset <= HOURS:
                    counts[-offset] += row["completed"]
            days = len({r["time"][:10] for r in requests if r["completed"]})
            items["flex_plan"] = flex_plan(ep, catalog, rates, secure, recent[eid], boot,
                items["completed"], items["failed"], days, counts, items["cold_starts"], totals[eid], paid_ms[eid])
            items["placement"] = items["flex_plan"]["choice"]
        lanes[eid] = items

    disks = {}
    for vid, volume in volumes.items():
        consumers = [eid for eid, ep in endpoints.items() if vid in ep["networkVolumeIds"]]
        billed_days = {r["time"][:10] for r in storage if r["networkVolumeId"] == vid and r["amount"] > 0}
        idle = (vid not in mounted and len(billed_days) == DAYS and all(
            endpoints[eid]["workersMax"] == 0 and not totals.get(eid) and not any(recent[eid]) for eid in consumers))
        disks[vid] = {"name": volume["name"], "monthly_usd": round(guard.volume_usd(volume), 2),
                      "endpoints": len(consumers), "choice": "verify_r2_before_archive" if idle else "retain"}

    def demand(ids: set[str]) -> tuple[int, int, float, float]:
        active = {r["time"][:10] for eid in ids for r in stats.get(eid, {}).get("requests", []) if r["completed"]}
        count = sum(lanes[eid]["cold_starts"] for eid in ids if eid in lanes)
        return len(active), count, sum(totals[e] for e in ids), sum(paid_ms[e] for e in ids)

    caches, economics = {}, {}
    for ref, spec in config.items():
        # Only already allocated, independently verified H3 caches can be issued.
        vid = spec["volume"]
        image = spec["image"]
        if (vid not in volumes or vid in mounted or spec.get("verified") is not True
                or not re.fullmatch(r"[^@]+/h3-cog@sha256:[0-9a-f]{64}", image)):
            continue
        ids = set(spec["endpoints"])
        if not ids or not ids.issubset(endpoints):
            continue
        days, count, amount, ms = demand(ids)
        saved = float(spec["saved_billed_seconds"])
        if not 0 < saved <= 3600:
            raise ValueError("invalid measured cold-start delta")
        existing = old.get("caches", {}).get(ref, {}).get("volume") == vid
        result = cache_choice(count, amount, amount * 3600000 / ms if ms else 0, saved,
                              guard.volume_usd(volumes[vid]), existing, days)
        economics[ref] = result
        if result["choice"] == "volume":
            caches[ref] = {"image": image, "volume": vid, "args": spec.get("args", "")}
            disks[vid]["choice"] = "retain"

    reviews = {}
    for name, source in (origins or {}).items():
        try:
            ids = set(source["endpoints"])
            if not ids or not ids.issubset(endpoints):
                reviews[name] = {"choice": "verify_ownership"}
                continue
            reviews[name] = origin_review(source, *demand(ids), recent=any(any(recent[e]) for e in ids))
        except (KeyError, TypeError, ValueError, AttributeError):
            reviews[name] = {"choice": "invalid_config"}

    return {"at": int(now.timestamp()), "secure": secure, "pools": pools, "caches": caches,
            "origin_review": reviews,
            "storage": disks, "lanes": lanes, "cache_economics": economics,
            "days": DAYS, "through_exclusive": end.date().isoformat(),
            "usd": {label: round(sum(r["amount"] for r in data), 4)
                    for label, data in (("pods", pods), ("serverless", charges), ("volumes", storage))}}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--bindings", type=pathlib.Path)
    args = parser.parse_args()
    key = os.environ.get("RUNPOD_API_KEY") or os.environ["H3_RUNPOD_API_KEY"]
    bindings = json.loads(args.bindings.read_text()) if args.bindings else {}
    origins = args.out.with_name("origins.json")
    sources = guard.read_state(origins)
    report = sample(key, dt.datetime.now(dt.timezone.utc), bindings, guard.read_state(args.out), sources)
    guard.write_state(args.out, report)
    print(json.dumps({"days": DAYS, "usd": report["usd"], "cache_count": len(report["caches"]),
                      "review_volumes": sum(v["choice"] != "retain" for v in report["storage"].values())}))


if __name__ == "__main__":
    main()
