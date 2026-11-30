from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import math
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.db import ensure_utc
from app.models import DailyGoalConfig, DailyGoalLog, Problem, Submission, User


def _user_tz(user: User) -> ZoneInfo:
    try:
        return ZoneInfo(user.timezone or "Asia/Ho_Chi_Minh")
    except Exception:
        return ZoneInfo("Asia/Ho_Chi_Minh")


def get_or_create_goal_config(db: Session, user: User) -> DailyGoalConfig:
    cfg = db.scalar(select(DailyGoalConfig).where(DailyGoalConfig.user_id == user.id))
    if cfg is None:
        cfg = DailyGoalConfig(user_id=user.id)
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


def evaluate_problem_for_goal(problem: Problem, cfg: DailyGoalConfig) -> tuple[bool, str]:
    p = problem.platform.lower()
    if p == "codeforces":
        if problem.rating is None:
            # Allow unrated ICPC gym / brand new problems if min_rating_cf <= 1200, otherwise note unrated
            if cfg.min_rating_cf <= 1200:
                return True, "ok"
            return False, f"Chưa có rating CF (yêu cầu >= {cfg.min_rating_cf})"
        if problem.rating < cfg.min_rating_cf:
            return False, f"Rating {problem.rating} < ngưỡng {cfg.min_rating_cf}"
        return True, "ok"

    if p == "atcoder":
        if problem.rating is None:
            return (True, "ok") if cfg.min_rating_atcoder <= 400 else (False, "Chưa có độ khó AtCoder")
        if problem.rating < cfg.min_rating_atcoder:
            return False, f"Độ khó {problem.rating} < ngưỡng {cfg.min_rating_atcoder}"
        return True, "ok"

    if p == "leetcode":
        tags_lower = {t.lower() for t in (problem.tags or [])}
        if cfg.allow_leetcode_medium_plus and "easy" in tags_lower:
            return False, "Bài LeetCode Easy (đang bật lọc Medium+)"
        return True, "ok"

    if p == "vnoj":
        if cfg.allow_vnoj_any:
            return True, "ok"
        return (problem.rating or 0) >= cfg.min_rating_cf, "Dưới ngưỡng VNOJ"

    return True, "ok"


def _first_ac_by_date(
    db: Session, user: User, cfg: DailyGoalConfig
) -> tuple[dict[date, list[dict[str, Any]]], dict[date, int]]:
    tz = _user_tz(user)
    subs = db.scalars(
        select(Submission)
        .options(joinedload(Submission.problem))
        .where(Submission.user_id == user.id, Submission.verdict == "AC")
        .order_by(Submission.submitted_at.asc())
    ).all()

    seen_problem_ids: set[int] = set()
    by_date: dict[date, list[dict[str, Any]]] = defaultdict(list)
    total_ac_by_date: dict[date, int] = defaultdict(int)

    for s in subs:
        dt_utc = ensure_utc(s.submitted_at) or datetime.now(timezone.utc)
        local_day = dt_utc.astimezone(tz).date()
        total_ac_by_date[local_day] += 1

        if s.problem_id in seen_problem_ids:
            continue
        seen_problem_ids.add(s.problem_id)

        valid, reason = evaluate_problem_for_goal(s.problem, cfg)
        by_date[local_day].append(
            {
                "submission_id": s.id,
                "problem_id": s.problem_id,
                "platform": s.problem.platform,
                "external_id": s.problem.external_id,
                "title": s.problem.title,
                "url": s.problem.url,
                "rating": s.problem.rating,
                "submitted_at": dt_utc.isoformat(),
                "counted": valid,
                "reason": reason,
            }
        )
    return by_date, total_ac_by_date


def _apply_past_day_outcome(
    log: DailyGoalLog,
    cfg: DailyGoalConfig,
    carried_debt: int,
    valid_solved: int,
    total_ac: int,
) -> None:
    """Compute finalized status, missed count, and rolled-over debt for a past goal day."""
    log.carried_debt = carried_debt
    log.effective_target = log.base_target + carried_debt
    log.valid_solved_count = valid_solved
    log.total_ac_count = total_ac
    if log.is_rest_day:
        log.status = "rest"
        log.missed_count = 0
        log.next_day_debt = carried_debt
        return

    missed = max(0, log.effective_target - valid_solved)
    log.missed_count = missed
    if missed == 0:
        log.status = "completed"
        log.next_day_debt = 0
    else:
        log.status = "penalized"
        raw_debt = math.ceil(missed * cfg.penalty_multiplier)
        log.next_day_debt = (
            min(cfg.max_debt_cap, raw_debt)
            if cfg.max_debt_cap is not None
            else raw_debt
        )


def reconcile_daily_goals(db: Session, user: User) -> dict[str, Any]:
    cfg = get_or_create_goal_config(db, user)
    tz = _user_tz(user)
    today = datetime.now(tz).date()

    first_ac_map, total_ac_map = _first_ac_by_date(db, user, cfg)

    logs = db.scalars(
        select(DailyGoalLog)
        .where(DailyGoalLog.user_id == user.id)
        .order_by(DailyGoalLog.goal_date.asc())
    ).all()
    logs_by_date = {log.goal_date: log for log in logs}

    if not logs:
        start_day = today
        log = DailyGoalLog(
            user_id=user.id,
            goal_date=start_day,
            base_target=cfg.base_target,
            carried_debt=0,
            effective_target=cfg.base_target,
            status="pending",
        )
        db.add(log)
        db.commit()
        logs_by_date[start_day] = log
    else:
        start_day = logs[0].goal_date

    # Walk chronologically from earliest tracked date up to today
    cursor = start_day
    carried_debt = logs_by_date[start_day].carried_debt
    streak = 0
    best_streak = 0

    while cursor <= today:
        log = logs_by_date.get(cursor)
        if log is None:
            log = DailyGoalLog(
                user_id=user.id,
                goal_date=cursor,
                base_target=cfg.base_target,
                carried_debt=carried_debt,
                effective_target=cfg.base_target + carried_debt,
                status="pending",
            )
            db.add(log)
            logs_by_date[cursor] = log

        day_items = first_ac_map.get(cursor, [])
        valid_solved = sum(1 for x in day_items if x["counted"])
        total_ac = len(day_items)

        if cursor < today:
            if log.status == "pending":
                _apply_past_day_outcome(log, cfg, carried_debt, valid_solved, total_ac)
                log.finalized_at = datetime.now(timezone.utc)
            else:
                # Re-sync late submissions and propagate corrected debt from earlier days.
                # Keep previously recorded valid_solved_count as a floor so raising filters later
                # does not retroactively fail already-completed days.
                effective_valid = max(log.valid_solved_count, valid_solved)
                effective_total = max(log.total_ac_count, total_ac)
                expected_status = "rest" if log.is_rest_day else log.status
                needs_update = (
                    log.carried_debt != carried_debt
                    or effective_valid != log.valid_solved_count
                    or effective_total != log.total_ac_count
                    or log.status != expected_status
                    or (log.is_rest_day and (log.missed_count != 0 or log.next_day_debt != carried_debt))
                    or (not log.is_rest_day and log.status == "rest")
                )
                if needs_update:
                    _apply_past_day_outcome(log, cfg, carried_debt, effective_valid, effective_total)

            if log.status == "completed":
                streak += 1
                best_streak = max(best_streak, streak)
            elif log.status == "penalized":
                streak = 0
            carried_debt = log.next_day_debt
        else:
            # Today (live)
            log.base_target = cfg.base_target
            log.carried_debt = carried_debt
            log.effective_target = cfg.base_target + carried_debt
            log.valid_solved_count = valid_solved
            log.total_ac_count = total_ac
            if log.is_rest_day:
                log.status = "rest"
                log.missed_count = 0
            else:
                log.missed_count = max(0, log.effective_target - valid_solved)
                log.status = "completed" if log.missed_count == 0 else "pending"

        cursor += timedelta(days=1)

    today_log = logs_by_date[today]
    effective_streak = streak + (1 if today_log.status == "completed" else 0)
    cfg.current_streak = effective_streak
    cfg.best_streak = max(best_streak, effective_streak)
    db.commit()

    today_items = first_ac_map.get(today, [])
    remaining = max(0, today_log.effective_target - today_log.valid_solved_count)
    projected_penalty = math.ceil(remaining * cfg.penalty_multiplier) if remaining > 0 else 0
    if cfg.max_debt_cap is not None:
        projected_penalty = min(cfg.max_debt_cap, projected_penalty)

    return {
        "date": today.isoformat(),
        "timezone": user.timezone,
        "base_target": today_log.base_target,
        "carried_debt": today_log.carried_debt,
        "effective_target": today_log.effective_target,
        "valid_solved": today_log.valid_solved_count,
        "total_ac_today": today_log.total_ac_count,
        "remaining": remaining,
        "projected_tomorrow_debt": 0 if today_log.is_rest_day else projected_penalty,
        "status": today_log.status,
        "is_rest_day": today_log.is_rest_day,
        "current_streak": cfg.current_streak,
        "best_streak": cfg.best_streak,
        "config": {
            "base_target": cfg.base_target,
            "min_rating_cf": cfg.min_rating_cf,
            "min_rating_atcoder": cfg.min_rating_atcoder,
            "allow_leetcode_medium_plus": cfg.allow_leetcode_medium_plus,
            "allow_vnoj_any": cfg.allow_vnoj_any,
            "penalty_multiplier": cfg.penalty_multiplier,
            "max_debt_cap": cfg.max_debt_cap,
        },
        "today_problems": today_items,
    }


def build_activity_heatmap(db: Session, user: User, days: int = 365) -> list[dict[str, Any]]:
    tz = _user_tz(user)
    today = datetime.now(tz).date()
    start = today - timedelta(days=days - 1)
    cutoff_utc = datetime.combine(start, datetime.min.time(), tzinfo=tz).astimezone(timezone.utc)

    subs = db.scalars(
        select(Submission).where(Submission.user_id == user.id, Submission.submitted_at >= cutoff_utc)
    ).all()

    counts: dict[date, dict[str, int]] = defaultdict(lambda: {"submissions": 0, "ac": 0})
    for s in subs:
        dt_utc = ensure_utc(s.submitted_at) or datetime.now(timezone.utc)
        d = dt_utc.astimezone(tz).date()
        counts[d]["submissions"] += 1
        if s.verdict == "AC":
            counts[d]["ac"] += 1

    out: list[dict[str, Any]] = []
    cur = start
    while cur <= today:
        c = counts.get(cur)
        ac = c["ac"] if c else 0
        total = c["submissions"] if c else 0
        level = 0 if ac == 0 else 1 if ac == 1 else 2 if ac <= 3 else 3 if ac <= 5 else 4
        out.append({"date": cur.isoformat(), "ac": ac, "submissions": total, "level": level})
        cur += timedelta(days=1)
    return out
