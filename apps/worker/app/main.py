from datetime import datetime, timezone
from contextlib import asynccontextmanager
from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import inspect, select, text

from app.adapters import vjudge
from app.config import settings
from app.db import Base, SessionLocal, engine
from app.models import LinkedHandle, User
from app.routers import analytics, arena, auth, contests, esports, goals, submit, sync, topics
from app.seed import seed_taxonomy_and_articles
from app.services.contest_calendar_service import refresh_contests_calendar
from app.services.daily_goal_service import reconcile_daily_goals
from app.services.sync_service import sync_single_handle


def _ensure_schema_migrations() -> None:
    insp = inspect(engine)
    if insp.has_table("linked_handles"):
        cols = {c["name"] for c in insp.get_columns("linked_handles")}
        if "session_cookie" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE linked_handles ADD COLUMN session_cookie TEXT"))

    if insp.has_table("problems"):
        p_cols = {c["name"] for c in insp.get_columns("problems")}
        dt_type = "TIMESTAMP WITH TIME ZONE" if engine.dialect.name == "postgresql" else "DATETIME"
        with engine.begin() as conn:
            if "statement_json" not in p_cols:
                conn.execute(text("ALTER TABLE problems ADD COLUMN statement_json JSON"))
            if "statement_updated_at" not in p_cols:
                conn.execute(text(f"ALTER TABLE problems ADD COLUMN statement_updated_at {dt_type}"))

    if insp.has_table("users"):
        u_cols = {c["name"] for c in insp.get_columns("users")}
        with engine.begin() as conn:
            if "esports_elo" not in u_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN esports_elo INTEGER DEFAULT 1200"))
            if "esports_wins" not in u_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN esports_wins INTEGER DEFAULT 0"))
            if "esports_losses" not in u_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN esports_losses INTEGER DEFAULT 0"))


def _scheduled_background_tick() -> None:
    db = SessionLocal()
    try:
        refresh_contests_calendar(db, force=False)
        users = db.scalars(select(User)).all()
        for user in users:
            handles = db.scalars(select(LinkedHandle).where(LinkedHandle.user_id == user.id)).all()
            for lh in handles:
                sync_single_handle(db, lh)
            reconcile_daily_goals(db, user)
    except Exception:
        pass
    finally:
        db.close()


def _scheduled_session_keepalive() -> None:
    db = SessionLocal()
    try:
        handles = db.scalars(
            select(LinkedHandle).where(
                LinkedHandle.platform == "vjudge",
                LinkedHandle.session_cookie.is_not(None),
            )
        ).all()
        for lh in handles:
            if not lh.session_cookie:
                continue
            res = vjudge.keepalive_vjudge_session(lh.session_cookie)
            if res.get("updated_cookie"):
                lh.session_cookie = res["updated_cookie"]
            lh.last_sync_status = "ok" if res.get("session_valid") else "expired"
            lh.last_sync_error = None if res.get("session_valid") else "VJudge session expired"
            lh.last_synced_at = datetime.now(timezone.utc)
        db.commit()
    except Exception:
        pass
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_schema_migrations()
    db = SessionLocal()
    try:
        seed_taxonomy_and_articles(db)
    finally:
        db.close()

    scheduler = BackgroundScheduler()
    scheduler.add_job(_scheduled_background_tick, "interval", minutes=30, id="periodic_sync")
    scheduler.add_job(_scheduled_session_keepalive, "interval", minutes=15, id="session_keepalive")
    scheduler.start()
    try:
        yield
    finally:
        scheduler.shutdown(wait=False)


app = FastAPI(
    title="FCPC Training System Worker API",
    version="1.0.0",
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"^(chrome|moz|edge)-extension://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(sync.router)
app.include_router(topics.router)
app.include_router(contests.router)
app.include_router(goals.router)
app.include_router(analytics.router)
app.include_router(arena.router)
app.include_router(esports.router)
app.include_router(submit.router)


@app.exception_handler(Exception)
async def unhandled_exception_handler(_: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": f"Internal server error: {exc}"})


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "fcpc-worker"}
