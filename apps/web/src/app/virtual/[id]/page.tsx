"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Check, Clock, ExternalLink, Flag, RefreshCw, Send, Snowflake, Users } from "lucide-react";
import { apiFetch, formatDuration } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlatformBadge } from "@/components/Badges";
import SubmitCodeModal, { SubmitTargetProblem } from "@/components/SubmitCodeModal";

interface ProblemState {
  index: string;
  platform: string;
  external_id: string;
  title: string;
  url: string;
  solved: boolean;
  ac_minute: number | null;
  wrong_attempts: number;
  points: number;
  last_verdict: string | null;
}

interface SessionDetail {
  id: number;
  mode: string;
  title: string;
  source_contest_id: string | null;
  scoring_rule: string;
  duration_seconds: number;
  freeze_seconds_before_end: number;
  started_at: string;
  ends_at: string;
  status: string;
  problem_list: Array<{
    index?: string;
    problem_index?: string;
    platform: string;
    external_id: string;
    title: string;
    url: string;
    rating?: number | null;
    points?: number;
  }>;
  team_handles: Record<string, string[]>;
  last_checked_at: string | null;
  result_snapshot: {
    solved_count: number;
    total_points: number;
    total_penalty: number;
    virtual_rank: number | null;
    total_ghosts: number;
    freeze_active: boolean;
    remaining_seconds: number;
    problem_states: ProblemState[];
  };
}

export default function VirtualRoomPage() {
  const params = useParams();
  const sessionId = Number(params.id);
  const { user, setActiveContest } = useAuth();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [checking, setChecking] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [showTags, setShowTags] = useState(false);
  const [submitTarget, setSubmitTarget] = useState<SubmitTargetProblem | null>(null);

  const load = useCallback(async () => {
    if (!user || !sessionId) return;
    const res = await apiFetch<SessionDetail>(`/api/virtual/sessions/${sessionId}`);
    setSession(res);
    if (res.status === "RUNNING") {
      setActiveContest({
        id: res.id,
        title: res.title,
        mode: res.mode,
        ends_at: res.ends_at,
        status: res.status,
        solved_count: res.result_snapshot?.solved_count ?? 0,
        total_problems: res.problem_list?.length ?? 0,
      });
    } else {
      setActiveContest(null);
    }
  }, [sessionId, setActiveContest, user]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const checkNow = useCallback(async () => {
    if (!user || !sessionId) return;
    setChecking(true);
    try {
      const res = await apiFetch<{ session: SessionDetail }>(`/api/virtual/sessions/${sessionId}/check`, {
        method: "POST",
      });
      setSession(res.session);
      if (res.session.status !== "RUNNING") {
        setActiveContest(null);
      } else {
        setActiveContest({
          id: res.session.id,
          title: res.session.title,
          mode: res.session.mode,
          ends_at: res.session.ends_at,
          status: res.session.status,
          solved_count: res.session.result_snapshot?.solved_count ?? 0,
          total_problems: res.session.problem_list?.length ?? 0,
        });
      }
    } finally {
      setChecking(false);
    }
  }, [sessionId, setActiveContest, user]);

  useEffect(() => {
    if (!session) return;
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(session.ends_at).getTime() - Date.now()) / 1000));
      setRemaining(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    let poller: ReturnType<typeof setInterval> | null = null;
    if (session.status === "RUNNING") {
      poller = setInterval(() => {
        checkNow().catch(() => {});
      }, 45000);
    }
    return () => {
      clearInterval(timer);
      if (poller) clearInterval(poller);
    };
  }, [checkNow, session]);

  const finishEarly = async () => {
    const res = await apiFetch<SessionDetail>(`/api/virtual/sessions/${sessionId}/finish`, {
      method: "POST",
    });
    setSession(res);
    setActiveContest(null);
  };

  if (!user) {
    return (
      <div className="apple-card p-6 text-center mt-6">
        Vui lòng <Link href="/login" className="font-semibold">Sign In</Link> để vào phòng thi ảo.
      </div>
    );
  }

  if (!session) {
    return <div className="apple-card p-6 text-center mt-6">Đang tải phòng thi…</div>;
  }

  const snap = session.result_snapshot;
  const statesByKey = new Map(
    (snap?.problem_states || []).map((st) => [`${st.platform}:${st.external_id}`, st])
  );

  return (
    <div className="space-y-5">
      <div className="apple-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 text-[11px] font-semibold uppercase rounded-full dmoj-badge-info">
                {session.mode} · {session.scoring_rule.toUpperCase()}
              </span>
              {snap?.freeze_active && (
                <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full dmoj-badge-tle inline-flex items-center gap-1">
                  <Snowflake size={12} /> Scoreboard Frozen
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold tracking-tight mt-1">{session.title}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="px-4 py-2 rounded-xl bg-[var(--apple-surface-secondary)] text-center">
              <div className="text-[10px] font-semibold uppercase text-[var(--apple-label-secondary)] flex items-center gap-1 justify-center">
                <Clock size={11} /> {session.status === "RUNNING" ? "Remaining" : "Finished"}
              </div>
              <div className="font-mono tabular-nums font-bold text-lg text-[var(--apple-red)]">
                {session.status === "RUNNING" ? formatDuration(remaining) : "ENDED"}
              </div>
            </div>

            <button type="button" onClick={checkNow} disabled={checking} className="dmoj-btn dmoj-btn-primary">
              <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
              {checking ? "Checking…" : "Check Scoreboard"}
            </button>

            {session.status === "RUNNING" && (
              <button type="button" onClick={finishEarly} className="dmoj-btn">
                <Flag size={14} /> Kết thúc
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--apple-label-secondary)] pt-2 border-t border-[var(--apple-separator)]">
          <span className="inline-flex items-center gap-1">
            <Users size={13} /> Team Handles:{" "}
            <strong className="text-[var(--apple-label)]">
              {Object.entries(session.team_handles || {})
                .flatMap(([p, hs]) => hs.map((h) => `${p}:${h}`))
                .join(", ") || "Chưa gắn handle"}
            </strong>
          </span>
          {session.last_checked_at && (
            <span className="tabular-nums">Cập nhật: {new Date(session.last_checked_at).toLocaleTimeString("vi-VN")}</span>
          )}
          <label className="ml-auto flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showTags} onChange={(e) => setShowTags(e.target.checked)} />
            Hiện Rating (Spoiler)
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="apple-card p-4">
          <div className="text-xs text-[var(--apple-label-secondary)]">Problems Solved</div>
          <div className="text-2xl font-bold tabular-nums text-[var(--apple-green)] mt-1">
            {snap?.solved_count ?? 0} / {session.problem_list.length}
          </div>
        </div>
        <div className="apple-card p-4">
          <div className="text-xs text-[var(--apple-label-secondary)]">
            {session.scoring_rule === "cf" ? "CF Points" : "ICPC Penalty"}
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">
            {session.scoring_rule === "cf" ? snap?.total_points ?? 0 : snap?.total_penalty ?? 0}
          </div>
        </div>
        <div className="apple-card p-4">
          <div className="text-xs text-[var(--apple-label-secondary)]">Virtual Rank</div>
          <div className="text-2xl font-bold tabular-nums text-[var(--apple-accent)] mt-1">
            {snap?.virtual_rank ? `#${snap.virtual_rank} / ${snap.total_ghosts}` : "—"}
          </div>
        </div>
        <div className="apple-card p-4">
          <div className="text-xs text-[var(--apple-label-secondary)]">In-App Submit</div>
          <div className="text-xs mt-1.5 text-[var(--apple-label-secondary)]">
            Bấm <strong>Submit Code</strong> ngay từng dòng để bắn bài qua VJudge API & tự động cập nhật bảng điểm.
          </div>
        </div>
      </div>

      <div className="apple-inset overflow-x-auto">
        <table className="dmoj-table">
          <thead>
            <tr>
              <th className="w-12">#</th>
              <th>Judge</th>
              <th>Problem</th>
              {showTags && <th className="text-right">Rating</th>}
              <th className="text-center">Status</th>
              <th className="text-right">Penalty / Pts</th>
              <th className="text-right">Submit</th>
            </tr>
          </thead>
          <tbody>
            {session.problem_list.map((p, idx) => {
              const st = statesByKey.get(`${p.platform}:${p.external_id}`);
              const label = p.problem_index || p.index || String.fromCharCode(65 + idx);
              return (
                <tr key={`${p.platform}:${p.external_id}`}>
                  <td className="font-mono font-bold text-center">{label}</td>
                  <td><PlatformBadge platform={p.platform} /></td>
                  <td>
                    <button
                      type="button"
                      onClick={() =>
                        setSubmitTarget({
                          platform: p.platform,
                          external_id: p.external_id,
                          title: `${label}. ${p.title}`,
                          url: p.url,
                          virtual_session_id: session.id,
                        })
                      }
                      className="font-semibold text-left text-[#5ce1e6] hover:text-[#def9fa] inline-flex items-center gap-1.5"
                    >
                      {p.title}
                    </button>
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      title="Mở link gốc"
                      className="ml-1.5 text-dimWhite/60 hover:text-white inline-flex items-center align-middle"
                    >
                      <ExternalLink size={12} />
                    </a>
                    <span className="ml-2 text-xs font-mono text-[var(--apple-label-secondary)]">
                      {p.external_id}
                    </span>
                  </td>
                  {showTags && <td className="text-right font-mono tabular-nums text-xs">{p.rating ?? "—"}</td>}
                  <td className="text-center">
                    {st?.solved ? (
                      <span className="dmoj-badge-ac px-2.5 py-0.5 rounded-full font-mono tabular-nums text-xs font-semibold inline-flex items-center gap-1">
                        <Check size={12} /> +{st.wrong_attempts > 0 ? st.wrong_attempts : ""} ({st.ac_minute}m)
                      </span>
                    ) : st && st.wrong_attempts > 0 ? (
                      <span className="dmoj-badge-wa px-2.5 py-0.5 rounded-full font-mono tabular-nums text-xs font-semibold">
                        -{st.wrong_attempts} ({st.last_verdict})
                      </span>
                    ) : (
                      <span className="text-xs text-[var(--apple-label-tertiary)]">—</span>
                    )}
                  </td>
                  <td className="text-right font-mono tabular-nums text-xs">
                    {session.scoring_rule === "cf"
                      ? st?.points ?? 0
                      : st?.solved
                      ? `${(st.ac_minute ?? 0) + 20 * st.wrong_attempts} min`
                      : "—"}
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        setSubmitTarget({
                          platform: p.platform,
                          external_id: p.external_id,
                          title: `${label}. ${p.title}`,
                          url: p.url,
                          virtual_session_id: session.id,
                        })
                      }
                      className="dmoj-btn dmoj-btn-primary py-1 px-2.5 text-xs"
                    >
                      <Send size={11} /> Submit Code
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {submitTarget && (
        <SubmitCodeModal
          problem={submitTarget}
          onClose={() => setSubmitTarget(null)}
          onCompleted={() => checkNow()}
        />
      )}
    </div>
  );
}
