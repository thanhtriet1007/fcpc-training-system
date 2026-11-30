from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.adapters import vjudge
from app.adapters.base import NormalizedProblem
from app.analytics.weakness_engine import recompute_analytics
from app.db import ensure_utc, get_db
from app.models import LinkedHandle, RemoteSubmitJob, Submission, User, VirtualSession
from app.schemas import RemoteSubmitRequest, SessionSyncRequest, VjudgeLoginRequest
from app.security import get_current_user
from app.services.daily_goal_service import reconcile_daily_goals
from app.services.sync_service import upsert_problem

router = APIRouter(prefix="/api/submit", tags=["remote-submit-vjudge"])


def _get_handle(db: Session, user_id: int, platform: str) -> LinkedHandle | None:
    return db.scalar(
        select(LinkedHandle).where(LinkedHandle.user_id == user_id, LinkedHandle.platform == platform)
    )


def _serialize_job(job: RemoteSubmitJob) -> dict[str, Any]:
    return {
        "id": job.id,
        "relay_provider": job.relay_provider,
        "target_oj": job.target_oj,
        "problem_code": job.problem_code,
        "language_id": job.language_id,
        "remote_run_id": job.remote_run_id,
        "status": job.status,
        "raw_status": job.raw_status,
        "runtime_ms": job.runtime_ms,
        "memory_kb": job.memory_kb,
        "error_message": job.error_message,
        "virtual_session_id": job.virtual_session_id,
        "created_at": (ensure_utc(job.created_at) or job.created_at).isoformat(),
        "updated_at": (ensure_utc(job.updated_at) or job.updated_at).isoformat(),
    }


@router.get("/vjudge/remote-ojs")
def list_remote_ojs(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    lh = _get_handle(db, user.id, "vjudge")
    return {"ojs": vjudge.get_remote_ojs(lh.session_cookie if lh else None)}


@router.get("/vjudge/solve-detail/{username}")
def get_vjudge_solve_detail(username: str):
    try:
        return vjudge.fetch_solve_detail(username)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/vjudge/remote-accounts")
def list_vjudge_remote_accounts(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    lh = _get_handle(db, user.id, "vjudge")
    if not lh or not lh.session_cookie:
        return {"session_valid": False, "accounts": []}
    res = vjudge.fetch_remote_accounts(lh.session_cookie)
    accounts = []
    for oj, grp in (res.get("groups") or {}).items():
        for b in grp.get("bindings", []):
            accounts.append(
                {
                    "oj": oj,
                    "binding_id": b.get("id"),
                    "account_id": b.get("accountId"),
                    "health_status": b.get("healthStatus"),
                    "runtime_status": b.get("runtimeStatus"),
                }
            )
    return {"session_valid": res["session_valid"], "accounts": accounts}


@router.get("/vjudge/problem/{oj}/{prob_code}")
def get_vjudge_problem(
    oj: str,
    prob_code: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    lh = _get_handle(db, user.id, "vjudge")
    try:
        return vjudge.fetch_problem_statement(oj, prob_code, lh.session_cookie if lh else None)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/vjudge/auth")
def authenticate_vjudge(
    payload: VjudgeLoginRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    username = payload.username.strip()
    if not username:
        raise HTTPException(status_code=400, detail="Vui lòng nhập VJudge Username")

    cookie_to_save = vjudge._clean_cookie(payload.session_cookie)
    if not cookie_to_save:
        if not payload.password or payload.password == "session-cookie-only":
            raise HTTPException(
                status_code=400,
                detail="Vui lòng nhập Mật khẩu VJudge hoặc dán Session Cookie (JSESSIONID=...; JSESSlONID=...).",
            )
        res = vjudge.login_vjudge(username, payload.password)
        if not res.get("ok"):
            raise HTTPException(status_code=400, detail=res.get("error") or "VJudge login failed")
        cookie_to_save = res["cookie"]

    lh = _get_handle(db, user.id, "vjudge")
    if lh is None:
        lh = LinkedHandle(user_id=user.id, platform="vjudge", handle=username)
        db.add(lh)
    else:
        lh.handle = username
    lh.session_cookie = cookie_to_save
    lh.last_sync_status = "ok"
    lh.last_sync_error = None
    lh.last_synced_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True, "handle": lh.handle, "has_session_cookie": True}


@router.post("/session-sync")
def sync_browser_sessions(
    payload: SessionSyncRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Receive fresh VJudge / VNOJ cookies from the browser extension without manual copy-paste."""
    now = datetime.now(timezone.utc)
    vj_received = False
    vj_saved = False
    vj_valid: bool | None = None
    vnoj_received = False
    vnoj_saved = False

    if payload.vjudge_cookie:
        cleaned_vj = vjudge._clean_cookie(payload.vjudge_cookie)
        if cleaned_vj:
            vj_received = True
            check = vjudge.keepalive_vjudge_session(cleaned_vj)
            vj_valid = bool(check.get("session_valid"))
            final_cookie = check.get("updated_cookie") or cleaned_vj
            lh = _get_handle(db, user.id, "vjudge")
            # Do not overwrite an existing cookie with an unauthenticated/partial cookie (e.g. cf_clearance only)
            if vj_valid or lh is None or not lh.session_cookie:
                if lh is None:
                    lh = LinkedHandle(
                        user_id=user.id,
                        platform="vjudge",
                        handle=(payload.vjudge_username or user.username).strip(),
                    )
                    db.add(lh)
                elif payload.vjudge_username and payload.vjudge_username.strip():
                    lh.handle = payload.vjudge_username.strip()
                lh.session_cookie = final_cookie
                lh.last_sync_status = "ok" if vj_valid else "expired"
                lh.last_sync_error = None if vj_valid else "VJudge cookie chưa đăng nhập hoặc đã hết hạn."
                lh.last_synced_at = now
                vj_saved = True

    if payload.vnoj_cookie:
        cleaned_vnoj = payload.vnoj_cookie.strip()
        if cleaned_vnoj:
            vnoj_received = True
            lh_vnoj = _get_handle(db, user.id, "vnoj")
            if lh_vnoj is None:
                lh_vnoj = LinkedHandle(user_id=user.id, platform="vnoj", handle=user.username)
                db.add(lh_vnoj)
            lh_vnoj.session_cookie = cleaned_vnoj
            lh_vnoj.last_sync_status = "ok"
            lh_vnoj.last_sync_error = None
            lh_vnoj.last_synced_at = now
            vnoj_saved = True

    if not vj_received and not vnoj_received:
        raise HTTPException(status_code=400, detail="Không có cookie VJudge hoặc VNOJ nào được gửi lên.")

    db.commit()
    return {"ok": True, "vjudge_saved": vj_saved, "vjudge_valid": vj_valid, "vnoj_saved": vnoj_saved}


@router.post("/vjudge/keepalive")
def trigger_vjudge_keepalive(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Ping VJudge now to keep the stored session alive and capture rotated cookies."""
    lh = _get_handle(db, user.id, "vjudge")
    if not lh or not lh.session_cookie:
        return {"session_valid": False, "has_cookie": False}
    res = vjudge.keepalive_vjudge_session(lh.session_cookie)
    if res.get("updated_cookie"):
        lh.session_cookie = res["updated_cookie"]
    lh.last_sync_status = "ok" if res.get("session_valid") else "expired"
    lh.last_sync_error = None if res.get("session_valid") else "VJudge session expired"
    lh.last_synced_at = datetime.now(timezone.utc)
    db.commit()
    return {"session_valid": bool(res.get("session_valid")), "has_cookie": True}


@router.post("/remote", status_code=201)
def submit_remote_code(
    payload: RemoteSubmitRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    provider = payload.relay_provider.lower()
    job = RemoteSubmitJob(
        user_id=user.id,
        virtual_session_id=payload.virtual_session_id,
        relay_provider=provider,
        target_oj=payload.target_oj.lower(),
        problem_code=payload.problem_code.strip(),
        language_id=payload.language_id,
        source_code=payload.source_code,
        status="QUEUED",
        raw_status="Submitting to official judge...",
    )
    db.add(job)
    db.flush()

    if provider == "vjudge":
        lh = _get_handle(db, user.id, "vjudge")
        if not lh or not lh.session_cookie:
            job.status = "ERROR"
            job.error_message = (
                "Chưa kết nối phiên VJudge. Hãy vào Profile → VJudge Relay để đăng nhập hoặc dán cookie JSESSIONID."
            )
            db.commit()
            raise HTTPException(status_code=400, detail=job.error_message)

        res = vjudge.submit_via_vjudge(
            target_oj=payload.target_oj,
            problem_code=payload.problem_code,
            language_id=payload.language_id,
            source_code=payload.source_code,
            cookie_str=lh.session_cookie,
            open_code=payload.open_code,
        )
        if not res.get("ok"):
            job.status = "ERROR"
            job.error_message = res.get("error")
            job.updated_at = datetime.now(timezone.utc)
            db.commit()
            raise HTTPException(status_code=400, detail=job.error_message)

        job.remote_run_id = res["run_id"]
        job.status = "JUDGING"
        job.raw_status = "Queuing & Judging"
        job.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)
        return _serialize_job(job)

    if provider == "vnoj_direct":
        lh = _get_handle(db, user.id, "vnoj")
        if not lh or not lh.session_cookie:
            job.status = "ERROR"
            job.error_message = "Chưa có VNOJ Session Cookie (sessionid + csrftoken) trong Profile."
            db.commit()
            raise HTTPException(status_code=400, detail=job.error_message)

        res = vjudge.submit_direct_vnoj(
            problem_code=payload.problem_code,
            language_id=payload.language_id,
            source_code=payload.source_code,
            cookie_str=lh.session_cookie,
        )
        if not res.get("ok"):
            job.status = "ERROR"
            job.error_message = res.get("error")
            job.updated_at = datetime.now(timezone.utc)
            db.commit()
            raise HTTPException(status_code=400, detail=job.error_message)

        job.remote_run_id = str(res["run_id"])
        job.status = "JUDGING"
        job.raw_status = "Submitted to VNOJ"
        job.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)
        return _serialize_job(job)

    raise HTTPException(status_code=400, detail=f"Unsupported relay_provider: {provider}")


@router.get("/jobs")
def list_submit_jobs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(RemoteSubmitJob)
        .where(RemoteSubmitJob.user_id == user.id)
        .order_by(desc(RemoteSubmitJob.created_at))
        .limit(30)
    ).all()
    return {"items": [_serialize_job(j) for j in rows]}


@router.get("/jobs/{job_id}/poll")
def poll_submit_job(
    job_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = db.get(RemoteSubmitJob, job_id)
    if job is None or job.user_id != user.id:
        raise HTTPException(status_code=404, detail="Submit job not found")

    if job.status in {"AC", "WA", "TLE", "MLE", "RTE", "CE", "ERROR"} or not job.remote_run_id:
        return _serialize_job(job)

    if job.relay_provider == "vjudge":
        lh = _get_handle(db, user.id, "vjudge")
        try:
            info = vjudge.fetch_run_info(job.remote_run_id, lh.session_cookie if lh else None)
            job.status = info["status"]
            job.raw_status = info["raw_status"]
            job.runtime_ms = info.get("runtime_ms")
            job.memory_kb = info.get("memory_kb")
            job.updated_at = datetime.now(timezone.utc)

            if not info["processing"] and job.status != "JUDGING":
                _record_finished_remote_submission(db, user, job)
            db.commit()
        except Exception as exc:
            job.error_message = str(exc)
            db.commit()

    return _serialize_job(job)


def _record_finished_remote_submission(db: Session, user: User, job: RemoteSubmitJob) -> None:
    ext_sub = f"remote:{job.relay_provider}:{job.remote_run_id}"
    exists = db.scalar(
        select(Submission).where(
            Submission.user_id == user.id,
            Submission.platform == job.target_oj,
            Submission.external_sub_id == ext_sub,
        )
    )
    if exists is not None:
        return

    prob = upsert_problem(
        db,
        NormalizedProblem(
            platform=job.target_oj,
            external_id=job.problem_code,
            title=job.problem_code,
            url=(
                f"https://vjudge.net/problem/{vjudge.format_vjudge_prob_id(job.target_oj, job.problem_code)}"
                if job.relay_provider == "vjudge"
                else f"https://oj.vnoi.info/problem/{job.problem_code}"
            ),
            tags=[job.target_oj],
        ),
    )
    ptype = "VIRTUAL" if job.virtual_session_id else "PRACTICE"
    db.add(
        Submission(
            user_id=user.id,
            platform=job.target_oj,
            external_sub_id=ext_sub,
            problem_id=prob.id,
            verdict=job.status,
            raw_verdict=job.raw_status,
            language=job.language_id,
            submitted_at=ensure_utc(job.created_at) or datetime.now(timezone.utc),
            participant_type=ptype,
            is_manual_override=True,  # ensures Virtual Arena scores remote-submitted jobs immediately
        )
    )
    db.commit()
    reconcile_daily_goals(db, user)
    recompute_analytics(db, user)
