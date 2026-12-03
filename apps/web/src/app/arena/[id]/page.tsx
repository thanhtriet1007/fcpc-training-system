"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Ban,
  Check,
  Copy,
  ExternalLink,
  Flag,
  Lock,
  Radio,
  RefreshCw,
  Send,
  Sparkles,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlatformBadge } from "@/components/Badges";
import SubmitCodeModal, { SubmitTargetProblem } from "@/components/SubmitCodeModal";
import {
  BroadcastScorebug,
  EsportsMatchData,
  MomentumChart,
  PlayByPlayTicker,
  PostMatchBoxScore,
  ProblemCardStatusBadge,
} from "@/components/EsportsBroadcastUI";

export default function EsportsMatchRoomPage() {
  const params = useParams();
  const matchId = Number(params.id);
  const { user } = useAuth();

  const [match, setMatch] = useState<EsportsMatchData | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [showRating, setShowRating] = useState(false);
  const [submitTarget, setSubmitTarget] = useState<SubmitTargetProblem | null>(null);

  const loadMatch = useCallback(async () => {
    if (!matchId) return;
    const res = await apiFetch<EsportsMatchData>(`/api/esports/matches/${matchId}`);
    setMatch(res);
  }, [matchId]);

  const syncNow = useCallback(async () => {
    if (!matchId) return;
    setSyncing(true);
    try {
      const res = await apiFetch<EsportsMatchData>(`/api/esports/matches/${matchId}/sync`, {
        method: "POST",
      });
      setMatch(res);
    } finally {
      setSyncing(false);
    }
  }, [matchId]);

  useEffect(() => {
    loadMatch().catch(() => {});
  }, [loadMatch]);

  useEffect(() => {
    if (!match || match.status !== "RUNNING" || !match.ends_at) return;
    const tick = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(match.ends_at!).getTime() - Date.now()) / 1000)
      );
      setRemaining(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    const poller = setInterval(() => {
      syncNow().catch(() => {});
    }, 20000);
    return () => {
      clearInterval(timer);
      clearInterval(poller);
    };
  }, [match, syncNow]);

  const sendDraftAction = async (action: "ban" | "pick" | "ace" | "auto_complete", problemKey?: string) => {
    setError("");
    setDraftBusy(true);
    try {
      const res = await apiFetch<EsportsMatchData>(`/api/esports/matches/${matchId}/draft`, {
        method: "POST",
        body: JSON.stringify({ action, problem_key: problemKey || null }),
      });
      setMatch(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Thao tác Draft thất bại");
    } finally {
      setDraftBusy(false);
    }
  };

  const finishEarly = async () => {
    const res = await apiFetch<EsportsMatchData>(`/api/esports/matches/${matchId}/finish`, {
      method: "POST",
    });
    setMatch(res);
  };

  const simulateStep = async (mode: "step" | "full" = "step") => {
    setSyncing(true);
    try {
      const res = await apiFetch<EsportsMatchData>(
        `/api/esports/matches/${matchId}/simulate?mode=${mode}`,
        { method: "POST" }
      );
      setMatch(res);
    } finally {
      setSyncing(false);
    }
  };

  const copyBroadcastLink = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/arena/${matchId}/broadcast`;
    await navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  if (!match) {
    return (
      <div className="space-y-4 py-4">
        <div className="h-28 rounded-xl bg-[#111318] border border-white/10" />
        <div className="h-64 rounded-xl bg-[#111318] border border-white/10" />
      </div>
    );
  }

  const ds = match.draft_state;
  const currentStep = ds?.queue?.[ds.turn_idx];
  const bansSet = new Set(ds?.bans || []);
  const picksSet = new Set(ds?.picks || []);
  const snap = match.snapshot || {};
  const problemStates = snap.problem_states || [];

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/arena" className="dmoj-btn text-xs py-1.5 px-3 hover:no-underline">
            <ArrowLeft size={13} /> Arena
          </Link>
          <h1 className="text-lg font-semibold text-zinc-100 truncate text-balance">
            {match.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={copyBroadcastLink} className="dmoj-btn text-xs py-1.5 px-3">
            {copiedLink ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
            {copiedLink ? "Đã copy link" : "Share Broadcast"}
          </button>
          <Link
            href={`/arena/${match.id}/broadcast`}
            className="dmoj-btn text-xs py-1.5 px-3 hover:no-underline"
          >
            <Radio size={13} className="text-rose-400" /> Broadcast View
          </Link>
          {match.status === "RUNNING" && (
            <>
              <button
                type="button"
                onClick={syncNow}
                disabled={syncing}
                className="dmoj-btn dmoj-btn-primary text-xs py-1.5 px-3"
              >
                <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
                {syncing ? "Syncing…" : "Sync Scoreboard"}
              </button>
              {user && match.opponent_type === "ghost_pacer" && (
                <button
                  type="button"
                  onClick={() => simulateStep("step")}
                  disabled={syncing}
                  className="dmoj-btn text-xs py-1.5 px-3"
                  title="Chạy thử 1 tình huống demo (không ảnh hưởng ELO)"
                >
                  <Zap size={13} className="text-amber-400" /> Demo Step
                </button>
              )}
              {user && (
                <button type="button" onClick={finishEarly} className="dmoj-btn text-xs py-1.5 px-3">
                  <Flag size={13} /> Kết thúc
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {error && <div className="dmoj-badge-wa px-3.5 py-2.5 rounded-lg text-xs font-medium">{error}</div>}

      {/* Scorebug */}
      <BroadcastScorebug match={match} remaining={remaining} />

      {/* DRAFT STAGE */}
      {match.status === "DRAFTING" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 dmoj-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <div className="text-xs font-mono text-sky-400 uppercase">
                  Pick &amp; Ban Draft · Step {(ds.turn_idx ?? 0) + 1}/{ds.queue?.length ?? 1}
                </div>
                <h2 className="text-base font-semibold text-zinc-100 mt-0.5 text-balance">
                  {currentStep
                    ? `Lượt ${currentStep.side.toUpperCase()}: ${
                        currentStep.action === "ban"
                          ? "CẤM (BAN) 1 bài không muốn đấu"
                          : currentStep.action === "pick"
                          ? "CHỌN (PICK) 1 bài vào trận"
                          : "GẮN THẺ ACE 1.5x điểm cho 1 bài đã Pick"
                      }`
                    : "Hoàn tất Draft"}
                </h2>
              </div>
              <button
                type="button"
                disabled={draftBusy}
                onClick={() => sendDraftAction("auto_complete")}
                className="dmoj-btn text-xs py-1.5 px-3"
              >
                <Zap size={13} className="text-amber-400" /> Auto-Draft &amp; Vào trận
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {(ds.pool || []).map((c) => {
                const isBanned = bansSet.has(c.key);
                const isPicked = picksSet.has(c.key);
                const isHomeAce = ds.home_ace === c.key;
                const isAwayAce = ds.away_ace === c.key;

                const canBan = currentStep?.action === "ban" && !isBanned && !isPicked;
                const canPick = currentStep?.action === "pick" && !isBanned && !isPicked;
                const canAce = currentStep?.action === "ace" && isPicked;

                return (
                  <div
                    key={c.key}
                    className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                      isBanned
                        ? "bg-rose-500/[0.06] border-rose-400/20 opacity-55"
                        : isPicked
                        ? "bg-sky-500/[0.08] border-sky-400/40"
                        : "bg-[#090a0f] border-white/10"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[11px] font-semibold text-zinc-100">
                        [{c.archetype}]
                      </span>
                      <span className="font-mono text-xs text-zinc-400 tabular-nums">
                        {c.rating ?? "?"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span className="uppercase font-mono">{c.platform}</span>
                      <div className="flex items-center gap-1">
                        {isHomeAce && <span className="dmoj-badge-info px-1.5 py-0.5 rounded text-[10px] font-mono">H-ACE 1.5x</span>}
                        {isAwayAce && <span className="dmoj-badge-wa px-1.5 py-0.5 rounded text-[10px] font-mono">A-ACE 1.5x</span>}
                      </div>
                    </div>

                    <div className="pt-1">
                      {isBanned ? (
                        <div className="text-[11px] font-mono text-rose-400 flex items-center gap-1">
                          <Ban size={12} /> BANNED ({ds.ban_by?.[c.key]?.toUpperCase()})
                        </div>
                      ) : canAce ? (
                        <button
                          type="button"
                          disabled={draftBusy}
                          onClick={() => sendDraftAction("ace", c.key)}
                          className="dmoj-btn dmoj-btn-primary w-full text-xs py-1"
                        >
                          <Sparkles size={12} /> Chọn làm Ace 1.5x
                        </button>
                      ) : isPicked ? (
                        <div className="text-[11px] font-mono text-sky-400 flex items-center gap-1">
                          <Check size={12} /> PICKED ({ds.pick_by?.[c.key]?.toUpperCase()})
                        </div>
                      ) : canBan ? (
                        <button
                          type="button"
                          disabled={draftBusy}
                          onClick={() => sendDraftAction("ban", c.key)}
                          className="dmoj-btn w-full text-xs py-1 text-rose-300 border-rose-400/30"
                        >
                          <Ban size={12} /> Cấm bài này
                        </button>
                      ) : canPick ? (
                        <button
                          type="button"
                          disabled={draftBusy}
                          onClick={() => sendDraftAction("pick", c.key)}
                          className="dmoj-btn dmoj-btn-primary w-full text-xs py-1"
                        >
                          <Check size={12} /> Chọn vào trận
                        </button>
                      ) : (
                        <span className="text-[11px] text-zinc-500">Chờ lượt…</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <aside className="dmoj-card p-4 space-y-3 h-fit">
            <div className="font-semibold text-sm text-zinc-100 border-b border-white/10 pb-2">
              Nhật ký Draft
            </div>
            {(ds.log || []).length === 0 ? (
              <p className="text-xs text-zinc-400 text-pretty">
                Chọn 1 chủ đề ở bên trái để thực hiện Ban đầu tiên.
              </p>
            ) : (
              <ul className="space-y-2 text-xs text-zinc-300">
                {ds.log.map((line, i) => (
                  <li key={i} className="bg-[#090a0f] border border-white/10 rounded-lg px-3 py-2 font-mono text-[11px]">
                    {line}
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}

      {/* LIVE OR FINISHED MATCH STAGE */}
      {match.status !== "DRAFTING" && (
        <>
          <PostMatchBoxScore match={match} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Problem Board */}
            <div className="lg:col-span-2 space-y-3">
              <div className="dmoj-panel overflow-x-auto">
                <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-zinc-100">Bảng đề thi đấu</span>
                  <label className="text-xs text-zinc-400 inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showRating}
                      onChange={(e) => setShowRating(e.target.checked)}
                    />
                    Hiện Rating (Spoiler)
                  </label>
                </div>

                <table className="dmoj-table">
                  <thead>
                    <tr>
                      <th className="w-10">#</th>
                      <th>Judge</th>
                      <th>Problem</th>
                      <th className="text-right">Pts</th>
                      {showRating && <th className="text-right">Rating</th>}
                      <th className="text-center">Status</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {problemStates.map((st) => {
                      const lockedByOther =
                        match.format === "lockout" && st.locked_by !== null;
                      return (
                        <tr key={st.key} className={lockedByOther ? "opacity-80" : ""}>
                          <td className="font-mono font-bold text-center text-zinc-100">
                            {st.index}
                          </td>
                          <td>
                            <PlatformBadge platform={st.platform} />
                          </td>
                          <td>
                            <div className="inline-flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setSubmitTarget({
                                    platform: st.platform,
                                    external_id: st.external_id,
                                    title: `${st.index}. ${st.title}`,
                                    url: st.url,
                                  })
                                }
                                className="font-medium text-left text-zinc-100 hover:text-sky-400"
                              >
                                {st.title}
                              </button>
                              <a
                                href={st.url}
                                target="_blank"
                                rel="noreferrer"
                                aria-label="Mở link gốc"
                                title="Mở link gốc"
                                className="text-zinc-500 hover:text-zinc-100"
                              >
                                <ExternalLink size={12} />
                              </a>
                              {st.home_ace && (
                                <span className="dmoj-badge-info px-1.5 py-0.5 rounded text-[10px] font-mono">
                                  H-ACE 1.5x
                                </span>
                              )}
                              {st.away_ace && (
                                <span className="dmoj-badge-wa px-1.5 py-0.5 rounded text-[10px] font-mono">
                                  A-ACE 1.5x
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="text-right font-mono font-semibold text-xs tabular-nums text-zinc-100">
                            {st.points}
                          </td>
                          {showRating && (
                            <td className="text-right font-mono text-xs tabular-nums text-zinc-400">
                              {st.rating ?? "—"}
                            </td>
                          )}
                          <td className="text-center">
                            <ProblemCardStatusBadge st={st} format={match.format} />
                          </td>
                          <td className="text-right whitespace-nowrap">
                            {lockedByOther ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-500 px-2">
                                <Lock size={11} /> Locked
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setSubmitTarget({
                                    platform: st.platform,
                                    external_id: st.external_id,
                                    title: `${st.index}. ${st.title}`,
                                    url: st.url,
                                  })
                                }
                                className="dmoj-btn dmoj-btn-primary py-1 px-2.5 text-xs"
                              >
                                <Send size={11} /> Đọc &amp; Submit
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <MomentumChart timeline={match.timeline || []} />
            </div>

            {/* Live Commentary Sidebar */}
            <aside className="space-y-4">
              <PlayByPlayTicker events={match.events || []} />
            </aside>
          </div>
        </>
      )}

      {submitTarget && (
        <SubmitCodeModal
          problem={submitTarget}
          onClose={() => setSubmitTarget(null)}
          onCompleted={() => syncNow()}
        />
      )}
    </div>
  );
}
