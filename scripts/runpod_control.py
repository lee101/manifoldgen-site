"""RunPod v2 control adapter. Keep identical in app-site/monitoring and manifoldgen-site/scripts."""
from __future__ import annotations

import math
import urllib.parse
from typing import Any, Callable

BASE = "https://api.runpod.io/v2"
Fetch = Callable[[str, str, dict | None], Any]


def pages(fetch: Fetch, path: str, key: str) -> list[dict]:
    rows: list[dict] = []
    seen = set()
    url = path
    for _ in range(100):
        page = fetch(url, "GET", None)
        data = page[key]
        pg = page["pagination"]
        if not isinstance(data, list) or not all(isinstance(r, dict) for r in data):
            raise ValueError("invalid RunPod inventory")
        rows.extend(data)
        if pg["hasNextPage"] is False:
            return rows
        cursor = pg.get("nextCursor")
        if not cursor or cursor in seen:
            raise ValueError("incomplete RunPod inventory")
        seen.add(cursor)
        url = path + ("&" if "?" in path else "?") + urllib.parse.urlencode({"cursor": cursor})
    raise ValueError("too many RunPod pages")


def billing(doc: dict, resource: str) -> list[dict]:
    rows, meta = doc["records"], doc["metadata"]
    if not isinstance(rows, list) or len(rows) != meta["recordCount"]:
        raise ValueError("incomplete RunPod billing")
    total = float(meta["totals"]["totalAmount"])
    result = []
    for row in rows:
        amount = float(row["totalAmount"])
        if not row.get(resource) or not row.get("startTime") or not math.isfinite(amount) or amount < 0:
            raise ValueError("invalid RunPod billing record")
        result.append(dict(row, time=row["startTime"], amount=amount, endpointId=row.get("serverlessId")))
    if not math.isclose(sum(r["amount"] for r in result), total, abs_tol=0.00001):
        raise ValueError("RunPod billing totals do not reconcile")
    return result


def volumes(row: dict) -> list[str]:
    ids = list(row.get("networkVolumes") or [])
    for mount in (row.get("mounts") or {}).get("network") or []:
        if mount["volumeId"] not in ids:
            ids.append(mount["volumeId"])
    return ids


def endpoint(row: dict) -> dict:
    workers = row["workers"]
    supports_idle = not (row["type"] == "QUEUE" and row["scaling"]["type"] == "REQUEST_COUNT")
    return dict(row, workersMax=workers["max"], workersMin=workers["min"],
                supportsIdle=supports_idle, idleTimeout=workers.get("idleTimeout"),
                networkVolumeIds=volumes(row))


def pod(row: dict) -> dict:
    mounts = row.get("mounts") or {}
    ids = volumes(row)
    attached = ids or mounts.get("external") or mounts.get("global")
    return dict(row, desiredStatus=row["status"], imageName=row.get("image"),
                costPerHr=row.get("cost"), containerRegistryAuthId=row.get("registry"),
                volumeInGb=(mounts.get("persistent") or {}).get("size", 0), networkVolumeIds=ids,
                networkVolume={"id": ids[0] if ids else "external"} if attached else {})


def control(fetch: Fetch, path: str, method: str, body: dict | None) -> Any:
    if method == "GET":
        if path == "/endpoints":
            return [endpoint(r) for r in pages(fetch, "/serverless", "endpoints")]
        if path == "/networkvolumes":
            return [dict(r, dataCenterId=r["dataCenter"]) for r in
                    pages(fetch, "/network-volumes", "networkVolumes")]
        if path == "/pods":
            return [pod(r) for r in pages(fetch, path, "pods")]
        if path.startswith("/pods/"):
            return pod(fetch(path, method, None))
        if path.startswith("/billing/"):
            url = path.replace("/billing/endpoints?", "/billing/serverless?")
            resource = "serverlessId" if url.startswith("/billing/serverless?") else "podId"
            return billing(fetch(url, method, None), resource)
    if method == "PATCH" and path.startswith("/endpoints/") and body:
        fields = {"workersMax": "max", "workersMin": "min", "idleTimeout": "idleTimeout"}
        workers = {fields[k]: v for k, v in body.items()}
        if workers.get("max") == 0:
            workers["min"] = 0
        return fetch(path.replace("/endpoints/", "/serverless/"), method, {"workers": workers})
    if method == "POST" and path.startswith("/pods/") and path.endswith("/stop"):
        return fetch(path[:-5] + "/action", method, {"action": "stop"})
    if method == "DELETE" and path.startswith("/pods/"):
        return fetch(path, method, None)
    raise ValueError("unsupported RunPod management request")
