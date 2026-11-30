import random
import threading
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.analytics.weakness_engine import recompute_analytics
from app.db import SessionLocal, ensure_utc, get_db
from app.models import LinkedHandle, Problem, Submission, User
from app.schemas import ManualSubmissionRequest
from app.security import get_current_user, get_optional_user
from app.services.daily_goal_service import reconcile_daily_goals
from app.services.statement_service import get_problem_statement
from app.services.sync_service import (
    add_manual_submission,
    ensure_catalog_seeded,
    import_problem_catalog,
    sync_single_handle,
)

router = APIRouter(prefix="/api", tags=["sync-and-problems"])


@router.post("/sync/run")
def run_sync(
    platform: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = select(LinkedHandle).where(LinkedHandle.user_id == user.id)
    if platform:
        query = query.where(LinkedHandle.platform == platform.lower())
    handles = db.scalars(query).all()
    results = [sync_single_handle(db, lh) for lh in handles]
    goal_summary = reconcile_daily_goals(db, user)
    recompute_analytics(db, user)
    return {"sync_results": results, "daily_goal": goal_summary}


@router.post("/sync/manual")
def create_manual_submission(
    payload: ManualSubmissionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = add_manual_submission(
        db,
        user,
        platform=payload.platform.lower(),
        external_id=payload.external_id.strip(),
        title=payload.title.strip(),
        url=payload.url,
        verdict=payload.verdict,
        rating=payload.rating,
        tags=payload.tags,
        submitted_at=payload.submitted_at,
    )
    goal_summary = reconcile_daily_goals(db, user)
    recompute_analytics(db, user)
    return {"submission_id": sub.id, "daily_goal": goal_summary}


@router.get("/submissions")
def list_submissions(
    platform: str | None = None,
    verdict: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Submission)
        .options(joinedload(Submission.problem))
        .where(Submission.user_id == user.id)
        .order_by(desc(Submission.submitted_at))
    )
    if platform:
        stmt = stmt.where(Submission.platform == platform.lower())
    if verdict:
        stmt = stmt.where(Submission.verdict == verdict.upper())

    rows = db.scalars(stmt.offset(offset).limit(limit)).all()
    return {
        "items": [
            {
                "id": s.id,
                "platform": s.platform,
                "external_sub_id": s.external_sub_id,
                "verdict": s.verdict,
                "raw_verdict": s.raw_verdict,
                "language": s.language,
                "submitted_at": (ensure_utc(s.submitted_at) or s.submitted_at).isoformat(),
                "participant_type": s.participant_type,
                "is_manual_override": s.is_manual_override,
                "problem": {
                    "id": s.problem.id,
                    "platform": s.problem.platform,
                    "external_id": s.problem.external_id,
                    "title": s.problem.title,
                    "url": s.problem.url,
                    "rating": s.problem.rating,
                    "tags": s.problem.tags,
                },
            }
            for s in rows
        ]
    }


_refresh_lock = threading.Lock()
_refresh_state: dict = {"running": False, "result": None, "error": None}


def _run_catalog_refresh_bg(plat_list: list[str] | None) -> None:
    db = SessionLocal()
    try:
        res = import_problem_catalog(db, platforms=plat_list)
        with _refresh_lock:
            _refresh_state["result"] = res
            _refresh_state["error"] = None
    except Exception as exc:
        with _refresh_lock:
            _refresh_state["error"] = str(exc)
    finally:
        db.close()
        with _refresh_lock:
            _refresh_state["running"] = False


@router.post("/problems/refresh")
def refresh_problem_catalog(
    platforms: str | None = None,
    background: bool = True,
    db: Session = Depends(get_db),
):
    plat_list = [p.strip().lower() for p in platforms.split(",") if p.strip()] if platforms else None
    if not background:
        return import_problem_catalog(db, platforms=plat_list)

    with _refresh_lock:
        if _refresh_state["running"]:
            return {"status": "running", "running": True}
        _refresh_state["running"] = True
        _refresh_state["result"] = None
        _refresh_state["error"] = None

    threading.Thread(target=_run_catalog_refresh_bg, args=(plat_list,), daemon=True).start()
    return {"status": "started", "running": True}


@router.get("/problems/refresh/status")
def get_refresh_catalog_status():
    with _refresh_lock:
        return dict(_refresh_state)


@router.get("/problems")
def list_problems(
    search: str | None = None,
    platform: str | None = None,
    topic: str | None = None,
    min_rating: int | None = None,
    max_rating: int | None = None,
    include_unrated: bool = True,
    hide_solved: bool = False,
    pick_random: bool = False,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    if db.query(Problem).count() < 2500:
        ensure_catalog_seeded(db)

    solved_ids: set[int] = set()
    attempted_ids: set[int] = set()
    if user is not None:
        user_subs = db.execute(
            select(Submission.problem_id, Submission.verdict).where(Submission.user_id == user.id)
        ).all()
        for pid, v in user_subs:
            attempted_ids.add(pid)
            if v == "AC":
                solved_ids.add(pid)

    stmt = select(Problem)
    if platform and platform != "all":
        stmt = stmt.where(Problem.platform == platform.lower())
    if min_rating is not None or max_rating is not None:
        conds = []
        if min_rating is not None:
            conds.append(Problem.rating >= min_rating)
        if max_rating is not None:
            conds.append(Problem.rating <= max_rating)
        range_expr = conds[0] if len(conds) == 1 else (conds[0] & conds[1])
        if include_unrated:
            stmt = stmt.where(or_(range_expr, Problem.rating.is_(None)))
        else:
            stmt = stmt.where(range_expr)
    if search:
        q = f"%{search.strip()}%"
        stmt = stmt.where((Problem.title.ilike(q)) | (Problem.external_id.ilike(q)))

    counts_rows = db.execute(select(Problem.platform, func.count(Problem.id)).group_by(Problem.platform)).all()
    platform_counts = {r[0]: r[1] for r in counts_rows}

    ordered_stmt = stmt.order_by(Problem.solved_count_global.desc().nullslast(), Problem.id.desc())
    needs_python_filter = bool((topic and topic != "all") or hide_solved)

    if not needs_python_filter and not pick_random:
        total_count = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        page_items = db.scalars(ordered_stmt.offset(offset).limit(limit)).all()
        return {
            "total": total_count,
            "platform_counts": platform_counts,
            "items": [_serialize_problem(p, solved_ids, attempted_ids) for p in page_items],
        }

    rows = db.scalars(ordered_stmt).all()
    filtered = []
    for p in rows:
        if topic and topic != "all" and topic not in (p.canonical_topics or []):
            continue
        if hide_solved and p.id in solved_ids:
            continue
        filtered.append(p)

    if pick_random and filtered:
        chosen = random.choice(filtered[:200])
        return {
            "total": len(filtered),
            "platform_counts": platform_counts,
            "items": [_serialize_problem(chosen, solved_ids, attempted_ids)],
        }

    page_items = filtered[offset : offset + limit]
    return {
        "total": len(filtered),
        "platform_counts": platform_counts,
        "items": [_serialize_problem(p, solved_ids, attempted_ids) for p in page_items],
    }


def _serialize_problem(p: Problem, solved_ids: set[int], attempted_ids: set[int]) -> dict:
    status_label = "solved" if p.id in solved_ids else ("attempted" if p.id in attempted_ids else "unattempted")
    return {
        "id": p.id,
        "platform": p.platform,
        "external_id": p.external_id,
        "title": p.title,
        "url": p.url,
        "rating": p.rating,
        "tags": p.tags or [],
        "canonical_topics": p.canonical_topics or [],
        "solved_count_global": p.solved_count_global,
        "user_status": status_label,
        "has_cached_statement": bool(isinstance(p.statement_json, dict) and p.statement_json.get("sections")),
    }


@router.get("/problems/{platform}/{external_id:path}/statement")
def fetch_problem_statement_endpoint(
    platform: str,
    external_id: str,
    refresh: bool = False,
    desc_key: str | None = None,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    try:
        return get_problem_statement(
            db,
            user,
            platform,
            external_id,
            refresh=refresh,
            desc_key=desc_key,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
