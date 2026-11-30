from dataclasses import dataclass, field
from datetime import datetime


@dataclass
class NormalizedProfile:
    platform: str
    handle: str
    current_rating: int | None = None
    max_rating: int | None = None
    rank_title: str | None = None
    avatar_url: str | None = None


@dataclass
class NormalizedProblem:
    platform: str
    external_id: str
    title: str
    url: str
    contest_id: str | None = None
    problem_index: str | None = None
    rating: int | None = None
    tags: list[str] = field(default_factory=list)
    solved_count_global: int | None = None


@dataclass
class NormalizedSubmission:
    platform: str
    external_sub_id: str
    problem: NormalizedProblem
    verdict: str  # AC, WA, TLE, MLE, RTE, CE, OTHER
    raw_verdict: str
    submitted_at: datetime
    language: str | None = None
    contest_external_id: str | None = None
    participant_type: str = "PRACTICE"


@dataclass
class NormalizedContest:
    platform: str
    external_id: str
    name: str
    url: str
    start_time: datetime
    end_time: datetime
    duration_seconds: int
    category: str | None = None
    phase: str = "BEFORE"


def normalize_verdict(raw: str | None) -> str:
    if not raw:
        return "OTHER"
    val = raw.strip().upper()
    if val in {"OK", "AC", "ACCEPTED"}:
        return "AC"
    if "WRONG" in val or val == "WA":
        return "WA"
    if "TIME" in val or val == "TLE":
        return "TLE"
    if "MEMORY" in val or val == "MLE":
        return "MLE"
    if "RUNTIME" in val or val in {"RTE", "RE"}:
        return "RTE"
    if "COMPIL" in val or val == "CE":
        return "CE"
    return "OTHER"
