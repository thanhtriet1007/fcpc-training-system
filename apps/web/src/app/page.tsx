"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  Flame,
  RefreshCw,
  Send,
  ShieldCheck,
  Swords,
  Target,
} from "lucide-react";
import { apiFetch, formatDuration, getDmojRankColor } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import ActivityHeatmap, { HeatmapDay } from "@/components/ActivityHeatmap";
import { PlatformBadge } from "@/components/Badges";
import SubmitCodeModal, { SubmitTargetProblem } from "@/components/SubmitCodeModal";

interface HomeGoal {
  date: string;
  base_target: number;
  carried_debt: number;
  effective_target: number;
  valid_solved: number;
  remaining: number;
  projected_tomorrow_debt: number;
  status: string;
  current_streak: number;
}

interface HomeAnalytics {
  global_ability: number;
  total_unique_solved: number;
  top_weaknesses: Array<{
    slug: string;
    name_vi: string;
    ability_estimate: number;
    diagnosis: string;
  }>;
  recommendations: Array<{
    problem_id: number;
    platform: string;
    external_id: string;
    title: string;
    url: string;
    rating: number | null;
    target_topic: string;
  }>;
}

interface UpcomingContest {
  id: number;
  platform: string;
  name: string;
  url: string;
  start_time: string;
  duration_seconds: number;
  state: string;
}

export default function HomePage() {
  const { user, loading, backendOffline, refreshUser } = useAuth();
  const [goal, setGoal] = useState<HomeGoal | null>(null);
  const [heatmap, setHeatmap] = useState<HeatmapDay[]>([]);
  const [analytics, setAnalytics] = useState<HomeAnalytics | null>(null);
  const [contests, setContests] = useState<UpcomingContest[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [submitTarget, setSubmitTarget] = useState<SubmitTargetProblem | null>(null);

  const loadContests = useCallback(async () => {
    try {
      const c = await apiFetch<{ items: UpcomingContest[] }>("/api/contests?status=upcoming");
      setContests(c.items.slice(0, 5));
    } catch {
      // ignore offline
    }
  }, []);

  const loadAuthed = useCallback(async () => {
    if (!user) {
      setGoal(null);
      setHeatmap([]);
      setAnalytics(null);
      return;
    }
    const cacheKey = `fcpc_cached_goal_${user.id}`;
    try {
      const [g, hm, an] = await Promise.all([
        apiFetch<HomeGoal>("/api/goals/today"),
        apiFetch<{ days: HeatmapDay[] }>("/api/goals/heatmap"),
        apiFetch<HomeAnalytics>("/api/analytics/overview"),
      ]);
      setGoal(g);
      setHeatmap(hm.days);
      setAnalytics(an);
      if (typeof window !== "undefined") {
        localStorage.setItem(cacheKey, JSON.stringify(g));
      }
    } catch {
      if (typeof window !== "undefined") {
        try {
          const cached = localStorage.getItem(cacheKey);
          if (cached) setGoal(JSON.parse(cached) as HomeGoal);
        } catch {
          // ignore malformed cache
        }
      }
    }
  }, [user]);

  useEffect(() => {
    if (!backendOffline) {
      loadContests();
      loadAuthed();
    } else if (user) {
      loadAuthed();
    }
  }, [backendOffline, loadAuthed, loadContests, user]);

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      await apiFetch("/api/sync/run", { method: "POST" });
      await refreshUser();
      await loadAuthed();
    } catch {
      await refreshUser();
    } finally {
      setSyncing(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 py-4">
        <div className="h-8 w-56 rounded-lg bg-[#111318] border border-white/10" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-[#111318] border border-white/10" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-[#111318] border border-white/10" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="space-y-12 py-4">
        <section className="max-w-[760px] space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#111318] border border-white/10 text-xs text-zinc-400 tabular-nums">
            <span>29,600+ Problems</span>
            <span>·</span>
            <span>5 Online Judges</span>
            <span>·</span>
            <span>VJudge Remote Submit</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-semibold text-zinc-100 leading-tight text-balance">
            Competitive Programming Training System.
          </h1>

          <p className="text-zinc-400 text-[15.5px] leading-relaxed max-w-[600px] text-pretty">
            Chẩn đoán điểm yếu thuật toán theo mô hình Rasch IRT, theo dõi Daily Goal với cơ chế phạt cộng dồn,
            nộp bài trực tiếp qua VJudge API và luyện thi ảo ICPC / Codeforces.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/register"
              className="dmoj-btn dmoj-btn-primary py-2.5 px-5 text-sm hover:no-underline"
            >
              Get Started
            </Link>
            <Link href="/login" className="dmoj-btn py-2.5 px-5 text-sm hover:no-underline">
              Log in
            </Link>
            <Link href="/problems" className="dmoj-btn py-2.5 px-5 text-sm hover:no-underline">
              Kho bài tập →
            </Link>
          </div>
        </section>

        <section className="grid grid-cols-2 sm:grid-cols-4 gap-6 py-5 border-y border-white/[0.08]">
          {[
            { value: "29,600+", label: "Problems indexed" },
            { value: "5", label: "Judges synced" },
            { value: "12", label: "Topic categories" },
            { value: "ICPC 5h", label: "Virtual & Mashup" },
          ].map((st) => (
            <div key={st.label}>
              <div className="text-2xl sm:text-3xl font-semibold text-zinc-100 tabular-nums">
                {st.value}
              </div>
              <div className="text-xs text-zinc-400 mt-1">{st.label}</div>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              icon: Target,
              title: "Daily Goal & Penalty Rollover",
              desc: "Đếm bài hợp lệ theo múi giờ, lọc rating tối thiểu chống farm và cộng dồn nợ khi bỏ lỡ.",
            },
            {
              icon: Send,
              title: "VJudge Remote Submission",
              desc: "Đọc đề bài trực tiếp trong workspace và nộp code sang Codeforces, AtCoder, CSES, VNOJ.",
            },
            {
              icon: Swords,
              title: "Esports Arena (Lockout & Tug-of-War)",
              desc: "Pick & Ban Draft chiến thuật, khóa đề đối kháng 1v1/Team, Eval Bar và Broadcast View cho khán giả.",
            },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="dmoj-card p-5 space-y-2.5">
                <div className="size-9 rounded-lg bg-[#171a21] border border-white/10 flex items-center justify-center">
                  <Icon size={18} className="text-sky-400" />
                </div>
                <h2 className="font-semibold text-[15px] text-zinc-100 text-balance">{f.title}</h2>
                <p className="text-zinc-400 text-[13.5px] leading-relaxed text-pretty">{f.desc}</p>
              </div>
            );
          })}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Workspace Header */}
      <section className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-100 text-balance">
            Overview · @{user.username}
          </h1>
          <p className="text-xs text-zinc-400 mt-1 text-pretty">
            {goal ? (
              <>
                Hôm nay:{" "}
                <span className="text-zinc-100 font-medium tabular-nums">
                  {goal.valid_solved}/{goal.effective_target} bài
                </span>
                {goal.carried_debt > 0 && (
                  <span className="text-rose-400 font-medium tabular-nums"> (+{goal.carried_debt} nợ)</span>
                )}
                {" · "}
                Streak <span className="text-sky-400 font-medium tabular-nums">{goal.current_streak}d</span>
              </>
            ) : (
              "Theo dõi tiến độ luyện tập, điểm yếu thuật toán và lịch thi đấu."
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncAll}
            disabled={syncing}
            className="dmoj-btn dmoj-btn-primary text-xs py-2 px-3.5"
          >
            <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Đang đồng bộ…" : "Sync All Judges"}
          </button>
          <Link href="/arena" className="dmoj-btn text-xs py-2 px-3.5 hover:no-underline">
            <Swords size={13} className="text-sky-400" /> Esports Arena
          </Link>
          <Link href="/problems" className="dmoj-btn text-xs py-2 px-3.5 hover:no-underline">
            Kho bài tập →
          </Link>
        </div>
      </section>

      {/* KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Link href="/goals" className="dmoj-card p-4 hover:border-white/20 hover:no-underline block">
          <div className="text-xs text-zinc-400">Daily Goal Progress</div>
          <div className="text-2xl font-semibold tabular-nums text-zinc-100 mt-1">
            {goal ? `${goal.valid_solved}/${goal.effective_target}` : "—"}
          </div>
          <div className="text-xs text-sky-400 mt-1 tabular-nums">
            {goal?.remaining === 0
              ? "Hoàn thành hôm nay"
              : goal
              ? `Thiếu ${goal.remaining} (phạt +${goal.projected_tomorrow_debt})`
              : "Chưa có dữ liệu"}
          </div>
        </Link>

        <Link href="/goals" className="dmoj-card p-4 hover:border-white/20 hover:no-underline block">
          <div className="text-xs text-zinc-400 flex items-center gap-1.5">
            <Flame size={13} className="text-amber-400" /> Goal Streak
          </div>
          <div className="text-2xl font-semibold tabular-nums text-zinc-100 mt-1">
            {goal ? `${goal.current_streak}d` : "—"}
          </div>
          <div className="text-xs text-zinc-400 mt-1 tabular-nums">
            {goal ? `Mục tiêu gốc: ${goal.base_target}/ngày` : "Cấu hình tại Goals"}
          </div>
        </Link>

        <Link href="/analytics" className="dmoj-card p-4 hover:border-white/20 hover:no-underline block">
          <div className="text-xs text-zinc-400">Estimated Ability</div>
          <div
            className="text-2xl font-semibold tabular-nums mt-1"
            style={{ color: analytics ? getDmojRankColor(analytics.global_ability) : "#38bdf8" }}
          >
            {analytics ? Math.round(analytics.global_ability) : "—"}
          </div>
          <div className="text-xs text-zinc-400 mt-1 tabular-nums">
            {analytics ? `${analytics.total_unique_solved} unique AC` : "Sync để tính"}
          </div>
        </Link>

        <Link href="/profile" className="dmoj-card p-4 hover:border-white/20 hover:no-underline block">
          <div className="text-xs text-zinc-400">Linked Judges</div>
          <div className="text-2xl font-semibold tabular-nums text-zinc-100 mt-1">
            {user.handles.length}
          </div>
          <div className="text-xs text-zinc-400 mt-1 truncate">
            {user.handles.length > 0
              ? user.handles.map((h) => h.platform.toUpperCase()).join(" · ")
              : "Chưa gắn handle"}
          </div>
        </Link>
      </section>

      {/* Main Workspace Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="dmoj-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-sm text-zinc-100">365-Day Activity Heatmap</h2>
              <Link href="/submissions" className="text-xs">Submissions Log →</Link>
            </div>
            <ActivityHeatmap days={heatmap} />
          </div>

          {analytics && analytics.recommendations.length > 0 && (
            <div className="dmoj-panel overflow-x-auto">
              <div className="px-4 py-3 border-b border-white/10 font-semibold text-sm flex justify-between items-center text-zinc-100">
                <span>Bài tập gợi ý theo điểm yếu</span>
                <Link href="/problems" className="text-xs font-normal">Xem kho bài →</Link>
              </div>
              <table className="dmoj-table">
                <thead>
                  <tr>
                    <th>Judge</th>
                    <th>Problem</th>
                    <th className="text-right">Rating</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.recommendations.map((r) => (
                    <tr key={`${r.problem_id}-${r.target_topic}`}>
                      <td><PlatformBadge platform={r.platform} /></td>
                      <td>
                        <div className="inline-flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              setSubmitTarget({
                                platform: r.platform,
                                external_id: r.external_id,
                                title: r.title,
                                url: r.url,
                              })
                            }
                            className="font-medium text-left text-zinc-100 hover:text-sky-400"
                          >
                            {r.external_id} — {r.title}
                          </button>
                          <a
                            href={r.url}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Mở link gốc"
                            title="Mở link gốc"
                            className="text-zinc-500 hover:text-zinc-100"
                          >
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      </td>
                      <td className="text-right font-mono text-xs tabular-nums">{r.rating ?? "—"}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setSubmitTarget({
                              platform: r.platform,
                              external_id: r.external_id,
                              title: r.title,
                              url: r.url,
                            })
                          }
                          className="dmoj-btn dmoj-btn-primary py-1 px-2.5 text-xs"
                        >
                          <Send size={11} /> Submit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {analytics && analytics.top_weaknesses.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-sm text-zinc-100">Chủ đề ưu tiên cải thiện</h2>
                <Link href="/analytics" className="text-xs">Mở Analytics →</Link>
              </div>
              <div className="grid grid-cols-1 gap-3">
                {analytics.top_weaknesses.map((w, idx) => (
                  <div key={w.slug} className="dmoj-card p-4 flex items-start gap-3.5">
                    <div className="size-9 rounded-lg bg-[#171a21] border border-white/10 flex items-center justify-center shrink-0">
                      <AlertTriangle size={16} className="text-amber-400" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-zinc-100 text-sm truncate">
                          #{idx + 1} {w.name_vi}
                        </h3>
                        <span className="font-mono text-xs text-sky-400 font-semibold tabular-nums shrink-0">
                          Est {Math.round(w.ability_estimate)}
                        </span>
                      </div>
                      <p className="text-zinc-400 text-xs text-pretty">{w.diagnosis}</p>
                      <div className="flex gap-4 pt-1 text-xs font-medium">
                        <Link href={`/topics#${w.slug}`}>Đọc VNOI Wiki →</Link>
                        <Link href={`/virtual?topic=${w.slug}`}>Tạo Mashup chủ đề →</Link>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <div className="dmoj-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="font-semibold text-sm text-zinc-100">Linked Judges</span>
              <Link href="/profile" className="text-xs">Quản lý →</Link>
            </div>
            {user.handles.length === 0 ? (
              <div className="text-xs text-zinc-400">
                Chưa gắn handle nào. <Link href="/profile">Vào Profile để liên kết →</Link>
              </div>
            ) : (
              <div className="space-y-2">
                {user.handles.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between bg-[#0d0f14] border border-white/10 rounded-lg px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-zinc-200 truncate">{h.platform.toUpperCase()}</span>
                    <span
                      className="font-mono font-semibold tabular-nums"
                      style={{ color: getDmojRankColor(h.current_rating) }}
                    >
                      {h.current_rating ?? h.handle}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="dmoj-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="font-semibold text-sm flex items-center gap-2 text-zinc-100">
                <Calendar size={14} className="text-sky-400" /> Upcoming Contests
              </span>
              <Link href="/contests" className="text-xs">Tất cả →</Link>
            </div>
            <div className="space-y-3 text-xs">
              {contests.map((c) => (
                <div key={c.id} className="border-b border-white/[0.07] last:border-b-0 pb-2.5 last:pb-0">
                  <div className="flex items-center justify-between mb-1">
                    <PlatformBadge platform={c.platform} />
                    <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {formatDuration(c.duration_seconds)}
                    </span>
                  </div>
                  <a href={c.url} target="_blank" rel="noreferrer" className="font-medium text-zinc-100 hover:text-sky-400 block leading-snug">
                    {c.name}
                  </a>
                  <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
                    {new Date(c.start_time).toLocaleString("vi-VN")}
                  </div>
                </div>
              ))}
              {contests.length === 0 && (
                <div className="text-zinc-400">
                  Mở <Link href="/contests">Contest Calendar</Link> để làm mới lịch thi.
                </div>
              )}
            </div>
          </div>
        </aside>
      </section>

      {submitTarget && (
        <SubmitCodeModal
          problem={submitTarget}
          onClose={() => setSubmitTarget(null)}
          onCompleted={() => loadAuthed()}
        />
      )}
    </div>
  );
}
