from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters import atcoder, codeforces, cses, leetcode, vjudge, vnoj
from app.adapters.base import NormalizedProblem, NormalizedSubmission, normalize_verdict
from app.analytics.taxonomy import map_tags_to_canonical
from app.db import ensure_utc
from app.models import LinkedHandle, Problem, Submission, User


def upsert_problem(db: Session, np: NormalizedProblem) -> Problem:
    existing = db.scalar(
        select(Problem).where(Problem.platform == np.platform, Problem.external_id == np.external_id)
    )
    canonical = map_tags_to_canonical(np.tags)
    if existing is None:
        existing = Problem(
            platform=np.platform,
            external_id=np.external_id,
            contest_id=np.contest_id,
            problem_index=np.problem_index,
            title=np.title[:512],
            url=np.url[:512],
            rating=np.rating,
            tags=np.tags or [],
            canonical_topics=canonical,
            solved_count_global=np.solved_count_global,
        )
        db.add(existing)
        db.flush()
    else:
        if np.title:
            existing.title = np.title[:512]
        if np.rating is not None and existing.rating is None:
            existing.rating = np.rating
        if np.tags and not existing.tags:
            existing.tags = np.tags
            existing.canonical_topics = canonical
        if np.solved_count_global is not None:
            existing.solved_count_global = np.solved_count_global
    return existing


def _store_submissions(db: Session, user_id: int, subs: list[NormalizedSubmission]) -> int:
    if not subs:
        return 0
    platform = subs[0].platform
    existing_ids = set(
        db.scalars(
            select(Submission.external_sub_id).where(
                Submission.user_id == user_id,
                Submission.platform == platform,
            )
        ).all()
    )
    added = 0
    problem_cache: dict[tuple[str, str], Problem] = {}
    for s in subs:
        if s.external_sub_id in existing_ids:
            continue
        key = (s.problem.platform, s.problem.external_id)
        prob = problem_cache.get(key)
        if prob is None:
            prob = upsert_problem(db, s.problem)
            problem_cache[key] = prob
        db.add(
            Submission(
                user_id=user_id,
                platform=s.platform,
                external_sub_id=s.external_sub_id,
                problem_id=prob.id,
                verdict=s.verdict,
                raw_verdict=s.raw_verdict[:64] if s.raw_verdict else None,
                language=s.language[:64] if s.language else None,
                submitted_at=ensure_utc(s.submitted_at) or datetime.now(timezone.utc),
                contest_external_id=s.contest_external_id,
                participant_type=s.participant_type,
            )
        )
        existing_ids.add(s.external_sub_id)
        added += 1
    db.commit()
    return added


def sync_single_handle(db: Session, lh: LinkedHandle) -> dict[str, Any]:
    platform = lh.platform.lower()
    handle = lh.handle.strip()
    if not handle:
        return {"platform": platform, "status": "skipped", "added": 0}

    try:
        if platform == "codeforces":
            prof = codeforces.fetch_profile(handle)
            subs = codeforces.fetch_submissions(handle, count=1500)
        elif platform == "atcoder":
            prof = atcoder.fetch_profile(handle)
            subs = atcoder.fetch_submissions(handle, from_second=0)
        elif platform == "leetcode":
            prof = leetcode.fetch_profile(handle)
            subs = leetcode.fetch_submissions(handle, limit=40)
        elif platform == "vnoj":
            prof = vnoj.fetch_profile(handle)
            subs = vnoj.fetch_submissions(handle, max_pages=3)
        elif platform == "vjudge":
            prof = vjudge.fetch_profile(handle)
            subs = vjudge.fetch_submissions(handle, cookie_str=lh.session_cookie, limit=20)
        else:
            return {"platform": platform, "status": "unsupported", "added": 0}

        lh.current_rating = prof.current_rating
        lh.max_rating = prof.max_rating
        lh.rank_title = prof.rank_title
        lh.avatar_url = prof.avatar_url
        lh.last_synced_at = datetime.now(timezone.utc)
        lh.last_sync_status = "ok"
        lh.last_sync_error = None
        db.commit()

        added = _store_submissions(db, lh.user_id, subs)
        return {"platform": platform, "handle": handle, "status": "ok", "added": added}
    except Exception as exc:
        lh.last_synced_at = datetime.now(timezone.utc)
        lh.last_sync_status = "error"
        lh.last_sync_error = str(exc)[:500]
        db.commit()
        return {"platform": platform, "handle": handle, "status": "error", "error": str(exc), "added": 0}


def add_manual_submission(
    db: Session,
    user: User,
    *,
    platform: str,
    external_id: str,
    title: str,
    url: str | None,
    verdict: str,
    rating: int | None,
    tags: list[str],
    submitted_at: datetime | None,
) -> Submission:
    clean_url = url or (
        f"https://oj.vnoi.info/problem/{external_id}"
        if platform == "vnoj"
        else f"https://codeforces.com/problemset/problem/{external_id}"
    )
    prob = upsert_problem(
        db,
        NormalizedProblem(
            platform=platform,
            external_id=external_id,
            title=title,
            url=clean_url,
            rating=rating,
            tags=tags or [platform],
        ),
    )
    ts = ensure_utc(submitted_at) or datetime.now(timezone.utc)
    sub_id = f"manual:{user.id}:{platform}:{external_id}:{int(ts.timestamp())}"
    sub = Submission(
        user_id=user.id,
        platform=platform,
        external_sub_id=sub_id,
        problem_id=prob.id,
        verdict=normalize_verdict(verdict),
        raw_verdict=verdict,
        submitted_at=ts,
        participant_type="MANUAL",
        is_manual_override=True,
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return sub


def import_problem_catalog(
    db: Session,
    platforms: list[str] | None = None,
    max_cf: int | None = None,
    max_ac: int | None = None,
    max_lc: int | None = None,
    max_vnoj_pages: int = 200,
) -> dict[str, Any]:
    """Import/refresh full problem catalogs across Codeforces, AtCoder, LeetCode, VNOJ, and CSES."""
    wanted = {p.lower() for p in (platforms or ["codeforces", "atcoder", "leetcode", "vnoj", "cses"])}
    existing_keys = set(db.execute(select(Problem.platform, Problem.external_id)).all())

    added_by_platform: dict[str, int] = {}
    errors: dict[str, str] = {}

    fetchers: list[tuple[str, Any]] = [
        ("codeforces", lambda: codeforces.fetch_problemset_catalog()[:max_cf] if max_cf is not None else codeforces.fetch_problemset_catalog()),
        ("atcoder", lambda: atcoder.fetch_catalog(limit=max_ac)),
        ("leetcode", lambda: leetcode.fetch_problem_catalog(limit=max_lc)),
        ("vnoj", lambda: vnoj.fetch_problem_catalog(max_pages=max_vnoj_pages)),
        ("cses", cses.fetch_problem_catalog),
    ]

    for plat, fn in fetchers:
        if plat not in wanted:
            continue
        try:
            items = fn()
        except Exception as exc:
            errors[plat] = str(exc)
            continue

        added = 0
        for np in items:
            if (np.platform, np.external_id) in existing_keys:
                continue
            db.add(
                Problem(
                    platform=np.platform,
                    external_id=np.external_id,
                    contest_id=np.contest_id,
                    problem_index=np.problem_index,
                    title=np.title[:512],
                    url=np.url[:512],
                    rating=np.rating,
                    tags=np.tags or [],
                    canonical_topics=map_tags_to_canonical(np.tags),
                    solved_count_global=np.solved_count_global,
                )
            )
            existing_keys.add((np.platform, np.external_id))
            added += 1
        if added:
            db.commit()
        added_by_platform[plat] = added

    total_count = db.query(Problem).count()
    return {"added_by_platform": added_by_platform, "errors": errors, "total_problems": total_count}


def ensure_catalog_seeded(db: Session, max_cf: int = 4000, max_ac: int = 2000) -> int:
    """Ensure rich multi-judge catalog is populated for browsing, Mashups & Recommendations."""
    existing_count = db.query(Problem).count()
    if existing_count >= 2500:
        return 0
    res = import_problem_catalog(
        db,
        max_cf=max_cf,
        max_ac=max_ac,
        max_lc=400,
        max_vnoj_pages=6,
    )
    return sum(res["added_by_platform"].values())
