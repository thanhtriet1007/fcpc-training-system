from datetime import datetime, timezone
import re
from typing import Any

from bs4 import BeautifulSoup
import httpx

from app.adapters.base import (
    NormalizedContest,
    NormalizedProblem,
    NormalizedProfile,
    NormalizedSubmission,
    normalize_verdict,
)
from app.cache import cache

KENKOOOO_RES = "https://kenkoooo.com/atcoder/resources"
KENKOOOO_API = "https://kenkoooo.com/atcoder/atcoder-api/v3"


def _fetch_problems_index() -> dict[str, dict[str, Any]]:
    cached = cache.get_json("ac:problems:index")
    if cached:
        return cached
    with httpx.Client(timeout=25.0, headers={"User-Agent": "FCPC-Training-System/1.0"}) as client:
        probs = client.get(f"{KENKOOOO_RES}/problems.json").json()
        try:
            models = client.get(f"{KENKOOOO_RES}/problem-models.json").json()
        except Exception:
            models = {}

    index: dict[str, dict[str, Any]] = {}
    for p in probs:
        pid = p["id"]
        diff = (models.get(pid) or {}).get("difficulty")
        # Normalize kenkoooo negative difficulties to positive 400+ scale comparable to CF
        norm_diff = None
        if isinstance(diff, (int, float)):
            norm_diff = max(400, int(round(diff)) + 400) if diff < 400 else int(round(diff))
        index[pid] = {
            "id": pid,
            "contest_id": p.get("contest_id", ""),
            "problem_index": p.get("problem_index", ""),
            "title": p.get("title") or p.get("name") or pid,
            "rating": norm_diff,
            "url": f"https://atcoder.jp/contests/{p.get('contest_id')}/tasks/{pid}",
        }
    cache.set_json("ac:problems:index", index, ttl_seconds=3600 * 12)
    return index


def fetch_catalog(limit: int | None = None) -> list[NormalizedProblem]:
    idx = _fetch_problems_index()
    out: list[NormalizedProblem] = []
    values = list(idx.values()) if limit is None else list(idx.values())[:limit]
    for p in values:
        cid = p["contest_id"]
        tag = (
            "abc" if cid.startswith("abc") else
            "arc" if cid.startswith("arc") else
            "agc" if cid.startswith("agc") else
            "atcoder"
        )
        out.append(
            NormalizedProblem(
                platform="atcoder",
                external_id=p["id"],
                contest_id=cid,
                problem_index=p["problem_index"],
                title=p["title"],
                url=p["url"],
                rating=p["rating"],
                tags=[tag],
            )
        )
    return out


def fetch_profile(handle: str) -> NormalizedProfile:
    rating = None
    max_rating = None
    rank_title = "unrated"
    try:
        with httpx.Client(timeout=15.0, headers={"User-Agent": "Mozilla/5.0"}) as client:
            resp = client.get(f"https://atcoder.jp/users/{handle}/history/json")
            if resp.status_code == 200:
                hist = resp.json()
                if hist:
                    rating = hist[-1].get("NewRating")
                    max_rating = max(item.get("NewRating", 0) for item in hist)
                    rank_title = "atcoder-rated"
    except Exception:
        pass
    return NormalizedProfile(
        platform="atcoder",
        handle=handle,
        current_rating=rating,
        max_rating=max_rating,
        rank_title=rank_title,
    )


def fetch_submissions(handle: str, from_second: int = 0) -> list[NormalizedSubmission]:
    prob_idx = _fetch_problems_index()
    all_rows: list[dict[str, Any]] = []
    cursor = from_second

    with httpx.Client(timeout=25.0, headers={"User-Agent": "FCPC-Training-System/1.0"}) as client:
        for _ in range(5):  # up to 2500 submissions per sync pass
            resp = client.get(
                f"{KENKOOOO_API}/user/submissions",
                params={"user": handle, "from_second": cursor},
            )
            if resp.status_code != 200:
                break
            batch = resp.json()
            if not batch:
                break
            all_rows.extend(batch)
            if len(batch) < 500:
                break
            cursor = int(batch[-1]["epoch_second"]) + 1

    submissions: list[NormalizedSubmission] = []
    for row in all_rows:
        pid = row.get("problem_id", "")
        meta = prob_idx.get(pid) or {
            "contest_id": row.get("contest_id", ""),
            "problem_index": pid.split("_")[-1].upper() if "_" in pid else "",
            "title": pid,
            "rating": None,
            "url": f"https://atcoder.jp/contests/{row.get('contest_id', '')}/tasks/{pid}",
        }
        cid = meta.get("contest_id") or row.get("contest_id", "")
        tag = "abc" if cid.startswith("abc") else "arc" if cid.startswith("arc") else "atcoder"
        submissions.append(
            NormalizedSubmission(
                platform="atcoder",
                external_sub_id=str(row["id"]),
                problem=NormalizedProblem(
                    platform="atcoder",
                    external_id=pid,
                    contest_id=cid,
                    problem_index=meta.get("problem_index"),
                    title=meta["title"],
                    url=meta["url"],
                    rating=meta.get("rating"),
                    tags=[tag],
                ),
                verdict=normalize_verdict(row.get("result")),
                raw_verdict=row.get("result", "OTHER"),
                language=row.get("language"),
                submitted_at=datetime.fromtimestamp(row["epoch_second"], tz=timezone.utc),
                contest_external_id=cid,
                participant_type="PRACTICE",
            )
        )
    return submissions


def fetch_upcoming_contests() -> list[NormalizedContest]:
    contests: list[NormalizedContest] = []
    with httpx.Client(timeout=15.0, headers={"User-Agent": "Mozilla/5.0"}) as client:
        resp = client.get("https://atcoder.jp/contests/?lang=en")
        resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "lxml")
    upcoming = soup.select("#contest-table-upcoming tbody tr")
    for tr in upcoming:
        cols = tr.find_all("td")
        if len(cols) < 3:
            continue
        time_link = cols[0].find("a")
        contest_link = cols[1].find("a")
        if not contest_link or not time_link:
            continue
        href = contest_link.get("href", "")
        slug = href.strip("/").split("/")[-1]
        # parse iso from timeanddate link param iso=YYYYMMDDTHHMM
        m = re.search(r"iso=(\d{8}T\d{4})", time_link.get("href", ""))
        if not m:
            continue
        # AtCoder timeanddate iso is JST (+0900)
        start_naive = datetime.strptime(m.group(1), "%Y%m%dT%H%M")
        start_dt = datetime.fromtimestamp(start_naive.timestamp() - 9 * 3600, tz=timezone.utc)
        dur_text = cols[2].get_text(strip=True)
        dur_sec = 6000
        if ":" in dur_text:
            hh, mm = dur_text.split(":", 1)
            if hh.isdigit() and mm.isdigit():
                dur_sec = int(hh) * 3600 + int(mm) * 60
        end_dt = datetime.fromtimestamp(start_dt.timestamp() + dur_sec, tz=timezone.utc)
        name = contest_link.get_text(strip=True)
        cat = "ABC" if "Beginner" in name else "ARC" if "Regular" in name else "AGC" if "Grand" in name else "AtCoder"
        contests.append(
            NormalizedContest(
                platform="atcoder",
                external_id=slug,
                name=name,
                url=f"https://atcoder.jp{href}",
                start_time=start_dt,
                end_time=end_dt,
                duration_seconds=dur_sec,
                category=cat,
                phase="BEFORE",
            )
        )
    return contests
