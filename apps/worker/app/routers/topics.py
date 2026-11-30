from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import TopicArticle, TopicCategory, TopicMasterySnapshot, User
from app.schemas import TopicArticleCreate
from app.security import get_current_user, get_optional_user

router = APIRouter(prefix="/api/topics", tags=["topics"])


@router.get("")
def list_topics(
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    categories = db.scalars(select(TopicCategory).order_by(TopicCategory.sort_order.asc())).all()
    if user is not None:
        articles = db.scalars(
            select(TopicArticle).where((TopicArticle.user_id.is_(None)) | (TopicArticle.user_id == user.id))
        ).all()
        mastery_map = {
            m.topic_slug: m
            for m in db.scalars(
                select(TopicMasterySnapshot).where(TopicMasterySnapshot.user_id == user.id)
            ).all()
        }
    else:
        articles = db.scalars(select(TopicArticle).where(TopicArticle.user_id.is_(None))).all()
        mastery_map = {}

    art_by_slug: dict[str, list[dict]] = {}
    for a in articles:
        art_by_slug.setdefault(a.topic_slug, []).append(
            {
                "id": a.id,
                "title": a.title,
                "url": a.url,
                "source": a.source,
                "language": a.language,
                "difficulty": a.difficulty,
                "is_curated": a.is_curated,
            }
        )

    return {
        "topics": [
            {
                "slug": c.slug,
                "name": c.name,
                "name_vi": c.name_vi,
                "level": c.level,
                "raw_tags": c.raw_tags or [],
                "articles": art_by_slug.get(c.slug, []),
                "mastery": (
                    {
                        "ability_estimate": mastery_map[c.slug].ability_estimate,
                        "heat_score": mastery_map[c.slug].heat_score,
                        "solved_count": mastery_map[c.slug].solved_count,
                        "attempted_count": mastery_map[c.slug].attempted_count,
                        "diagnosis": mastery_map[c.slug].diagnosis,
                    }
                    if c.slug in mastery_map
                    else None
                ),
            }
            for c in categories
        ]
    }


@router.post("/{slug}/articles", status_code=201)
def add_custom_article(
    slug: str,
    payload: TopicArticleCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cat = db.get(TopicCategory, slug)
    if cat is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    art = TopicArticle(
        topic_slug=slug,
        user_id=user.id,
        title=payload.title.strip(),
        url=payload.url.strip(),
        source="custom",
        language=payload.language,
        difficulty=payload.difficulty,
        is_curated=False,
    )
    db.add(art)
    db.commit()
    db.refresh(art)
    return {"id": art.id, "title": art.title, "url": art.url, "source": art.source}


@router.delete("/articles/{article_id}")
def delete_custom_article(
    article_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    art = db.get(TopicArticle, article_id)
    if art is None or art.user_id != user.id:
        raise HTTPException(status_code=404, detail="Custom article not found")
    db.delete(art)
    db.commit()
    return {"deleted": True}
