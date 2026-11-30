import re
from bs4 import BeautifulSoup
import httpx

from app.adapters.base import NormalizedProblem

CSES_URL = "https://cses.fi/problemset/"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"

SECTION_TAG_MAP = {
    "introductory problems": ("implementation", 1000),
    "sorting and searching": ("sorting", 1300),
    "dynamic programming": ("dp", 1500),
    "graph algorithms": ("graphs", 1600),
    "range queries": ("data structures", 1700),
    "tree algorithms": ("trees", 1700),
    "mathematics": ("math", 1650),
    "string algorithms": ("strings", 1800),
    "geometry": ("geometry", 1900),
    "sliding window problems": ("sliding-window", 1450),
    "bitwise operations": ("bitmask", 1600),
    "construction problems": ("constructive algorithms", 1800),
    "advanced techniques": ("dp", 2100),
    "advanced graph problems": ("flows", 2200),
    "counting problems": ("combinatorics", 2000),
    "interactive problems": ("binary search", 1900),
    "additional problems": ("constructive algorithms", 1950),
}


def fetch_problem_catalog() -> list[NormalizedProblem]:
    with httpx.Client(timeout=20.0, headers={"User-Agent": UA}, follow_redirects=True) as client:
        resp = client.get(CSES_URL)
        resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "lxml")
    problems: list[NormalizedProblem] = []

    for h2 in soup.select("h2"):
        sec_name = h2.get_text(strip=True)
        sec_key = sec_name.lower()
        if sec_key == "general":
            continue
        ul = h2.find_next_sibling("ul", class_="task-list")
        if ul is None:
            continue

        mapped_tag, base_rating = SECTION_TAG_MAP.get(sec_key, ("implementation", 1500))
        tasks = ul.select("li.task")
        for idx, li in enumerate(tasks):
            a = li.find("a", href=re.compile(r"/problemset/task/(\d+)"))
            if not a:
                continue
            m = re.search(r"/problemset/task/(\d+)", a.get("href", ""))
            if not m:
                continue
            task_id = m.group(1)
            title = a.get_text(strip=True)
            detail = li.select_one(".detail")
            solved_global = None
            if detail:
                dm = re.search(r"(\d+)\s*/\s*\d+", detail.get_text(strip=True))
                if dm:
                    solved_global = int(dm.group(1))

            # Progressive rating estimate within each CSES section
            est_rating = min(2600, base_rating + (idx * 25))
            problems.append(
                NormalizedProblem(
                    platform="cses",
                    external_id=task_id,
                    title=title,
                    url=f"https://cses.fi/problemset/task/{task_id}",
                    rating=est_rating,
                    tags=[mapped_tag, sec_name.lower()],
                    solved_count_global=solved_global,
                )
            )
    return problems
