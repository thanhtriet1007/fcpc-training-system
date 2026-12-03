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
    is_demo?: boolean;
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
  const homeSolved = snap.home_solved ?? 0;
  const awaySolved = snap.away_solved ?? 0;
  const totalProbs = match.problem_list.length || match.draft_state?.active_count || 5;
  const homeProb = snap.home_win_prob ?? 50;
  const awayProb = 100 - homeProb;
  const territory = snap.territory ?? 50;
  const leadDiff = homePts - awayPts;
  const latestEvent = match.events && match.events.length > 1 ? match.events[match.events.length - 1] : null;
  const periodLabel =
    match.status === "DRAFTING"
      ? "DRAFT PHASE"
      : PERIOD_LABELS[snap.period || ""] || match.status;

  return (
    <div className="dmoj-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="flex items-center gap-2 flex-wrap">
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
          {match.draft_state?.is_demo && (
            <span className="px-2 py-0.5 rounded font-mono text-[11px] bg-amber-500/15 border border-amber-400/30 text-amber-300">
              DEMO SIM
            </span>
          )}
          <span className="font-mono text-zinc-500">#{match.share_code}</span>
        </div>
        <span className="font-mono text-zinc-400 tabular-nums">
          {match.duration_seconds / 60}m · {totalProbs} bài
        </span>
      </div>

      {/* Main TV Scorebug */}
      <div className="grid grid-cols-1 md:grid-cols-11 items-center gap-3 bg-[#090a0f] border border-white/10 rounded-xl p-4">
        {/* HOME */}
        <div className="md:col-span-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-1.5 h-10 rounded-sm bg-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] uppercase text-sky-400 font-semibold">Home</span>
                <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                  {homeSolved}/{totalProbs} AC
                </span>
              </div>
              <div className="font-semibold text-base text-zinc-100 truncate">{match.home_name}</div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-3xl font-bold font-mono tabular-nums text-sky-400 leading-none">
              {homePts}
            </div>
            {leadDiff > 0 && (
              <div className="text-[10px] font-mono text-emerald-400 tabular-nums mt-1">
                +{leadDiff} LEAD
              </div>
            )}
          </div>
        </div>

        {/* CLOCK */}
        <div className="md:col-span-3 text-center py-1.5 border-y md:border-y-0 md:border-x border-white/10">
          <div className="text-[10px] font-mono text-zinc-500 uppercase">
            {match.status === "RUNNING" ? "Time Remaining" : match.status}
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
        <div className="md:col-span-4 flex items-center justify-between gap-3">
          <div className="text-left shrink-0 order-2 md:order-1">
            <div className="text-3xl font-bold font-mono tabular-nums text-rose-400 leading-none">
              {awayPts}
            </div>
            {leadDiff < 0 && (
              <div className="text-[10px] font-mono text-rose-300 tabular-nums mt-1">
                +{Math.abs(leadDiff)} LEAD
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 min-w-0 order-1 md:order-2 md:justify-end">
            <div className="min-w-0 md:text-right">
              <div className="flex items-center gap-2 md:justify-end">
                <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                  {awaySolved}/{totalProbs} AC
                </span>
                <span className="text-[11px] uppercase text-rose-400 font-semibold">Away</span>
              </div>
              <div className="font-semibold text-base text-zinc-100 truncate">{match.away_name}</div>
            </div>
            <div className="w-1.5 h-10 rounded-sm bg-rose-400 shrink-0" />
          </div>
        </div>
      </div>

      {/* Live Evaluation / Territory Pitch Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
          <span className="text-sky-400 font-semibold">
            {match.format === "tug_of_war"
              ? `HOME ${territory.toFixed(0)}% · Win ${homeProb}%`
              : `HOME Win ${homeProb}%`}
          </span>
          <span className="text-zinc-500 text-[11px]">
            {match.format === "tug_of_war" ? "Territory Push (0% ← 50% → 100%)" : "Live Win Evaluation"}
          </span>
          <span className="text-rose-400 font-semibold">
            {match.format === "tug_of_war"
              ? `Win ${awayProb}% · ${(100 - territory).toFixed(0)}% AWAY`
              : `${awayProb}% Win AWAY`}
          </span>
        </div>

        <div className="relative h-3.5 w-full rounded bg-rose-500/80 overflow-hidden flex border border-white/10">
          <div
            className="h-full bg-sky-400 transition-[width] duration-200 ease-out"
            style={{
              width: `${match.format === "tug_of_war" ? territory : homeProb}%`,
            }}
          />
          {/* Midfield 50% reference line */}
          <div
            aria-hidden="true"
            className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-zinc-950/80"
          />
        </div>
      </div>

      {/* Latest Play Highlight Banner */}
      {latestEvent && (
        <div
          className={`rounded-lg px-3.5 py-2 border text-xs flex items-center gap-2.5 ${
            latestEvent.side === "home"
              ? "bg-sky-500/[0.08] border-sky-400/25 text-sky-100"
              : latestEvent.side === "away"
              ? "bg-rose-500/[0.08] border-rose-400/25 text-rose-100"
              : "bg-[#090a0f] border-white/10 text-zinc-200"
          }`}
        >
          <span className="font-mono text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-white/10 shrink-0">
            LATEST
          </span>
          <span className="truncate font-medium">{latestEvent.text}</span>
        </div>
      )}
    </div>
  );
}

export function MomentumChart({ timeline }: { timeline: EsportsTimelinePoint[] }) {
  const pts =
    timeline && timeline.length > 0
      ? timeline
      : [{ minute: 0, home_pts: 0, away_pts: 0, win_prob: 50, territory: 50 }];
  const maxMin = Math.max(1, ...pts.map((p) => p.minute));
  const midMin = Math.round(maxMin / 2);
  const w = 520;
  const h = 128;
  const padL = 38;
  const padR = 12;
  const padY = 14;
  const plotW = w - padL - padR;
  const plotH = h - 2 * padY;
  const midY = padY + plotH / 2;

  const coords = pts.map((p) => {
    const x = padL + (p.minute / maxMin) * plotW;
    const y = padY + ((100 - p.win_prob) / 100) * plotH;
    return { x, y, ...p };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  const latest = coords[coords.length - 1];
  const areaPath =
    coords.length > 1
      ? `${linePath} L${latest.x.toFixed(1)},${midY.toFixed(1)} L${coords[0].x.toFixed(1)},${midY.toFixed(1)} Z`
      : "";

  return (
    <div className="dmoj-card p-4 space-y-2.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-zinc-100">Momentum Timeline</span>
        <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
          Now:{" "}
          <strong className={latest.win_prob >= 50 ? "text-sky-400" : "text-rose-400"}>
            {latest.win_prob}% HOME
          </strong>{" "}
          · {maxMin}&apos;
        </span>
      </div>
      <div className="bg-[#090a0f] border border-white/10 rounded-lg p-2.5">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44 overflow-visible">
          {/* Y-axis reference labels */}
          <text x="2" y={padY + 3} fill="#38bdf8" fontSize="9" fontFamily="monospace">
            HOME
          </text>
          <text x="6" y={midY + 3} fill="#71717a" fontSize="9" fontFamily="monospace">
            50%
          </text>
          <text x="2" y={h - padY + 3} fill="#fb7185" fontSize="9" fontFamily="monospace">
            AWAY
          </text>

          {/* Horizontal gridlines */}
          <line x1={padL} y1={padY} x2={w - padR} y2={padY} stroke="rgba(255,255,255,0.06)" />
          <line
            x1={padL}
            y1={midY}
            x2={w - padR}
            y2={midY}
            stroke="rgba(255,255,255,0.16)"
            strokeDasharray="4 4"
          />
          <line x1={padL} y1={h - padY} x2={w - padR} y2={h - padY} stroke="rgba(255,255,255,0.06)" />

          {areaPath && (
            <path
              d={areaPath}
              fill={latest.win_prob >= 50 ? "rgba(56, 189, 248, 0.1)" : "rgba(251, 113, 133, 0.1)"}
            />
          )}
          {coords.slice(1).map((c, idx) => {
            const prev = coords[idx];
            const segColor = (prev.win_prob + c.win_prob) / 2 >= 50 ? "#38bdf8" : "#fb7185";
            return (
              <line
                key={`seg-${idx}`}
                x1={prev.x}
                y1={prev.y}
                x2={c.x}
                y2={c.y}
                stroke={segColor}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            );
          })}
          {coords.map((c, i) => (
            <circle
              key={i}
              cx={c.x}
              cy={c.y}
              r={i === coords.length - 1 ? 4 : 2.5}
              fill={c.win_prob >= 50 ? "#38bdf8" : "#fb7185"}
            >
              <title>{`${c.minute}' — Home ${c.home_pts} vs Away ${c.away_pts} (${c.win_prob}% Home)`}</title>
            </circle>
          ))}
        </svg>
        <div className="flex justify-between text-[10px] font-mono text-zinc-500 pl-9 pr-2 pt-1 tabular-nums">
          <span>0&apos;</span>
          {maxMin > 2 && <span>{midMin}&apos;</span>}
          <span>{maxMin}&apos;</span>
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
            <Trophy
              size={20}
              className={
                winner === "home" ? "text-emerald-400" : winner === "away" ? "text-rose-400" : "text-amber-400"
              }
            />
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
