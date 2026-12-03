from datetime import datetime, timedelta, timezone
import math
import random
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters import atcoder, codeforces, vnoj
from app.adapters.base import NormalizedSubmission
from app.arena.virtual_engine import _collect_solved_keys, _merge_default_handles
from app.db import ensure_utc
from app.models import EsportsMatch, Problem, Submission, TopicMasterySnapshot, User
from app.services.sync_service import ensure_catalog_seeded

ARCHETYPE_MAP: dict[str, str] = {
    "dynamic-programming": "DP",
    "graphs-trees": "GRAPH",
    "data-structures": "DS",
    "math-number-theory": "MATH",
    "strings": "STR",
    "greedy": "GREEDY",
    "binary-search": "BSEARCH",
    "implementation-basics": "IMPL",
    "geometry": "GEOM",
    "bitmasks": "BITS",
    "constructive-algorithms": "CONSTRUCTIVE",
    "combinatorics": "COMB",
}


def _problem_archetype(p: Problem) -> str:
    for slug in (p.canonical_topics or []):
        if slug in ARCHETYPE_MAP:
            return ARCHETYPE_MAP[slug]
    for t in (p.tags or []):
        tl = str(t).lower()
        if "dp" in tl:
            return "DP"
        if "graph" in tl or "tree" in tl:
            return "GRAPH"
        if "data structure" in tl or "segment" in tl:
            return "DS"
        if "math" in tl or "number" in tl:
            return "MATH"
        if "greedy" in tl:
            return "GREEDY"
        if "string" in tl:
            return "STR"
    return "GENERAL"


def _make_share_code(rng: random.Random) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "FCPC-" + "".join(rng.choice(alphabet) for _ in range(4))


def _serialize_candidate(p: Problem, points: int) -> dict[str, Any]:
    return {
        "key": f"{p.platform}:{p.external_id}",
        "platform": p.platform,
        "external_id": p.external_id,
        "title": p.title,
        "url": p.url,
        "rating": p.rating,
        "tags": p.tags or [],
        "canonical_topics": p.canonical_topics or [],
        "archetype": _problem_archetype(p),
        "points": points,
    }


def _build_draft_queue(pool_len: int, active_count: int) -> list[dict[str, str]]:
    queue: list[dict[str, str]] = []
    ban_pairs = min(2, max(0, (pool_len - active_count) // 2))
    for _ in range(ban_pairs):
        queue.append({"action": "ban", "side": "home"})
        queue.append({"action": "ban", "side": "away"})

    pick_order = ["home", "away"]
    for i in range(active_count):
        # Snake draft: H, A, A, H, H...
        pair_idx = i // 2
        side = pick_order[i % 2] if pair_idx % 2 == 0 else pick_order[1 - (i % 2)]
        queue.append({"action": "pick", "side": side})

    queue.append({"action": "ace", "side": "home"})
    queue.append({"action": "ace", "side": "away"})
    return queue


def build_esports_pool(
    db: Session,
    user: User,
    *,
    platforms: list[str],
    rating_min: int,
    rating_max: int,
    pool_size: int,
    home_handles: dict[str, list[str]],
    away_handles: dict[str, list[str]],
) -> list[dict[str, Any]]:
    ensure_catalog_seeded(db)
    merged_excl: dict[str, list[str]] = {}
    for src in (home_handles or {}, away_handles or {}):
        for k, vals in src.items():
            merged_excl.setdefault(k, []).extend(vals)
    excluded = _collect_solved_keys(db, user, merged_excl)

    pool = db.scalars(
        select(Problem).where(Problem.platform.in_(platforms), Problem.rating.is_not(None))
    ).all()

    r_lo = min(rating_min, rating_max)
    r_hi = max(rating_min, rating_max)
    step = (r_hi - r_lo) / max(1, pool_size - 1)
    targets = [int(r_lo + i * step) for i in range(pool_size)]

    chosen: list[Problem] = []
    used_ids: set[int] = set()
    used_archetypes: set[str] = set()

    for target_r in targets:
        pick: Problem | None = None
        for tol in (100, 220, 400, 800):
            cands = [
                p
                for p in pool
                if p.id not in used_ids
                and (p.platform, p.external_id) not in excluded
                and p.rating is not None
                and abs(p.rating - target_r) <= tol
            ]
            if cands:
                diverse = [p for p in cands if _problem_archetype(p) not in used_archetypes]
                pool_slice = (diverse or cands)[:40]
                pick = random.choice(pool_slice)
                break
        if pick is None:
            fallback = [p for p in pool if p.id not in used_ids]
            if fallback:
                pick = random.choice(fallback[:40])
        if pick is not None:
            used_ids.add(pick.id)
            used_archetypes.add(_problem_archetype(pick))
            chosen.append(pick)

    if len(chosen) < 3:
        raise RuntimeError("Không tìm thấy đủ bài phù hợp cho Esports Match. Hãy mở rộng khoảng rating hoặc nền tảng.")

    chosen.sort(key=lambda x: x.rating or 1000)
    return [_serialize_candidate(p, (i + 1) * 100) for i, p in enumerate(chosen)]


def _generate_ghost_script(
    match_id: int,
    problems: list[dict[str, Any]],
    duration_seconds: int,
    target_rating: int,
    away_ace_key: str | None,
) -> list[dict[str, Any]]:
    """Generate deterministic, realistic solve/WA timestamps for Ghost Pacer opponent."""
    rng = random.Random(match_id * 7919 + target_rating)
    script: list[dict[str, Any]] = []
    n = len(problems)

    for idx, prob in enumerate(problems):
        pr = int(prob.get("rating") or 1200)
        is_ace = prob["key"] == away_ace_key
        effective_rating = target_rating + (140 if is_ace else 0)
        # 1-PL Rasch solve probability during the match window
        prob_ac = 1.0 / (1.0 + 10.0 ** ((pr - effective_rating) / 380.0))
        # Clamp for exciting matches (neither guaranteed 100% sweep nor 0%)
        prob_ac = max(0.18, min(0.92, prob_ac))

        base_window = max(120, duration_seconds - 90)
        # Order factor: easier problems attempted earlier
        slot_frac = (idx + 0.4) / max(1, n)
        ac_sec = int(base_window * min(0.94, max(0.08, slot_frac * (0.65 + rng.random() * 0.5))))

        # Maybe 1 WA attempt before solving or giving up
        will_wa = rng.random() < (0.45 if pr >= target_rating - 100 else 0.15)
        if will_wa:
            wa_sec = max(45, int(ac_sec * rng.uniform(0.45, 0.78)))
            script.append(
                {
                    "offset_sec": wa_sec,
                    "platform": prob["platform"],
                    "external_id": prob["external_id"],
                    "verdict": "TLE" if rng.random() < 0.25 else "WA",
                }
            )

        if rng.random() < prob_ac:
            script.append(
                {
                    "offset_sec": max(60, ac_sec),
                    "platform": prob["platform"],
                    "external_id": prob["external_id"],
                    "verdict": "AC",
                }
            )

    script.sort(key=lambda x: x["offset_sec"])
    return script


def _kickoff_match(db: Session, user: User, match: EsportsMatch) -> None:
    ds = dict(match.draft_state or {})
    pool_by_key = {c["key"]: c for c in (ds.get("pool") or [])}
    picked_keys: list[str] = list(ds.get("picks") or [])
    if not picked_keys:
        target_n = int(ds.get("active_count") or 5)
        banned = set(ds.get("bans") or [])
        remaining = [c["key"] for c in (ds.get("pool") or []) if c["key"] not in banned]
        picked_keys = remaining[:target_n]

    active_probs = [dict(pool_by_key[k]) for k in picked_keys if k in pool_by_key]
    active_probs.sort(key=lambda x: x.get("rating") or 1000)

    home_ace = ds.get("home_ace")
    away_ace = ds.get("away_ace")
    for i, prob in enumerate(active_probs):
        prob["index"] = chr(ord("A") + i)
        prob["points"] = (i + 1) * 100
        prob["home_ace"] = prob["key"] == home_ace
        prob["away_ace"] = prob["key"] == away_ace

    now = datetime.now(timezone.utc)
    match.problem_list = active_probs
    match.status = "RUNNING"
    match.started_at = now
    match.ends_at = now + timedelta(seconds=match.duration_seconds)

    if match.opponent_type == "ghost_pacer":
        ds["ghost_script"] = _generate_ghost_script(
            match.id,
            active_probs,
            match.duration_seconds,
            match.away_target_rating,
            away_ace,
        )
    match.draft_state = ds
    match.events = [
        {
            "minute": 0,
            "second": 0,
            "side": "neutral",
            "kind": "KICKOFF",
            "text": f"Giao bóng! {match.home_name} đối đầu {match.away_name} trong trận {match.format.upper()} ({len(active_probs)} bài).",
        }
    ]
    match.timeline = [{"minute": 0, "home_pts": 0, "away_pts": 0, "win_prob": 50, "territory": 50}]
    db.commit()
    sync_esports_match(db, user, match)


def create_esports_match(
    db: Session,
    user: User,
    *,
    title: str | None,
    fmt: str,
    opponent_type: str,
    home_name: str | None,
    away_name: str | None,
    home_handles: dict[str, list[str]],
    away_handles: dict[str, list[str]],
    away_target_rating: int,
    duration_minutes: int,
    rating_min: int,
    rating_max: int,
    problem_count: int,
    platforms: list[str],
    has_draft: bool,
) -> EsportsMatch:
    fmt_norm = fmt.strip().lower()
    if fmt_norm not in {"lockout", "tug_of_war"}:
        fmt_norm = "lockout"
    opp_norm = opponent_type.strip().lower()
    if opp_norm not in {"live_handles", "ghost_pacer"}:
        opp_norm = "ghost_pacer"

    merged_home = _merge_default_handles(db, user, home_handles)
    clean_away = {k: [x.strip() for x in v if x and x.strip()] for k, v in (away_handles or {}).items()}
    if opp_norm == "live_handles" and not any(clean_away.values()):
        raise RuntimeError("Vui lòng nhập ít nhất 1 handle Codeforces/AtCoder/VNOJ của đối thủ.")

    pool_size = min(10, problem_count + 4) if has_draft else problem_count
    pool = build_esports_pool(
        db,
        user,
        platforms=platforms or ["codeforces", "atcoder"],
        rating_min=rating_min,
        rating_max=rating_max,
        pool_size=pool_size,
        home_handles=merged_home,
        away_handles=clean_away,
    )

    h_label = (home_name or user.display_name or user.username).strip()
    if opp_norm == "ghost_pacer":
        a_label = (away_name or f"Ghost Rival ({away_target_rating})").strip()
    else:
        first_h = next((vals[0] for vals in clean_away.values() if vals), "Rival")
        a_label = (away_name or first_h).strip()

    rng = random.Random()
    share_code = _make_share_code(rng)
    while db.scalar(select(EsportsMatch).where(EsportsMatch.share_code == share_code)) is not None:
        share_code = _make_share_code(rng)

    actual_count = min(problem_count, len(pool))
    queue = _build_draft_queue(len(pool), actual_count) if has_draft else []

    match = EsportsMatch(
        creator_user_id=user.id,
        share_code=share_code,
        title=(title or f"{h_label} vs {a_label}").strip(),
        format=fmt_norm,
        opponent_type=opp_norm,
        home_name=h_label,
        away_name=a_label,
        home_handles=merged_home,
        away_handles=clean_away,
        away_target_rating=away_target_rating,
        duration_seconds=duration_minutes * 60,
        has_draft=has_draft,
        status="DRAFTING" if has_draft else "RUNNING",
        draft_state={
            "pool": pool,
            "active_count": actual_count,
            "queue": queue,
            "turn_idx": 0,
            "bans": [],
            "ban_by": {},
            "picks": [],
            "pick_by": {},
            "home_ace": None,
            "away_ace": None,
            "log": [],
        },
        problem_list=[],
        events=[],
        timeline=[],
        snapshot={},
    )
    db.add(match)
    db.commit()
    db.refresh(match)

    if not has_draft:
        ds = dict(match.draft_state or {})
        ds["picks"] = [c["key"] for c in pool[:actual_count]]
        match.draft_state = ds
        _kickoff_match(db, user, match)

    return match


def _pick_ai_draft_candidate(db: Session, user_id: int, ds: dict[str, Any], action: str) -> str | None:
    pool = ds.get("pool") or []
    used = set(ds.get("bans") or []) | set(ds.get("picks") or [])
    if action == "ace":
        picks = ds.get("picks") or []
        cands = [c for c in pool if c["key"] in picks]
        if not cands:
            return None
        # Away favors mid-high rating ace
        cands.sort(key=lambda c: c.get("rating") or 1200, reverse=True)
        return cands[min(1, len(cands) - 1)]["key"]

    avail = [c for c in pool if c["key"] not in used]
    if not avail:
        return None

    mastery_rows = db.scalars(
        select(TopicMasterySnapshot).where(TopicMasterySnapshot.user_id == user_id)
    ).all()
    strongest_topics = {
        m.topic_slug for m in sorted(mastery_rows, key=lambda x: x.ability_estimate, reverse=True)[:3]
    }
    if action == "ban" and strongest_topics:
        targeted = [c for c in avail if strongest_topics & set(c.get("canonical_topics") or [])]
        if targeted:
            return targeted[0]["key"]
    return avail[len(avail) // 2]["key"]


def apply_draft_action(
    db: Session,
    user: User,
    match: EsportsMatch,
    *,
    action: str,
    problem_key: str | None = None,
) -> EsportsMatch:
    if match.status != "DRAFTING":
        return match

    ds = dict(match.draft_state or {})
    queue = list(ds.get("queue") or [])
    turn_idx = int(ds.get("turn_idx") or 0)
    bans = list(ds.get("bans") or [])
    ban_by = dict(ds.get("ban_by") or {})
    picks = list(ds.get("picks") or [])
    pick_by = dict(ds.get("pick_by") or {})
    log = list(ds.get("log") or [])
    pool_keys = {c["key"]: c for c in (ds.get("pool") or [])}

    def execute_step(step_action: str, step_side: str, key: str) -> None:
        nonlocal turn_idx
        title_short = pool_keys[key]["archetype"]
        if step_action == "ban":
            if key in bans or key in picks:
                raise RuntimeError("Bài này đã được ban hoặc pick.")
            bans.append(key)
            ban_by[key] = step_side
            log.append(f"{step_side.upper()} đã CẤM [{title_short}] ({pool_keys[key].get('rating') or '?'})")
        elif step_action == "pick":
            if key in bans or key in picks:
                raise RuntimeError("Bài này đã được ban hoặc pick.")
            picks.append(key)
            pick_by[key] = step_side
            log.append(f"{step_side.upper()} đã CHỌN [{title_short}] ({pool_keys[key].get('rating') or '?'})")
        elif step_action == "ace":
            if key not in picks:
                raise RuntimeError("Chỉ được gắn Ace 1.5x cho bài đã nằm trong danh sách Pick.")
            if step_side == "home":
                ds["home_ace"] = key
            else:
                ds["away_ace"] = key
            log.append(f"{step_side.upper()} gắn thẻ ACE 1.5x lên [{title_short}]")
        turn_idx += 1

    if action == "auto_complete":
        while turn_idx < len(queue):
            step = queue[turn_idx]
            chosen_key = _pick_ai_draft_candidate(db, user.id, {**ds, "bans": bans, "picks": picks}, step["action"])
            if not chosen_key:
                break
            execute_step(step["action"], step["side"], chosen_key)
    else:
        if turn_idx >= len(queue):
            _kickoff_match(db, user, match)
            return match
        step = queue[turn_idx]
        if step["action"] != action:
            raise RuntimeError(f"Hiện tại là lượt '{step['action']}' của {step['side'].upper()}.")
        if not problem_key or problem_key not in pool_keys:
            raise RuntimeError("Problem không hợp lệ trong pool.")
        execute_step(step["action"], step["side"], problem_key)

        # Auto-advance opponent turns when facing Ghost Pacer
        while turn_idx < len(queue) and match.opponent_type == "ghost_pacer" and queue[turn_idx]["side"] == "away":
            next_step = queue[turn_idx]
            ai_key = _pick_ai_draft_candidate(
                db, user.id, {**ds, "bans": bans, "picks": picks}, next_step["action"]
            )
            if not ai_key:
                break
            execute_step(next_step["action"], "away", ai_key)

    ds["turn_idx"] = turn_idx
    ds["bans"] = bans
    ds["ban_by"] = ban_by
    ds["picks"] = picks
    ds["pick_by"] = pick_by
    ds["log"] = log
    match.draft_state = ds
    db.commit()

    if turn_idx >= len(queue):
        _kickoff_match(db, user, match)
    db.refresh(match)
    return match


def _fetch_handles_window(
    handles: dict[str, list[str]],
    start: datetime,
    end: datetime,
) -> list[NormalizedSubmission]:
    collected: list[NormalizedSubmission] = []
    for h in (handles or {}).get("codeforces", []):
        try:
            for s in codeforces.fetch_submissions(h, count=60):
                st = ensure_utc(s.submitted_at)
                if st and start <= st <= end:
                    collected.append(s)
        except Exception:
            pass
    for h in (handles or {}).get("atcoder", []):
        try:
            for s in atcoder.fetch_submissions(h, from_second=int(start.timestamp()) - 10):
                st = ensure_utc(s.submitted_at)
                if st and start <= st <= end:
                    collected.append(s)
        except Exception:
            pass
    for h in (handles or {}).get("vnoj", []):
        try:
            for s in vnoj.fetch_submissions(h, max_pages=1):
                st = ensure_utc(s.submitted_at)
                if st and start <= st <= end:
                    collected.append(s)
        except Exception:
            pass
    return collected


def _settle_elo(db: Session, user: User, match: EsportsMatch, winner: str) -> int:
    if match.elo_settled:
        return 0
    opp_elo = float(match.away_target_rating if match.opponent_type == "ghost_pacer" else 1250)
    expected = 1.0 / (1.0 + 10.0 ** ((opp_elo - float(user.esports_elo)) / 400.0))
    actual = 1.0 if winner == "home" else (0.5 if winner == "draw" else 0.0)
    delta = round(32.0 * (actual - expected))
    user.esports_elo = max(400, int(user.esports_elo) + delta)
    if winner == "home":
        user.esports_wins = int(user.esports_wins) + 1
    elif winner == "away":
        user.esports_losses = int(user.esports_losses) + 1
    match.elo_settled = True
    return delta


def sync_esports_match(db: Session, user: User | None, match: EsportsMatch) -> dict[str, Any]:
    if match.status == "DRAFTING":
        return match.snapshot or {}

    now = datetime.now(timezone.utc)
    start = ensure_utc(match.started_at) or now
    end = ensure_utc(match.ends_at) or now
    elapsed_sec = max(0, min(match.duration_seconds, int((now - start).total_seconds())))
    remaining_sec = max(0, int((end - now).total_seconds()))

    if now >= end and match.status == "RUNNING":
        match.status = "FINISHED"

    # Collect chronological events: (submitted_at, side, platform, ext_id, verdict)
    raw_subs: list[tuple[datetime, str, str, str, str]] = []

    for s in _fetch_handles_window(match.home_handles or {}, start, end):
        raw_subs.append((ensure_utc(s.submitted_at) or now, "home", s.problem.platform, s.problem.external_id, s.verdict))

    # Local FCPC / VJudge remote submissions inside match window
    local_rows = db.scalars(
        select(Submission)
        .where(
            Submission.user_id == match.creator_user_id,
            Submission.submitted_at >= start,
            Submission.submitted_at <= end,
        )
        .order_by(Submission.submitted_at.asc())
    ).all()
    for ms in local_rows:
        p = db.get(Problem, ms.problem_id)
        if p:
            raw_subs.append((ensure_utc(ms.submitted_at) or now, "home", p.platform, p.external_id, ms.verdict))

    # Any simulated demo events stored in draft_state["demo_events"] (never affects real ELO)
    for de in (match.draft_state or {}).get("demo_events") or []:
        ts = start + timedelta(seconds=int(de["offset_sec"]))
        raw_subs.append((ts, de["side"], de["platform"], de["external_id"], de["verdict"]))

    is_demo_match = bool((match.draft_state or {}).get("is_demo"))
    if match.opponent_type == "live_handles":
        for s in _fetch_handles_window(match.away_handles or {}, start, end):
            raw_subs.append((ensure_utc(s.submitted_at) or now, "away", s.problem.platform, s.problem.external_id, s.verdict))
    elif not is_demo_match:
        ghost_script = (match.draft_state or {}).get("ghost_script") or []
        cutoff = now if match.status == "FINISHED" else min(now, end)
        for gs in ghost_script:
            ts = start + timedelta(seconds=int(gs["offset_sec"]))
            if ts <= cutoff:
                raw_subs.append((ts, "away", gs["platform"], gs["external_id"], gs["verdict"]))

    # Deduplicate same-second exact duplicates
    seen_subs: set[tuple[int, str, str, str, str]] = set()
    chronological: list[tuple[datetime, str, str, str, str]] = []
    for ts, side, plat, ext_id, verdict in sorted(raw_subs, key=lambda x: x[0]):
        sig = (int(ts.timestamp()), side, plat, ext_id, verdict)
        if sig in seen_subs:
            continue
        seen_subs.add(sig)
        chronological.append((ts, side, plat, ext_id, verdict))

    prob_states: dict[str, dict[str, Any]] = {}
    for p in (match.problem_list or []):
        prob_states[p["key"]] = {
            "key": p["key"],
            "index": p["index"],
            "platform": p["platform"],
            "external_id": p["external_id"],
            "title": p["title"],
            "url": p["url"],
            "rating": p.get("rating"),
            "archetype": p.get("archetype", "GENERAL"),
            "points": int(p.get("points") or 100),
            "home_ace": bool(p.get("home_ace")),
            "away_ace": bool(p.get("away_ace")),
            "locked_by": None,
            "locked_minute": None,
            "home_solved": False,
            "away_solved": False,
            "home_ac_minute": None,
            "away_ac_minute": None,
            "home_attempts": 0,
            "away_attempts": 0,
        }

    home_pts = 0
    away_pts = 0
    territory = 50.0  # For tug_of_war: 0..100
    total_base_pts = max(1, sum(st["points"] for st in prob_states.values()))
    first_blood_done = False
    prev_leader = "draw"

    events: list[dict[str, Any]] = [
        {
            "minute": 0,
            "second": 0,
            "side": "neutral",
            "kind": "KICKOFF",
            "text": f"Giao bóng! {match.home_name} vs {match.away_name} ({match.format.upper()}, {match.duration_seconds // 60} phút).",
        }
    ]
    timeline: list[dict[str, Any]] = [
        {"minute": 0, "home_pts": 0, "away_pts": 0, "win_prob": 50, "territory": 50}
    ]

    def calc_win_prob(h_p: int, a_p: int, terr: float, sec_elapsed: int) -> int:
        time_progress = max(0.25, sec_elapsed / max(1, match.duration_seconds))
        if match.format == "tug_of_war":
            adv = (terr - 50.0) / 16.0 * (0.6 + 0.6 * time_progress)
        else:
            diff = (h_p - a_p) / max(100.0, total_base_pts * 0.25)
            adv = diff * (0.7 + 0.7 * time_progress)
        prob = 100.0 / (1.0 + math.exp(-adv))
        return max(5, min(95, int(round(prob))))

    for ts, side, plat, ext_id, verdict in chronological:
        key = f"{plat}:{ext_id}"
        st = prob_states.get(key)
        if st is None:
            continue
        sec_off = max(0, int((ts - start).total_seconds()))
        minute = sec_off // 60
        actor_name = match.home_name if side == "home" else match.away_name
        is_ace = bool(st["home_ace"] if side == "home" else st["away_ace"])
        mult = 1.5 if is_ace else 1.0

        if match.format == "lockout":
            if st["locked_by"] is not None:
                continue
            if verdict == "AC":
                pts = int(round(st["points"] * mult))
                st["locked_by"] = side
                st["locked_minute"] = minute
                if side == "home":
                    st["home_solved"] = True
                    st["home_ac_minute"] = minute
                    home_pts += pts
                else:
                    st["away_solved"] = True
                    st["away_ac_minute"] = minute
                    away_pts += pts

                tag = "FIRST BLOOD" if not first_blood_done else "LOCKOUT"
                first_blood_done = True
                ace_txt = " (ACE 1.5x!)" if is_ace else ""
                events.append(
                    {
                        "minute": minute,
                        "second": sec_off,
                        "side": side,
                        "kind": tag,
                        "text": f"{minute:02d}' [{tag}] {actor_name} giải xong bài {st['index']} (+{pts}đ){ace_txt} — khóa đề thành công!",
                    }
                )
            elif verdict != "CE":
                if side == "home":
                    st["home_attempts"] += 1
                    home_pts = max(0, home_pts - 15)
                else:
                    st["away_attempts"] += 1
                    away_pts = max(0, away_pts - 15)
                events.append(
                    {
                        "minute": minute,
                        "second": sec_off,
                        "side": side,
                        "kind": "YELLOW_CARD",
                        "text": f"{minute:02d}' [THẺ VÀNG] {actor_name} dính {verdict} ở bài {st['index']} (-15đ).",
                    }
                )
        else:
            # Tug of War
            already_solved = st["home_solved"] if side == "home" else st["away_solved"]
            if already_solved:
                continue
            if verdict == "AC":
                first_on_prob = not st["home_solved"] and not st["away_solved"]
                pts = int(round(st["points"] * mult))
                shift = (st["points"] / total_base_pts) * 48.0 * mult + (5.0 if first_on_prob else 0.0)
                if side == "home":
                    st["home_solved"] = True
                    st["home_ac_minute"] = minute
                    home_pts += pts
                    territory = min(100.0, territory + shift)
                else:
                    st["away_solved"] = True
                    st["away_ac_minute"] = minute
                    away_pts += pts
                    territory = max(0.0, territory - shift)

                tag = "FIRST BLOOD" if not first_blood_done else "GOAL"
                first_blood_done = True
                events.append(
                    {
                        "minute": minute,
                        "second": sec_off,
                        "side": side,
                        "kind": tag,
                        "text": f"{minute:02d}' [{tag}] {actor_name} ghi điểm bài {st['index']}! Đẩy lãnh thổ {shift:.0f}%.",
                    }
                )
            elif verdict != "CE":
                if side == "home":
                    st["home_attempts"] += 1
                    territory = max(0.0, territory - 3.0)
                else:
                    st["away_attempts"] += 1
                    territory = min(100.0, territory + 3.0)
                events.append(
                    {
                        "minute": minute,
                        "second": sec_off,
                        "side": side,
                        "kind": "YELLOW_CARD",
                        "text": f"{minute:02d}' [PHẢN CÔNG] {actor_name} bị {verdict} bài {st['index']} — mất 3% lãnh thổ.",
                    }
                )

        new_leader = (
            ("home" if territory > 50 else ("away" if territory < 50 else "draw"))
            if match.format == "tug_of_war"
            else ("home" if home_pts > away_pts else ("away" if away_pts > home_pts else "draw"))
        )
        if prev_leader != "draw" and new_leader != "draw" and new_leader != prev_leader:
            events.append(
                {
                    "minute": minute,
                    "second": sec_off,
                    "side": new_leader,
                    "kind": "LEAD_CHANGE",
                    "text": f"{minute:02d}' [LẬT KÈO] {match.home_name if new_leader == 'home' else match.away_name} vươn lên dẫn trước!",
                }
            )
        if new_leader != "draw":
            prev_leader = new_leader

        wp = calc_win_prob(home_pts, away_pts, territory, sec_off)
        timeline.append(
            {
                "minute": minute,
                "home_pts": home_pts,
                "away_pts": away_pts,
                "win_prob": wp,
                "territory": round(territory, 1),
            }
        )

    # Check KO / All-Locked finish
    all_locked = match.format == "lockout" and all(st["locked_by"] is not None for st in prob_states.values())
    ko_territory = match.format == "tug_of_war" and (territory >= 100.0 or territory <= 0.0)
    if (all_locked or ko_territory) and match.status == "RUNNING":
        match.status = "FINISHED"
        match.ends_at = now
        remaining_sec = 0

    current_wp = calc_win_prob(home_pts, away_pts, territory, elapsed_sec)
    cur_min = elapsed_sec // 60
    if timeline[-1]["minute"] < cur_min:
        timeline.append(
            {
                "minute": cur_min,
                "home_pts": home_pts,
                "away_pts": away_pts,
                "win_prob": current_wp,
                "territory": round(territory, 1),
            }
        )

    if match.format == "tug_of_war":
        winner = "home" if territory > 50.1 else ("away" if territory < 49.9 else "draw")
    else:
        winner = "home" if home_pts > away_pts else ("away" if away_pts > home_pts else "draw")

    elo_delta = 0
    is_demo = bool((match.draft_state or {}).get("is_demo"))
    if match.status == "FINISHED":
        owner = user if (user and user.id == match.creator_user_id) else db.get(User, match.creator_user_id)
        if owner is not None and not match.elo_settled:
            if is_demo:
                match.elo_settled = True
                elo_delta = 0
            else:
                elo_delta = _settle_elo(db, owner, match, winner)
        if not any(ev["kind"] == "FULL_TIME" for ev in events):
            win_label = (
                match.home_name
                if winner == "home"
                else (match.away_name if winner == "away" else "Hòa nhau")
            )
            events.append(
                {
                    "minute": cur_min,
                    "second": elapsed_sec,
                    "side": winner if winner != "draw" else "neutral",
                    "kind": "FULL_TIME",
                    "text": f"{cur_min:02d}' [HẾT GIỜ] Kết quả: {win_label} ({home_pts} - {away_pts})!",
                }
            )

    period = "FULL_TIME"
    if match.status == "RUNNING":
        frac = elapsed_sec / max(1, match.duration_seconds)
        if remaining_sec <= 180 or frac >= 0.85:
            period = "CLUTCH_TIME"
        elif frac < 0.5:
            period = "FIRST_HALF"
        else:
            period = "SECOND_HALF"

    snapshot = {
        "home_pts": home_pts,
        "away_pts": away_pts,
        "territory": round(territory, 1),
        "home_win_prob": current_wp,
        "home_solved": sum(1 for st in prob_states.values() if st["home_solved"]),
        "away_solved": sum(1 for st in prob_states.values() if st["away_solved"]),
        "winner": winner,
        "period": period,
        "elapsed_seconds": elapsed_sec,
        "remaining_seconds": remaining_sec,
        "elo_delta": elo_delta if elo_delta else (match.snapshot or {}).get("elo_delta", 0),
        "problem_states": list(prob_states.values()),
    }

    match.events = events
    match.timeline = timeline
    match.snapshot = snapshot
    match.last_checked_at = now
    db.commit()
    db.refresh(match)
    return snapshot


def _build_demo_sequence(match: EsportsMatch) -> list[dict[str, Any]]:
    probs = list(match.problem_list or [])
    if not probs:
        return []
    p = lambda i: probs[min(i, len(probs) - 1)]
    if match.format == "lockout":
        raw = [
            (180, "home", p(0), "AC"),
            (360, "away", p(1), "WA"),
            (480, "away", p(2), "AC"),
            (720, "home", p(3), "WA"),
            (900, "home", p(1), "AC"),
            (1140, "away", p(3), "AC"),
            (1440, "home", p(4), "AC"),
        ]
    else:
        raw = [
            (150, "home", p(0), "AC"),
            (300, "away", p(0), "AC"),
            (450, "away", p(1), "AC"),
            (620, "away", p(2), "WA"),
            (840, "home", p(2), "AC"),
            (1080, "home", p(3), "WA"),
            (1320, "home", p(3), "AC"),
            (1560, "away", p(2), "AC"),
        ]
    max_off = max(120, match.duration_seconds - 120)
    scale = min(1.0, max_off / max(1, raw[-1][0]))
    return [
        {
            "offset_sec": max(30, int(off * scale)),
            "side": side,
            "platform": prob["platform"],
            "external_id": prob["external_id"],
            "verdict": verdict,
        }
        for off, side, prob, verdict in raw
    ]


def simulate_esports_demo(
    db: Session,
    user: User,
    match: EsportsMatch,
    *,
    mode: str = "step",
) -> EsportsMatch:
    """Advance a scripted demo play (or dramatic showcase) without affecting competitive ELO."""
    if match.status == "DRAFTING":
        apply_draft_action(db, user, match, action="auto_complete")
        db.refresh(match)
    if match.status == "FINISHED":
        return match

    ds = dict(match.draft_state or {})
    ds["is_demo"] = True
    existing = list(ds.get("demo_events") or [])
    seq = _build_demo_sequence(match)

    if mode == "full":
        existing = seq
    else:
        next_idx = len(existing)
        if next_idx < len(seq):
            existing.append(seq[next_idx])

    ds["demo_events"] = existing
    # Keep match clock aligned with the latest simulated play so live countdown & Clutch Time feel real
    if existing:
        latest_off = int(existing[-1]["offset_sec"])
        now = datetime.now(timezone.utc)
        sim_start = now - timedelta(seconds=latest_off + 15)
        match.started_at = sim_start
        match.ends_at = sim_start + timedelta(seconds=match.duration_seconds)

    match.draft_state = ds
    db.commit()
    sync_esports_match(db, user, match)
    db.refresh(match)
    return match
