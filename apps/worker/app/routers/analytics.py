from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session, joinedload

from app.analytics.weakness_engine import recompute_analytics
from app.db import ensure_utc, get_db
from app.models import MistakeNote, Problem, User
from app.schemas import MistakeNoteCreate
from app.security import get_current_user

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("/overview")
def get_analytics_overview(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return recompute_analytics(db, user)


@router.get("/mistakes")
def list_mistakes(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    notes = db.scalars(
        select(MistakeNote)
        .options(joinedload(MistakeNote.problem))
        .where(MistakeNote.user_id == user.id)
        .order_by(desc(MistakeNote.created_at))
    ).all()
    return {
        "items": [
            {
                "id": n.id,
                "mistake_tags": n.mistake_tags or [],
                "note_md": n.note_md,
                "created_at": (ensure_utc(n.created_at) or n.created_at).isoformat(),
                "problem": {
                    "id": n.problem.id,
                    "platform": n.problem.platform,
                    "external_id": n.problem.external_id,
                    "title": n.problem.title,
                    "url": n.problem.url,
                    "rating": n.problem.rating,
                },
            }
            for n in notes
        ]
    }


@router.post("/mistakes", status_code=201)
def create_mistake_note(
    payload: MistakeNoteCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prob = db.get(Problem, payload.problem_id)
    if prob is None:
        raise HTTPException(status_code=404, detail="Problem not found")
    note = MistakeNote(
        user_id=user.id,
        problem_id=prob.id,
        mistake_tags=payload.mistake_tags,
        note_md=payload.note_md.strip(),
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return {"id": note.id, "problem_id": prob.id, "mistake_tags": note.mistake_tags, "note_md": note.note_md}


@router.delete("/mistakes/{note_id}")
def delete_mistake_note(
    note_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    note = db.get(MistakeNote, note_id)
    if note is None or note.user_id != user.id:
        raise HTTPException(status_code=404, detail="Mistake note not found")
    db.delete(note)
    db.commit()
    return {"deleted": True}
