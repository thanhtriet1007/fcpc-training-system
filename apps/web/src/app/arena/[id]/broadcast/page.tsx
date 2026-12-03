"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, Copy, Lock, Radio } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { PlatformBadge } from "@/components/Badges";
import {
  BroadcastScorebug,
  EsportsMatchData,
  MomentumChart,
  PlayByPlayTicker,
  PostMatchBoxScore,
  ProblemCardStatusBadge,
} from "@/components/EsportsBroadcastUI";

export default function EsportsBroadcastPage() {
  const params = useParams();
  const matchId = Number(params.id);

  const [match, setMatch] = useState<EsportsMatchData | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [copied, setCopied] = useState(false);

  const poll = useCallback(async () => {
    if (!matchId) return;
    const res = await apiFetch<EsportsMatchData>(`/api/esports/matches/${matchId}/sync`, {
      method: "POST",
    });
    setMatch(res);
  }, [matchId]);

  useEffect(() => {
    poll().catch(() => {});
  }, [poll]);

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
      poll().catch(() => {});
    }, 8000);
    return () => {
      clearInterval(timer);
      clearInterval(poller);
    };
  }, [match, poll]);

  const copyUrl = async () => {
    if (typeof window === "undefined") return;
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!match) {
    return (
      <div className="space-y-4 py-6">
        <div className="h-32 rounded-xl bg-[#111318] border border-white/10" />
        <div className="h-72 rounded-xl bg-[#111318] border border-white/10" />
      </div>
    );
  }

  const problemStates = match.snapshot?.problem_states || [];

  return (
    <div className="space-y-5">
      {/* Broadcast Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <Link href={`/arena/${match.id}`} className="dmoj-btn text-xs py-1.5 px-3 hover:no-underline">
            <ArrowLeft size={13} /> Match Room
          </Link>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-rose-500/15 border border-rose-400/30 text-rose-300 font-mono text-[11px] font-semibold">
            <Radio size={12} /> {match.status === "RUNNING" ? "LIVE BROADCAST" : "BROADCAST REPLAY"}
          </span>
          <h1 className="text-lg font-semibold text-zinc-100 truncate text-balance">
            {match.title}
          </h1>
        </div>

        <button type="button" onClick={copyUrl} className="dmoj-btn text-xs py-1.5 px-3">
          {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
          {copied ? "Đã copy URL" : "Copy Broadcast Link"}
        </button>
      </div>

      {/* Main TV Scorebug + Eval Bar */}
      <BroadcastScorebug match={match} remaining={remaining} />

      <PostMatchBoxScore match={match} />

      {/* Problem Status Cards (Spectator Matrix) */}
      {problemStates.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {problemStates.map((st) => {
            const borderClass =
              st.locked_by === "home"
                ? "border-sky-400/50 bg-sky-500/[0.06]"
                : st.locked_by === "away"
                ? "border-rose-400/50 bg-rose-500/[0.06]"
                : "border-white/10 bg-[#111318]";
            return (
              <div key={st.key} className={`rounded-xl border p-3.5 space-y-2 ${borderClass}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono font-bold text-base text-zinc-100 tabular-nums">
                    {st.index} · {st.points}đ
                  </span>
                  <div className="flex items-center gap-1">
                    {st.rating && (
                      <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                        {st.rating}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-zinc-400">[{st.archetype}]</span>
                  </div>
                </div>

                <div className="text-xs font-medium text-zinc-200 truncate" title={st.title}>
                  {st.title}
                </div>

                {(st.home_ace || st.away_ace) && (
                  <div className="flex items-center gap-1">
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
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <PlatformBadge platform={st.platform} />
                  {st.locked_by ? (
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                        st.locked_by === "home" ? "text-sky-300" : "text-rose-300"
                      }`}
                    >
                      <Lock size={11} /> {st.locked_by.toUpperCase()} @{st.locked_minute}&apos;
                    </span>
                  ) : (
                    <ProblemCardStatusBadge st={st} format={match.format} />
                  )}
                </div>

                {(st.home_attempts > 0 || st.away_attempts > 0) && (
                  <div className="text-[11px] font-mono text-amber-400 tabular-nums">
                    WA: H {st.home_attempts} / A {st.away_attempts}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Momentum Chart + Commentary Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <MomentumChart timeline={match.timeline || []} />
        <PlayByPlayTicker events={match.events || []} />
      </div>
    </div>
  );
}
