from functools import lru_cache
import json

from app.config import DATA_DIR


@lru_cache(maxsize=1)
def load_taxonomy() -> list[dict]:
    path = DATA_DIR / "seeds" / "taxonomy.json"
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8")).get("topics", [])


def map_tags_to_canonical(raw_tags: list[str] | None) -> list[str]:
    if not raw_tags:
        return ["implementation-basics"]
    normalized = {t.strip().lower() for t in raw_tags if t and isinstance(t, str)}
    matched: list[str] = []
    for topic in load_taxonomy():
        topic_tags = {t.lower() for t in topic.get("tags", [])}
        if normalized & topic_tags:
            matched.append(topic["slug"])
            continue
        for raw in normalized:
            if any(tt in raw or raw in tt for tt in topic_tags):
                matched.append(topic["slug"])
                break
    return matched or ["implementation-basics"]
