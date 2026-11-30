from datetime import datetime, timedelta, timezone
import random
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters import atcoder, codeforces, vnoj
from app.adapters.base import NormalizedSubmission
from app.db import ensure_utc
from app.models import LinkedHandle, Problem, Submission, User, VirtualSession
from app.services.sync_service import ensure_catalog_seeded, upsert_problem


def _collect_solved_keys(db: Session, user: User, team_handles: dict[str, list[str]]) -> set[tuple[str, str]]:
    """Collect (platform, external_id) already attempted/solved by user + any extra team handles."""
    keys: set[tuple[str, str]] = set()
    rows = db.execute(
        select(Problem.platform, Problem.external_id)
        .join(Submission, Submission.problem_id == Problem.id)
        .where(Submission.user_id == user.id)
    ).all()
    keys.update((r[0], r[1]) for r in rows)

    user_cf = {
        lh.handle.lower()
        for lh in db.scalars(select(LinkedHandle).where(LinkedHandle.user_id == user.id, LinkedHandle.platform == "codeforces")).all()
    }
    for h in team_handles.get("codeforces", []):
        if h.strip() and h.strip().lower() not in user_cf:
            try:
                for s in codeforces.fetch_submissions(h.strip(), count=800):
                    keys.add((s.problem.platform, s.problem.external_id))
            except Exception:
                pass
    for h in team_handles.get("atcoder", []):
        if h.strip():
            try:
                for s in atcoder.fetch_submissions(h.strip()):
                    keys.add((s.problem.platform, s.problem.external_id))
            except Exception:
                pass
    return keys


def create_mashup_session(
    db: Session,
    user: User,
    *,
    title: str,
    duration_minutes: int,
    problem_ratings: list[int],
    platforms: list[str],
    topics: list[str],
    team_handles: dict[str, list[str]],
    scoring_rule: str = "icpc",
) -> VirtualSession:
    ensure_catalog_seeded(db)
    excluded = _collect_solved_keys(db, user, team_handles)

    query = select(Problem).where(Problem.platform.in_(platforms), Problem.rating.is_not(None))
    pool = db.scalars(query).all()
    if topics:
        topic_set = set(topics)
        filtered = [p for p in pool if topic_set & set(p.canonical_topics or [])]
        if len(filtered) >= len(problem_ratings):
            pool = filtered

    picked: list[dict[str, Any]] = []
    used_ids: set[int] = set()
    labels = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

    for i, target_r in enumerate(problem_ratings):
        chosen: Problem | None = None
        for tol in (100, 200, 350, 600):
            cands = [
                p
                for p in pool
                if p.id not in used_ids
                and (p.platform, p.external_id) not in excluded
                and p.rating is not None
                and abs(p.rating - target_r) <= tol
            ]
            if cands:
                chosen = random.choice(cands[:60])
                break
        if chosen is None:
            fallback = [
                p for p in pool if p.id not in used_ids and (p.platform, p.external_id) not in excluded
            ]
            if fallback:
                chosen = random.choice(fallback[:60])
        if chosen is not None:
            used_ids.add(chosen.id)
            picked.append(
                {
                    "index": labels[i] if i < len(labels) else f"P{i+1}",
                    "platform": chosen.platform,
                    "external_id": chosen.external_id,
                    "title": chosen.title,
                    "url": chosen.url,
                    "rating": chosen.rating,
                    "points": 1 if scoring_rule == "icpc" else (chosen.rating or 1000),
                    "tags": chosen.tags,
                }
            )

    if not picked:
        raise RuntimeError("Không tìm thấy đủ bài phù hợp chưa làm cho Mashup. Hãy mở rộng rating hoặc nền tảng.")

    now = datetime.now(timezone.utc)
    dur_sec = duration_minutes * 60
    session = VirtualSession(
        creator_user_id=user.id,
        mode="mashup",
        title=title,
        scoring_rule=scoring_rule,
        duration_seconds=dur_sec,
        started_at=now,
        ends_at=now + timedelta(seconds=dur_sec),
        status="RUNNING",
        problem_list=picked,
        team_handles=_merge_default_handles(db, user, team_handles),
        ghost_standings=[],
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


def _merge_default_handles(db: Session, user: User, team_handles: dict[str, list[str]]) -> dict[str, list[str]]:
    merged: dict[str, list[str]] = {k: [x.strip() for x in v if x and x.strip()] for k, v in (team_handles or {}).items()}
    user_handles = db.scalars(select(LinkedHandle).where(LinkedHandle.user_id == user.id)).all()
    for lh in user_handles:
        lst = merged.setdefault(lh.platform, [])
        if lh.handle not in lst:
            lst.insert(0, lh.handle)
    return merged


def create_cf_virtual_session(
    db: Session,
    user: User,
    *,
    contest_id: int,
    title: str | None,
    team_handles: dict[str, list[str]],
    scoring_rule: str | None,
) -> VirtualSession:
    data = codeforces.fetch_contest_standings(contest_id, count_standings=1200)
    cmeta = data["contest"]
    dur_sec = cmeta["duration_seconds"]
    rule = scoring_rule or ("cf" if cmeta.get("type") == "CF" else "icpc")
    now = datetime.now(timezone.utc)

    session = VirtualSession(
        creator_user_id=user.id,
        mode="cf_virtual",
        title=title or f"Virtual: {cmeta['name']}",
        source_contest_id=str(contest_id),
        scoring_rule=rule,
        duration_seconds=dur_sec,
        started_at=now,
        ends_at=now + timedelta(seconds=dur_sec),
        status="RUNNING",
        problem_list=data["problems"],
        team_handles=_merge_default_handles(db, user, team_handles),
        ghost_standings=data["ghosts"],
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


def create_icpc_virtual_session(
    db: Session,
    user: User,
    *,
    title: str,
    source_contest_id: str | None,
    duration_minutes: int,
    freeze_minutes_before_end: int,
    team_handles: dict[str, list[str]],
    custom_problems: list[dict[str, Any]],
) -> VirtualSession:
    problems = custom_problems
    ghosts: list[dict[str, Any]] = []
    dur_sec = duration_minutes * 60

    if source_contest_id and source_contest_id.isdigit():
        data = codeforces.fetch_contest_standings(int(source_contest_id), count_standings=800)
        problems = data["problems"]
        ghosts = data["ghosts"]
        if duration_minutes == 300:
            dur_sec = data["contest"]["duration_seconds"]
        if not title or title == "ICPC Virtual Practice":
            title = f"ICPC Virtual: {data['contest']['name']}"
    elif not problems:
        # Auto-pick 10 ICPC-style spread problems if user didn't specify a gym ID
        ensure_catalog_seeded(db)
        excluded = _collect_solved_keys(db, user, team_handles)
        spread = [900, 1100, 1300, 1400, 1500, 1650, 1800, 1950, 2100, 2300]
        pool = db.scalars(select(Problem).where(Problem.platform == "codeforces", Problem.rating.is_not(None))).all()
        used: set[int] = set()
        problems = []
        for idx, target in enumerate(spread):
            cands = [
                p for p in pool if p.id not in used and (p.platform, p.external_id) not in excluded and abs((p.rating or 0) - target) <= 150
            ]
            if not cands:
                cands = [p for p in pool if p.id not in used]
            if cands:
                ch = random.choice(cands[:50])
                used.add(ch.id)
                problems.append(
                    {
                        "platform": ch.platform,
                        "external_id": ch.external_id,
                        "problem_index": chr(ord("A") + idx),
                        "title": ch.title,
                        "url": ch.url,
                        "rating": ch.rating,
                        "points": 1,
                        "tags": ch.tags,
                    }
                )

    now = datetime.now(timezone.utc)
    session = VirtualSession(
        creator_user_id=user.id,
        mode="icpc_virtual",
        title=title,
        source_contest_id=source_contest_id,
        scoring_rule="icpc",
        duration_seconds=dur_sec,
        freeze_seconds_before_end=freeze_minutes_before_end * 60,
        started_at=now,
        ends_at=now + timedelta(seconds=dur_sec),
        status="RUNNING",
        problem_list=problems,
        team_handles=_merge_default_handles(db, user, team_handles),
        ghost_standings=ghosts,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


def _fetch_window_submissions(session: VirtualSession) -> list[NormalizedSubmission]:
    start = ensure_utc(session.started_at) or datetime.now(timezone.utc)
    end = ensure_utc(session.ends_at) or datetime.now(timezone.utc)
    handles = session.team_handles or {}
    collected: list[NormalizedSubmission] = []

    for h in handles.get("codeforces", []):
        try:
            for s in codeforces.fetch_submissions(h, count=80):
                st = ensure_utc(s.submitted_at)
                if st and start <= st <= end:
                    collected.append(s)
        except Exception:
            pass

    for h in handles.get("atcoder", []):
        try:
            for s in atcoder.fetch_submissions(h, from_second=int(start.timestamp()) - 10):
                st = ensure_utc(s.submitted_at)
                if st and start <= st <= end:
                    collected.append(s)
        except Exception:
            pass

    for h in handles.get("vnoj", []):
        try:
            for s in vnoj.fetch_submissions(h, max_pages=1):
                st = ensure_utc(s.submitted_at)
                if st and start <= st <= end:
                    collected.append(s)
        except Exception:
            pass

    collected.sort(key=lambda x: x.submitted_at)
    return collected


def check_and_score_virtual_session(db: Session, user: User, session: VirtualSession) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    start = ensure_utc(session.started_at) or now
    end = ensure_utc(session.ends_at) or now
    if now >= end and session.status == "RUNNING":
        session.status = "FINISHED"

    subs = _fetch_window_submissions(session)

    # Also include any manual submissions added by the user inside the contest window
    manual_rows = db.scalars(
        select(Submission)
        .where(
            Submission.user_id == user.id,
            Submission.submitted_at >= start,
            Submission.submitted_at <= end,
            Submission.is_manual_override.is_(True),
        )
        .order_by(Submission.submitted_at.asc())
    ).all()

    prob_keys = {(p["platform"], p["external_id"]): p for p in (session.problem_list or [])}
    states: dict[str, dict[str, Any]] = {}
    for p in session.problem_list or []:
        key = f"{p['platform']}:{p['external_id']}"
        states[key] = {
            "index": p.get("problem_index") or p.get("index"),
            "platform": p["platform"],
            "external_id": p["external_id"],
            "title": p["title"],
            "url": p["url"],
            "solved": False,
            "ac_minute": None,
            "wrong_attempts": 0,
            "points": 0.0,
            "last_verdict": None,
        }

    def apply_sub(platform: str, ext_id: str, verdict: str, sub_time: datetime) -> None:
        if (platform, ext_id) not in prob_keys:
            return
        key = f"{platform}:{ext_id}"
        st = states[key]
        if st["solved"]:
            return
        st["last_verdict"] = verdict
        elapsed_min = max(0, int((sub_time - start).total_seconds() // 60))
        if verdict == "AC":
            st["solved"] = True
            st["ac_minute"] = elapsed_min
            if session.scoring_rule == "cf":
                max_pts = float(prob_keys[(platform, ext_id)].get("points") or 1000)
                dur_min = max(1, session.duration_seconds // 60)
                dec = max_pts * (0.7 / dur_min) * elapsed_min
                st["points"] = round(max(0.3 * max_pts, max_pts - dec - 50.0 * st["wrong_attempts"]), 1)
            else:
                st["points"] = 1.0
        elif verdict != "CE":
            st["wrong_attempts"] += 1

    for s in subs:
        apply_sub(s.problem.platform, s.problem.external_id, s.verdict, ensure_utc(s.submitted_at) or now)
    for ms in manual_rows:
        p = db.get(Problem, ms.problem_id)
        if p:
            apply_sub(p.platform, p.external_id, ms.verdict, ensure_utc(ms.submitted_at) or now)

    solved_count = sum(1 for st in states.values() if st["solved"])
    total_penalty = sum(
        (st["ac_minute"] or 0) + 20 * st["wrong_attempts"]
        for st in states.values()
        if st["solved"]
    )
    total_points = (
        float(solved_count)
        if session.scoring_rule == "icpc"
        else round(sum(st["points"] for st in states.values()), 1)
    )

    # Virtual Rank interpolation against ghost_standings at current elapsed_sec
    elapsed_sec = min(session.duration_seconds, max(0, int((now - start).total_seconds())))
    virtual_rank = None
    total_ghosts = len(session.ghost_standings or [])
    if total_ghosts > 0:
        better_ghosts = 0
        for g in session.ghost_standings:
            g_solved = 0
            g_pen = 0
            g_pts = 0.0
            for idx, pr in enumerate(g.get("problem_results", [])):
                bsec = pr.get("best_sec")
                if bsec is not None and bsec <= elapsed_sec and pr.get("points", 0) > 0:
                    g_solved += 1
                    g_pen += (bsec // 60) + 20 * int(pr.get("rejected") or 0)
                    g_pts += float(pr.get("points") or 0)
            if session.scoring_rule == "icpc":
                if g_solved > solved_count or (g_solved == solved_count and g_pen < total_penalty):
                    better_ghosts += 1
            else:
                if g_pts > total_points:
                    better_ghosts += 1
        virtual_rank = better_ghosts + 1

    freeze_active = False
    if session.freeze_seconds_before_end > 0 and session.status == "RUNNING":
        remaining_sec = max(0, int((end - now).total_seconds()))
        freeze_active = remaining_sec <= session.freeze_seconds_before_end

    snapshot = {
        "solved_count": solved_count,
        "total_points": total_points,
        "total_penalty": total_penalty,
        "virtual_rank": virtual_rank,
        "total_ghosts": total_ghosts,
        "freeze_active": freeze_active,
        "elapsed_seconds": elapsed_sec,
        "remaining_seconds": max(0, int((end - now).total_seconds())),
        "problem_states": list(states.values()),
    }
    session.last_checked_at = now
    session.result_snapshot = snapshot
    db.commit()
    return snapshot
