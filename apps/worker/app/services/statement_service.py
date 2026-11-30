from datetime import datetime, timezone
import html
import re
from typing import Any
from urllib.parse import urljoin

from bs4 import BeautifulSoup, NavigableString
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters import atcoder, leetcode, vjudge
from app.models import LinkedHandle, Problem, User

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
VJUDGE_CDN_BASE = "https://cdn.vjudge.net.cn"

BLOCKED_TAGS = {"script", "style", "link", "iframe", "noscript", "object", "embed", "form", "input", "button"}
ALLOWED_TAGS = {
    "p",
    "div",
    "span",
    "br",
    "hr",
    "b",
    "strong",
    "i",
    "em",
    "u",
    "s",
    "sup",
    "sub",
    "var",
    "code",
    "pre",
    "blockquote",
    "ul",
    "ol",
    "li",
    "dl",
    "dt",
    "dd",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "a",
    "img",
    "section",
    "center",
}
ALLOWED_CLASSES = {
    "tex-span",
    "tex-font-style-bf",
    "tex-font-style-it",
    "tex-font-style-tt",
    "tex-font-style-underline",
    "tex-font-size-small",
    "tex-font-size-tiny",
    "upper-index",
    "lower-index",
    "vjudge_sample",
    "sample-test",
    "math",
    "math-inline",
    "math-display",
    "sample-io",
    "example",
    "block",
}


def _rewrite_url(raw_url: str | None, base_url: str, *, allow_data_image: bool = False) -> str | None:
    if not raw_url:
        return None
    val = raw_url.strip()
    if not val:
        return None
    lower = val.lower()
    if lower.startswith("javascript:") or lower.startswith("vbscript:"):
        return None
    if lower.startswith("data:"):
        return val if allow_data_image and lower.startswith("data:image/") else None
    if "CDN_BASE_URL/" in val:
        suffix = val.split("CDN_BASE_URL/", 1)[1].lstrip("/")
        return f"{VJUDGE_CDN_BASE}/{suffix}"
    if val.startswith("//"):
        return f"https:{val}"
    if val.startswith(("http://", "https://")):
        return val
    return urljoin(base_url.rstrip("/") + "/", val)


def _normalize_math_delimiters(text: str, platform: str) -> str:
    # Codeforces uses $$$...$$$ (inline) and $$$$$$...$$$$$$ (display)
    text = re.sub(r"\$\$\$\$\$\$(.+?)\$\$\$\$\$\$", r"$$\1$$", text, flags=re.DOTALL)
    text = re.sub(r"\$\$\$(.+?)\$\$\$", r"$\1$", text, flags=re.DOTALL)
    # VNOJ / DMOJ uses ~...~ (inline) and ~~...~~ (display)
    if platform.lower() == "vnoj":
        text = re.sub(r"~~(.+?)~~", r"$$\1$$", text, flags=re.DOTALL)
        text = re.sub(r"(?<!~)~([^\s~](?:[^~]*?[^\s~])?)~(?!~)", r"$\1$", text)
    return text


def sanitize_statement_html(raw_html: str, base_url: str, platform: str) -> str:
    """Sanitize crawled HTML, normalize math delimiters outside code blocks, and fix relative URLs."""
    if not raw_html or not raw_html.strip():
        return ""
    soup = BeautifulSoup(raw_html, "lxml")
    root = soup.body if soup.body else soup

    for tag_name in BLOCKED_TAGS:
        for el in root.find_all(tag_name):
            el.decompose()

    # Drop AtCoder inline copy button wrappers if present
    for el in root.select(".btn-copy, .div-btn-copy, .io-style-copy"):
        el.decompose()

    for tag in list(root.find_all(True)):
        if tag.name not in ALLOWED_TAGS:
            tag.unwrap()
            continue

        new_attrs: dict[str, Any] = {}
        classes = [c for c in (tag.get("class") or []) if c in ALLOWED_CLASSES]
        if classes:
            new_attrs["class"] = classes

        if tag.name == "a":
            href = _rewrite_url(tag.get("href"), base_url)
            if href:
                new_attrs["href"] = href
                new_attrs["target"] = "_blank"
                new_attrs["rel"] = "noreferrer"
        elif tag.name == "img":
            raw_src = tag.get("src") or tag.get("data-src")
            src = _rewrite_url(raw_src, base_url, allow_data_image=True)
            if not src:
                tag.decompose()
                continue
            new_attrs["src"] = src
            new_attrs["referrerpolicy"] = "no-referrer"
            new_attrs["loading"] = "lazy"
            if tag.get("alt"):
                new_attrs["alt"] = str(tag.get("alt"))[:200]
        elif tag.name in {"td", "th"}:
            for span_attr in ("colspan", "rowspan"):
                if tag.get(span_attr):
                    new_attrs[span_attr] = tag.get(span_attr)

        # Mark sample <pre> blocks so KaTeX does not interpret literal '$' in test data
        if tag.name == "pre" and (
            tag.find_parent("table", class_="vjudge_sample") is not None
            or not tag.find("var")
        ):
            classes = list(dict.fromkeys([*classes, "sample-io"]))
            new_attrs["class"] = classes

        tag.attrs = new_attrs

    # Wrap CSES-style <span class="math ..."> and AtCoder <var>...</var> when not already delimited
    math_targets = list(root.select(".math, .math-inline, .math-display"))
    if platform.lower() == "atcoder":
        math_targets.extend(v for v in root.find_all("var") if not v.find(True))

    for el in math_targets:
        raw_txt = el.get_text().strip()
        if not raw_txt:
            continue
        if not (
            (raw_txt.startswith("$") and raw_txt.endswith("$"))
            or (raw_txt.startswith("\\(") and raw_txt.endswith("\\)"))
            or (raw_txt.startswith("\\[") and raw_txt.endswith("\\]"))
        ):
            is_disp = "math-display" in (el.get("class") or [])
            el.clear()
            el.append(NavigableString(f"$${raw_txt}$$" if is_disp else f"${raw_txt}$"))

    # Normalize $$$ and VNOJ ~ math syntax only inside text nodes outside <pre>, <code>, <a>
    for node in list(root.descendants):
        if isinstance(node, NavigableString):
            if node.find_parent(["pre", "code", "a"]) is not None:
                continue
            normalized = _normalize_math_delimiters(str(node), platform)
            if normalized != str(node):
                node.replace_with(NavigableString(normalized))

    return "".join(str(child) for child in root.contents).strip()


def _extract_samples_from_sections(sections: list[dict[str, str]], platform: str) -> list[dict[str, str]]:
    samples: list[dict[str, str]] = []
    # 1) VJudge unified <table class="vjudge_sample">
    for sec in sections:
        soup = BeautifulSoup(sec.get("html") or "", "lxml")
        for row in soup.select("table.vjudge_sample tbody tr, table.vjudge_sample tr"):
            pres = row.select("pre")
            if len(pres) >= 2:
                inp = pres[0].get_text("\n")
                out = pres[1].get_text("\n")
                samples.append({"input": inp.strip("\r\n"), "output": out.strip("\r\n")})
    if samples:
        return samples

    # 2) AtCoder-style separate "Sample Input X" / "Sample Output X" sections
    pending_input: str | None = None
    for sec in sections:
        t = (sec.get("title") or "").lower()
        if "sample input" in t or "input example" in t:
            pre = BeautifulSoup(sec.get("html") or "", "lxml").select_one("pre")
            pending_input = pre.get_text("\n").strip("\r\n") if pre else ""
        elif ("sample output" in t or "output example" in t) and pending_input is not None:
            pre = BeautifulSoup(sec.get("html") or "", "lxml").select_one("pre")
            out_val = pre.get_text("\n").strip("\r\n") if pre else ""
            samples.append({"input": pending_input, "output": out_val})
            pending_input = None
    if samples:
        return samples

    # 3) CSES Example / adjacent Input+Output <pre> pairs
    if platform.lower() == "cses":
        for sec in sections:
            soup = BeautifulSoup(sec.get("html") or "", "lxml")
            pres = [p.get_text("\n").strip("\r\n") for p in soup.select("pre")]
            for i in range(0, len(pres) - 1, 2):
                samples.append({"input": pres[i], "output": pres[i + 1]})
    return samples


def _fetch_leetcode_statement(external_id: str, title_hint: str | None = None, url_hint: str | None = None) -> dict[str, Any]:
    slug = external_id.strip()
    query = """
    query questionStatement($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        questionFrontendId
        title
        difficulty
        content
        exampleTestcaseList
      }
    }
    """
    data = leetcode._lc_query(query, {"titleSlug": slug})
    q = data.get("question")
    if not q or not q.get("content"):
        raise RuntimeError(f"Không tải được đề bài LeetCode '{slug}' (có thể là bài Premium).")

    clean_html = sanitize_statement_html(q["content"], "https://leetcode.com", "leetcode")
    examples = q.get("exampleTestcaseList") or []
    samples = [{"input": str(ex), "output": ""} for ex in examples if str(ex).strip()]

    return {
        "platform": "leetcode",
        "external_id": slug,
        "title": q.get("title") or title_hint or slug,
        "url": url_hint or f"https://leetcode.com/problems/{slug}/",
        "time_limit": None,
        "memory_limit": None,
        "source": f"LeetCode · {q.get('difficulty') or ''}".strip(" ·"),
        "lang": "en",
        "sections": [{"title": "Problem Statement", "html": clean_html}],
        "samples": samples,
        "versions": [],
        "selected_desc_key": None,
        "requires_auth": False,
        "fetched_from": "leetcode_graphql",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }


def _fetch_atcoder_direct_statement(external_id: str, url_hint: str | None = None, title_hint: str | None = None) -> dict[str, Any]:
    target_url = url_hint
    if not target_url or "atcoder.jp/contests/" not in target_url:
        idx = atcoder._fetch_problems_index()
        meta = idx.get(external_id)
        if meta and meta.get("url"):
            target_url = meta["url"]
    if not target_url:
        raise RuntimeError(f"Không xác định được URL AtCoder cho bài {external_id}")

    with httpx.Client(timeout=15.0, headers={"User-Agent": UA}, follow_redirects=True) as client:
        resp = client.get(target_url)
        resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "lxml")
    title_el = soup.select_one("span.h2")
    raw_title = title_el.get_text(" ", strip=True) if title_el else (title_hint or external_id)
    raw_title = re.sub(r"\s*Editorial\s*$", "", raw_title).strip()

    ts = soup.select_one("#task-statement")
    if ts is None:
        raise RuntimeError("Không tìm thấy #task-statement trên trang AtCoder")

    time_limit = None
    memory_limit = None
    meta_p = ts.find_previous_sibling("p")
    if meta_p:
        meta_txt = meta_p.get_text(" ", strip=True)
        tm = re.search(r"Time Limit:\s*([^/]+)", meta_txt)
        mm = re.search(r"Memory Limit:\s*(.+)$", meta_txt)
        if tm:
            time_limit = tm.group(1).strip()
        if mm:
            memory_limit = mm.group(1).strip()

    lang_container = ts.select_one("span.lang-en") or ts.select_one("span.lang-ja") or ts
    lang = "ja" if lang_container == ts.select_one("span.lang-ja") else "en"

    sections: list[dict[str, str]] = []
    parts = lang_container.select(".part")
    if parts:
        for part in parts:
            h3 = part.find("h3")
            sec_title = ""
            if h3:
                # Copy button inside h3 should not leak into title
                for btn in h3.select(".btn-copy, button, span.btn"):
                    btn.decompose()
                sec_title = h3.get_text(" ", strip=True)
                h3.decompose()
            cleaned = sanitize_statement_html(str(part), "https://atcoder.jp", "atcoder")
            if cleaned:
                sections.append({"title": sec_title, "html": cleaned})
    else:
        cleaned = sanitize_statement_html(str(lang_container), "https://atcoder.jp", "atcoder")
        if cleaned:
            sections.append({"title": "Problem Statement", "html": cleaned})

    if not sections:
        raise RuntimeError("Nội dung đề AtCoder trống")

    samples = _extract_samples_from_sections(sections, "atcoder")
    return {
        "platform": "atcoder",
        "external_id": external_id,
        "title": raw_title,
        "url": target_url,
        "time_limit": time_limit,
        "memory_limit": memory_limit,
        "source": "AtCoder Direct",
        "lang": lang,
        "sections": sections,
        "samples": samples,
        "versions": [],
        "selected_desc_key": None,
        "requires_auth": False,
        "fetched_from": "atcoder_direct",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }


def _fetch_cses_direct_statement(external_id: str, url_hint: str | None = None, title_hint: str | None = None) -> dict[str, Any]:
    target_url = url_hint or f"https://cses.fi/problemset/task/{external_id}"
    with httpx.Client(timeout=15.0, headers={"User-Agent": UA}, follow_redirects=True) as client:
        resp = client.get(target_url)
        resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "lxml")
    title_el = soup.select_one("div.title-block h1, h1")
    content_el = soup.select_one("div.content")
    if content_el is None:
        raise RuntimeError("Không tìm thấy nội dung đề CSES")

    time_limit = None
    memory_limit = None
    for li in soup.select("ul.task-constraints li"):
        txt = li.get_text(" ", strip=True)
        if txt.lower().startswith("time limit"):
            time_limit = txt.split(":", 1)[-1].strip()
        elif txt.lower().startswith("memory limit"):
            memory_limit = txt.split(":", 1)[-1].strip()

    for tc in content_el.select("ul.task-constraints"):
        tc.decompose()

    cleaned = sanitize_statement_html(str(content_el), "https://cses.fi", "cses")
    sections = [{"title": "Problem Statement", "html": cleaned}]
    samples = _extract_samples_from_sections(sections, "cses")
    return {
        "platform": "cses",
        "external_id": external_id,
        "title": title_el.get_text(strip=True) if title_el else (title_hint or external_id),
        "url": target_url,
        "time_limit": time_limit,
        "memory_limit": memory_limit,
        "source": "CSES Problem Set",
        "lang": "en",
        "sections": sections,
        "samples": samples,
        "versions": [],
        "selected_desc_key": None,
        "requires_auth": False,
        "fetched_from": "cses_direct",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }


def _fetch_via_vjudge_statement(
    platform: str,
    external_id: str,
    cookie_str: str | None,
    *,
    desc_key: str | None = None,
    title_hint: str | None = None,
    url_hint: str | None = None,
) -> dict[str, Any]:
    try:
        res = vjudge.fetch_problem_statement(platform, external_id, cookie_str=cookie_str, desc_key=desc_key)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 404:
            return {
                "platform": platform,
                "external_id": external_id,
                "title": title_hint or external_id,
                "url": url_hint or str(exc.request.url),
                "time_limit": None,
                "memory_limit": None,
                "source": None,
                "lang": None,
                "sections": [],
                "samples": [],
                "versions": [],
                "selected_desc_key": None,
                "requires_auth": False,
                "message": (
                    f"Bài {platform.upper()} {external_id} chưa có trên mirror VJudge (404). "
                    f"Bạn hãy mở trực tiếp link gốc để xem đề bài."
                ),
                "fetched_from": "vjudge_404",
                "fetched_at": datetime.now(timezone.utc).isoformat(),
            }
        raise
    if res.get("requires_auth"):
        return {
            "platform": platform,
            "external_id": external_id,
            "title": title_hint or external_id,
            "url": url_hint or res.get("url"),
            "time_limit": None,
            "memory_limit": None,
            "source": None,
            "lang": None,
            "sections": [],
            "samples": [],
            "versions": [],
            "selected_desc_key": None,
            "requires_auth": True,
            "message": (
                f"Cần kết nối VJudge Cookie trong Profile → Remote Judge Auth để tải đề "
                f"{platform.upper()} trực tiếp trong app."
            ),
            "fetched_from": "vjudge",
            "fetched_at": datetime.now(timezone.utc).isoformat(),
        }

    sanitized_sections: list[dict[str, str]] = []
    for sec in res.get("sections") or []:
        raw_content = sec.get("content") or ""
        if str(sec.get("format") or "HTML").upper() != "HTML":
            raw_content = f"<pre>{html.escape(raw_content)}</pre>"
        cleaned = sanitize_statement_html(raw_content, vjudge.VJUDGE_BASE, platform)
        if cleaned:
            sanitized_sections.append({"title": sec.get("title") or "", "html": cleaned})

    if not sanitized_sections and res.get("description_html"):
        cleaned = sanitize_statement_html(str(res["description_html"]), vjudge.VJUDGE_BASE, platform)
        if cleaned and "prob-descs" not in cleaned:
            sanitized_sections.append({"title": "Description", "html": cleaned})

    samples = _extract_samples_from_sections(sanitized_sections, platform)
    return {
        "platform": platform,
        "external_id": external_id,
        "title": res.get("title") or title_hint or external_id,
        "url": url_hint or res.get("url"),
        "time_limit": res.get("time_limit"),
        "memory_limit": res.get("memory_limit"),
        "source": res.get("source"),
        "lang": res.get("lang") or "en",
        "sections": sanitized_sections,
        "samples": samples,
        "versions": res.get("versions") or [],
        "selected_desc_key": res.get("selected_desc_key"),
        "requires_auth": False,
        "fetched_from": "vjudge",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }


def get_problem_statement(
    db: Session,
    user: User | None,
    platform: str,
    external_id: str,
    *,
    refresh: bool = False,
    desc_key: str | None = None,
) -> dict[str, Any]:
    plat = platform.strip().lower()
    ext = external_id.strip()

    prob = db.scalar(
        select(Problem).where(Problem.platform == plat, Problem.external_id == ext)
    )
    if (
        not refresh
        and not desc_key
        and prob is not None
        and isinstance(prob.statement_json, dict)
        and prob.statement_json.get("sections")
    ):
        cached = dict(prob.statement_json)
        # Patch previously cached VJudge CDN_BASE_URL placeholders on the fly
        patched_sections = []
        changed = False
        for sec in cached.get("sections") or []:
            h = sec.get("html") or ""
            fixed = re.sub(
                r"(?:https?://[^/\"'\s]+/)?CDN_BASE_URL/",
                f"{VJUDGE_CDN_BASE}/",
                h,
            )
            if fixed != h:
                changed = True
            patched_sections.append({**sec, "html": fixed})
        if changed:
            cached["sections"] = patched_sections
            prob.statement_json = cached
            db.commit()
        cached["cached"] = True
        return cached

    cookie_str: str | None = None
    if user is not None:
        lh = db.scalar(
            select(LinkedHandle).where(LinkedHandle.user_id == user.id, LinkedHandle.platform == "vjudge")
        )
        if lh and lh.session_cookie:
            cookie_str = lh.session_cookie

    title_hint = prob.title if prob else ext
    url_hint = prob.url if prob else None

    statement: dict[str, Any]
    if plat == "leetcode":
        statement = _fetch_leetcode_statement(ext, title_hint=title_hint, url_hint=url_hint)
    elif plat == "atcoder" and not desc_key:
        try:
            statement = _fetch_atcoder_direct_statement(ext, url_hint=url_hint, title_hint=title_hint)
        except Exception:
            statement = _fetch_via_vjudge_statement(
                plat, ext, cookie_str, desc_key=desc_key, title_hint=title_hint, url_hint=url_hint
            )
    elif plat == "cses" and not desc_key:
        try:
            statement = _fetch_cses_direct_statement(ext, url_hint=url_hint, title_hint=title_hint)
        except Exception:
            statement = _fetch_via_vjudge_statement(
                plat, ext, cookie_str, desc_key=desc_key, title_hint=title_hint, url_hint=url_hint
            )
    else:
        statement = _fetch_via_vjudge_statement(
            plat, ext, cookie_str, desc_key=desc_key, title_hint=title_hint, url_hint=url_hint
        )

    # Cache valid default statement (without version override) on Problem row
    if prob is not None and not desc_key and statement.get("sections") and not statement.get("requires_auth"):
        prob.statement_json = statement
        prob.statement_updated_at = datetime.now(timezone.utc)
        db.commit()

    statement["cached"] = False
    return statement
