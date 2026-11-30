from datetime import datetime, timezone
from typing import Any

import httpx

from app.adapters.base import (
    NormalizedContest,
    NormalizedProblem,
    NormalizedProfile,
    NormalizedSubmission,
)

LC_GRAPHQL = "https://leetcode.com/graphql"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"

DIFFICULTY_RATING_MAP = {
    "Easy": 1000,
    "Medium": 1450,
    "Hard": 1950,
}


def _lc_query(query: str, variables: dict[str, Any] | None = None) -> dict[str, Any]:
    with httpx.Client(timeout=20.0, headers={"User-Agent": UA}) as client:
        # Acquire csrftoken cookie first via lightweight GET on /graphql
        client.get(f"{LC_GRAPHQL}?query=%7B__typename%7D")
        csrf = client.cookies.get("csrftoken", "")
        resp = client.post(
            LC_GRAPHQL,
            json={"query": query, "variables": variables or {}},
            headers={
                "Content-Type": "application/json",
                "Referer": "https://leetcode.com",
                "Origin": "https://leetcode.com",
                "x-csrftoken": csrf,
            },
        )
        resp.raise_for_status()
        payload = resp.json()
        if "errors" in payload and not payload.get("data"):
            raise RuntimeError(str(payload["errors"]))
        return payload.get("data") or {}


def fetch_profile(handle: str) -> NormalizedProfile:
    query = """
    query userPublic($username: String!) {
      matchedUser(username: $username) {
        username
        profile { userAvatar ranking }
      }
      userContestRanking(username: $username) {
        rating
      }
    }
    """
    data = _lc_query(query, {"username": handle})
    mu = data.get("matchedUser")
    if not mu:
        raise RuntimeError(f"LeetCode user '{handle}' not found")
    contest = data.get("userContestRanking") or {}
    rating = int(round(contest["rating"])) if contest.get("rating") else None
    return NormalizedProfile(
        platform="leetcode",
        handle=mu["username"],
        current_rating=rating,
        max_rating=rating,
        rank_title="leetcode-contest" if rating else "unrated",
        avatar_url=(mu.get("profile") or {}).get("userAvatar"),
    )


def fetch_submissions(handle: str, limit: int = 30) -> list[NormalizedSubmission]:
    # recentAcSubmissionList gives latest AC timestamps; question metadata queried per slug via cache/batch
    query = """
    query recentAc($username: String!, $limit: Int!) {
      recentAcSubmissionList(username: $username, limit: $limit) {
        id
        title
        titleSlug
        timestamp
      }
    }
    """
    data = _lc_query(query, {"username": handle, "limit": limit})
    rows = data.get("recentAcSubmissionList") or []

    submissions: list[NormalizedSubmission] = []
    # Fetch difficulty + topic tags for unique slugs (bounded to keep sync fast)
    slug_meta: dict[str, tuple[int | None, list[str]]] = {}
    q_meta = """
    query qInfo($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        difficulty
        topicTags { slug }
      }
    }
    """
    for row in rows:
        slug = row["titleSlug"]
        if slug not in slug_meta:
            try:
                qd = _lc_query(q_meta, {"titleSlug": slug}).get("question") or {}
                diff = qd.get("difficulty")
                tags = [t["slug"] for t in (qd.get("topicTags") or [])]
                if diff:
                    tags.append(diff.lower())
                slug_meta[slug] = (DIFFICULTY_RATING_MAP.get(diff), tags)
            except Exception:
                slug_meta[slug] = (1400, ["leetcode"])

        rating, tags = slug_meta[slug]
        ts = int(row["timestamp"])
        submissions.append(
            NormalizedSubmission(
                platform="leetcode",
                external_sub_id=str(row["id"]),
                problem=NormalizedProblem(
                    platform="leetcode",
                    external_id=slug,
                    title=row["title"],
                    url=f"https://leetcode.com/problems/{slug}/",
                    rating=rating,
                    tags=tags,
                ),
                verdict="AC",
                raw_verdict="Accepted",
                submitted_at=datetime.fromtimestamp(ts, tz=timezone.utc),
                participant_type="PRACTICE",
            )
        )
    return submissions


def fetch_upcoming_contests() -> list[NormalizedContest]:
    query = """
    query {
      topTwoContests {
        title
        titleSlug
        startTime
        duration
      }
    }
    """
    data = _lc_query(query)
    rows = data.get("topTwoContests") or []
    contests: list[NormalizedContest] = []
    for c in rows:
        start_ts = int(c["startTime"])
        dur = int(c["duration"])
        contests.append(
            NormalizedContest(
                platform="leetcode",
                external_id=c["titleSlug"],
                name=c["title"],
                url=f"https://leetcode.com/contest/{c['titleSlug']}/",
                start_time=datetime.fromtimestamp(start_ts, tz=timezone.utc),
                end_time=datetime.fromtimestamp(start_ts + dur, tz=timezone.utc),
                duration_seconds=dur,
                category="Weekly" if "Weekly" in c["title"] and "Biweekly" not in c["title"] else "Biweekly",
                phase="BEFORE",
            )
        )
    return contests


def fetch_problem_catalog(limit: int | None = None) -> list[NormalizedProblem]:
    query = """
    query problemsetQuestionList($limit: Int, $skip: Int) {
      problemsetQuestionList: questionList(categorySlug: "", limit: $limit, skip: $skip, filters: {}) {
        questions: data {
          questionFrontendId
          title
          titleSlug
          difficulty
          isPaidOnly
          topicTags { slug }
        }
      }
    }
    """
    problems: list[NormalizedProblem] = []
    batch_size = 100
    skip = 0
    while True:
        if limit is not None and skip >= limit:
            break
        req_limit = batch_size if limit is None else min(batch_size, limit - skip)
        data = _lc_query(query, {"limit": req_limit, "skip": skip})
        rows = ((data.get("problemsetQuestionList") or {}).get("questions")) or []
        if not rows:
            break
        skip += len(rows)
        for q in rows:
            if q.get("isPaidOnly"):
                continue
            slug = q["titleSlug"]
            diff = q.get("difficulty") or "Medium"
            tags = [t["slug"] for t in (q.get("topicTags") or [])]
            tags.append(diff.lower())
            fid = q.get("questionFrontendId")
            problems.append(
                NormalizedProblem(
                    platform="leetcode",
                    external_id=slug,
                    problem_index=fid,
                    title=f"{fid}. {q['title']}" if fid else q["title"],
                    url=f"https://leetcode.com/problems/{slug}/",
                    rating=DIFFICULTY_RATING_MAP.get(diff, 1450),
                    tags=tags,
                )
            )
    return problems
