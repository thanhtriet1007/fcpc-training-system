import json
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import DATA_DIR
from app.models import TopicArticle, TopicCategory


def seed_taxonomy_and_articles(db: Session) -> None:
    tax_path = DATA_DIR / "seeds" / "taxonomy.json"
    art_path = DATA_DIR / "seeds" / "topic_articles.json"

    if tax_path.exists():
        data = json.loads(tax_path.read_text(encoding="utf-8"))
        for item in data.get("topics", []):
            existing = db.get(TopicCategory, item["slug"])
            if existing is None:
                db.add(
                    TopicCategory(
                        slug=item["slug"],
                        name=item["name"],
                        name_vi=item["name_vi"],
                        level=item["level"],
                        sort_order=item["order"],
                        raw_tags=item.get("tags", []),
                    )
                )
            else:
                existing.name = item["name"]
                existing.name_vi = item["name_vi"]
                existing.level = item["level"]
                existing.sort_order = item["order"]
                existing.raw_tags = item.get("tags", [])
        db.commit()

    if art_path.exists():
        data = json.loads(art_path.read_text(encoding="utf-8"))
        existing_urls = set(
            db.scalars(select(TopicArticle.url).where(TopicArticle.is_curated.is_(True))).all()
        )
        for art in data.get("articles", []):
            if art["url"] not in existing_urls:
                db.add(
                    TopicArticle(
                        topic_slug=art["topic_slug"],
                        title=art["title"],
                        url=art["url"],
                        source=art["source"],
                        language=art["language"],
                        difficulty=art.get("difficulty", 1),
                        is_curated=True,
                    )
                )
        db.commit()
