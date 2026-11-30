"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Calendar,
  ExternalLink,
  Flame,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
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
      <div className="py-20 text-center text-dimWhite">
        Đang tải hệ thống…
      </div>
    );
  }

  return (
    <div className="space-y-14">
      {/* HERO SECTION (HooBank Hero.jsx adapted) */}
      <section className="flex lg:flex-row flex-col items-center gap-10 py-4 relative">
        <div className="flex-1 flex flex-col items-start">
          {/* Discount/Status Pill */}
          <div className="flex flex-row items-center py-2 px-4 bg-discount-gradient border border-white/10 rounded-[12px] mb-4 gap-2.5">
            <Sparkles size={18} className="text-[#5ce1e6] shrink-0" />
            {user && goal ? (
              <p className="text-[13px] sm:text-[14px] text-dimWhite">
                Hôm nay:{" "}
                <span className="text-white font-semibold tabular-nums">
                  {goal.valid_solved}/{goal.effective_target} bài
                </span>
                {goal.carried_debt > 0 && (
                  <span className="text-rose-400 font-semibold"> (+{goal.carried_debt} nợ)</span>
                )}{" "}
                · Streak <span className="text-[#5ce1e6] font-semibold">{goal.current_streak}d</span>
              </p>
            ) : (
              <p className="text-[13px] sm:text-[14px] text-dimWhite">
                <span className="text-white font-semibold">16,712+</span> Problems ·{" "}
                <span className="text-white font-semibold">5 Judges</span> · VJudge Auto-Submit
              </p>
            )}
          </div>

          <div className="flex flex-row justify-between items-center w-full gap-4">
            <h1 className="flex-1 font-poppins font-semibold sm:text-[56px] text-[40px] text-white sm:leading-[70px] leading-[50px] tracking-tight">
              The Next <br className="sm:block hidden" />
              <span className="text-gradient">Generation</span> <br />
              CP Trainer.
            </h1>

            {/* Circular GetStarted / Quick Action Ring */}
            <Link
              href={user ? "/virtual" : "/register"}
              className="hidden sm:flex w-[124px] h-[124px] rounded-full bg-blue-gradient p-[2px] cursor-pointer shrink-0 hover:no-underline hover:scale-105 transition-transform"
            >
              <div className="flex flex-col justify-center items-center bg-primary w-full h-full rounded-full">
                <div className="flex items-center gap-1">
                  <span className="font-poppins font-medium text-[15px] text-gradient">
                    {user ? "Arena" : "Get"}
                  </span>
                  <ArrowUpRight size={18} className="text-[#5ce1e6]" />
                </div>
                <span className="font-poppins font-medium text-[15px] text-gradient">
                  {user ? "Virtual" : "Started"}
                </span>
              </div>
            </Link>
          </div>

          <p className="text-dimWhite text-[16px] leading-[28px] max-w-[520px] mt-5">
            Chẩn đoán chính xác điểm yếu thuật toán bằng mô hình Rasch IRT, đặt mục tiêu phạt cộng dồn mỗi ngày,
            bắn code thẳng qua <strong className="text-white">VJudge API</strong> và luyện thi ICPC từ xa.
          </p>

          <div className="flex flex-wrap items-center gap-3 mt-7">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={handleSyncAll}
                  disabled={syncing}
                  className="py-3 px-6 bg-blue-gradient font-poppins font-semibold text-[15px] text-primary rounded-[10px] inline-flex items-center gap-2 hover:opacity-90"
                >
                  <RefreshCw size={16} className={syncing ? "animate-spin" : ""} />
                  {syncing ? "Đang đồng bộ…" : "Sync All Judges"}
                </button>
                <Link href="/problems" className="dmoj-btn py-3 px-5 text-[14px] hover:no-underline">
                  Kho 16,712+ Bài →
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/register"
                  className="py-3.5 px-7 bg-blue-gradient font-poppins font-semibold text-[16px] text-primary rounded-[10px] hover:no-underline hover:opacity-90"
                >
                  Get Started
                </Link>
                <Link href="/topics" className="dmoj-btn py-3.5 px-6 text-[15px] hover:no-underline">
                  <BookOpen size={16} className="text-[#5ce1e6]" /> Topic Knowledge Hub
                </Link>
              </>
            )}
          </div>
        </div>

        {/* Hero Visual Panel with Ambient Gradients */}
        <div className="flex-1 w-full relative flex justify-center items-center">
          <div className="absolute z-[0] w-[45%] h-[40%] top-0 pink__gradient opacity-50 pointer-events-none" />
          <div className="absolute z-[0] w-[70%] h-[70%] rounded-full white__gradient bottom-10 opacity-20 pointer-events-none" />
          <div className="absolute z-[0] w-[55%] h-[55%] right-6 bottom-6 blue__gradient opacity-75 pointer-events-none" />

          <div className="relative z-[5] w-full bg-black-gradient-2 border border-white/15 rounded-[22px] p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-rose-400" />
                <span className="w-3 h-3 rounded-full bg-amber-400" />
                <span className="w-3 h-3 rounded-full bg-emerald-400" />
                <span className="ml-2 font-mono text-xs text-dimWhite">
                  {user ? `fcpc-trainer · @${user.username}` : "fcpc-trainer · live-overview"}
                </span>
              </div>
              <span className="text-[11px] font-mono text-[#5ce1e6] px-2 py-0.5 rounded-full bg-[#5ce1e6]/10 border border-[#5ce1e6]/30">
                VJUDGE RELAY READY
              </span>
            </div>

            {user ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#090912] border border-white/10 rounded-xl p-3.5">
                    <div className="text-[11px] text-dimWhite">Daily Goal Progress</div>
                    <div className="text-2xl font-bold tabular-nums text-white mt-0.5">
                      {goal ? `${goal.valid_solved}/${goal.effective_target}` : "—"}
                    </div>
                    <div className="text-[11px] text-[#5ce1e6] mt-0.5">
                      {goal?.remaining === 0
                        ? "Hoàn thành hôm nay"
                        : goal
                        ? `Thiếu ${goal.remaining} (phạt +${goal.projected_tomorrow_debt})`
                        : ""}
                    </div>
                  </div>
                  <div className="bg-[#090912] border border-white/10 rounded-xl p-3.5">
                    <div className="text-[11px] text-dimWhite">Estimated Ability</div>
                    <div
                      className="text-2xl font-bold tabular-nums mt-0.5"
                      style={{ color: analytics ? getDmojRankColor(analytics.global_ability) : "#5ce1e6" }}
                    >
                      {analytics ? Math.round(analytics.global_ability) : "—"}
                    </div>
                    <div className="text-[11px] text-dimWhite mt-0.5">
                      {analytics ? `${analytics.total_unique_solved} unique AC` : "Sync để tính"}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-dimWhite flex justify-between">
                    <span>Linked Online Judges</span>
                    <Link href="/profile" className="text-[#5ce1e6]">Quản lý →</Link>
                  </div>
                  {user.handles.length === 0 ? (
                    <div className="text-xs text-dimWhite bg-[#090912] rounded-xl p-3 border border-white/10">
                      Chưa gắn handle nào. <Link href="/profile">Vào Profile để liên kết ngay →</Link>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {user.handles.map((h) => (
                        <div
                          key={h.id}
                          className="flex items-center justify-between bg-[#090912] border border-white/10 rounded-xl px-3 py-2 text-xs"
                        >
                          <span className="font-medium truncate">{h.platform.toUpperCase()}</span>
                          <span
                            className="font-mono font-bold tabular-nums"
                            style={{ color: getDmojRankColor(h.current_rating) }}
                          >
                            {h.current_rating ?? h.handle}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="bg-[#090912] border border-white/10 rounded-xl p-3.5 font-mono text-dimWhite space-y-1">
                  <div className="text-[#5ce1e6]">$ fcpc submit --oj CodeForces --prob 1950C</div>
                  <div>→ Relaying via VJudge API… RunID #4190822</div>
                  <div className="text-emerald-400">✓ Accepted (46 ms, 1024 KB) · Daily Goal 3/3!</div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-[#090912] border border-white/10 rounded-xl p-2.5">
                    <div className="font-bold text-white text-sm">CF + AC</div>
                    <div className="text-[11px] text-dimWhite">15,500+ bài</div>
                  </div>
                  <div className="bg-[#090912] border border-white/10 rounded-xl p-2.5">
                    <div className="font-bold text-white text-sm">VNOJ + CSES</div>
                    <div className="text-[11px] text-dimWhite">800+ bài</div>
                  </div>
                  <div className="bg-[#090912] border border-white/10 rounded-xl p-2.5">
                    <div className="font-bold text-white text-sm">LeetCode</div>
                    <div className="text-[11px] text-dimWhite">412+ bài</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* STATS BAR (HooBank Stats.jsx) */}
      <section className="flex flex-row flex-wrap justify-between items-center gap-6 py-4 border-y border-white/[0.08]">
        {[
          { value: "16,712+", label: "Problems Indexed" },
          { value: user && analytics ? String(analytics.total_unique_solved) : "5 Judges", label: user ? "Unique AC Solved" : "Platforms Synced" },
          { value: user && goal ? `${goal.current_streak}d` : "12 Topics", label: user ? "Goal Streak" : "Curated Wiki Hubs" },
          { value: "ICPC 5h", label: "Team Virtual & Mashup" },
        ].map((st) => (
          <div key={st.label} className="flex items-center gap-3">
            <h4 className="font-poppins font-semibold sm:text-[34px] text-[26px] text-white tabular-nums">
              {st.value}
            </h4>
            <p className="font-poppins font-normal sm:text-[15px] text-[13px] text-gradient uppercase">
              {st.label}
            </p>
          </div>
        ))}
      </section>

      {/* WEAKNESS / FEATURES SPLIT SECTION (HooBank Business.jsx) */}
      <section className="flex lg:flex-row flex-col gap-10 items-start">
        <div className="flex-1 space-y-5">
          <h2 className="font-poppins font-semibold sm:text-[40px] text-[30px] text-white sm:leading-[52px] leading-[40px]">
            {user ? "Điểm yếu ưu tiên cần " : "You write the code, "}
            <span className="text-gradient">
              {user ? "cải thiện ngay." : "we handle the diagnostics."}
            </span>
          </h2>
          <p className="text-dimWhite text-[16px] leading-[28px] max-w-[490px]">
            {user
              ? "Hệ thống đối chiếu cả các bài AC lẫn bài WA/TLE trong contest và practice để tìm đúng chủ đề bạn đang bị chững, kèm link tài liệu VNOI Wiki và bài tập vừa sức."
              : "Không chỉ đếm số bài AC dễ dãi — hệ thống phân tích tỉ lệ WA/TLE, thời gian bỏ trống chủ đề, khóa ngưỡng rating chống farm và tạo Mashup nhắm thẳng điểm yếu."}
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href={user ? "/analytics" : "/register"}
              className="py-3.5 px-6 bg-blue-gradient font-poppins font-semibold text-[15px] text-primary rounded-[10px] hover:no-underline hover:opacity-90"
            >
              {user ? "Mở Weakness Analyzer" : "Bắt đầu luyện tập"}
            </Link>
            <Link href="/goals" className="dmoj-btn py-3.5 px-5 hover:no-underline">
              <Flame size={15} className="text-amber-400" /> Daily Goal & Phạt
            </Link>
          </div>
        </div>

        <div className="flex-1 w-full flex flex-col gap-4">
          {user && analytics && analytics.top_weaknesses.length > 0 ? (
            analytics.top_weaknesses.map((w, idx) => (
              <div key={w.slug} className="feature-card rounded-[20px] p-5 flex items-start gap-4">
                <div className="w-[52px] h-[52px] rounded-full bg-dimBlue flex items-center justify-center shrink-0 border border-[#5ce1e6]/25">
                  <AlertTriangle size={22} className="text-[#5ce1e6]" />
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-semibold text-white text-[16px] truncate">
                      #{idx + 1} {w.name_vi}
                    </h4>
                    <span className="font-mono text-xs text-gradient font-bold tabular-nums">
                      Est {Math.round(w.ability_estimate)}
                    </span>
                  </div>
                  <p className="text-dimWhite text-[13px]">{w.diagnosis}</p>
                  <div className="flex gap-4 pt-1 text-xs font-medium">
                    <Link href={`/topics#${w.slug}`}>Đọc VNOI Wiki →</Link>
                    <Link href={`/virtual?topic=${w.slug}`}>Tạo Mashup chủ đề →</Link>
                  </div>
                </div>
              </div>
            ))
          ) : (
            [
              {
                icon: Target,
                title: "Daily Goal & 2x Penalty Rollover",
                desc: "Đếm bài hợp lệ theo múi giờ, lọc rating tối thiểu chống farm và tự động cộng dồn nợ nhân hệ số nếu bỏ lỡ.",
              },
              {
                icon: Send,
                title: "VJudge API Remote Submission",
                desc: "Soạn và bắn code trực tiếp sang Codeforces, AtCoder, CSES, VNOJ từ trình duyệt của bạn, poll verdict realtime.",
              },
              {
                icon: ShieldCheck,
                title: "ICPC 5h Team & CF Div Virtual",
                desc: "Gộp submissions của cả team 3 người, tính penalty 20 phút, đóng băng bảng điểm giờ cuối và so rank bảng điểm gốc.",
              },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="feature-card rounded-[20px] p-5 flex items-start gap-4">
                  <div className="w-[52px] h-[52px] rounded-full bg-dimBlue flex items-center justify-center shrink-0 border border-[#5ce1e6]/25">
                    <Icon size={22} className="text-[#5ce1e6]" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-white text-[17px] mb-1">{f.title}</h4>
                    <p className="text-dimWhite text-[14px] leading-relaxed">{f.desc}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* HEATMAP & UPCOMING CONTESTS + RECOMMENDATIONS */}
      {user && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="dmoj-card p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-base text-white">365-Day Activity Heatmap</h3>
                <Link href="/submissions" className="text-xs">Submissions Log →</Link>
              </div>
              <ActivityHeatmap days={heatmap} />
            </div>

            {analytics && analytics.recommendations.length > 0 && (
              <div className="dmoj-panel overflow-x-auto">
                <div className="px-4 py-3 border-b border-white/10 font-semibold text-sm flex justify-between items-center">
                  <span>Bài tập Gợi ý cho Điểm yếu của bạn</span>
                  <Link href="/problems" className="text-xs font-normal">Xem 16,712+ bài →</Link>
                </div>
                <table className="dmoj-table">
                  <thead>
                    <tr>
                      <th>Judge</th>
                      <th>Problem</th>
                      <th className="text-right">Rating</th>
                      <th className="text-right">Submit</th>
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
                              className="font-medium text-left text-[#5ce1e6] hover:text-[#def9fa]"
                            >
                              {r.external_id} — {r.title}
                            </button>
                            <a
                              href={r.url}
                              target="_blank"
                              rel="noreferrer"
                              title="Mở link gốc"
                              className="text-dimWhite/60 hover:text-white"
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
          </div>

          <aside className="dmoj-card p-5 space-y-3 h-fit">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <span className="font-semibold text-sm flex items-center gap-2 text-white">
                <Calendar size={15} className="text-[#5ce1e6]" /> Upcoming Contests
              </span>
              <Link href="/contests" className="text-xs">Tất cả →</Link>
            </div>
            <div className="space-y-3 text-xs">
              {contests.map((c) => (
                <div key={c.id} className="border-b border-white/[0.07] last:border-b-0 pb-2.5 last:pb-0">
                  <div className="flex items-center justify-between mb-1">
                    <PlatformBadge platform={c.platform} />
                    <span className="font-mono text-[11px] text-dimWhite tabular-nums">
                      {formatDuration(c.duration_seconds)}
                    </span>
                  </div>
                  <a href={c.url} target="_blank" rel="noreferrer" className="font-medium text-white hover:text-[#5ce1e6] block leading-snug">
                    {c.name}
                  </a>
                  <div className="text-[11px] text-dimWhite/70 mt-0.5 tabular-nums">
                    {new Date(c.start_time).toLocaleString("vi-VN")}
                  </div>
                </div>
              ))}
              {contests.length === 0 && (
                <div className="text-dimWhite">
                  Mở <Link href="/contests">Contest Calendar</Link> để làm mới lịch thi.
                </div>
              )}
            </div>
          </aside>
        </section>
      )}

      {/* CTA BANNER (HooBank CTA.jsx) */}
      <section className="flex sm:flex-row flex-col justify-between items-center gap-6 sm:px-12 px-6 sm:py-10 py-8 bg-black-gradient-2 border border-white/10 rounded-[20px] shadow-2xl">
        <div className="space-y-2 max-w-[600px]">
          <h2 className="font-poppins font-semibold sm:text-[34px] text-[26px] text-white leading-tight">
            Sẵn sàng vào phòng thi ảo <span className="text-gradient">ICPC & Mashup</span>?
          </h2>
          <p className="text-dimWhite text-[15px]">
            Tự động lọc bài chưa giải cho cả team, kéo submission trực tiếp từ Codeforces, AtCoder, VNOJ và chấm penalty theo luật chuẩn.
          </p>
        </div>
        <Link
          href="/virtual"
          className="py-4 px-7 bg-blue-gradient font-poppins font-semibold text-[15px] text-primary rounded-[10px] inline-flex items-center gap-2 shrink-0 hover:no-underline hover:opacity-90"
        >
          <Swords size={18} /> Launch Virtual Arena
        </Link>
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
