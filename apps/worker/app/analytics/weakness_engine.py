from collections import defaultdict
from datetime import datetime, timezone
import math
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.analytics.taxonomy import load_taxonomy
from app.db import ensure_utc
from app.models import (
    LinkedHandle,
    Problem,
    Submission,
    TopicArticle,
    TopicCategory,
    TopicMasterySnapshot,
    User,
)


def _sigmoid(x: float) -> float:
    x = max(-20.0, min(20.0, x))
    return 1.0 / (1.0 + math.exp(-x))


def _fit_rasch_ability(observations: list[tuple[float, float, float]], prior_mean: float, prior_std: float = 350.0) -> float:
    """
    1-PL Rasch / Elo MAP fit via Newton-Raphson.
    observations: list of (problem_rating, outcome in {0.0, 1.0}, weight)
    """
    if not observations:
        return prior_mean
    theta = prior_mean
    scale = math.log(10.0) / 400.0
    inv_var = 1.0 / (prior_std * prior_std)

    for _ in range(15):
        grad = -(theta - prior_mean) * inv_var
        hess = -inv_var
        for rating, outcome, weight in observations:
            p = _sigmoid(scale * (theta - rating))
            grad += weight * scale * (outcome - p)
            hess -= weight * (scale * scale) * p * (1.0 - p)
        if abs(hess) < 1e-9:
            break
        step = grad / hess
        theta -= step
        theta = max(400.0, min(3500.0, theta))
        if abs(step) < 0.5:
            break
    return round(theta, 1)


def _user_anchor_rating(db: Session, user: User) -> float:
    handles = db.scalars(select(LinkedHandle).where(LinkedHandle.user_id == user.id)).all()
    ratings = [h.current_rating for h in handles if h.current_rating and h.platform in {"codeforces", "atcoder"}]
    if ratings:
        return float(max(ratings))
    return 1200.0


def recompute_analytics(db: Session, user: User) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    anchor = _user_anchor_rating(db, user)

    subs = db.scalars(
        select(Submission)
        .options(joinedload(Submission.problem))
        .where(Submission.user_id == user.id)
        .order_by(Submission.submitted_at.asc())
    ).all()

    # Aggregate per problem first so multiple attempts on one problem don't double-count
    prob_stats: dict[int, dict[str, Any]] = {}
    verdict_counts: dict[str, int] = defaultdict(int)
    platform_counts: dict[str, int] = defaultdict(int)
    solved_problem_ids: set[int] = set()

    for s in subs:
        verdict_counts[s.verdict] += 1
        p = s.problem
        entry = prob_stats.get(p.id)
        if entry is None:
            entry = {
                "problem": p,
                "solved": False,
                "attempts": 0,
                "wa": 0,
                "tle": 0,
                "rte": 0,
                "first_ac_at": None,
                "last_at": ensure_utc(s.submitted_at) or now,
                "is_contest": s.participant_type in {"CONTESTANT", "VIRTUAL"},
            }
            prob_stats[p.id] = entry

        entry["attempts"] += 1
        entry["last_at"] = max(entry["last_at"], ensure_utc(s.submitted_at) or now)
        if s.participant_type in {"CONTESTANT", "VIRTUAL"}:
            entry["is_contest"] = True
        if s.verdict == "WA":
            entry["wa"] += 1
        elif s.verdict == "TLE":
            entry["tle"] += 1
        elif s.verdict in {"RTE", "MLE"}:
            entry["rte"] += 1
        elif s.verdict == "AC" and not entry["solved"]:
            entry["solved"] = True
            entry["first_ac_at"] = ensure_utc(s.submitted_at) or now
            solved_problem_ids.add(p.id)
            platform_counts[p.platform] += 1

    # Global Rasch fit
    global_obs: list[tuple[float, float, float]] = []
    topic_obs: dict[str, list[tuple[float, float, float]]] = defaultdict(list)
    topic_meta: dict[str, dict[str, Any]] = defaultdict(
        lambda: {
            "solved": 0,
            "attempted": 0,
            "total_attempts_solved": 0,
            "total_submissions": 0,
            "wa": 0,
            "tle": 0,
            "last_at": None,
        }
    )

    rating_buckets: dict[int, dict[str, int]] = defaultdict(lambda: {"solved": 0, "failed": 0})

    for entry in prob_stats.values():
        prob: Problem = entry["problem"]
        r = float(prob.rating) if prob.rating is not None else anchor
        if prob.rating is not None:
            bucket = (int(prob.rating) // 200) * 200
            if entry["solved"]:
                rating_buckets[bucket]["solved"] += 1
            else:
                rating_buckets[bucket]["failed"] += 1

        # Practice solves get slight difficulty discount and lower weight vs contest
        eff_r = r - 75.0 if (entry["solved"] and not entry["is_contest"]) else r
        weight = 1.0 if entry["is_contest"] else (0.65 if entry["solved"] else 0.9)
        outcome = 1.0 if entry["solved"] else 0.0
        global_obs.append((eff_r, outcome, weight))

        topics = prob.canonical_topics or ["implementation-basics"]
        for slug in topics:
            topic_obs[slug].append((eff_r, outcome, weight))
            tm = topic_meta[slug]
            tm["attempted"] += 1
            tm["total_submissions"] += entry["attempts"]
            tm["wa"] += entry["wa"]
            tm["tle"] += entry["tle"]
            if entry["solved"]:
                tm["solved"] += 1
                tm["total_attempts_solved"] += entry["attempts"]
            if tm["last_at"] is None or entry["last_at"] > tm["last_at"]:
                tm["last_at"] = entry["last_at"]

    global_ability = _fit_rasch_ability(global_obs, prior_mean=anchor) if global_obs else anchor

    taxonomy = load_taxonomy()
    articles_by_topic: dict[str, list[dict[str, Any]]] = defaultdict(list)
    all_articles = db.scalars(
        select(TopicArticle).where((TopicArticle.user_id.is_(None)) | (TopicArticle.user_id == user.id))
    ).all()
    for a in all_articles:
        articles_by_topic[a.topic_slug].append(
            {
                "id": a.id,
                "title": a.title,
                "url": a.url,
                "source": a.source,
                "language": a.language,
                "difficulty": a.difficulty,
            }
        )

    topic_results: list[dict[str, Any]] = []
    for t in taxonomy:
        slug = t["slug"]
        obs = topic_obs.get(slug, [])
        tm = topic_meta[slug]
        ability = _fit_rasch_ability(obs, prior_mean=global_ability, prior_std=280.0) if obs else round(global_ability - 150.0, 1)

        attempted = tm["attempted"]
        solved = tm["solved"]
        total_subs = max(1, tm["total_submissions"])
        wa_rate = round(tm["wa"] / total_subs, 3)
        tle_rate = round(tm["tle"] / total_subs, 3)
        avg_attempts = round(tm["total_attempts_solved"] / solved, 2) if solved > 0 else 0.0

        last_at = tm["last_at"]
        if last_at is None:
            freshness = 0.0
            days_idle = None
        else:
            days_idle = max(0, (now - last_at).days)
            freshness = 1.0 if days_idle <= 30 else round(0.5 ** ((days_idle - 30) / 90.0), 3)

        evidence = min(1.0, max(0.25, attempted / 12.0)) if attempted > 0 else 0.15
        level_ratio = max(0.2, min(1.25, ability / max(800.0, global_ability)))
        heat_score = round(100.0 * min(1.0, level_ratio * evidence * (freshness if last_at else 0.25)), 1)

        reasons: list[str] = []
        if attempted == 0:
            reasons.append("Chưa có bài luyện tập thuộc chủ đề này")
        else:
            if ability < global_ability - 80:
                reasons.append(f"Ability ước lượng ({int(ability)}) thấp hơn mức chung ({int(global_ability)})")
            if solved / attempted < 0.65:
                reasons.append(f"Tỉ lệ dứt điểm thấp ({solved}/{attempted} bài AC)")
            if wa_rate >= 0.35:
                reasons.append(f"Tỉ lệ WA cao ({int(wa_rate * 100)}% lượt nộp)")
            if tle_rate >= 0.20:
                reasons.append(f"Hay gặp TLE ({int(tle_rate * 100)}% lượt nộp)")
            if days_idle is not None and days_idle > 30:
                reasons.append(f"Đã {days_idle} ngày chưa luyện lại")

        diagnosis = "; ".join(reasons) if reasons else "Phong độ ổn định — sẵn sàng tăng độ khó"

        snap = db.scalar(
            select(TopicMasterySnapshot).where(
                TopicMasterySnapshot.user_id == user.id,
                TopicMasterySnapshot.topic_slug == slug,
            )
        )
        if snap is None:
            snap = TopicMasterySnapshot(user_id=user.id, topic_slug=slug)
            db.add(snap)
        snap.ability_estimate = ability
        snap.heat_score = heat_score
        snap.solved_count = solved
        snap.attempted_count = attempted
        snap.wa_rate = wa_rate
        snap.tle_rate = tle_rate
        snap.avg_attempts_to_ac = avg_attempts
        snap.last_practiced_at = last_at
        snap.diagnosis = diagnosis
        snap.updated_at = now

        # Priority score for "needs improvement": lower ability gap + higher error rate + staleness
        weakness_score = round(
            max(0.0, (global_ability - ability) * 0.5)
            + wa_rate * 120.0
            + tle_rate * 100.0
            + (35.0 if attempted == 0 else (1.0 - freshness) * 40.0)
            + (45.0 if attempted > 0 and solved / attempted < 0.6 else 0.0),
            1,
        )

        topic_results.append(
            {
                "slug": slug,
                "name": t["name"],
                "name_vi": t["name_vi"],
                "level": t["level"],
                "ability_estimate": ability,
                "heat_score": heat_score,
                "weakness_score": weakness_score,
                "solved_count": solved,
                "attempted_count": attempted,
                "wa_rate": wa_rate,
                "tle_rate": tle_rate,
                "avg_attempts_to_ac": avg_attempts,
                "days_idle": days_idle,
                "diagnosis": diagnosis,
                "articles": articles_by_topic.get(slug, [])[:3],
            }
        )

    db.commit()

    # Top 3 weak topics (prioritize topics with some engagement or key intermediate topics)
    weakest = sorted(topic_results, key=lambda x: x["weakness_score"], reverse=True)[:3]

    # Recommend 6 unsolved problems from Problem table targeting top weak topics near ability
    weak_slugs = [w["slug"] for w in weakest]
    candidates = db.scalars(
        select(Problem)
        .where(Problem.rating.is_not(None), Problem.id.not_in(solved_problem_ids or {-1}))
        .order_by(Problem.solved_count_global.desc().nullslast())
        .limit(800)
    ).all()

    recs: list[dict[str, Any]] = []
    seen_rec_ids: set[int] = set()
    for slug in weak_slugs:
        target_r = next((w["ability_estimate"] for w in weakest if w["slug"] == slug), global_ability)
        low, high = target_r - 50, target_r + 220
        matched = [
            p
            for p in candidates
            if p.id not in seen_rec_ids
            and slug in (p.canonical_topics or [])
            and p.rating is not None
            and low <= p.rating <= high
        ]
        if not matched:
            matched = [
                p for p in candidates if p.id not in seen_rec_ids and slug in (p.canonical_topics or [])
            ]
        for p in matched[:2]:
            seen_rec_ids.add(p.id)
            recs.append(
                {
                    "problem_id": p.id,
                    "platform": p.platform,
                    "external_id": p.external_id,
                    "title": p.title,
                    "url": p.url,
                    "rating": p.rating,
                    "target_topic": slug,
                    "tags": p.tags,
                }
            )

    rating_chart = [
        {"rating": r, "solved": v["solved"], "failed": v["failed"]}
        for r, v in sorted(rating_buckets.items())
    ]

    return {
        "global_ability": global_ability,
        "anchor_rating": anchor,
        "total_unique_solved": len(solved_problem_ids),
        "total_attempted_problems": len(prob_stats),
        "total_submissions": len(subs),
        "platform_breakdown": dict(platform_counts),
        "verdict_distribution": dict(verdict_counts),
        "rating_buckets": rating_chart,
        "topics": topic_results,
        "top_weaknesses": weakest,
        "recommendations": recs,
    }
