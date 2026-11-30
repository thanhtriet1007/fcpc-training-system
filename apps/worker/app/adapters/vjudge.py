from datetime import datetime, timezone
import re
from typing import Any

from bs4 import BeautifulSoup
import httpx

from app.adapters.base import (
    NormalizedProblem,
    NormalizedProfile,
    NormalizedSubmission,
    normalize_verdict,
)
from app.cache import cache

VJUDGE_BASE = "https://vjudge.net"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"

# Canonical OJ name normalization between our system and VJudge
VJ_OJ_MAP = {
    "codeforces": "CodeForces",
    "cf": "CodeForces",
    "atcoder": "AtCoder",
    "vnoj": "VNOJ",
    "uva": "UVA",
    "spoj": "SPOJ",
    "cses": "CSES",
    "kattis": "Kattis",
    "dmoj": "DMOJ",
    "codechef": "CodeChef",
}

# Fallback language dictionary matching VJudge CodeForces/AtCoder/VNOJ live compiler IDs
DEFAULT_REMOTE_OJS: dict[str, Any] = {
    "CodeForces": {
        "name": "CodeForces",
        "languages": {
            "89": "GNU G++20 13.2 (64 bit, winlibs)",
            "91": "GNU G++23 14.2 (64 bit, msys2)",
            "54": "GNU G++17 7.3.0",
            "31": "Python 3.13.2",
            "70": "PyPy 3.10 (7.3.15, 64bit)",
            "87": "Java 21 64bit",
        },
    },
    "AtCoder": {
        "name": "AtCoder",
        "languages": {
            "5001": "C++ 20 (gcc 12.2)",
            "5028": "C++ 23 (gcc 12.2)",
            "5055": "Python (CPython 3.11.4)",
            "5078": "Python (PyPy 3.10-v7.3.12)",
            "5005": "Java (OpenJDK 17)",
        },
    },
    "VNOJ": {
        "name": "VNOJ",
        "languages": {
            "CPP20": "C++20",
            "CPP17": "C++17",
            "PY3": "Python 3",
            "PYPY3": "PyPy 3",
            "JAVA17": "Java 17",
        },
    },
    "CSES": {
        "name": "CSES",
        "languages": {
            "C++20": "C++20",
            "C++17": "C++17",
            "Python3": "Python 3",
        },
    },
    "UVA": {
        "name": "UVA",
        "languages": {
            "5": "C++11 5.3.0",
            "3": "C++ 5.3.0",
            "6": "PYTH3 3.5.1",
            "2": "JAVA 1.8.0",
        },
    },
    "SPOJ": {
        "name": "SPOJ",
        "languages": {
            "44": "C++14 (gcc 8.3)",
            "41": "C++ (g++ 4.3.2)",
            "116": "Python 3 (python 3.4)",
        },
    },
}


def normalize_oj_name(oj: str) -> str:
    key = oj.strip().lower()
    return VJ_OJ_MAP.get(key, oj.strip())


def format_vjudge_prob_id(oj: str, prob_code: str) -> str:
    norm_oj = normalize_oj_name(oj)
    code = prob_code.strip()
    if norm_oj == "CodeForces" and ":" in code:
        code = code.replace(":", "")
    return f"{norm_oj}-{code}"


def _build_headers(cookie_str: str | None = None) -> dict[str, str]:
    headers = {
        "User-Agent": UA,
        "Origin": VJUDGE_BASE,
        "Referer": f"{VJUDGE_BASE}/",
        "X-Requested-With": "XMLHttpRequest",
    }
    if cookie_str:
        headers["Cookie"] = cookie_str.strip()
    return headers


def get_remote_ojs(cookie_str: str | None = None) -> dict[str, Any]:
    """Fetch remote OJs and language IDs (like Vjudge-api.remote_ojs()), with curated fallback."""
    cached = cache.get_json("vjudge:remoteOJs")
    if cached:
        return cached
    for endpoint in ("/util/remoteOJs", "/problem/remoteOJs"):
        try:
            with httpx.Client(timeout=12.0, headers=_build_headers(cookie_str), follow_redirects=True) as client:
                resp = client.get(f"{VJUDGE_BASE}{endpoint}")
                if resp.status_code == 200 and resp.headers.get("content-type", "").startswith("application/json"):
                    data = resp.json()
                    if isinstance(data, dict) and len(data) > 0:
                        cache.set_json("vjudge:remoteOJs", data, ttl_seconds=3600 * 12)
                        return data
        except Exception:
            pass
    return DEFAULT_REMOTE_OJS


def fetch_solve_detail(username: str) -> dict[str, Any]:
    """Equivalent to Vjudge-api.solve_count({ un }). Works publicly on vjudge.net."""
    with httpx.Client(timeout=15.0, headers=_build_headers(), follow_redirects=True) as client:
        resp = client.get(f"{VJUDGE_BASE}/user/solveDetail/{username}")
        if resp.status_code == 404:
            raise RuntimeError(f"VJudge user '{username}' không tồn tại")
        resp.raise_for_status()
        return resp.json()


def fetch_profile(username: str) -> NormalizedProfile:
    data = fetch_solve_detail(username)
    ac_total = sum(len(v) for v in (data.get("acRecords") or {}).values())
    return NormalizedProfile(
        platform="vjudge",
        handle=username,
        current_rating=ac_total,
        max_rating=ac_total,
        rank_title=f"{ac_total} AC on VJudge",
    )


def fetch_submissions(username: str, cookie_str: str | None = None, limit: int = 20) -> list[NormalizedSubmission]:
    """Equivalent to Vjudge-api.status({ un, length }). Requires valid session if VJudge enforces login."""
    params = {
        "draw": 1,
        "start": 0,
        "length": min(20, limit),
        "un": username,
        "OJId": "All",
        "probNum": "",
        "res": 0,
        "language": "",
        "onlyFollowee": "false",
    }
    with httpx.Client(timeout=15.0, headers=_build_headers(cookie_str), follow_redirects=True) as client:
        resp = client.get(f"{VJUDGE_BASE}/status/data/", params=params)
        if resp.status_code in (401, 403):
            raise RuntimeError("VJudge yêu cầu cookie phiên đăng nhập hợp lệ để đọc status")
        if resp.status_code != 200 or not resp.text.strip():
            return []
        payload = resp.json()
    rows = payload.get("data") or []
    out: list[NormalizedSubmission] = []
    for row in rows:
        oj = row.get("oj") or "VJudge"
        pnum = row.get("probNum") or str(row.get("problemId", ""))
        raw_v = row.get("status") or row.get("statusCanonical") or "OTHER"
        ts_ms = row.get("time") or int(datetime.now(timezone.utc).timestamp() * 1000)
        out.append(
            NormalizedSubmission(
                platform="vjudge",
                external_sub_id=str(row["runId"]),
                problem=NormalizedProblem(
                    platform="vjudge",
                    external_id=f"{oj}-{pnum}",
                    title=f"{oj} {pnum}",
                    url=f"{VJUDGE_BASE}/problem/{oj}-{pnum}",
                    tags=[oj.lower()],
                ),
                verdict=normalize_verdict(row.get("statusCanonical") or raw_v),
                raw_verdict=raw_v,
                language=row.get("language"),
                submitted_at=datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc),
                participant_type="PRACTICE",
            )
        )
    return out


def _merge_cookie_str(existing_cookie: str, response_cookies: httpx.Cookies) -> str:
    """Merge Set-Cookie updates from an HTTP response into an existing Cookie header string."""
    jar: dict[str, str] = {}
    for part in existing_cookie.split(";"):
        part = part.strip()
        if "=" in part:
            k, v = part.split("=", 1)
            jar[k.strip()] = v.strip()
    changed = False
    for k, v in response_cookies.items():
        if v and jar.get(k) != v:
            jar[k] = v
            changed = True
    if not changed:
        return existing_cookie
    return "; ".join(f"{k}={v}" for k, v in jar.items())


def keepalive_vjudge_session(cookie_str: str) -> dict[str, Any]:
    """Ping VJudge /user/checkLogInStatus to verify & keep session alive and capture rotated Set-Cookie values."""
    cleaned = _clean_cookie(cookie_str)
    if not cleaned:
        return {"session_valid": False, "updated_cookie": None}
    with httpx.Client(timeout=15.0, headers=_build_headers(cleaned), follow_redirects=False) as client:
        resp = client.get(f"{VJUDGE_BASE}/user/checkLogInStatus")
        if resp.status_code != 200:
            return {"session_valid": False, "updated_cookie": None}
        is_logged_in = resp.text.strip().lower() == "true"
        merged = _merge_cookie_str(cleaned, resp.cookies)
        return {
            "session_valid": is_logged_in,
            "updated_cookie": merged if (is_logged_in and merged != cleaned) else None,
        }


def fetch_remote_accounts(cookie_str: str, oj: str | None = None) -> dict[str, Any]:
    """Query vjudge.net/user/remoteAccounts/list to verify session & get bound remote OJ accounts."""
    params = {"oj": normalize_oj_name(oj)} if oj else {}
    with httpx.Client(timeout=15.0, headers=_build_headers(cookie_str), follow_redirects=False) as client:
        resp = client.get(f"{VJUDGE_BASE}/user/remoteAccounts/list", params=params)
        if resp.status_code in (301, 302, 303, 401, 403):
            return {"session_valid": False, "groups": {}}
        if resp.status_code != 200:
            return {"session_valid": False, "groups": {}}
        data = resp.json()
    if not isinstance(data, dict) or data.get("errorKey") or "groups" not in data:
        return {"session_valid": False, "groups": {}}
    return {
        "session_valid": bool(data.get("sessionUnlocked", True)),
        "groups": data.get("groups") or {},
    }


def _pick_desc_brief(briefs: list[dict[str, Any]], desc_key: str | None = None) -> dict[str, Any] | None:
    if not briefs:
        return None
    if desc_key:
        for b in briefs:
            if str(b.get("key")) == str(desc_key):
                return b
    for pred in (
        lambda b: bool(b.get("mainOfficial")),
        lambda b: bool(b.get("official")),
        lambda b: b.get("type") == "main",
    ):
        for b in briefs:
            if pred(b):
                return b
    return briefs[0]


def fetch_problem_statement(
    oj: str,
    prob_code: str,
    cookie_str: str | None = None,
    desc_key: str | None = None,
) -> dict[str, Any]:
    """Fetch problem statement sections, limits, versions, and live dataJson languages from VJudge."""
    import json

    vpid = format_vjudge_prob_id(oj, prob_code)
    url = f"{VJUDGE_BASE}/problem/{vpid}"
    headers = _build_headers(cookie_str)
    with httpx.Client(timeout=15.0, headers=headers, follow_redirects=False) as client:
        resp = client.get(url)
        if resp.status_code in (301, 302, 303, 307):
            return {
                "vjudge_id": vpid,
                "url": url,
                "requires_auth": True,
                "languages": get_remote_ojs(cookie_str).get(normalize_oj_name(oj), {}).get("languages", {}),
                "message": "VJudge yêu cầu đăng nhập / JSESSIONID cookie để xem đề trực tiếp qua relay.",
            }
        resp.raise_for_status()
        soup = BeautifulSoup(resp.text, "lxml")
        title_el = soup.select_one("#prob-title h2, h2")
        desc_el = soup.select_one("#prob-descs, .prob-content, iframe#frame-description")
        langs: dict[str, str] = {}
        submit_methods: list[bool] = [True, False, False]
        username: str | None = None
        briefs: list[dict[str, Any]] = []
        properties: list[dict[str, Any]] = []

        data_ta = soup.select_one("textarea[name='dataJson']")
        if data_ta and data_ta.text:
            try:
                dj = json.loads(data_ta.text)
                if isinstance(dj.get("languages"), dict):
                    langs = {str(k): str(v) for k, v in dj["languages"].items()}
                if isinstance(dj.get("submitMethods"), list):
                    submit_methods = [bool(x) for x in dj["submitMethods"]]
                username = dj.get("username")
                if isinstance(dj.get("descBriefs"), list):
                    briefs = [b for b in dj["descBriefs"] if isinstance(b, dict)]
                if isinstance(dj.get("properties"), list):
                    properties = [p for p in dj["properties"] if isinstance(p, dict)]
            except Exception:
                pass

        time_limit = None
        memory_limit = None
        source = None
        for prop in properties:
            ptitle = str(prop.get("title") or "").lower()
            raw_val = str(prop.get("content") or "").strip()
            clean_val = BeautifulSoup(raw_val, "lxml").get_text(" ", strip=True) if raw_val else ""
            if not clean_val:
                continue
            if ptitle == "time_limit":
                time_limit = clean_val
            elif ptitle == "mem_limit":
                memory_limit = clean_val
            elif ptitle == "source":
                source = clean_val

        selected_brief = _pick_desc_brief(briefs, desc_key=desc_key)
        sections: list[dict[str, str]] = []
        desc_lang = None
        if selected_brief and selected_brief.get("key") is not None:
            dkey = selected_brief.get("key")
            dver = selected_brief.get("version") or ""
            d_url = f"{VJUDGE_BASE}/problem/description/{dkey}?{dver}"
            dr = client.get(d_url)
            if dr.status_code == 200:
                dsoup = BeautifulSoup(dr.text, "lxml")
                container = dsoup.select_one(".data-json-container, textarea, script[type='application/json']")
                if container and container.text:
                    try:
                        djson = json.loads(container.text)
                        desc_lang = djson.get("lang") or selected_brief.get("lang")
                        for sec in djson.get("sections") or []:
                            val = sec.get("value") or {}
                            content = str(val.get("content") or "").strip()
                            if content:
                                sections.append(
                                    {
                                        "title": str(sec.get("title") or "").strip(),
                                        "format": str(val.get("format") or "HTML"),
                                        "content": content,
                                    }
                                )
                    except Exception:
                        pass

        # Curate clean translation/version options (official + vi/en first, bounded to 12)
        curated_versions: list[dict[str, Any]] = []
        seen_keys: set[str] = set()
        prioritized = sorted(
            briefs,
            key=lambda b: (
                0 if b.get("mainOfficial") else (1 if b.get("official") else (2 if b.get("lang") in {"vi", "en"} else 3)),
                -(int(b.get("version") or 0)),
            ),
        )
        for b in prioritized:
            bkey = str(b.get("key") or "")
            if not bkey or bkey in seen_keys or not b.get("publicVisible", True):
                continue
            seen_keys.add(bkey)
            curated_versions.append(
                {
                    "key": bkey,
                    "version": str(b.get("version") or ""),
                    "lang": str(b.get("lang") or ""),
                    "lang_display": str(b.get("langDisplay") or b.get("lang") or "Original"),
                    "author": str(b.get("author") or ""),
                    "official": bool(b.get("official") or b.get("mainOfficial")),
                    "remarks": str(b.get("remarks") or ""),
                }
            )
            if len(curated_versions) >= 12:
                break

        return {
            "vjudge_id": vpid,
            "url": url,
            "requires_auth": False,
            "vjudge_username": username,
            "title": title_el.get_text(strip=True) if title_el else vpid,
            "time_limit": time_limit,
            "memory_limit": memory_limit,
            "source": source,
            "lang": desc_lang,
            "selected_desc_key": str(selected_brief.get("key")) if selected_brief else None,
            "versions": curated_versions,
            "sections": sections,
            "description_html": str(desc_el) if desc_el else None,
            "submit_methods": submit_methods,
            "languages": langs or get_remote_ojs(cookie_str).get(normalize_oj_name(oj), {}).get("languages", {}),
        }


def _clean_cookie(cookie_str: str | None) -> str:
    if not cookie_str:
        return ""
    val = cookie_str.strip()
    if val.lower().startswith("cookie:"):
        val = val[7:].strip()
    val = val.strip('"').strip("'")
    if val and "=" not in val:
        val = f"JSESSIONID={val}"
    return val


def login_vjudge(username: str, password: str) -> dict[str, Any]:
    """Attempt standard credential login on VJudge; surfaces CAPTCHA/Turnstile/invalid credentials cleanly."""
    with httpx.Client(timeout=20.0, headers=_build_headers(), follow_redirects=True) as client:
        client.get(VJUDGE_BASE)
        resp = client.post(
            f"{VJUDGE_BASE}/user/login",
            data={"username": username, "password": password},
            headers={
                **_build_headers(),
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            },
        )
        body = resp.text.strip()
        if resp.status_code == 200 and body == "success":
            cookies = "; ".join(f"{k}={v}" for k, v in client.cookies.items())
            return {"ok": True, "cookie": cookies, "username": username}

        parsed_msg = body
        try:
            j = resp.json()
            i18n = str(j.get("i18nKey") or "")
            if "invalid_credentials" in i18n:
                parsed_msg = "Sai tài khoản hoặc mật khẩu VJudge (hoặc tài khoản đăng nhập bằng Google/GitHub — hãy dùng cách dán Cookie JSESSIONID)."
            elif "captcha" in i18n or j.get("captcha"):
                parsed_msg = "VJudge yêu cầu xác thực CAPTCHA / Turnstile. Hãy đăng nhập trên vjudge.net rồi dán Cookie JSESSIONID."
            elif j.get("error"):
                parsed_msg = str(j["error"])
        except Exception:
            pass

        if "captcha" in body.lower() or "turnstile" in body.lower() or resp.status_code == 403:
            return {
                "ok": False,
                "captcha_required": True,
                "error": parsed_msg
                if "VJudge" in parsed_msg
                else "VJudge yêu cầu xác thực CAPTCHA / Cloudflare Turnstile. Hãy đăng nhập trên vjudge.net rồi dán cookie JSESSIONID.",
            }
        return {"ok": False, "captcha_required": False, "error": parsed_msg or f"HTTP {resp.status_code}"}


def _discover_submit_options(vpid: str, target_oj: str, cookie_str: str) -> tuple[list[str], str | None]:
    """Inspect VJudge problem dataJson & /user/remoteAccounts/list for allowed submit methods and READY bindingId."""
    import json
    methods: list[str] = []
    binding_id: str | None = None
    norm_oj = normalize_oj_name(target_oj)

    try:
        with httpx.Client(timeout=15.0, headers=_build_headers(cookie_str), follow_redirects=False) as client:
            resp = client.get(f"{VJUDGE_BASE}/problem/{vpid}")
            if resp.status_code == 200:
                soup = BeautifulSoup(resp.text, "lxml")
                data_ta = soup.select_one("textarea[name='dataJson']")
                if data_ta and data_ta.text:
                    dj = json.loads(data_ta.text)
                    flags = dj.get("submitMethods") or []
                    for idx, allowed in enumerate(flags):
                        if allowed and str(idx) not in methods:
                            methods.append(str(idx))

            # Query remoteAccounts/list (same call VJudge frontend JS makes!)
            acc_resp = client.get(
                f"{VJUDGE_BASE}/user/remoteAccounts/list",
                params={"oj": norm_oj},
                headers={**_build_headers(cookie_str), "Accept": "application/json"},
            )
            if acc_resp.status_code == 200:
                acc_data = acc_resp.json()
                groups = acc_data.get("groups") or {}
                oj_group = groups.get(norm_oj) or {}
                bindings = oj_group.get("bindings") or []
                ready = [b for b in bindings if b.get("runtimeStatus") == "READY" and b.get("id")]
                chosen = ready[0] if ready else (bindings[0] if bindings else None)
                if chosen and chosen.get("id"):
                    binding_id = str(chosen["id"])
    except Exception:
        pass

    if not methods:
        methods = ["1", "2", "0"] if binding_id else ["0", "1", "2"]
    return methods, binding_id


def submit_via_vjudge(
    *,
    target_oj: str,
    problem_code: str,
    language_id: str,
    source_code: str,
    cookie_str: str,
    open_code: bool = False,
) -> dict[str, Any]:
    """Relay code submission to vjudge.net/problem/submit/{OJ}-{probNum} using user's session cookie."""
    vpid = format_vjudge_prob_id(target_oj, problem_code)
    headers = {
        **_build_headers(cookie_str),
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Referer": f"{VJUDGE_BASE}/problem/{vpid}",
    }
    methods_to_try, binding_id = _discover_submit_options(vpid, target_oj, cookie_str)
    last_error = ""

    with httpx.Client(timeout=25.0, headers=headers, follow_redirects=False) as client:
        for method in methods_to_try:
            payload: dict[str, str] = {
                "language": language_id,
                "open": "1" if open_code else "0",
                "source": source_code,
                "method": method,
            }
            if binding_id and method in ("1", "2"):
                payload["bindingId"] = binding_id

            resp = client.post(f"{VJUDGE_BASE}/problem/submit/{vpid}", data=payload)
            if resp.status_code in (301, 302, 303, 401):
                return {
                    "ok": False,
                    "needs_session_refresh": True,
                    "error": "Phiên đăng nhập VJudge đã hết hạn hoặc chưa hợp lệ. Hãy cập nhật JSESSIONID cookie trong Profile.",
                }
            if resp.status_code == 403 or "turnstile" in resp.text.lower() or "captcha" in resp.text.lower():
                return {
                    "ok": False,
                    "captcha_required": True,
                    "error": f"VJudge trả về yêu cầu Turnstile/Captcha ({resp.text[:160]}). Hãy làm mới phiên trên vjudge.net.",
                }
            try:
                data = resp.json()
            except Exception:
                return {"ok": False, "error": f"Phản hồi bất thường từ VJudge (HTTP {resp.status_code}): {resp.text[:200]}"}

            if data.get("i18nKey") == "submit.error.submit_method_not_allowed":
                last_error = (
                    "Judge này không cho dùng bot chung của VJudge (submit_method_not_allowed). "
                    "Hãy vào vjudge.net → Settings/Account Bindings để liên kết tài khoản cá nhân (CF/AtCoder) rồi thử lại."
                )
                continue

            if data.get("i18nKey") == "submit.own_account.error.missing":
                oj_name = (data.get("i18nArgs") or {}).get("oj") or target_oj
                return {
                    "ok": False,
                    "error": (
                        f"Tài khoản VJudge của bạn chưa liên kết (Bind) tài khoản {oj_name}. "
                        f"Hãy vào vjudge.net → bấm vào tên tài khoản → Account Bindings để gắn tài khoản {oj_name} cá nhân rồi thử Submit lại."
                    ),
                }

            if data.get("error") or data.get("i18nKey"):
                return {"ok": False, "error": str(data.get("error") or data)}

            run_id = data.get("runId")
            if not run_id:
                return {"ok": False, "error": f"Không nhận được runId từ VJudge: {data}"}
            return {"ok": True, "run_id": str(run_id), "vjudge_id": vpid, "method": method}

    return {"ok": False, "error": last_error or "Không thể gửi bài với các phương thức submit hiện có."}


def fetch_run_info(run_id: str, cookie_str: str | None = None) -> dict[str, Any]:
    """Equivalent to Vjudge-api.run_info({ runId }) -> GET /solution/data/{runId}."""
    with httpx.Client(timeout=15.0, headers=_build_headers(cookie_str), follow_redirects=True) as client:
        resp = client.get(f"{VJUDGE_BASE}/solution/data/{run_id}")
        resp.raise_for_status()
        data = resp.json()

    processing = bool(data.get("processing"))
    raw_status = data.get("status") or data.get("statusCanonical") or "Queuing & Judging"
    canonical = "JUDGING" if processing else normalize_verdict(data.get("statusCanonical") or raw_status)
    return {
        "run_id": str(data.get("runId") or run_id),
        "processing": processing,
        "status": canonical,
        "raw_status": raw_status,
        "runtime_ms": data.get("runtime"),
        "memory_kb": data.get("memory"),
        "language": data.get("language"),
        "oj": data.get("oj"),
        "prob_num": data.get("probNum"),
        "remote_run_id": data.get("remoteRunId"),
    }


def submit_direct_vnoj(
    *,
    problem_code: str,
    language_id: str,
    source_code: str,
    cookie_str: str,
) -> dict[str, Any]:
    """Direct DMOJ/VNOJ submission using user's authenticated oj.vnoi.info session cookie + CSRF token."""
    base = "https://oj.vnoi.info"
    submit_url = f"{base}/problem/{problem_code}/submit"
    headers = {
        "User-Agent": UA,
        "Cookie": cookie_str.strip(),
        "Referer": submit_url,
        "Origin": base,
    }
    with httpx.Client(timeout=20.0, headers=headers, follow_redirects=False) as client:
        page = client.get(submit_url)
        if page.status_code in (301, 302, 303, 403):
            return {
                "ok": False,
                "needs_session_refresh": True,
                "error": "Phiên VNOJ (sessionid + csrftoken cookie) chưa hợp lệ hoặc đã hết hạn.",
            }
        soup = BeautifulSoup(page.text, "lxml")
        csrf_input = soup.select_one("input[name='csrfmiddlewaretoken']")
        csrf_val = csrf_input.get("value") if csrf_input else ""
        if not csrf_val:
            m = re.search(r"csrftoken=([^;]+)", cookie_str)
            csrf_val = m.group(1) if m else ""
        resp = client.post(
            submit_url,
            data={
                "csrfmiddlewaretoken": csrf_val,
                "language": language_id,
                "source": source_code,
            },
        )
        if resp.status_code in (301, 302, 303):
            loc = resp.headers.get("location", "")
            m = re.search(r"/submission/(\d+)", loc)
            return {
                "ok": True,
                "run_id": m.group(1) if m else loc,
                "submission_url": f"{base}{loc}" if loc.startswith("/") else loc,
            }
        return {"ok": False, "error": f"Không thể nộp thẳng lên VNOJ (HTTP {resp.status_code})"}
