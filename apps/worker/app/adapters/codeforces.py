from datetime import datetime, timezone
import threading
import time
from typing import Any

import httpx

from app.adapters.base import (
    NormalizedContest,
    NormalizedProblem,
    NormalizedProfile,
    NormalizedSubmission,
    normalize_verdict,
)
from app.cache import cache

CF_BASE = "https://codeforces.com/api"
_cf_lock = threading.Lock()
_last_cf_call = 0.0


def _cf_get(endpoint: str, params: dict[str, Any] | None = None, timeout: float = 20.0) -> Any:
    global _last_cf_call
    with _cf_lock:
        elapsed = time.monotonic() - _last_cf_call
        if elapsed < 0.6:
            time.sleep(0.6 - elapsed)
        _last_cf_call = time.monotonic()

    with httpx.Client(timeout=timeout, headers={"User-Agent": "FCPC-Training-System/1.0"}) as client:
        resp = client.get(f"{CF_BASE}/{endpoint}", params=params or {})
        resp.raise_for_status()
        payload = resp.json()
        if payload.get("status") != "OK":
            raise RuntimeError(payload.get("comment") or f"Codeforces API error on {endpoint}")
        return payload["result"]


def fetch_profile(handle: str) -> NormalizedProfile:
    res = _cf_get("user.info", {"handles": handle})
    u = res[0]
    return NormalizedProfile(
        platform="codeforces",
        handle=u["handle"],
        current_rating=u.get("rating"),
        max_rating=u.get("maxRating"),
        rank_title=u.get("rank", "unrated"),
        avatar_url=u.get("titlePhoto"),
    )


def fetch_submissions(handle: str, count: int = 1000) -> list[NormalizedSubmission]:
    rows = _cf_get("user.status", {"handle": handle, "from": 1, "count": count}, timeout=30.0)
    results: list[NormalizedSubmission] = []
    for sub in rows:
        prob = sub.get("problem", {})
        cid = prob.get("contestId")
        idx = prob.get("index", "")
        if cid is None or not idx:
            continue
        ext_id = f"{cid}{idx}"
        url = (
            f"https://codeforces.com/gym/{cid}/problem/{idx}"
            if int(cid) >= 100000
            else f"https://codeforces.com/contest/{cid}/problem/{idx}"
        )
        author = sub.get("author", {})
        ptype = author.get("participantType", "PRACTICE")
        raw_v = sub.get("verdict") or "TESTING"
        results.append(
            NormalizedSubmission(
                platform="codeforces",
                external_sub_id=str(sub["id"]),
                problem=NormalizedProblem(
                    platform="codeforces",
                    external_id=ext_id,
                    contest_id=str(cid),
                    problem_index=idx,
                    title=prob.get("name", ext_id),
                    url=url,
                    rating=prob.get("rating"),
                    tags=prob.get("tags", []),
                ),
                verdict=normalize_verdict(raw_v),
                raw_verdict=raw_v,
                language=sub.get("programmingLanguage"),
                submitted_at=datetime.fromtimestamp(sub["creationTimeSeconds"], tz=timezone.utc),
                contest_external_id=str(cid),
                participant_type=ptype,
            )
        )
    return results


def fetch_problemset_catalog(limit_cache_ttl: int = 3600 * 6) -> list[NormalizedProblem]:
    cached = cache.get_json("cf:problemset:catalog")
    if cached:
        return [NormalizedProblem(**item) for item in cached]

    result = _cf_get("problemset.problems", timeout=35.0)
    problems = result.get("problems", [])
    stats = {
        f"{s.get('contestId')}{s.get('index')}": s.get("solvedCount", 0)
        for s in result.get("problemStatistics", [])
    }
    catalog: list[NormalizedProblem] = []
    for p in problems:
        cid = p.get("contestId")
        idx = p.get("index")
        if cid is None or not idx:
            continue
        ext_id = f"{cid}{idx}"
        catalog.append(
            NormalizedProblem(
                platform="codeforces",
                external_id=ext_id,
                contest_id=str(cid),
                problem_index=idx,
                title=p.get("name", ext_id),
                url=f"https://codeforces.com/contest/{cid}/problem/{idx}",
                rating=p.get("rating"),
                tags=p.get("tags", []),
                solved_count_global=stats.get(ext_id),
            )
        )
    cache.set_json(
        "cf:problemset:catalog",
        [p.__dict__ for p in catalog],
        ttl_seconds=limit_cache_ttl,
    )
    return catalog


def fetch_contests(include_gym: bool = False) -> list[NormalizedContest]:
    rows = _cf_get("contest.list", {"gym": "true" if include_gym else "false"}, timeout=25.0)
    contests: list[NormalizedContest] = []
    for c in rows:
        start_ts = c.get("startTimeSeconds")
        if not start_ts:
            continue
        dur = int(c.get("durationSeconds") or 7200)
        start_dt = datetime.fromtimestamp(start_ts, tz=timezone.utc)
        end_dt = datetime.fromtimestamp(start_ts + dur, tz=timezone.utc)
        name = c.get("name", f"Contest {c['id']}")
        category = "ICPC Gym" if include_gym else (
            "Div. 1" if "Div. 1" in name else
            "Div. 2" if "Div. 2" in name else
            "Div. 3" if "Div. 3" in name else
            "Div. 4" if "Div. 4" in name else
            c.get("type", "CF")
        )
        cid = c["id"]
        contests.append(
            NormalizedContest(
                platform="codeforces",
                external_id=str(cid),
                name=name,
                url=f"https://codeforces.com/{'gym' if include_gym else 'contest'}/{cid}",
                start_time=start_dt,
                end_time=end_dt,
                duration_seconds=dur,
                category=category,
                phase=c.get("phase", "FINISHED"),
            )
        )
    return contests


def fetch_contest_standings(contest_id: int, count_standings: int = 1500) -> dict[str, Any]:
    """Fetch contest problems & sample of official standings for Virtual CF rank simulation."""
    cache_key = f"cf:standings:{contest_id}:{count_standings}"
    cached = cache.get_json(cache_key)
    if cached:
        return cached

    res = _cf_get(
        "contest.standings",
        {"contestId": contest_id, "from": 1, "count": count_standings, "showUnofficial": "false"},
        timeout=30.0,
    )
    contest = res["contest"]
    problems = [
        {
            "platform": "codeforces",
            "external_id": f"{p.get('contestId', contest_id)}{p['index']}",
            "contest_id": str(p.get("contestId", contest_id)),
            "problem_index": p["index"],
            "title": p.get("name", p["index"]),
            "rating": p.get("rating"),
            "points": p.get("points") or 1,
            "tags": p.get("tags", []),
            "url": (
                f"https://codeforces.com/gym/{contest_id}/problem/{p['index']}"
                if contest_id >= 100000
                else f"https://codeforces.com/contest/{contest_id}/problem/{p['index']}"
            ),
        }
        for p in res.get("problems", [])
    ]
    ghosts: list[dict[str, Any]] = []
    for row in res.get("rows", []):
        party = row.get("party", {})
        handle = (party.get("members") or [{}])[0].get("handle", f"rank-{row.get('rank')}")
        prob_results = []
        for idx, pr in enumerate(row.get("problemResults", [])):
            prob_results.append(
                {
                    "index": problems[idx]["problem_index"] if idx < len(problems) else str(idx),
                    "points": pr.get("points", 0),
                    "rejected": pr.get("rejectedAttemptCount", 0),
                    "best_sec": pr.get("bestSubmissionTimeSeconds"),
                }
            )
        ghosts.append(
            {
                "rank": row.get("rank"),
                "handle": handle,
                "points": row.get("points", 0),
                "penalty": row.get("penalty", 0),
                "problem_results": prob_results,
            }
        )
    data = {
        "contest": {
            "id": str(contest["id"]),
            "name": contest["name"],
            "type": contest.get("type", "ICPC"),
            "duration_seconds": int(contest.get("durationSeconds") or 7200),
        },
        "problems": problems,
        "ghosts": ghosts,
    }
    cache.set_json(cache_key, data, ttl_seconds=3600 * 12)
    return data
