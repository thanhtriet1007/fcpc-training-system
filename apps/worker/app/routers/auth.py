from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import DailyGoalConfig, LinkedHandle, User
from app.schemas import (
    LoginRequest,
    RegisterRequest,
    TokenResponse,
    UpdateHandlesRequest,
    UpdatePreferencesRequest,
    UserOut,
)
from app.security import create_access_token, get_current_user, hash_password, verify_password
from app.services.daily_goal_service import reconcile_daily_goals

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _serialize_user(user: User, db: Session) -> UserOut:
    handles = db.scalars(select(LinkedHandle).where(LinkedHandle.user_id == user.id)).all()
    return UserOut(
        id=user.id,
        username=user.username,
        email=user.email,
        display_name=user.display_name,
        role=user.role,
        timezone=user.timezone,
        theme_pref=user.theme_pref,
        handles=[
            {
                "id": h.id,
                "platform": h.platform,
                "handle": h.handle,
                "current_rating": h.current_rating,
                "max_rating": h.max_rating,
                "rank_title": h.rank_title,
                "avatar_url": h.avatar_url,
                "last_synced_at": h.last_synced_at.isoformat() if h.last_synced_at else None,
                "last_sync_status": h.last_sync_status,
                "last_sync_error": h.last_sync_error,
                "has_session_cookie": bool(h.session_cookie),
            }
            for h in handles
        ],
    )


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    existing = db.scalar(
        select(User).where(or_(User.username == payload.username, User.email == payload.email))
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="Username hoặc Email đã tồn tại")

    user = User(
        username=payload.username.strip(),
        email=payload.email.strip().lower(),
        password_hash=hash_password(payload.password),
        display_name=(payload.display_name or payload.username).strip(),
        timezone=payload.timezone or "Asia/Ho_Chi_Minh",
    )
    db.add(user)
    db.flush()
    db.add(DailyGoalConfig(user_id=user.id))
    db.commit()
    db.refresh(user)
    reconcile_daily_goals(db, user)

    token = create_access_token(user.id, user.username)
    return TokenResponse(access_token=token, user=_serialize_user(user, db))


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    ident = payload.identifier.strip()
    user = db.scalar(
        select(User).where(or_(User.username == ident, User.email == ident.lower()))
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Sai tài khoản hoặc mật khẩu")

    token = create_access_token(user.id, user.username)
    return TokenResponse(access_token=token, user=_serialize_user(user, db))


@router.get("/me", response_model=UserOut)
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _serialize_user(user, db)


@router.patch("/preferences", response_model=UserOut)
def update_preferences(
    payload: UpdatePreferencesRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.display_name is not None:
        user.display_name = payload.display_name.strip() or user.username
    if payload.timezone is not None:
        user.timezone = payload.timezone
    if payload.theme_pref in {"light", "dark"}:
        user.theme_pref = payload.theme_pref
    db.commit()
    db.refresh(user)
    return _serialize_user(user, db)


@router.put("/handles", response_model=UserOut)
def update_handles(
    payload: UpdateHandlesRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    valid_platforms = {"codeforces", "atcoder", "leetcode", "vnoj", "vjudge"}
    for item in payload.handles:
        plat = item.platform.strip().lower()
        if plat not in valid_platforms:
            continue
        handle_val = item.handle.strip()
        existing = db.scalar(
            select(LinkedHandle).where(LinkedHandle.user_id == user.id, LinkedHandle.platform == plat)
        )
        if not handle_val and not item.session_cookie:
            if existing is not None:
                db.delete(existing)
        elif existing is None:
            db.add(
                LinkedHandle(
                    user_id=user.id,
                    platform=plat,
                    handle=handle_val or plat,
                    session_cookie=item.session_cookie.strip() if item.session_cookie else None,
                    last_sync_status="pending",
                )
            )
        else:
            if handle_val and existing.handle != handle_val:
                existing.handle = handle_val
                existing.last_sync_status = "pending"
                existing.last_sync_error = None
            if item.session_cookie is not None:
                existing.session_cookie = item.session_cookie.strip() or None
    db.commit()
    return _serialize_user(user, db)
