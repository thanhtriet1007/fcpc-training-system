from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.arena.esports_engine import (
    apply_draft_action,
    create_esports_match,
    simulate_esports_demo,
    sync_esports_match,
)
from app.db import ensure_utc, get_db
from app.models import EsportsMatch, User
from app.schemas import EsportsDraftActionRequest, EsportsMatchCreateRequest
from app.security import get_current_user, get_optional_user

router = APIRouter(prefix="/api/esports", tags=["esports-arena"])


def _serialize_match(m: EsportsMatch, *, mask_draft_titles: bool = True) -> dict:
    ds = dict(m.draft_state or {})
    if mask_draft_titles and m.status == "DRAFTING" and isinstance(ds.get("pool"), list):
        masked_pool = []
        for c in ds["pool"]:
            masked_pool.append(
                {
                    "key": c["key"],
                    "platform": c["platform"],
                    "rating": c.get("rating"),
                    "archetype": c.get("archetype"),
                    "tags": c.get("tags") or [],
                    "points": c.get("points"),
                }
            )
        ds["pool"] = masked_pool
    # Never expose raw ghost script future timestamps to players
    ds.pop("ghost_script", None)
    ds.pop("demo_events", None)

    return {
        "id": m.id,
        "share_code": m.share_code,
        "title": m.title,
        "format": m.format,
        "opponent_type": m.opponent_type,
        "home_name": m.home_name,
        "away_name": m.away_name,
        "home_handles": m.home_handles or {},
        "away_handles": m.away_handles or {},
        "away_target_rating": m.away_target_rating,
        "duration_seconds": m.duration_seconds,
        "has_draft": m.has_draft,
        "status": m.status,
        "draft_state": ds,
        "problem_list": m.problem_list or [],
        "events": m.events or [],
        "timeline": m.timeline or [],
        "snapshot": m.snapshot or {},
        "elo_settled": m.elo_settled,
        "created_at": (ensure_utc(m.created_at) or m.created_at).isoformat(),
        "started_at": (ensure_utc(m.started_at) or m.started_at).isoformat() if m.started_at else None,
        "ends_at": (ensure_utc(m.ends_at) or m.ends_at).isoformat() if m.ends_at else None,
        "last_checked_at": (ensure_utc(m.last_checked_at) or m.last_checked_at).isoformat() if m.last_checked_at else None,
    }


@router.get("/matches")
def list_esports_matches(
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    if user is not None:
        rows = db.scalars(
            select(EsportsMatch)
            .where(EsportsMatch.creator_user_id == user.id)
            .order_by(desc(EsportsMatch.created_at))
            .limit(25)
        ).all()
        profile = {
            "elo": int(user.esports_elo or 1200),
            "wins": int(user.esports_wins or 0),
            "losses": int(user.esports_losses or 0),
        }
    else:
        rows = db.scalars(
            select(EsportsMatch).order_by(desc(EsportsMatch.created_at)).limit(15)
        ).all()
        profile = None

    leaders = db.scalars(select(User).order_by(desc(User.esports_elo)).limit(10)).all()
    leaderboard = [
        {
            "username": u.username,
            "display_name": u.display_name,
            "elo": int(u.esports_elo or 1200),
            "wins": int(u.esports_wins or 0),
            "losses": int(u.esports_losses or 0),
        }
        for u in leaders
    ]

    return {
        "profile": profile,
        "leaderboard": leaderboard,
        "items": [_serialize_match(m) for m in rows],
    }


@router.post("/matches", status_code=201)
def create_match_endpoint(
    payload: EsportsMatchCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        m = create_esports_match(
            db,
            user,
            title=payload.title,
            fmt=payload.format,
            opponent_type=payload.opponent_type,
            home_name=payload.home_name,
            away_name=payload.away_name,
            home_handles=payload.home_handles,
            away_handles=payload.away_handles,
            away_target_rating=payload.away_target_rating,
            duration_minutes=payload.duration_minutes,
            rating_min=payload.rating_min,
            rating_max=payload.rating_max,
            problem_count=payload.problem_count,
            platforms=payload.platforms,
            has_draft=payload.has_draft,
        )
        return _serialize_match(m)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/matches/{match_id}")
def get_match_endpoint(
    match_id: int,
    db: Session = Depends(get_db),
):
    m = db.get(EsportsMatch, match_id)
    if m is None:
        raise HTTPException(status_code=404, detail="Esports match not found")
    return _serialize_match(m)


@router.post("/matches/{match_id}/draft")
def draft_action_endpoint(
    match_id: int,
    payload: EsportsDraftActionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    m = db.get(EsportsMatch, match_id)
    if m is None or m.creator_user_id != user.id:
        raise HTTPException(status_code=404, detail="Esports match not found")
    try:
        updated = apply_draft_action(
            db,
            user,
            m,
            action=payload.action.strip().lower(),
            problem_key=payload.problem_key,
        )
        return _serialize_match(updated)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/matches/{match_id}/sync")
def sync_match_endpoint(
    match_id: int,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    m = db.get(EsportsMatch, match_id)
    if m is None:
        raise HTTPException(status_code=404, detail="Esports match not found")
    if m.status == "RUNNING":
        sync_esports_match(db, user, m)
    return _serialize_match(m)


@router.post("/matches/{match_id}/finish")
def finish_match_endpoint(
    match_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    m = db.get(EsportsMatch, match_id)
    if m is None or m.creator_user_id != user.id:
        raise HTTPException(status_code=404, detail="Esports match not found")
    if m.status == "DRAFTING":
        apply_draft_action(db, user, m, action="auto_complete")
    m.status = "FINISHED"
    m.ends_at = datetime.now(timezone.utc)
    sync_esports_match(db, user, m)
    return _serialize_match(m)


@router.post("/matches/{match_id}/simulate")
def simulate_match_endpoint(
    match_id: int,
    mode: str = "step",
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    m = db.get(EsportsMatch, match_id)
    if m is None or m.creator_user_id != user.id:
        raise HTTPException(status_code=404, detail="Esports match not found")
    updated = simulate_esports_demo(db, user, m, mode=mode)
    return _serialize_match(updated)
