from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters import codeforces
from app.db import ensure_utc, get_db
from app.models import ContestCalendar, User
from app.security import get_current_user, get_optional_user
from app.services.contest_calendar_service import build_ics_content, refresh_contests_calendar

router = APIRouter(prefix="/api/contests", tags=["contests"])


@router.get("")
def list_contests(
    platform: str | None = None,
    status: str = "upcoming",  # upcoming, past, all
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    if db.query(ContestCalendar).count() == 0:
        refresh_contests_calendar(db, force=False)

    now = datetime.now(timezone.utc)
    stmt = select(ContestCalendar)
    if platform and platform != "all":
        stmt = stmt.where(ContestCalendar.platform == platform.lower())

    rows = db.scalars(stmt.order_by(ContestCalendar.start_time.asc())).all()
    items = []
    for c in rows:
        st = ensure_utc(c.start_time) or now
        et = ensure_utc(c.end_time) or now
        if c.phase == "FINISHED":
            state = "FINISHED"
        elif c.phase == "CODING" or (st <= now <= et):
            state = "RUNNING"
        elif st > now:
            state = "UPCOMING"
        else:
            state = "FINISHED"
        if status == "upcoming" and state == "FINISHED":
            continue
        if status == "past" and state != "FINISHED":
            continue
        bookmarked = bool(user and user.id in (c.is_bookmarked_by or []))
        items.append(
            {
                "id": c.id,
                "platform": c.platform,
                "external_id": c.external_id,
                "name": c.name,
                "url": c.url,
                "start_time": st.isoformat(),
                "end_time": et.isoformat(),
                "duration_seconds": c.duration_seconds,
                "category": c.category,
                "state": state,
                "bookmarked": bookmarked,
            }
        )
    if status == "past":
        items.reverse()
    return {"items": items}


@router.post("/refresh")
def refresh_contests(db: Session = Depends(get_db)):
    return refresh_contests_calendar(db, force=True)


@router.get("/cf-past")
def list_cf_past_contests(
    gym: bool = False,
    division: str | None = None,
    search: str | None = None,
):
    contests = codeforces.fetch_contests(include_gym=gym)
    finished = [c for c in contests if c.phase == "FINISHED"]
    out = []
    for c in finished:
        if division and division != "all" and division.lower() not in c.name.lower():
            continue
        if search and search.lower() not in c.name.lower() and search != c.external_id:
            continue
        out.append(
            {
                "id": int(c.external_id),
                "name": c.name,
                "category": c.category,
                "duration_seconds": c.duration_seconds,
                "start_time": c.start_time.isoformat(),
                "url": c.url,
            }
        )
        if len(out) >= 100:
            break
    return {"items": out}


@router.post("/{contest_id}/bookmark")
def toggle_bookmark(
    contest_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contest = db.get(ContestCalendar, contest_id)
    if contest is None:
        raise HTTPException(status_code=404, detail="Contest not found")
    bm = list(contest.is_bookmarked_by or [])
    if user.id in bm:
        bm.remove(user.id)
        is_bm = False
    else:
        bm.append(user.id)
        is_bm = True
    contest.is_bookmarked_by = bm
    db.commit()
    return {"bookmarked": is_bm}


@router.get("/{contest_id}/ics")
def download_ics(contest_id: int, db: Session = Depends(get_db)):
    contest = db.get(ContestCalendar, contest_id)
    if contest is None:
        raise HTTPException(status_code=404, detail="Contest not found")
    content = build_ics_content(contest)
    return Response(
        content=content,
        media_type="text/calendar",
        headers={"Content-Disposition": f'attachment; filename="contest-{contest.external_id}.ics"'},
    )
