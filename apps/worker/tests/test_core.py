from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.adapters.vnoj import VNOJ_BASE
from app.analytics.weakness_engine import recompute_analytics
from app.arena.virtual_engine import check_and_score_virtual_session
from app.db import Base, get_db
from app.main import app
from app.models import (
    DailyGoalConfig,
    DailyGoalLog,
    Problem,
    Submission,
    User,
    VirtualSession,
)
from app.security import hash_password
from app.seed import seed_taxonomy_and_articles
from app.services.daily_goal_service import reconcile_daily_goals


@pytest.fixture()
def db_session(tmp_path):
    db_file = tmp_path / "test.db"
    engine = create_engine(f"sqlite:///{db_file.as_posix()}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    seed_taxonomy_and_articles(db)
    try:
        yield db
    finally:
        db.close()


@pytest.fixture()
def client(db_session):
    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def test_auth_and_handles(client: TestClient):
    r = client.post(
        "/api/auth/register",
        json={
            "username": "coder1",
            "email": "coder1@example.com",
            "password": "password123",
            "display_name": "Coder One",
        },
    )
    assert r.status_code == 201
    data = r.json()
    token = data["access_token"]
    assert data["user"]["username"] == "coder1"

    headers = {"Authorization": f"Bearer {token}"}
    r2 = client.put(
        "/api/auth/handles",
        headers=headers,
        json={
            "handles": [
                {"platform": "codeforces", "handle": "tourist"},
                {"platform": "vnoj", "handle": "vnoi_user"},
            ]
        },
    )
    assert r2.status_code == 200
    plats = {h["platform"]: h["handle"] for h in r2.json()["handles"]}
    assert plats["codeforces"] == "tourist"
    assert plats["vnoj"] == "vnoi_user"


def test_daily_goal_penalty_multiplier_and_antifarm(db_session):
    tz = ZoneInfo("Asia/Ho_Chi_Minh")
    today = datetime.now(tz).date()
    yesterday = today - timedelta(days=1)

    user = User(
        username="u_goal",
        email="ugoal@example.com",
        password_hash=hash_password("pass1234"),
        display_name="Goal Tester",
        timezone="Asia/Ho_Chi_Minh",
    )
    db_session.add(user)
    db_session.flush()

    cfg = DailyGoalConfig(
        user_id=user.id,
        base_target=3,
        min_rating_cf=1200,
        penalty_multiplier=2.0,
        max_debt_cap=20,
    )
    db_session.add(cfg)

    # Yesterday had target 3
    db_session.add(
        DailyGoalLog(
            user_id=user.id,
            goal_date=yesterday,
            base_target=3,
            carried_debt=0,
            effective_target=3,
            status="pending",
        )
    )

    p_easy = Problem(
        platform="codeforces",
        external_id="1000A",
        title="Easy 800",
        url="https://codeforces.com/contest/1000/problem/A",
        rating=800,
        tags=["implementation"],
        canonical_topics=["implementation-basics"],
    )
    p_valid = Problem(
        platform="codeforces",
        external_id="1500C",
        title="DP Valid 1400",
        url="https://codeforces.com/contest/1500/problem/C",
        rating=1400,
        tags=["dp"],
        canonical_topics=["dynamic-programming"],
    )
    db_session.add_all([p_easy, p_valid])
    db_session.flush()

    yest_noon = datetime.combine(yesterday, datetime.min.time(), tzinfo=tz) + timedelta(hours=14)
    # 1 easy (800 < 1200 -> ignored!) + 1 valid (1400) + duplicate submit of valid
    db_session.add_all(
        [
            Submission(
                user_id=user.id,
                platform="codeforces",
                external_sub_id="s1",
                problem_id=p_easy.id,
                verdict="AC",
                submitted_at=yest_noon.astimezone(timezone.utc),
            ),
            Submission(
                user_id=user.id,
                platform="codeforces",
                external_sub_id="s2",
                problem_id=p_valid.id,
                verdict="AC",
                submitted_at=yest_noon.astimezone(timezone.utc),
            ),
            Submission(
                user_id=user.id,
                platform="codeforces",
                external_sub_id="s3",
                problem_id=p_valid.id,
                verdict="AC",
                submitted_at=(yest_noon + timedelta(minutes=10)).astimezone(timezone.utc),
            ),
        ]
    )
    db_session.commit()

    summary = reconcile_daily_goals(db_session, user)
    # Yesterday target=3, valid=1 -> missed=2 -> 2x multiplier = debt 4 today!
    assert summary["carried_debt"] == 4
    assert summary["base_target"] == 3
    assert summary["effective_target"] == 7
    assert summary["valid_solved"] == 0


def test_weakness_analyzer_identifies_weak_topic(db_session):
    user = User(
        username="u_weak",
        email="uweak@example.com",
        password_hash=hash_password("pass1234"),
        display_name="Weak Tester",
    )
    db_session.add(user)
    db_session.flush()

    p_dp = Problem(
        platform="codeforces",
        external_id="1900D",
        title="Hard DP",
        url="https://codeforces.com/contest/1900/problem/D",
        rating=1600,
        tags=["dp"],
        canonical_topics=["dynamic-programming"],
    )
    p_gr = Problem(
        platform="codeforces",
        external_id="1900B",
        title="Easy Greedy",
        url="https://codeforces.com/contest/1900/problem/B",
        rating=1400,
        tags=["greedy"],
        canonical_topics=["greedy-constructive"],
    )
    p_rec = Problem(
        platform="codeforces",
        external_id="1901C",
        title="Recommended DP",
        url="https://codeforces.com/contest/1901/problem/C",
        rating=1250,
        tags=["dp"],
        canonical_topics=["dynamic-programming"],
        solved_count_global=5000,
    )
    db_session.add_all([p_dp, p_gr, p_rec])
    db_session.flush()

    now = datetime.now(timezone.utc)
    db_session.add_all(
        [
            Submission(user_id=user.id, platform="codeforces", external_sub_id="w1", problem_id=p_dp.id, verdict="WA", submitted_at=now),
            Submission(user_id=user.id, platform="codeforces", external_sub_id="w2", problem_id=p_dp.id, verdict="WA", submitted_at=now),
            Submission(user_id=user.id, platform="codeforces", external_sub_id="g1", problem_id=p_gr.id, verdict="AC", submitted_at=now),
        ]
    )
    db_session.commit()

    overview = recompute_analytics(db_session, user)
    weak_slugs = [w["slug"] for w in overview["top_weaknesses"]]
    assert "dynamic-programming" in weak_slugs
    assert overview["total_unique_solved"] == 1
    assert overview["verdict_distribution"]["WA"] == 2


def test_icpc_virtual_scoring_and_manual_window(db_session, monkeypatch):
    user = User(
        username="u_icpc",
        email="uicpc@example.com",
        password_hash=hash_password("pass1234"),
        display_name="ICPC Tester",
    )
    db_session.add(user)
    db_session.flush()

    prob = Problem(
        platform="vnoj",
        external_id="qbmax",
        title="Duong di co tong lon nhat",
        url=f"{VNOJ_BASE}/problem/qbmax",
        rating=1300,
        tags=["dp"],
        canonical_topics=["dynamic-programming"],
    )
    db_session.add(prob)
    db_session.flush()

    start = datetime.now(timezone.utc) - timedelta(minutes=30)
    end = start + timedelta(hours=5)
    sess = VirtualSession(
        creator_user_id=user.id,
        mode="icpc_virtual",
        title="ICPC Test",
        scoring_rule="icpc",
        duration_seconds=18000,
        freeze_seconds_before_end=3600,
        started_at=start,
        ends_at=end,
        status="RUNNING",
        problem_list=[
            {
                "index": "A",
                "platform": "vnoj",
                "external_id": "qbmax",
                "title": "Duong di co tong lon nhat",
                "url": prob.url,
                "rating": 1300,
                "points": 1,
            }
        ],
        team_handles={},
        ghost_standings=[],
    )
    db_session.add(sess)
    db_session.flush()

    # 1 CE (ignored), 1 WA (+20 pen), 1 AC at minute 25 -> total penalty = 25 + 20 = 45
    db_session.add_all(
        [
            Submission(
                user_id=user.id,
                platform="vnoj",
                external_sub_id="m1",
                problem_id=prob.id,
                verdict="CE",
                submitted_at=start + timedelta(minutes=5),
                is_manual_override=True,
            ),
            Submission(
                user_id=user.id,
                platform="vnoj",
                external_sub_id="m2",
                problem_id=prob.id,
                verdict="WA",
                submitted_at=start + timedelta(minutes=10),
                is_manual_override=True,
            ),
            Submission(
                user_id=user.id,
                platform="vnoj",
                external_sub_id="m3",
                problem_id=prob.id,
                verdict="AC",
                submitted_at=start + timedelta(minutes=25),
                is_manual_override=True,
            ),
        ]
    )
    db_session.commit()

    monkeypatch.setattr("app.arena.virtual_engine._fetch_window_submissions", lambda s: [])
    snap = check_and_score_virtual_session(db_session, user, sess)
    assert snap["solved_count"] == 1
    assert snap["total_penalty"] == 45
    assert snap["problem_states"][0]["wrong_attempts"] == 1


def test_vnoj_html_parser_and_topics_and_rest_day(client: TestClient, db_session, monkeypatch):
    # Verify VNOJ HTML scraper parses DMOJ submission row DOM accurately
    sample_html = """
    <div id="submissions-table">
      <div class="submission-row" id="14049245">
        <div class="sub-result AC">
          <div class="score">50 / 50</div>
          <div class="state"><span class="status">AC</span> | <span class="language">C++17</span></div>
        </div>
        <div class="sub-main"><div class="sub-info">
          <div class="name"><a href="/problem/nd_thpt_2223_d">So dac biet</a></div>
          <div><span class="time"><span data-iso="2026-11-30T11:32:39.607318+00:00" class="time-with-rel">now</span></span></div>
        </div></div>
      </div>
    </div>
    """

    class FakeResp:
        status_code = 200
        text = sample_html
        def raise_for_status(self): pass

    class FakeClient:
        def __init__(self, *a, **kw): pass
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def get(self, url):
            return FakeResp() if "page" not in url and "/2/" not in url else type("E", (), {"status_code": 404, "text": ""})()

    monkeypatch.setattr("app.adapters.vnoj.httpx.Client", FakeClient)
    from app.adapters.vnoj import fetch_submissions
    subs = fetch_submissions("test_vnoj", max_pages=2)
    assert len(subs) == 1
    assert subs[0].problem.external_id == "nd_thpt_2223_d"
    assert subs[0].verdict == "AC"
    assert subs[0].language == "C++17"

    # Verify curated topics seeded & returned
    t_res = client.get("/api/topics")
    assert t_res.status_code == 200
    assert len(t_res.json()["topics"]) == 12
    assert any(a["source"] == "vnoi_wiki" for t in t_res.json()["topics"] for a in t["articles"])

    # Verify Rest Day toggle via API
    reg = client.post(
        "/api/auth/register",
        json={"username": "restuser", "email": "rest@example.com", "password": "password123"},
    )
    token = reg.json()["access_token"]
    rest = client.post("/api/goals/rest-day", headers={"Authorization": f"Bearer {token}"})
    assert rest.status_code == 200
    assert rest.json()["is_rest_day"] is True
    assert rest.json()["status"] == "rest"
    assert rest.json()["projected_tomorrow_debt"] == 0


def test_vjudge_remote_submit_and_poll_updates_goal(client: TestClient, monkeypatch):
    reg = client.post(
        "/api/auth/register",
        json={"username": "vjuser", "email": "vj@example.com", "password": "password123"},
    )
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Save VJudge handle + session cookie
    auth_res = client.post(
        "/api/submit/vjudge/auth",
        headers=headers,
        json={"username": "vj_coder", "password": "ignored", "session_cookie": "JSESSIONID=fake_cookie"},
    )
    assert auth_res.status_code == 200
    assert auth_res.json()["has_session_cookie"] is True

    # Verify remote-ojs endpoint returns dictionary
    ojs_res = client.get("/api/submit/vjudge/remote-ojs", headers=headers)
    assert ojs_res.status_code == 200
    assert "CodeForces" in ojs_res.json()["ojs"]

    # Mock VJudge relay submission & status polling
    monkeypatch.setattr(
        "app.adapters.vjudge.submit_via_vjudge",
        lambda **kw: {"ok": True, "run_id": "99887766", "vjudge_id": "CodeForces-1950C"},
    )
    monkeypatch.setattr(
        "app.adapters.vjudge.fetch_run_info",
        lambda run_id, cookie_str=None: {
            "run_id": run_id,
            "processing": False,
            "status": "AC",
            "raw_status": "Accepted",
            "runtime_ms": 46,
            "memory_kb": 1024,
            "language": "GNU G++20",
            "oj": "CodeForces",
            "prob_num": "1950C",
            "remote_run_id": "255001122",
        },
    )

    sub_res = client.post(
        "/api/submit/remote",
        headers=headers,
        json={
            "target_oj": "codeforces",
            "problem_code": "1950C",
            "language_id": "73",
            "source_code": "#include <iostream>\nint main(){return 0;}",
            "relay_provider": "vjudge",
        },
    )
    assert sub_res.status_code == 201
    job_id = sub_res.json()["id"]
    assert sub_res.json()["status"] == "JUDGING"

    poll_res = client.get(f"/api/submit/jobs/{job_id}/poll", headers=headers)
    assert poll_res.status_code == 200
    assert poll_res.json()["status"] == "AC"
    assert poll_res.json()["runtime_ms"] == 46

    # Confirm the finished AC was recorded into Submissions & Daily Goal
    goal_res = client.get("/api/goals/today", headers=headers)
    assert goal_res.status_code == 200
    assert goal_res.json()["valid_solved"] == 1


def test_streak_idempotent_across_restarts_and_retroactive_sync(db_session):
    tz = ZoneInfo("Asia/Ho_Chi_Minh")
    today = datetime.now(tz).date()
    d2 = today - timedelta(days=2)
    d1 = today - timedelta(days=1)

    user = User(
        username="u_streak",
        email="ustreak@example.com",
        password_hash=hash_password("pass1234"),
        display_name="Streak Tester",
        timezone="Asia/Ho_Chi_Minh",
    )
    db_session.add(user)
    db_session.flush()

    cfg = DailyGoalConfig(
        user_id=user.id,
        base_target=1,
        min_rating_cf=1000,
        penalty_multiplier=2.0,
        max_debt_cap=20,
    )
    db_session.add(cfg)

    p1 = Problem(
        platform="codeforces",
        external_id="1800A",
        title="Day1 Prob",
        url="https://codeforces.com/contest/1800/problem/A",
        rating=1200,
        tags=["greedy"],
        canonical_topics=["greedy-constructive"],
    )
    p2 = Problem(
        platform="codeforces",
        external_id="1800B",
        title="Day2 Prob",
        url="https://codeforces.com/contest/1800/problem/B",
        rating=1300,
        tags=["dp"],
        canonical_topics=["dynamic-programming"],
    )
    p3 = Problem(
        platform="codeforces",
        external_id="1800C",
        title="Today Prob",
        url="https://codeforces.com/contest/1800/problem/C",
        rating=1300,
        tags=["math"],
        canonical_topics=["number-theory-math"],
    )
    db_session.add_all([p1, p2, p3])
    db_session.flush()

    # 1) Day 1 only (start_day == today): completing today & calling reconcile multiple times
    #    must keep streak == 1 and best_streak == 1 (never inflate on restarts/refreshes).
    today_noon = datetime.combine(today, datetime.min.time(), tzinfo=tz) + timedelta(hours=12)
    db_session.add(
        Submission(
            user_id=user.id,
            platform="codeforces",
            external_sub_id="day0-1",
            problem_id=p3.id,
            verdict="AC",
            submitted_at=today_noon.astimezone(timezone.utc),
        )
    )
    db_session.commit()

    for _ in range(3):
        s0 = reconcile_daily_goals(db_session, user)
        assert s0["current_streak"] == 1
        assert s0["best_streak"] == 1

    # 2) Simulate user having been tracked since D-2 with backend offline for D-2 & D-1:
    #    First reconcile marks D-2 and D-1 penalized with cascading debt onto D-1 and today.
    db_session.add(
        DailyGoalLog(
            user_id=user.id,
            goal_date=d2,
            base_target=1,
            carried_debt=0,
            effective_target=1,
            status="pending",
        )
    )
    db_session.commit()

    before_sync = reconcile_daily_goals(db_session, user)
    assert before_sync["carried_debt"] == 6  # D-2 missed 1 -> +2 debt on D-1 -> D-1 missed 3 -> +6 debt today
    assert before_sync["current_streak"] == 0

    # 3) User syncs late submissions made during D-2 and D-1 while backend was off.
    #    D-1 must clear its stale carried_debt/effective_target, and streak must restore cleanly!
    d2_noon = datetime.combine(d2, datetime.min.time(), tzinfo=tz) + timedelta(hours=14)
    d1_noon = datetime.combine(d1, datetime.min.time(), tzinfo=tz) + timedelta(hours=14)
    db_session.add_all(
        [
            Submission(
                user_id=user.id,
                platform="codeforces",
                external_sub_id="late-d2",
                problem_id=p1.id,
                verdict="AC",
                submitted_at=d2_noon.astimezone(timezone.utc),
            ),
            Submission(
                user_id=user.id,
                platform="codeforces",
                external_sub_id="late-d1",
                problem_id=p2.id,
                verdict="AC",
                submitted_at=d1_noon.astimezone(timezone.utc),
            ),
        ]
    )
    db_session.commit()

    after_sync = reconcile_daily_goals(db_session, user)
    assert after_sync["carried_debt"] == 0
    assert after_sync["effective_target"] == 1
    assert after_sync["status"] == "completed"
    assert after_sync["current_streak"] == 3
    assert after_sync["best_streak"] == 3


def test_problem_statement_crawl_sanitize_cache(client: TestClient, db_session, monkeypatch):
    prob = Problem(
        platform="vnoj",
        external_id="qbmax",
        title="Duong di co tong lon nhat",
        url="https://oj.vnoi.info/problem/qbmax",
        rating=1300,
        tags=["dp"],
        canonical_topics=["dynamic-programming"],
    )
    db_session.add(prob)
    db_session.commit()

    calls = {"n": 0}

    def fake_vjudge_stmt(oj, prob_code, cookie_str=None, desc_key=None):
        calls["n"] += 1
        return {
            "vjudge_id": "VNOJ-qbmax",
            "url": "https://vjudge.net/problem/VNOJ-qbmax",
            "requires_auth": False,
            "title": "QBMAX",
            "time_limit": "1000 ms",
            "memory_limit": "1048576 kB",
            "source": "SPOJ / VNOJ",
            "lang": "vi",
            "selected_desc_key": "111",
            "versions": [],
            "sections": [
                {
                    "title": "",
                    "format": "HTML",
                    "content": (
                        '<p>Cho bảng ~m \\times n~ và <span class="math math-inline">1,2,\\ldots,n</span>.</p>'
                        '<script>alert("xss")</script>'
                        '<img src="/static/fig.png" onclick="hack()"/>'
                    ),
                },
                {
                    "title": "Examples",
                    "format": "HTML",
                    "content": "<table class='vjudge_sample'><tbody><tr><td><pre>2 2</pre></td><td><pre>5</pre></td></tr></tbody></table>",
                },
            ],
        }

    monkeypatch.setattr("app.adapters.vjudge.fetch_problem_statement", fake_vjudge_stmt)

    # First call fetches & caches into DB
    r1 = client.get("/api/problems/vnoj/qbmax/statement")
    assert r1.status_code == 200
    d1 = r1.json()
    assert calls["n"] == 1
    assert d1["cached"] is False
    assert d1["time_limit"] == "1000 ms"
    assert d1["samples"] == [{"input": "2 2", "output": "5"}]
    sec0 = d1["sections"][0]["html"]
    assert "<script" not in sec0
    assert "onclick" not in sec0
    assert 'src="https://vjudge.net/static/fig.png"' in sec0
    assert "$m \\times n$" in sec0
    assert "$1,2,\\ldots,n$" in sec0

    # Second call serves instantaneously from DB cache without re-fetching
    r2 = client.get("/api/problems/vnoj/qbmax/statement")
    assert r2.status_code == 200
    assert r2.json()["cached"] is True
    assert calls["n"] == 1

    # Verify AtCoder <var> math wrapping and VJudge CDN_BASE_URL image rewrite
    from app.services.statement_service import sanitize_statement_html
    ac_html = sanitize_statement_html(
        "<p>Station <var>j</var> (<var>1 \\leq j \\leq N</var>)</p>",
        "https://atcoder.jp",
        "atcoder",
    )
    assert "$j$" in ac_html
    assert "$1 \\leq j \\leq N$" in ac_html

    vj_img_html = sanitize_statement_html(
        '<p><img src="CDN_BASE_URL/2bc0971d5069bced9e1b01a6abac5ec5" /></p>',
        "https://vjudge.net",
        "codeforces",
    )
    assert 'src="https://cdn.vjudge.net.cn/2bc0971d5069bced9e1b01a6abac5ec5"' in vj_img_html
    assert 'referrerpolicy="no-referrer"' in vj_img_html


def test_session_sync_and_cookie_rotation(client: TestClient, monkeypatch):
    import httpx
    from app.adapters.vjudge import _merge_cookie_str

    jar = httpx.Cookies()
    jar.set("JSESSIONID", "new_token")
    merged = _merge_cookie_str("JSESSIONID=old_token; JSESSlONID=keep_me", jar)
    assert "JSESSIONID=new_token" in merged
    assert "JSESSlONID=keep_me" in merged

    reg = client.post(
        "/api/auth/register",
        json={
            "username": "sync_user",
            "email": "sync_user@example.com",
            "password": "password123",
        },
    )
    assert reg.status_code == 201
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    monkeypatch.setattr(
        "app.adapters.vjudge.keepalive_vjudge_session",
        lambda cookie_str: {"session_valid": True, "updated_cookie": f"{cookie_str}; rotated=1"},
    )

    resp = client.post(
        "/api/submit/session-sync",
        headers=headers,
        json={"vjudge_cookie": "JSESSIONID=abc123", "vnoj_cookie": "sessionid=vnoj_xyz"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["vjudge_saved"] is True
    assert body["vjudge_valid"] is True
    assert body["vnoj_saved"] is True

    ka = client.post("/api/submit/vjudge/keepalive", headers=headers)
    assert ka.status_code == 200
    assert ka.json()["session_valid"] is True


def test_esports_draft_lockout_tug_of_war_and_elo(client: TestClient, db_session, monkeypatch):
    from sqlalchemy import select
    from app.adapters.base import NormalizedProblem, NormalizedSubmission

    reg = client.post(
        "/api/auth/register",
        json={
            "username": "esports_pro",
            "email": "esports_pro@example.com",
            "password": "password123",
        },
    )
    assert reg.status_code == 201
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    # Ensure catalog has enough rated problems
    for idx in range(12):
        r_val = 800 + idx * 100
        db_session.add(
            Problem(
                platform="codeforces",
                external_id=f"99{idx}A",
                title=f"Esports Test Problem {idx}",
                url=f"https://codeforces.com/problemset/problem/99{idx}/A",
                rating=r_val,
                tags=["dp" if idx % 2 == 0 else "graphs"],
                canonical_topics=["dynamic-programming" if idx % 2 == 0 else "graphs-trees"],
                solved_count_global=5000,
            )
        )
    db_session.commit()

    # 1. Create Lockout match with Draft enabled vs Ghost Pacer
    cr = client.post(
        "/api/esports/matches",
        headers=headers,
        json={
            "format": "lockout",
            "opponent_type": "ghost_pacer",
            "away_target_rating": 1400,
            "duration_minutes": 30,
            "rating_min": 800,
            "rating_max": 1800,
            "problem_count": 5,
            "platforms": ["codeforces"],
            "has_draft": True,
        },
    )
    assert cr.status_code == 201
    m = cr.json()
    assert m["status"] == "DRAFTING"
    assert len(m["draft_state"]["pool"]) >= 5
    # Titles masked during DRAFTING so players draft by archetype & rating
    assert "title" not in m["draft_state"]["pool"][0]
    assert "ghost_script" not in m["draft_state"]

    # Ban one problem as Home -> AI Ghost auto-advances Away ban -> now Home Pick turn
    pool_keys = [c["key"] for c in m["draft_state"]["pool"]]
    ban_res = client.post(
        f"/api/esports/matches/{m['id']}/draft",
        headers=headers,
        json={"action": "ban", "problem_key": pool_keys[0]},
    )
    assert ban_res.status_code == 200
    b_data = ban_res.json()
    assert pool_keys[0] in b_data["draft_state"]["bans"]
    assert len(b_data["draft_state"]["bans"]) == 2  # Home banned + Away AI auto-banned

    # Auto-complete remaining draft turns -> transitions to RUNNING
    auto_res = client.post(
        f"/api/esports/matches/{m['id']}/draft",
        headers=headers,
        json={"action": "auto_complete"},
    )
    assert auto_res.status_code == 200
    running = auto_res.json()
    assert running["status"] == "RUNNING"
    assert len(running["problem_list"]) == 5
    first_prob = running["problem_list"][0]

    # 2. Record a Home local AC inside the match window & mock Away live rival trying AFTER
    from app.models import EsportsMatch
    user_obj = db_session.scalar(select(User).where(User.username == "esports_pro"))
    m_obj = db_session.get(EsportsMatch, m["id"])
    m_obj.started_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    m_obj.ends_at = m_obj.started_at + timedelta(minutes=30)
    db_session.commit()

    prob_row = db_session.scalar(
        select(Problem).where(
            Problem.platform == first_prob["platform"],
            Problem.external_id == first_prob["external_id"],
        )
    )
    started_dt = m_obj.started_at
    if started_dt.tzinfo is None:
        started_dt = started_dt.replace(tzinfo=timezone.utc)

    db_session.add(
        Submission(
            user_id=user_obj.id,
            platform=prob_row.platform,
            external_sub_id="esports_local_ac_1",
            problem_id=prob_row.id,
            verdict="AC",
            raw_verdict="Accepted",
            submitted_at=started_dt + timedelta(seconds=120),
            participant_type="PRACTICE",
            is_manual_override=True,
        )
    )
    db_session.commit()

    # Sync match & finish -> ELO updates cleanly
    sync_res = client.post(f"/api/esports/matches/{m['id']}/sync", headers=headers)
    assert sync_res.status_code == 200
    snap = sync_res.json()["snapshot"]
    assert snap["home_pts"] > 0
    assert snap["home_solved"] >= 1
    assert snap["problem_states"][0]["locked_by"] == "home"
    assert any(ev["kind"] == "FIRST BLOOD" for ev in sync_res.json()["events"])

    fin_res = client.post(f"/api/esports/matches/{m['id']}/finish", headers=headers)
    assert fin_res.status_code == 200
    assert fin_res.json()["status"] == "FINISHED"
    assert fin_res.json()["elo_settled"] is True

    # 3. Tug-of-War live handles match: verify WA backfire + AC territory shift + public broadcast access
    def fake_cf_subs(handle: str, count: int = 60):
        t0 = datetime.now(timezone.utc) + timedelta(seconds=30)
        if handle == "rival_cf":
            return [
                NormalizedSubmission(
                    platform="codeforces",
                    external_sub_id="rw1",
                    problem=NormalizedProblem(
                        platform="codeforces",
                        external_id=first_prob["external_id"],
                        title=first_prob["title"],
                        url=first_prob["url"],
                    ),
                    verdict="WA",
                    raw_verdict="WRONG_ANSWER",
                    language="C++",
                    submitted_at=t0,
                )
            ]
        return []

    monkeypatch.setattr("app.adapters.codeforces.fetch_submissions", fake_cf_subs)
    tow = client.post(
        "/api/esports/matches",
        headers=headers,
        json={
            "format": "tug_of_war",
            "opponent_type": "live_handles",
            "away_handles": {"codeforces": ["rival_cf"]},
            "duration_minutes": 20,
            "rating_min": 800,
            "rating_max": 1600,
            "problem_count": 4,
            "platforms": ["codeforces"],
            "has_draft": False,
        },
    )
    assert tow.status_code == 201
    t_id = tow.json()["id"]
    # Public spectator endpoint without auth header works + UTC offset preserved on ends_at
    pub = client.get(f"/api/esports/matches/{t_id}")
    assert pub.status_code == 200
    assert pub.json()["status"] == "RUNNING"
    assert pub.json()["ends_at"].endswith("+00:00")
    assert pub.json()["snapshot"]["territory"] >= 50.0

    # Demo simulation step works cleanly without touching real ELO
    sim = client.post(f"/api/esports/matches/{t_id}/simulate?mode=step", headers=headers)
    assert sim.status_code == 200
    assert sim.json()["draft_state"]["is_demo"] is True
    assert len(sim.json()["events"]) >= 2




