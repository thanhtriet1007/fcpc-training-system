from datetime import datetime, timezone
import re

from bs4 import BeautifulSoup
import httpx

from app.adapters.base import (
    NormalizedContest,
    NormalizedProblem,
    NormalizedProfile,
    NormalizedSubmission,
    normalize_verdict,
)

VNOJ_BASE = "https://oj.vnoi.info"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"


def fetch_profile(handle: str) -> NormalizedProfile:
    with httpx.Client(timeout=15.0, headers={"User-Agent": UA}, follow_redirects=True) as client:
        resp = client.get(f"{VNOJ_BASE}/user/{handle}")
        if resp.status_code == 404:
            raise RuntimeError(f"VNOJ user '{handle}' not found")
        resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "lxml")
    rating = None
    rank_title = "unrated"
    rating_el = soup.select_one(".user-sidebar .rating, span.rating")
    if rating_el:
        m = re.search(r"(\d+)", rating_el.get_text(" ", strip=True))
        if m:
            rating = int(m.group(1))
        for cls in rating_el.get("class", []):
            if cls.startswith("rate-"):
                rank_title = cls.replace("rate-", "")
    return NormalizedProfile(
        platform="vnoj",
        handle=handle,
        current_rating=rating,
        max_rating=rating,
        rank_title=rank_title,
    )


def fetch_submissions(handle: str, max_pages: int = 2) -> list[NormalizedSubmission]:
    submissions: list[NormalizedSubmission] = []
    with httpx.Client(timeout=20.0, headers={"User-Agent": UA}, follow_redirects=True) as client:
        for page in range(1, max_pages + 1):
            url = f"{VNOJ_BASE}/submissions/user/{handle}/" if page == 1 else f"{VNOJ_BASE}/submissions/user/{handle}/{page}/"
            resp = client.get(url)
            if resp.status_code in (403, 429):
                raise RuntimeError("VNOJ blocked automated scrape (use manual check fallback)")
            if resp.status_code != 200:
                break
            soup = BeautifulSoup(resp.text, "lxml")
            rows = soup.select("#submissions-table .submission-row")
            if not rows:
                break
            for row in rows:
                sub_id = row.get("id")
                if not sub_id:
                    continue
                prob_link = row.select_one(".sub-main .name a[href^='/problem/']")
                if not prob_link:
                    continue
                href = prob_link.get("href", "")
                prob_code = href.strip("/").split("/")[-1]
                title = prob_link.get_text(strip=True)

                status_el = row.select_one(".sub-result .status")
                raw_verdict = status_el.get_text(strip=True) if status_el else "OTHER"
                lang_el = row.select_one(".sub-result .language")
                lang = lang_el.get_text(strip=True) if lang_el else None

                time_el = row.select_one("span.time-with-rel[data-iso]")
                if time_el and time_el.get("data-iso"):
                    submitted_at = datetime.fromisoformat(time_el["data-iso"]).astimezone(timezone.utc)
                else:
                    submitted_at = datetime.now(timezone.utc)

                submissions.append(
                    NormalizedSubmission(
                        platform="vnoj",
                        external_sub_id=str(sub_id),
                        problem=NormalizedProblem(
                            platform="vnoj",
                            external_id=prob_code,
                            title=title,
                            url=f"{VNOJ_BASE}{href}",
                            rating=None,
                            tags=["vnoj"],
                        ),
                        verdict=normalize_verdict(raw_verdict),
                        raw_verdict=raw_verdict,
                        language=lang,
                        submitted_at=submitted_at,
                        participant_type="PRACTICE",
                    )
                )
    return submissions


def _parse_vnoj_datetime(txt: str) -> datetime | None:
    m = re.search(r"(\d{1,2})\s+Tháng\s+(\d{1,2}),\s+(\d{4}),\s+(\d{1,2}):(\d{2})", txt)
    if not m:
        return None
    day, month, year, hour, minute = map(int, m.groups())
    # VNOJ displays times in Asia/Ho_Chi_Minh (UTC+7)
    dt_local = datetime(year, month, day, hour, minute, tzinfo=timezone.utc)
    return datetime.fromtimestamp(dt_local.timestamp() - 7 * 3600, tz=timezone.utc)


def fetch_contests() -> list[NormalizedContest]:
    contests: list[NormalizedContest] = []
    with httpx.Client(timeout=15.0, headers={"User-Agent": UA}, follow_redirects=True) as client:
        resp = client.get(f"{VNOJ_BASE}/contests/")
        resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "lxml")
    now = datetime.now(timezone.utc)
    for row in soup.select("table tr"):
        link = row.select_one("a.contest-list-title")
        if not link:
            continue
        href = link.get("href", "")
        slug = href.strip("/").split("/")[-1]
        name = link.get_text(" ", strip=True)
        time_el = row.select_one("[data-iso]")
        time_box = row.select_one(".time")
        box_txt = time_box.get_text(" ", strip=True) if time_box else row.get_text(" ", strip=True)

        if time_el and time_el.get("data-iso"):
            start_dt = datetime.fromisoformat(time_el["data-iso"]).astimezone(timezone.utc)
        else:
            start_dt = _parse_vnoj_datetime(box_txt) or datetime(2020, 1, 1, tzinfo=timezone.utc)

        txt = row.get_text(" ", strip=True).lower()
        is_future = "bắt đầu sau" in txt or "starting in" in txt or start_dt > now
        is_running = "còn lại" in txt or "ends in" in txt
        dur_sec = 18000 if "ICPC" in name.upper() else 10800
        contests.append(
            NormalizedContest(
                platform="vnoj",
                external_id=slug,
                name=name,
                url=f"{VNOJ_BASE}{href}",
                start_time=start_dt,
                end_time=datetime.fromtimestamp(start_dt.timestamp() + dur_sec, tz=timezone.utc),
                duration_seconds=dur_sec,
                category="ICPC Mirror" if "ICPC" in name.upper() else "VNOJ",
                phase="BEFORE" if is_future else ("CODING" if is_running else "FINISHED"),
            )
        )
    return contests


def fetch_problem_catalog(max_pages: int = 200) -> list[NormalizedProblem]:
    """Crawl public VNOJ problem table sorted by most-solved users first."""
    problems: list[NormalizedProblem] = []
    with httpx.Client(timeout=20.0, headers={"User-Agent": UA}, follow_redirects=True) as client:
        for page in range(1, max_pages + 1):
            resp = client.get(f"{VNOJ_BASE}/problems/", params={"page": page, "order": "-users"})
            if resp.status_code != 200:
                break
            soup = BeautifulSoup(resp.text, "lxml")
            rows = soup.select("#problem-table tbody tr")
            if not rows:
                break
            for row in rows:
                code_a = row.select_one("td.problem-code a")
                name_a = row.select_one("td.problem-name a")
                if not code_a or not name_a:
                    continue
                code = code_a.get_text(strip=True)
                title = name_a.get_text(strip=True)
                cat_el = row.select_one("td.category")
                cat_text = cat_el.get_text(" ", strip=True) if cat_el else ""
                pts_el = row.select_one("td.p")
                pts_str = pts_el.get_text(strip=True).replace(",", ".") if pts_el else ""
                users_el = row.select_one("td.users a")
                solved_cnt = None
                if users_el and users_el.get_text(strip=True).isdigit():
                    solved_cnt = int(users_el.get_text(strip=True))

                # Heuristic rating estimate from DMOJ points when available
                est_rating = None
                try:
                    pts = float(pts_str)
                    if pts >= 1.0:
                        est_rating = 900 if pts <= 3 else 1200 if pts <= 7 else 1500 if pts <= 12 else 1850 if pts <= 20 else 2200
                except ValueError:
                    pass

                tags = [cat_text.lower()] if cat_text and cat_text.lower() != "chưa phân loại" else ["vnoj"]
                problems.append(
                    NormalizedProblem(
                        platform="vnoj",
                        external_id=code,
                        title=title,
                        url=f"{VNOJ_BASE}/problem/{code}",
                        rating=est_rating,
                        tags=tags,
                        solved_count_global=solved_cnt,
                    )
                )
    return problems
