from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters import atcoder, clist, codeforces, leetcode, vnoj
from app.adapters.base import NormalizedContest
from app.cache import cache
from app.db import ensure_utc
from app.models import ContestCalendar


def refresh_contests_calendar(db: Session, force: bool = False) -> dict[str, Any]:
    if not force and cache.get_json("contests:refreshed"):
        return {"status": "cached"}

    collected: list[NormalizedContest] = []
    errors: dict[str, str] = {}

    for name, fn in [
        ("codeforces", lambda: [c for c in codeforces.fetch_contests(include_gym=False) if c.phase in {"BEFORE", "CODING"}]),
        ("atcoder", atcoder.fetch_upcoming_contests),
        ("leetcode", leetcode.fetch_upcoming_contests),
        ("vnoj", vnoj.fetch_contests),
        ("clist", clist.fetch_upcoming_from_clist),
    ]:
        try:
            collected.extend(fn())
        except Exception as exc:
            errors[name] = str(exc)

    upserted = 0
    for c in collected:
        existing = db.scalar(
            select(ContestCalendar).where(
                ContestCalendar.platform == c.platform,
                ContestCalendar.external_id == c.external_id,
            )
        )
        if existing is None:
            db.add(
                ContestCalendar(
                    platform=c.platform,
                    external_id=c.external_id,
                    name=c.name[:512],
                    url=c.url[:512],
                    start_time=ensure_utc(c.start_time) or datetime.now(timezone.utc),
                    end_time=ensure_utc(c.end_time) or datetime.now(timezone.utc),
                    duration_seconds=c.duration_seconds,
                    category=c.category,
                    phase=c.phase,
                )
            )
            upserted += 1
        else:
            existing.name = c.name[:512]
            existing.url = c.url[:512]
            existing.start_time = ensure_utc(c.start_time) or existing.start_time
            existing.end_time = ensure_utc(c.end_time) or existing.end_time
            existing.duration_seconds = c.duration_seconds
            existing.category = c.category
            existing.phase = c.phase

    db.commit()
    cache.set_json("contests:refreshed", {"ts": datetime.now(timezone.utc).isoformat()}, ttl_seconds=900)
    return {"status": "ok", "fetched": len(collected), "inserted": upserted, "errors": errors}


def build_ics_content(contest: ContestCalendar) -> str:
    start = ensure_utc(contest.start_time) or datetime.now(timezone.utc)
    end = ensure_utc(contest.end_time) or datetime.now(timezone.utc)
    dt_fmt = "%Y%m%dT%H%M%SZ"
    return "\r\n".join(
        [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//FCPC Training System//Contest Calendar//EN",
            "BEGIN:VEVENT",
            f"UID:{contest.platform}-{contest.external_id}@fcpc-training",
            f"DTSTAMP:{datetime.now(timezone.utc).strftime(dt_fmt)}",
            f"DTSTART:{start.strftime(dt_fmt)}",
            f"DTEND:{end.strftime(dt_fmt)}",
            f"SUMMARY:[{contest.platform.upper()}] {contest.name}",
            f"DESCRIPTION:Link: {contest.url}",
            f"URL:{contest.url}",
            "END:VEVENT",
            "END:VCALENDAR",
        ]
    )
