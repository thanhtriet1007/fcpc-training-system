from datetime import datetime, timezone
import httpx

from app.adapters.base import NormalizedContest
from app.config import settings

CLIST_API = "https://clist.by/api/v4/contest/"
RESOURCE_MAP = {
    "codeforces.com": "codeforces",
    "atcoder.jp": "atcoder",
    "leetcode.com": "leetcode",
    "oj.vnoi.info": "vnoj",
    "dmoj.ca": "dmoj",
    "codechef.com": "codechef",
}


def fetch_upcoming_from_clist() -> list[NormalizedContest]:
    if not settings.clist_username or not settings.clist_api_key:
        return []
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    headers = {"Authorization": f"ApiKey {settings.clist_username}:{settings.clist_api_key}"}
    params = {
        "upcoming": "true",
        "start__gte": now_iso,
        "resource__in": ",".join(RESOURCE_MAP.keys()),
        "order_by": "start",
        "limit": 100,
    }
    with httpx.Client(timeout=20.0, headers=headers) as client:
        resp = client.get(CLIST_API, params=params)
        resp.raise_for_status()
        objects = resp.json().get("objects", [])

    out: list[NormalizedContest] = []
    for c in objects:
        platform = RESOURCE_MAP.get(c.get("resource", ""), "other")
        start_dt = datetime.fromisoformat(c["start"].replace("Z", "+00:00"))
        if start_dt.tzinfo is None:
            start_dt = start_dt.replace(tzinfo=timezone.utc)
        end_dt = datetime.fromisoformat(c["end"].replace("Z", "+00:00"))
        if end_dt.tzinfo is None:
            end_dt = end_dt.replace(tzinfo=timezone.utc)
        out.append(
            NormalizedContest(
                platform=platform,
                external_id=str(c["id"]),
                name=c["event"],
                url=c["href"],
                start_time=start_dt,
                end_time=end_dt,
                duration_seconds=int(c.get("duration") or (end_dt - start_dt).total_seconds()),
                category=platform.upper(),
                phase="BEFORE",
            )
        )
    return out
