from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import DailyGoalLog, User
from app.schemas import DailyGoalConfigUpdate
from app.security import get_current_user
from app.services.daily_goal_service import (
    build_activity_heatmap,
    get_or_create_goal_config,
    reconcile_daily_goals,
)

router = APIRouter(prefix="/api/goals", tags=["daily-goals"])


@router.get("/today")
def get_today_goal(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return reconcile_daily_goals(db, user)


@router.put("/config")
def update_goal_config(
    payload: DailyGoalConfigUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = get_or_create_goal_config(db, user)
    cfg.base_target = payload.base_target
    cfg.min_rating_cf = payload.min_rating_cf
    cfg.min_rating_atcoder = payload.min_rating_atcoder
    cfg.allow_leetcode_medium_plus = payload.allow_leetcode_medium_plus
    cfg.allow_vnoj_any = payload.allow_vnoj_any
    cfg.penalty_multiplier = payload.penalty_multiplier
    cfg.max_debt_cap = payload.max_debt_cap
    db.commit()
    return reconcile_daily_goals(db, user)


@router.get("/history")
def get_goal_history(
    limit: int = Query(default=30, ge=1, le=90),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    reconcile_daily_goals(db, user)
    logs = db.scalars(
        select(DailyGoalLog)
        .where(DailyGoalLog.user_id == user.id)
        .order_by(desc(DailyGoalLog.goal_date))
        .limit(limit)
    ).all()
    return {
        "items": [
            {
                "date": l.goal_date.isoformat(),
                "base_target": l.base_target,
                "carried_debt": l.carried_debt,
                "effective_target": l.effective_target,
                "valid_solved": l.valid_solved_count,
                "total_ac": l.total_ac_count,
                "missed": l.missed_count,
                "next_day_debt": l.next_day_debt,
                "status": l.status,
                "is_rest_day": l.is_rest_day,
            }
            for l in logs
        ]
    }


@router.get("/heatmap")
def get_heatmap(
    days: int = Query(default=365, ge=30, le=366),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return {"days": build_activity_heatmap(db, user, days=days)}


@router.post("/rest-day")
def toggle_rest_day(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        tz = ZoneInfo(user.timezone or "Asia/Ho_Chi_Minh")
    except Exception:
        tz = ZoneInfo("Asia/Ho_Chi_Minh")
    today = datetime.now(tz).date()
    reconcile_daily_goals(db, user)
    log = db.scalar(
        select(DailyGoalLog).where(DailyGoalLog.user_id == user.id, DailyGoalLog.goal_date == today)
    )
    if log is not None:
        log.is_rest_day = not log.is_rest_day
        db.commit()
    return reconcile_daily_goals(db, user)
