from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(32), default="user")
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Ho_Chi_Minh")
    theme_pref: Mapped[str] = mapped_column(String(16), default="light")
    esports_elo: Mapped[int] = mapped_column(Integer, default=1200)
    esports_wins: Mapped[int] = mapped_column(Integer, default=0)
    esports_losses: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    handles: Mapped[list["LinkedHandle"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    daily_config: Mapped["DailyGoalConfig | None"] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )


class LinkedHandle(Base):
    __tablename__ = "linked_handles"
    __table_args__ = (UniqueConstraint("user_id", "platform", name="uq_user_platform"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    platform: Mapped[str] = mapped_column(String(32), index=True)  # codeforces, atcoder, leetcode, vnoj
    handle: Mapped[str] = mapped_column(String(128))
    current_rating: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_rating: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rank_title: Mapped[str | None] = mapped_column(String(64), nullable=True)
    avatar_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_sync_status: Mapped[str | None] = mapped_column(String(32), default="pending")
    last_sync_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    session_cookie: Mapped[str | None] = mapped_column(Text, nullable=True)

    user: Mapped["User"] = relationship(back_populates="handles")


class RemoteSubmitJob(Base):
    __tablename__ = "remote_submit_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    virtual_session_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    relay_provider: Mapped[str] = mapped_column(String(32), default="vjudge")  # vjudge, codeforces, vnoj
    target_oj: Mapped[str] = mapped_column(String(32))
    problem_code: Mapped[str] = mapped_column(String(128))
    language_id: Mapped[str] = mapped_column(String(64))
    source_code: Mapped[str] = mapped_column(Text)
    remote_run_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(32), default="QUEUED")  # QUEUED, JUDGING, AC, WA, TLE, MLE, RTE, CE, ERROR
    raw_status: Mapped[str | None] = mapped_column(String(128), nullable=True)
    runtime_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    memory_kb: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Problem(Base):
    __tablename__ = "problems"
    __table_args__ = (UniqueConstraint("platform", "external_id", name="uq_platform_external_problem"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    platform: Mapped[str] = mapped_column(String(32), index=True)
    external_id: Mapped[str] = mapped_column(String(128), index=True)
    contest_id: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    problem_index: Mapped[str | None] = mapped_column(String(32), nullable=True)
    title: Mapped[str] = mapped_column(String(512))
    url: Mapped[str] = mapped_column(String(512))
    rating: Mapped[int | None] = mapped_column(Integer, index=True, nullable=True)
    tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    canonical_topics: Mapped[list[str]] = mapped_column(JSON, default=list)
    solved_count_global: Mapped[int | None] = mapped_column(Integer, nullable=True)
    statement_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    statement_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Submission(Base):
    __tablename__ = "submissions"
    __table_args__ = (UniqueConstraint("user_id", "platform", "external_sub_id", name="uq_user_platform_sub"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    platform: Mapped[str] = mapped_column(String(32), index=True)
    external_sub_id: Mapped[str] = mapped_column(String(128))
    problem_id: Mapped[int] = mapped_column(ForeignKey("problems.id", ondelete="CASCADE"), index=True)
    verdict: Mapped[str] = mapped_column(String(32), index=True)  # AC, WA, TLE, MLE, RTE, CE, OTHER
    raw_verdict: Mapped[str | None] = mapped_column(String(64), nullable=True)
    language: Mapped[str | None] = mapped_column(String(64), nullable=True)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    contest_external_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    participant_type: Mapped[str] = mapped_column(String(32), default="PRACTICE")  # CONTESTANT, VIRTUAL, PRACTICE, MANUAL
    is_manual_override: Mapped[bool] = mapped_column(Boolean, default=False)

    problem: Mapped["Problem"] = relationship()


class TopicCategory(Base):
    __tablename__ = "topic_categories"

    slug: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    name_vi: Mapped[str] = mapped_column(String(128))
    level: Mapped[str] = mapped_column(String(32))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    raw_tags: Mapped[list[str]] = mapped_column(JSON, default=list)


class TopicArticle(Base):
    __tablename__ = "topic_articles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    topic_slug: Mapped[str] = mapped_column(ForeignKey("topic_categories.slug", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(255))
    url: Mapped[str] = mapped_column(String(512))
    source: Mapped[str] = mapped_column(String(32))  # vnoi_wiki, cp_algos, usaco_guide, cf_edu, custom
    language: Mapped[str] = mapped_column(String(8), default="vi")
    difficulty: Mapped[int] = mapped_column(Integer, default=1)
    is_curated: Mapped[bool] = mapped_column(Boolean, default=True)


class TopicMasterySnapshot(Base):
    __tablename__ = "topic_mastery_snapshots"
    __table_args__ = (UniqueConstraint("user_id", "topic_slug", name="uq_user_topic_mastery"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    topic_slug: Mapped[str] = mapped_column(ForeignKey("topic_categories.slug", ondelete="CASCADE"), index=True)
    ability_estimate: Mapped[float] = mapped_column(Float, default=1000.0)
    heat_score: Mapped[float] = mapped_column(Float, default=0.0)
    solved_count: Mapped[int] = mapped_column(Integer, default=0)
    attempted_count: Mapped[int] = mapped_column(Integer, default=0)
    wa_rate: Mapped[float] = mapped_column(Float, default=0.0)
    tle_rate: Mapped[float] = mapped_column(Float, default=0.0)
    avg_attempts_to_ac: Mapped[float] = mapped_column(Float, default=1.0)
    last_practiced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    diagnosis: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DailyGoalConfig(Base):
    __tablename__ = "daily_goal_configs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    base_target: Mapped[int] = mapped_column(Integer, default=3)
    min_rating_cf: Mapped[int] = mapped_column(Integer, default=1000)
    min_rating_atcoder: Mapped[int] = mapped_column(Integer, default=400)
    allow_leetcode_medium_plus: Mapped[bool] = mapped_column(Boolean, default=True)
    allow_vnoj_any: Mapped[bool] = mapped_column(Boolean, default=True)
    penalty_multiplier: Mapped[float] = mapped_column(Float, default=2.0)
    max_debt_cap: Mapped[int | None] = mapped_column(Integer, default=20, nullable=True)
    current_streak: Mapped[int] = mapped_column(Integer, default=0)
    best_streak: Mapped[int] = mapped_column(Integer, default=0)
    streak_freezes: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    user: Mapped["User"] = relationship(back_populates="daily_config")


class DailyGoalLog(Base):
    __tablename__ = "daily_goal_logs"
    __table_args__ = (UniqueConstraint("user_id", "goal_date", name="uq_user_goal_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    goal_date: Mapped[date] = mapped_column(Date, index=True)
    base_target: Mapped[int] = mapped_column(Integer)
    carried_debt: Mapped[int] = mapped_column(Integer, default=0)
    effective_target: Mapped[int] = mapped_column(Integer)
    valid_solved_count: Mapped[int] = mapped_column(Integer, default=0)
    total_ac_count: Mapped[int] = mapped_column(Integer, default=0)
    missed_count: Mapped[int] = mapped_column(Integer, default=0)
    next_day_debt: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(24), default="pending")  # pending, completed, penalized, rest
    is_rest_day: Mapped[bool] = mapped_column(Boolean, default=False)
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ContestCalendar(Base):
    __tablename__ = "contest_calendar"
    __table_args__ = (UniqueConstraint("platform", "external_id", name="uq_contest_platform_ext"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    platform: Mapped[str] = mapped_column(String(32), index=True)
    external_id: Mapped[str] = mapped_column(String(128))
    name: Mapped[str] = mapped_column(String(512))
    url: Mapped[str] = mapped_column(String(512))
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    duration_seconds: Mapped[int] = mapped_column(Integer)
    category: Mapped[str | None] = mapped_column(String(64), nullable=True)
    phase: Mapped[str] = mapped_column(String(32), default="BEFORE")
    is_bookmarked_by: Mapped[list[int]] = mapped_column(JSON, default=list)


class VirtualSession(Base):
    __tablename__ = "virtual_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    creator_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    mode: Mapped[str] = mapped_column(String(32))  # mashup, cf_virtual, icpc_virtual
    title: Mapped[str] = mapped_column(String(255))
    source_contest_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    scoring_rule: Mapped[str] = mapped_column(String(16), default="icpc")  # icpc, cf
    duration_seconds: Mapped[int] = mapped_column(Integer, default=7200)
    freeze_seconds_before_end: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(24), default="RUNNING")  # RUNNING, FINISHED
    problem_list: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    team_handles: Mapped[dict[str, list[str]]] = mapped_column(JSON, default=dict)
    ghost_standings: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    result_snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class MistakeNote(Base):
    __tablename__ = "mistake_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    problem_id: Mapped[int] = mapped_column(ForeignKey("problems.id", ondelete="CASCADE"), index=True)
    mistake_tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    note_md: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    problem: Mapped["Problem"] = relationship()


class EsportsMatch(Base):
    __tablename__ = "esports_matches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    creator_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    share_code: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(255))
    format: Mapped[str] = mapped_column(String(24), default="lockout")  # lockout, tug_of_war
    opponent_type: Mapped[str] = mapped_column(String(24), default="ghost_pacer")  # ghost_pacer, live_handles
    home_name: Mapped[str] = mapped_column(String(120))
    away_name: Mapped[str] = mapped_column(String(120))
    home_handles: Mapped[dict[str, list[str]]] = mapped_column(JSON, default=dict)
    away_handles: Mapped[dict[str, list[str]]] = mapped_column(JSON, default=dict)
    away_target_rating: Mapped[int] = mapped_column(Integer, default=1500)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=1800)
    has_draft: Mapped[bool] = mapped_column(Boolean, default=True)
    status: Mapped[str] = mapped_column(String(24), default="DRAFTING")  # DRAFTING, RUNNING, FINISHED
    draft_state: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    problem_list: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    events: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    timeline: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    elo_settled: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
