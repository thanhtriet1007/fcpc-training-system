"use client";

import React from "react";
import { Lock, Shield, Sparkles, Trophy, Zap } from "lucide-react";
import { formatDuration } from "@/lib/api";

export interface EsportsProblemState {
  key: string;
  index: string;
  platform: string;
  external_id: string;
  title: string;
  url: string;
  rating: number | null;
  archetype: string;
  points: number;
  home_ace: boolean;
  away_ace: boolean;
  locked_by: "home" | "away" | null;
  locked_minute: number | null;
  home_solved: boolean;
  away_solved: boolean;
  home_ac_minute: number | null;
  away_ac_minute: number | null;
  home_attempts: number;
  away_attempts: number;
}

export interface EsportsEvent {
  minute: number;
  second: number;
  side: "home" | "away" | "neutral";
  kind: string;
  text: string;
}

export interface EsportsTimelinePoint {
  minute: number;
  home_pts: number;
  away_pts: number;
  win_prob: number;
  territory: number;
}

export interface EsportsMatchData {
  id: number;
  share_code: string;
  title: string;
  format: "lockout" | "tug_of_war";
  opponent_type: "ghost_pacer" | "live_handles";
  home_name: string;
  away_name: string;
  home_handles: Record<string, string[]>;
  away_handles: Record<string, string[]>;
  away_target_rating: number;
  duration_seconds: number;
  has_draft: boolean;
  status: "DRAFTING" | "RUNNING" | "FINISHED";
  draft_state: {
    pool: Array<{
      key: string;
      platform: string;
      rating: number | null;
      archetype: string;
      tags: string[];
      points: number;
      title?: string;
    }>;
    active_count: number;
    queue: Array<{ action: "ban" | "pick" | "ace"; side: "home" | "away" }>;
    turn_idx: number;
    bans: string[];
    ban_by: Record<string, "home" | "away">;
    picks: string[];
    pick_by: Record<string, "home" | "away">;
    home_ace: string | null;
    away_ace: string | null;
    log: string[];
  };
  problem_list: Array<{
    key: string;
    index: string;
    platform: string;
    external_id: string;
    title: string;
    url: string;
    rating: number | null;
    archetype: string;
    points: number;
  }>;
  events: EsportsEvent[];
  timeline: EsportsTimelinePoint[];
  snapshot: {
    home_pts?: number;
    away_pts?: number;
    territory?: number;
    home_win_prob?: number;
    home_solved?: number;
    away_solved?: number;
    winner?: "home" | "away" | "draw";
    period?: string;
    elapsed_seconds?: number;
    remaining_seconds?: number;
    elo_delta?: number;
    problem_states?: EsportsProblemState[];
  };
  elo_settled: boolean;
  created_at: string;
  started_at: string | null;
  ends_at: string | null;
  last_checked_at: string | null;
}

const PERIOD_LABELS: Record<string, string> = {
  FIRST_HALF: "FIRST HALF",
  SECOND_HALF: "SECOND HALF",
  CLUTCH_TIME: "CLUTCH TIME",
  FULL_TIME: "FULL TIME",
};

export function BroadcastScorebug({
  match,
  remaining,
}: {
  match: EsportsMatchData;
  remaining: number;
}) {
  const snap = match.snapshot || {};
  const homePts = snap.home_pts ?? 0;
  const awayPts = snap.away_pts ?? 0;
  const homeProb = snap.home_win_prob ?? 50;
  const awayProb = 100 - homeProb;
  const territory = snap.territory ?? 50;
  const periodLabel =
    match.status === "DRAFTING"
      ? "DRAFT PHASE"
      : PERIOD_LABELS[snap.period || ""] || match.status;

  return (
    <div className="dmoj-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-zinc-200 uppercase">
            {match.format === "tug_of_war" ? "Tug-of-War" : "Lockout"}
          </span>
          <span
            className={`px-2 py-0.5 rounded font-mono font-semibold ${
              snap.period === "CLUTCH_TIME"
                ? "dmoj-badge-wa"
                : match.status === "RUNNING"
                ? "dmoj-badge-info"
                : "dmoj-badge-ac"
            }`}
          >
            {periodLabel}
          </span>
          <span className="font-mono text-zinc-500">#{match.share_code}</span>
        </div>
        <span className="font-mono text-zinc-400 tabular-nums">
          {match.duration_seconds / 60}m · {match.problem_list.length || match.draft_state?.active_count || 5} bài
        </span>
      </div>

      {/* Main TV Scorebug */}
      <div className="grid grid-cols-1 md:grid-cols-3 items-center gap-4 bg-[#090a0f] border border-white/10 rounded-xl p-4">
        {/* HOME */}
        <div className="flex items-center justify-between md:justify-start gap-3">
          <div className="size-3 rounded-sm bg-sky-400 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase text-sky-400 font-semibold">Home</div>
            <div className="font-semibold text-base text-zinc-100 truncate">{match.home_name}</div>
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-sky-400">
            {homePts}
          </div>
        </div>

        {/* CLOCK */}
        <div className="text-center py-1 border-y md:border-y-0 md:border-x border-white/10">
          <div className="text-[11px] font-mono text-zinc-500 uppercase">
            {match.status === "RUNNING" ? "Clock" : match.status}
          </div>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-zinc-100 mt-0.5">
            {match.status === "RUNNING"
              ? formatDuration(remaining)
              : match.status === "DRAFTING"
              ? "DRAFT"
              : "FT"}
          </div>
        </div>

        {/* AWAY */}
        <div className="flex items-center justify-between md:justify-end gap-3">
          <div className="text-3xl font-bold font-mono tabular-nums text-rose-400 order-3 md:order-1">
            {awayPts}
          </div>
          <div className="min-w-0 flex-1 md:text-right order-2">
            <div className="text-[11px] uppercase text-rose-400 font-semibold">Away</div>
            <div className="font-semibold text-base text-zinc-100 truncate">{match.away_name}</div>
          </div>
          <div className="size-3 rounded-sm bg-rose-400 shrink-0 order-1 md:order-3" />
        </div>
      </div>

      {/* Chess-style Win Probability / Tug-of-War Eval Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
          <span className="text-sky-400 font-semibold">
            {match.format === "tug_of_war"
              ? `Territory ${territory.toFixed(0)}% · Win ${homeProb}%`
              : `Win Prob ${homeProb}%`}
          </span>
          <span className="text-zinc-500">Live Evaluation</span>
          <span className="text-rose-400 font-semibold">
            {match.format === "tug_of_war"
              ? `Win ${awayProb}% · ${(100 - territory).toFixed(0)}%`
              : `${awayProb}% Win Prob`}
          </span>
        </div>
        <div className="h-3 w-full rounded bg-rose-500/80 overflow-hidden flex border border-white/10">
          <div
            className="h-full bg-sky-400 transition-[width] duration-200 ease-out"
            style={{
              width: `${match.format === "tug_of_war" ? territory : homeProb}%`,
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function MomentumChart({ timeline }: { timeline: EsportsTimelinePoint[] }) {
  const pts = timeline && timeline.length > 0 ? timeline : [{ minute: 0, home_pts: 0, away_pts: 0, win_prob: 50, territory: 50 }];
  const maxMin = Math.max(1, ...pts.map((p) => p.minute));
  const w = 520;
  const h = 110;
  const padX = 10;
  const padY = 12;

  const coords = pts.map((p) => {
    const x = padX + (p.minute / maxMin) * (w - 2 * padX);
    const y = padY + ((100 - p.win_prob) / 100) * (h - 2 * padY);
    return { x, y, ...p };
  });

  const linePath = coords.map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");

  return (
    <div className="dmoj-card p-4 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-zinc-100">Momentum Timeline</span>
        <span className="font-mono text-[11px] text-zinc-400 tabular-nums">0&apos; → {maxMin}&apos;</span>
      </div>
      <div className="bg-[#090a0f] border border-white/10 rounded-lg p-2">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-24 overflow-visible">
          <line x1={padX} y1={h / 2} x2={w - padX} y2={h / 2} stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" />
          <path d={linePath} fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinejoin="round" />
          {coords.map((c, i) => (
            <circle
              key={i}
              cx={c.x}
              cy={c.y}
              r={i === coords.length - 1 ? 4 : 2.5}
              fill={c.win_prob >= 50 ? "#38bdf8" : "#fb7185"}
            />
          ))}
        </svg>
        <div className="flex justify-between text-[10px] font-mono text-zinc-500 px-1 tabular-nums">
          <span>HOME ADV (100%)</span>
          <span>50/50</span>
          <span>AWAY ADV (0%)</span>
        </div>
      </div>
    </div>
  );
}

export function PlayByPlayTicker({ events }: { events: EsportsEvent[] }) {
  const ordered = [...(events || [])].reverse();

  const kindBadge = (kind: string) => {
    if (kind === "FIRST BLOOD" || kind === "GOAL" || kind === "LOCKOUT") return "dmoj-badge-ac";
    if (kind === "YELLOW_CARD") return "dmoj-badge-wa";
    if (kind === "LEAD_CHANGE") return "dmoj-badge-tle";
    return "dmoj-badge-info";
  };

  return (
    <div className="dmoj-card p-4 space-y-3">
      <div className="flex items-center justify-between border-b border-white/10 pb-2">
        <span className="font-semibold text-sm text-zinc-100 flex items-center gap-1.5">
          <Zap size={14} className="text-sky-400" /> Bình luận trực tiếp (Play-by-Play)
        </span>
        <span className="text-[11px] font-mono text-zinc-400 tabular-nums">{events.length} events</span>
      </div>

      {ordered.length === 0 ? (
        <p className="text-xs text-zinc-400 py-4 text-center text-pretty">
          Chưa có diễn biến nào. Đang chờ pha ghi điểm đầu tiên.
        </p>
      ) : (
        <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
          {ordered.map((ev, idx) => (
            <div
              key={`${ev.second}-${ev.kind}-${idx}`}
              className={`rounded-lg p-2.5 border text-xs flex items-start gap-2.5 ${
                ev.side === "home"
                  ? "bg-sky-500/[0.06] border-sky-400/20"
                  : ev.side === "away"
                  ? "bg-rose-500/[0.06] border-rose-400/20"
                  : "bg-[#090a0f] border-white/10"
              }`}
            >
              <span className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold shrink-0 ${kindBadge(ev.kind)}`}>
                {ev.kind}
              </span>
              <span className="text-zinc-200 text-pretty leading-relaxed">{ev.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PostMatchBoxScore({ match }: { match: EsportsMatchData }) {
  if (match.status !== "FINISHED") return null;
  const snap = match.snapshot || {};
  const winner = snap.winner || "draw";
  const eloDelta = snap.elo_delta || 0;
  const firstBlood = match.events.find((e) => e.kind === "FIRST BLOOD");

  return (
    <div className="dmoj-card p-5 border-white/20 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-lg bg-[#171a21] border border-white/15 flex items-center justify-center">
            <Trophy size={20} className={winner === "home" ? "text-emerald-400" : winner === "away" ? "text-rose-400" : "text-amber-400"} />
          </div>
          <div>
            <div className="text-xs font-mono text-zinc-400 uppercase">Post-Match Box Score</div>
            <h2 className="text-lg font-semibold text-zinc-100 text-balance">
              {winner === "home"
                ? `${match.home_name} giành chiến thắng!`
                : winner === "away"
                ? `${match.away_name} giành chiến thắng!`
                : "Trận đấu kết thúc với tỉ số hòa"}
            </h2>
          </div>
        </div>

        {eloDelta !== 0 && (
          <div
            className={`px-3 py-1.5 rounded-lg font-mono text-sm font-bold tabular-nums border ${
              eloDelta > 0 ? "dmoj-badge-ac" : "dmoj-badge-wa"
            }`}
          >
            ELO {eloDelta > 0 ? `+${eloDelta}` : eloDelta}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="bg-[#090a0f] border border-white/10 rounded-lg p-3">
          <div className="text-zinc-400">Final Score</div>
          <div className="font-mono font-bold text-base text-zinc-100 tabular-nums mt-0.5">
            {snap.home_pts ?? 0} - {snap.away_pts ?? 0}
          </div>
        </div>
        <div className="bg-[#090a0f] border border-white/10 rounded-lg p-3">
          <div className="text-zinc-400">Problems Solved</div>
          <div className="font-mono font-bold text-base text-zinc-100 tabular-nums mt-0.5">
            {snap.home_solved ?? 0} vs {snap.away_solved ?? 0}
          </div>
        </div>
        <div className="bg-[#090a0f] border border-white/10 rounded-lg p-3 col-span-2">
          <div className="text-zinc-400 flex items-center gap-1">
            <Sparkles size={12} className="text-amber-400" /> First Blood
          </div>
          <div className="text-zinc-200 mt-0.5 truncate">
            {firstBlood ? firstBlood.text : "Không có bài giải thành công."}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProblemCardStatusBadge({
  st,
  format,
}: {
  st: EsportsProblemState;
  format: "lockout" | "tug_of_war";
}) {
  if (format === "lockout") {
    if (st.locked_by === "home") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-sky-300 font-mono text-[11px] font-semibold tabular-nums">
          <Lock size={11} /> HOME @{st.locked_minute}&apos;
        </span>
      );
    }
    if (st.locked_by === "away") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-400/30 text-rose-300 font-mono text-[11px] font-semibold tabular-nums">
          <Lock size={11} /> AWAY @{st.locked_minute}&apos;
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.04] border border-white/10 text-zinc-400 font-mono text-[11px]">
        <Shield size={11} /> OPEN
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
      <span className={st.home_solved ? "text-sky-400 font-semibold" : "text-zinc-500"}>
        H:{st.home_solved ? `${st.home_ac_minute}'` : st.home_attempts ? `-${st.home_attempts}` : "—"}
      </span>
      <span className="text-zinc-600">/</span>
      <span className={st.away_solved ? "text-rose-400 font-semibold" : "text-zinc-500"}>
        A:{st.away_solved ? `${st.away_ac_minute}'` : st.away_attempts ? `-${st.away_attempts}` : "—"}
      </span>
    </div>
  );
}
