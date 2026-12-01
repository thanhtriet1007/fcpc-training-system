from datetime import date, datetime
from typing import Any
from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_.-]+$")
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    display_name: str | None = None
    timezone: str = "Asia/Ho_Chi_Minh"


class LoginRequest(BaseModel):
    identifier: str  # username or email
    password: str


class HandleItem(BaseModel):
    platform: str
    handle: str
    session_cookie: str | None = None


class UpdateHandlesRequest(BaseModel):
    handles: list[HandleItem]


class RemoteSubmitRequest(BaseModel):
    target_oj: str  # codeforces, atcoder, vnoj, uva, spoj, etc.
    problem_code: str  # e.g. 4A, 1950C, abc350_d, qbmax
    problem_title: str | None = None
    problem_url: str | None = None
    language_id: str
    source_code: str = Field(min_length=1, max_length=65536)
    relay_provider: str = "vjudge"  # vjudge, vnoj_direct
    open_code: bool = False
    virtual_session_id: int | None = None


class VjudgeLoginRequest(BaseModel):
    username: str
    password: str
    session_cookie: str | None = None  # optional JSESSIONID cookie from browser if CF/Turnstile enabled


class SessionSyncRequest(BaseModel):
    vjudge_cookie: str | None = None
    vjudge_username: str | None = None
    vnoj_cookie: str | None = None


class UpdatePreferencesRequest(BaseModel):
    display_name: str | None = None
    timezone: str | None = None
    theme_pref: str | None = None


class UserOut(BaseModel):
    id: int
    username: str
    email: str
    display_name: str
    role: str
    timezone: str
    theme_pref: str
    handles: list[dict[str, Any]] = []


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ManualSubmissionRequest(BaseModel):
    platform: str = "vnoj"
    external_id: str
    title: str
    url: str | None = None
    verdict: str = "AC"
    rating: int | None = None
    tags: list[str] = []
    submitted_at: datetime | None = None


class DailyGoalConfigUpdate(BaseModel):
    base_target: int = Field(ge=1, le=30)
    min_rating_cf: int = Field(ge=0, le=3500)
    min_rating_atcoder: int = Field(ge=0, le=3500)
    allow_leetcode_medium_plus: bool = True
    allow_vnoj_any: bool = True
    penalty_multiplier: float = Field(ge=1.0, le=5.0)
    max_debt_cap: int | None = Field(default=20, ge=0, le=100)


class TopicArticleCreate(BaseModel):
    title: str = Field(min_length=2, max_length=255)
    url: str = Field(min_length=5, max_length=512)
    language: str = "vi"
    difficulty: int = Field(default=2, ge=1, le=5)


class MistakeNoteCreate(BaseModel):
    problem_id: int
    mistake_tags: list[str] = []
    note_md: str = Field(min_length=1, max_length=4000)


class MashupCreateRequest(BaseModel):
    title: str = "Custom Mashup"
    duration_minutes: int = Field(default=120, ge=15, le=480)
    problem_ratings: list[int] = Field(default=[1100, 1300, 1500, 1700], min_length=1, max_length=12)
    platforms: list[str] = ["codeforces", "atcoder"]
    topics: list[str] = []
    team_handles: dict[str, list[str]] = {}
    scoring_rule: str = "icpc"


class CfVirtualCreateRequest(BaseModel):
    contest_id: int
    title: str | None = None
    team_handles: dict[str, list[str]] = {}
    scoring_rule: str | None = None


class IcpcVirtualCreateRequest(BaseModel):
    title: str = "ICPC Virtual Practice"
    source_contest_id: str | None = None  # optional CF gym contest ID
    duration_minutes: int = Field(default=300, ge=30, le=600)
    freeze_minutes_before_end: int = Field(default=60, ge=0, le=120)
    team_handles: dict[str, list[str]] = {}
    custom_problems: list[dict[str, Any]] = []


class EsportsMatchCreateRequest(BaseModel):
    title: str | None = None
    format: str = "lockout"  # lockout, tug_of_war
    opponent_type: str = "ghost_pacer"  # ghost_pacer, live_handles
    home_name: str | None = None
    away_name: str | None = None
    home_handles: dict[str, list[str]] = {}
    away_handles: dict[str, list[str]] = {}
    away_target_rating: int = Field(default=1500, ge=800, le=2800)
    duration_minutes: int = Field(default=30, ge=10, le=120)
    rating_min: int = Field(default=900, ge=800, le=3000)
    rating_max: int = Field(default=1900, ge=800, le=3500)
    problem_count: int = Field(default=5, ge=3, le=7)
    platforms: list[str] = ["codeforces", "atcoder"]
    has_draft: bool = True


class EsportsDraftActionRequest(BaseModel):
    action: str  # "ban", "pick", "ace", "auto_complete"
    problem_key: str | None = None  # "platform:external_id"
