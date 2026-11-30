from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.arena.virtual_engine import (
    check_and_score_virtual_session,
    create_cf_virtual_session,
    create_icpc_virtual_session,
    create_mashup_session,
)
from app.db import ensure_utc, get_db
from app.models import User, VirtualSession
from app.schemas import CfVirtualCreateRequest, IcpcVirtualCreateRequest, MashupCreateRequest
from app.security import get_current_user

router = APIRouter(prefix="/api/virtual", tags=["virtual-arena"])


def _serialize_session(s: VirtualSession) -> dict:
    return {
        "id": s.id,
        "mode": s.mode,
        "title": s.title,
        "source_contest_id": s.source_contest_id,
        "scoring_rule": s.scoring_rule,
        "duration_seconds": s.duration_seconds,
        "freeze_seconds_before_end": s.freeze_seconds_before_end,
        "started_at": (ensure_utc(s.started_at) or s.started_at).isoformat(),
        "ends_at": (ensure_utc(s.ends_at) or s.ends_at).isoformat(),
        "status": s.status,
        "problem_list": s.problem_list or [],
        "team_handles": s.team_handles or {},
        "last_checked_at": s.last_checked_at.isoformat() if s.last_checked_at else None,
        "result_snapshot": s.result_snapshot or {},
    }


@router.post("/mashup", status_code=201)
def create_mashup(
    payload: MashupCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        sess = create_mashup_session(
            db,
            user,
            title=payload.title,
            duration_minutes=payload.duration_minutes,
            problem_ratings=payload.problem_ratings,
            platforms=payload.platforms,
            topics=payload.topics,
            team_handles=payload.team_handles,
            scoring_rule=payload.scoring_rule,
        )
        check_and_score_virtual_session(db, user, sess)
        return _serialize_session(sess)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/cf-import", status_code=201)
def create_cf_virtual(
    payload: CfVirtualCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        sess = create_cf_virtual_session(
            db,
            user,
            contest_id=payload.contest_id,
            title=payload.title,
            team_handles=payload.team_handles,
            scoring_rule=payload.scoring_rule,
        )
        check_and_score_virtual_session(db, user, sess)
        return _serialize_session(sess)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Không thể import contest {payload.contest_id}: {exc}")


@router.post("/icpc-create", status_code=201)
def create_icpc_virtual(
    payload: IcpcVirtualCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        sess = create_icpc_virtual_session(
            db,
            user,
            title=payload.title,
            source_contest_id=payload.source_contest_id,
            duration_minutes=payload.duration_minutes,
            freeze_minutes_before_end=payload.freeze_minutes_before_end,
            team_handles=payload.team_handles,
            custom_problems=payload.custom_problems,
        )
        check_and_score_virtual_session(db, user, sess)
        return _serialize_session(sess)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/sessions")
def list_sessions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(VirtualSession)
        .where(VirtualSession.creator_user_id == user.id)
        .order_by(desc(VirtualSession.started_at))
    ).all()
    return {"items": [_serialize_session(s) for s in rows]}


@router.get("/sessions/{session_id}")
def get_session(
    session_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess = db.get(VirtualSession, session_id)
    if sess is None or sess.creator_user_id != user.id:
        raise HTTPException(status_code=404, detail="Virtual session not found")
    return _serialize_session(sess)


@router.post("/sessions/{session_id}/check")
def check_session(
    session_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess = db.get(VirtualSession, session_id)
    if sess is None or sess.creator_user_id != user.id:
        raise HTTPException(status_code=404, detail="Virtual session not found")
    snapshot = check_and_score_virtual_session(db, user, sess)
    return {"session": _serialize_session(sess), "snapshot": snapshot}


@router.post("/sessions/{session_id}/finish")
def finish_session(
    session_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess = db.get(VirtualSession, session_id)
    if sess is None or sess.creator_user_id != user.id:
        raise HTTPException(status_code=404, detail="Virtual session not found")
    check_and_score_virtual_session(db, user, sess)
    sess.status = "FINISHED"
    sess.ends_at = min(ensure_utc(sess.ends_at) or datetime.now(timezone.utc), datetime.now(timezone.utc))
    db.commit()
    db.refresh(sess)
    return _serialize_session(sess)
