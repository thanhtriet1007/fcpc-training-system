"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Flame, ShieldAlert, Coffee, Save, ExternalLink, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import ActivityHeatmap, { HeatmapDay } from "@/components/ActivityHeatmap";
import { PlatformBadge } from "@/components/Badges";

interface TodayGoalResponse {
  date: string;
  timezone: string;
  base_target: number;
  carried_debt: number;
  effective_target: number;
  valid_solved: number;
  total_ac_today: number;
  remaining: number;
  projected_tomorrow_debt: number;
  status: string;
  is_rest_day: boolean;
  current_streak: number;
  best_streak: number;
  config: {
    base_target: number;
    min_rating_cf: number;
    min_rating_atcoder: number;
    allow_leetcode_medium_plus: boolean;
    allow_vnoj_any: boolean;
    penalty_multiplier: number;
    max_debt_cap: number | null;
  };
  today_problems: Array<{
    problem_id: number;
    platform: string;
    external_id: string;
    title: string;
    url: string;
    rating: number | null;
    submitted_at: string;
    counted: boolean;
    reason: string;
  }>;
}

interface HistoryRow {
  date: string;
  base_target: number;
  carried_debt: number;
  effective_target: number;
  valid_solved: number;
  total_ac: number;
  missed: number;
  next_day_debt: number;
  status: string;
  is_rest_day: boolean;
}

export default function GoalsPage() {
  const { user, backendOffline, refreshUser } = useAuth();
  const [goal, setGoal] = useState<TodayGoalResponse | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [heatmap, setHeatmap] = useState<HeatmapDay[]>([]);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState("");

  const [baseTarget, setBaseTarget] = useState(3);
  const [minCf, setMinCf] = useState(1000);
  const [minAc, setMinAc] = useState(400);
  const [lcMedPlus, setLcMedPlus] = useState(true);
  const [mult, setMult] = useState(2.0);
  const [cap, setCap] = useState("20");

  const applyGoalToForm = useCallback((g: TodayGoalResponse) => {
    setGoal(g);
    setBaseTarget(g.config.base_target);
    setMinCf(g.config.min_rating_cf);
    setMinAc(g.config.min_rating_atcoder);
    setLcMedPlus(g.config.allow_leetcode_medium_plus);
    setMult(g.config.penalty_multiplier);
    setCap(g.config.max_debt_cap !== null ? String(g.config.max_debt_cap) : "");
  }, []);

  const load = useCallback(async () => {
    if (!user) return;
    const goalKey = `fcpc_cached_goal_${user.id}`;
    const histKey = `fcpc_cached_goal_history_${user.id}`;
    try {
      const [g, h, hm] = await Promise.all([
        apiFetch<TodayGoalResponse>("/api/goals/today"),
        apiFetch<{ items: HistoryRow[] }>("/api/goals/history"),
        apiFetch<{ days: HeatmapDay[] }>("/api/goals/heatmap"),
      ]);
      applyGoalToForm(g);
      setHistory(h.items);
      setHeatmap(hm.days);
      if (typeof window !== "undefined") {
        localStorage.setItem(goalKey, JSON.stringify(g));
        localStorage.setItem(histKey, JSON.stringify(h.items));
      }
    } catch {
      if (typeof window !== "undefined") {
        try {
          const cachedGoal = localStorage.getItem(goalKey);
          if (cachedGoal) applyGoalToForm(JSON.parse(cachedGoal) as TodayGoalResponse);
          const cachedHist = localStorage.getItem(histKey);
          if (cachedHist) setHistory(JSON.parse(cachedHist) as HistoryRow[]);
        } catch {
          // ignore malformed cache
        }
      }
    }
  }, [applyGoalToForm, user]);

  useEffect(() => {
    load();
  }, [load, backendOffline]);

  if (!user) {
    return (
      <div className="dmoj-card p-6 text-center mt-6">
        Vui lòng <Link href="/login" className="font-bold">Log in</Link> để thiết lập Daily Goal & cơ chế phạt cộng dồn.
      </div>
    );
  }

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      await apiFetch("/api/goals/config", {
        method: "PUT",
        body: JSON.stringify({
          base_target: Number(baseTarget),
          min_rating_cf: Number(minCf),
          min_rating_atcoder: Number(minAc),
          allow_leetcode_medium_plus: lcMedPlus,
          allow_vnoj_any: true,
          penalty_multiplier: Number(mult),
          max_debt_cap: cap ? Number(cap) : null,
        }),
      });
      setMsg("Đã cập nhật luật mục tiêu & phạt cộng dồn!");
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Không lưu được cấu hình");
      await refreshUser();
    } finally {
      setSaving(false);
    }
  };

  const toggleRestDay = async () => {
    setMsg("");
    try {
      await apiFetch("/api/goals/rest-day", { method: "POST" });
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Không bật/tắt Rest Day được");
      await refreshUser();
    }
  };

  const syncNow = async () => {
    setSyncing(true);
    setMsg("");
    try {
      await apiFetch("/api/sync/run", { method: "POST" });
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Không đồng bộ được submission");
      await refreshUser();
    } finally {
      setSyncing(false);
    }
  };

  const pct = goal ? Math.min(100, Math.round((goal.valid_solved / Math.max(1, goal.effective_target)) * 100)) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-primary25)] pb-3">
        <div>
          <h1 className="text-xl font-bold">Daily Goal & Penalty Rollover</h1>
          <p className="text-xs text-[var(--color-primary50)]">
            Đếm bài giải hợp lệ mỗi ngày (lọc chống farm bài dễ) và tự động phạt nhân hệ số cộng dồn vào hôm sau nếu không hoàn thành.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={toggleRestDay} className="dmoj-btn">
            <Coffee size={14} /> {goal?.is_rest_day ? "Hủy Rest Day" : "Đánh dấu Rest Day hôm nay"}
          </button>
          <button type="button" onClick={syncNow} disabled={syncing} className="dmoj-btn dmoj-btn-primary">
            <RefreshCw size={14} className={syncing ? "animate-spin" : ""} /> Check Submissions
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`${
            msg.startsWith("Không") ? "dmoj-badge-tle" : "dmoj-badge-ac"
          } px-3 py-2 rounded text-xs font-medium`}
        >
          {msg}
        </div>
      )}

      {goal && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="dmoj-card p-4">
            <div className="text-xs text-[var(--color-primary50)]">Tiến độ hôm nay ({goal.date})</div>
            <div className="text-2xl font-bold mt-1 tabular-nums">
              {goal.valid_solved} / {goal.effective_target} bài
            </div>
            <div className="w-full h-2 bg-white/10 rounded mt-2 overflow-hidden">
              <div className="h-full bg-sky-400" style={{ width: `${pct}%` }} />
            </div>
            <div className="text-[11px] text-[var(--color-primary50)] mt-1">
              Gốc {goal.base_target} + Nợ cũ {goal.carried_debt}
            </div>
          </div>

          <div className="dmoj-card p-4">
            <div className="text-xs text-[var(--color-primary50)] flex items-center gap-1">
              <ShieldAlert size={13} className="text-rose-400" /> Dự kiến phạt ngày mai
            </div>
            <div className="text-2xl font-bold mt-1 text-[var(--announcement-red)] tabular-nums">
              +{goal.projected_tomorrow_debt} bài
            </div>
            <div className="text-[11px] text-[var(--color-primary50)] mt-1 tabular-nums">
              Hệ số phạt {goal.config.penalty_multiplier}× (thiếu {goal.remaining} bài)
            </div>
          </div>

          <div className="dmoj-card p-4">
            <div className="text-xs text-[var(--color-primary50)] flex items-center gap-1">
              <Flame size={13} className="text-amber-500" /> Chuỗi hoàn thành (Streak)
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{goal.current_streak} ngày</div>
            <div className="text-[11px] text-[var(--color-primary50)] mt-1 tabular-nums">
              Kỷ lục cá nhân: {goal.best_streak} ngày
            </div>
          </div>

          <div className="dmoj-card p-4">
            <div className="text-xs text-[var(--color-primary50)]">Trạng thái hôm nay</div>
            <div className="mt-2">
              <span
                className={`px-2.5 py-1 rounded text-xs font-bold uppercase ${
                  goal.status === "completed"
                    ? "dmoj-badge-ac"
                    : goal.status === "rest"
                    ? "dmoj-badge-info"
                    : "dmoj-badge-tle"
                }`}
              >
                {goal.status === "completed"
                  ? "Hoàn thành"
                  : goal.status === "rest"
                  ? "Rest Day (đóng băng nợ)"
                  : `Còn thiếu ${goal.remaining} bài`}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="dmoj-card p-4">
        <h2 className="font-bold text-sm mb-3">Submission Activity (365 Days)</h2>
        <ActivityHeatmap days={heatmap} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <form onSubmit={saveConfig} className="dmoj-card p-4 space-y-3 h-fit">
          <h2 className="font-bold text-sm border-b border-[var(--color-primary25)] pb-2">
            Cấu hình Mục tiêu & Luật Phạt
          </h2>
          <div>
            <label className="block text-xs font-bold mb-1">Số bài mục tiêu mỗi ngày</label>
            <input type="number" min={1} max={30} value={baseTarget} onChange={(e) => setBaseTarget(Number(e.target.value))} className="dmoj-input w-full" />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Hệ số phạt khi thiếu bài (vd: 2.0)</label>
            <input type="number" step="0.5" min={1} max={5} value={mult} onChange={(e) => setMult(Number(e.target.value))} className="dmoj-input w-full" />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Trần nợ cộng dồn tối đa (trống = không giới hạn)</label>
            <input type="number" min={0} max={100} value={cap} onChange={(e) => setCap(e.target.value)} className="dmoj-input w-full" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold mb-1">Min Rating CF</label>
              <input type="number" step={100} value={minCf} onChange={(e) => setMinCf(Number(e.target.value))} className="dmoj-input w-full" />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Min Rating AtCoder</label>
              <input type="number" step={100} value={minAc} onChange={(e) => setMinAc(Number(e.target.value))} className="dmoj-input w-full" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={lcMedPlus} onChange={(e) => setLcMedPlus(e.target.checked)} />
            LeetCode chỉ tính bài Medium / Hard
          </label>
          <button type="submit" disabled={saving} className="dmoj-btn dmoj-btn-primary w-full justify-center">
            <Save size={14} /> {saving ? "Đang lưu..." : "Lưu cấu hình"}
          </button>
        </form>

        <div className="lg:col-span-2 space-y-4">
          <div className="dmoj-panel overflow-x-auto">
            <div className="px-3 py-2 border-b border-[var(--color-primary25)] font-bold text-sm">
              Bài AC lần đầu trong ngày hôm nay ({goal?.today_problems.length ?? 0})
            </div>
            <table className="dmoj-table">
              <thead>
                <tr>
                  <th>Judge</th>
                  <th>Bài tập</th>
                  <th>Rating</th>
                  <th>Hợp lệ tính Goal?</th>
                </tr>
              </thead>
              <tbody>
                {!goal?.today_problems.length ? (
                  <tr>
                    <td colSpan={4} className="text-center py-5 text-[var(--color-primary50)]">
                      Hôm nay chưa có bài AC mới nào. Hãy giải bài rồi bấm Check Submissions!
                    </td>
                  </tr>
                ) : (
                  goal.today_problems.map((p) => (
                    <tr key={p.problem_id}>
                      <td><PlatformBadge platform={p.platform} /></td>
                      <td>
                        <a href={p.url} target="_blank" rel="noreferrer" className="font-semibold inline-flex items-center gap-1">
                          {p.external_id} — {p.title} <ExternalLink size={12} />
                        </a>
                      </td>
                      <td className="font-mono text-xs">{p.rating ?? "-"}</td>
                      <td>
                        {p.counted ? (
                          <span className="dmoj-badge-ac px-2 py-0.5 rounded text-xs font-bold">Tính</span>
                        ) : (
                          <span className="dmoj-badge-wa px-2 py-0.5 rounded text-xs">{p.reason}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="dmoj-panel overflow-x-auto">
            <div className="px-3 py-2 border-b border-[var(--color-primary25)] font-bold text-sm">
              Lịch sử Daily Goal & Phạt Nợ (30 ngày)
            </div>
            <table className="dmoj-table">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Mục tiêu (Gốc + Nợ)</th>
                  <th>Đã làm hợp lệ</th>
                  <th>Thiếu</th>
                  <th>Phạt ngày sau</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.date}>
                    <td className="font-mono text-xs">{h.date}</td>
                    <td className="text-xs">
                      <strong>{h.effective_target}</strong> ({h.base_target} + {h.carried_debt})
                    </td>
                    <td className="font-bold">{h.valid_solved}</td>
                    <td className="text-xs">{h.missed}</td>
                    <td className="font-mono text-xs font-bold text-[var(--announcement-red)]">
                      +{h.next_day_debt}
                    </td>
                    <td>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                          h.status === "completed"
                            ? "dmoj-badge-ac"
                            : h.status === "penalized"
                            ? "dmoj-badge-wa"
                            : h.status === "rest"
                            ? "dmoj-badge-info"
                            : "dmoj-badge-tle"
                        }`}
                      >
                        {h.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
