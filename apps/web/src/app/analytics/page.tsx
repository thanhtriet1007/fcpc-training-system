"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, BookOpen, ExternalLink, RefreshCw, Send, Swords, Trash2 } from "lucide-react";
import { apiFetch, getDmojRankColor } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlatformBadge } from "@/components/Badges";
import SubmitCodeModal, { SubmitTargetProblem } from "@/components/SubmitCodeModal";

interface TopicStat {
  slug: string;
  name: string;
  name_vi: string;
  level: string;
  ability_estimate: number;
  heat_score: number;
  weakness_score: number;
  solved_count: number;
  attempted_count: number;
  wa_rate: number;
  tle_rate: number;
  avg_attempts_to_ac: number;
  days_idle: number | null;
  diagnosis: string;
  articles: Array<{ title: string; url: string; source: string }>;
}

interface AnalyticsOverview {
  global_ability: number;
  anchor_rating: number;
  total_unique_solved: number;
  total_attempted_problems: number;
  total_submissions: number;
  platform_breakdown: Record<string, number>;
  verdict_distribution: Record<string, number>;
  rating_buckets: Array<{ rating: number; solved: number; failed: number }>;
  topics: TopicStat[];
  top_weaknesses: TopicStat[];
  recommendations: Array<{
    problem_id: number;
    platform: string;
    external_id: string;
    title: string;
    url: string;
    rating: number | null;
    target_topic: string;
    tags: string[];
  }>;
}

interface MistakeItem {
  id: number;
  mistake_tags: string[];
  note_md: string;
  created_at: string;
  problem: {
    id: number;
    platform: string;
    external_id: string;
    title: string;
    url: string;
    rating: number | null;
  };
}

export default function AnalyticsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [noteProbId, setNoteProbId] = useState("");
  const [noteTags, setNoteTags] = useState("edge-case,overflow");
  const [noteText, setNoteText] = useState("");
  const [submitTarget, setSubmitTarget] = useState<SubmitTargetProblem | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [ov, mk] = await Promise.all([
        apiFetch<AnalyticsOverview>("/api/analytics/overview"),
        apiFetch<{ items: MistakeItem[] }>("/api/analytics/mistakes"),
      ]);
      setData(ov);
      setMistakes(mk.items);
      if (ov.recommendations.length > 0 && !noteProbId) {
        setNoteProbId(String(ov.recommendations[0].problem_id));
      }
    } finally {
      setLoading(false);
    }
  }, [noteProbId, user]);

  useEffect(() => {
    load().catch(() => setLoading(false));
  }, [load]);

  if (!user) {
    return (
      <div className="dmoj-card p-6 text-center mt-6">
        Vui lòng <Link href="/login" className="font-bold">Log in</Link> để xem phân tích điểm yếu kỹ năng.
      </div>
    );
  }

  const addMistake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteProbId) return;
    await apiFetch("/api/analytics/mistakes", {
      method: "POST",
      body: JSON.stringify({
        problem_id: Number(noteProbId),
        mistake_tags: noteTags.split(",").map((s) => s.trim()).filter(Boolean),
        note_md: noteText,
      }),
    });
    setNoteText("");
    await load();
  };

  const maxBucket = Math.max(
    1,
    ...(data?.rating_buckets.map((b) => b.solved + b.failed) || [1])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-primary25)] pb-3">
        <div>
          <h1 className="text-xl font-bold text-balance">Weakness Analyzer & Skill Diagnostics</h1>
          <p className="text-xs text-[var(--color-primary50)] text-pretty">
            Mô hình 1-PL Rasch Ability + Freshness Decay + phân tích lỗi WA/TLE để chỉ đúng điểm nghẽn cần luyện.
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="dmoj-btn dmoj-btn-primary">
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Tính lại chỉ số
        </button>
      </div>

      {data && (
        <>
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="dmoj-card p-4">
              <div className="text-xs text-[var(--color-primary50)]">Global Ability (Rasch)</div>
              <div
                className="text-2xl font-bold mt-1 tabular-nums"
                style={{ color: getDmojRankColor(data.global_ability) }}
              >
                {Math.round(data.global_ability)}
              </div>
              <div className="text-[11px] text-[var(--color-primary50)] tabular-nums">Anchor: {Math.round(data.anchor_rating)}</div>
            </div>
            <div className="dmoj-card p-4">
              <div className="text-xs text-[var(--color-primary50)]">Unique Solved</div>
              <div className="text-2xl font-bold mt-1 tabular-nums">{data.total_unique_solved}</div>
              <div className="text-[11px] text-[var(--color-primary50)] tabular-nums">
                Trên {data.total_attempted_problems} bài đã thử
              </div>
            </div>
            <div className="dmoj-card p-4">
              <div className="text-xs text-[var(--color-primary50)]">Tổng Submissions</div>
              <div className="text-2xl font-bold mt-1 tabular-nums">{data.total_submissions}</div>
              <div className="text-[11px] text-[var(--color-primary50)] tabular-nums">
                AC: {data.verdict_distribution.AC ?? 0} · WA: {data.verdict_distribution.WA ?? 0} · TLE: {data.verdict_distribution.TLE ?? 0}
              </div>
            </div>
            <div className="dmoj-card p-4">
              <div className="text-xs text-[var(--color-primary50)]">Phân bổ nền tảng AC</div>
              <div className="text-xs mt-2 space-y-0.5">
                {Object.entries(data.platform_breakdown).map(([p, cnt]) => (
                  <div key={p} className="flex justify-between">
                    <span className="uppercase font-semibold">{p}</span>
                    <span className="font-mono font-bold">{cnt}</span>
                  </div>
                ))}
                {Object.keys(data.platform_breakdown).length === 0 && (
                  <span className="text-[var(--color-primary50)]">Chưa có dữ liệu</span>
                )}
              </div>
            </div>
          </div>

          {/* Top 3 Weaknesses */}
          <div className="space-y-2">
            <h2 className="font-bold text-base flex items-center gap-2">
              <AlertCircle size={17} className="text-[var(--announcement-red)]" />
              Top 3 Điểm yếu Ưu tiên Cải thiện
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {data.top_weaknesses.map((w, idx) => (
                <div key={w.slug} className="dmoj-card p-4 space-y-2.5 border-l-4 border-l-[var(--announcement-red)]">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-[11px] font-bold text-[var(--announcement-red)]">
                        #{idx + 1} CẦN CẢI THIỆN
                      </div>
                      <div className="font-bold text-[15px]">{w.name_vi}</div>
                    </div>
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded dmoj-badge-wa">
                      Est {Math.round(w.ability_estimate)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--color-primary66)]">{w.diagnosis}</p>
                  <div className="flex flex-wrap gap-2 pt-1 text-xs">
                    <Link href={`/topics#${w.slug}`} className="dmoj-btn py-1 px-2 text-xs">
                      <BookOpen size={12} /> Đọc tài liệu
                    </Link>
                    <Link href={`/virtual?topic=${w.slug}`} className="dmoj-btn dmoj-btn-primary py-1 px-2 text-xs">
                      <Swords size={12} /> Mashup tag này
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Rating Bottleneck + Recommendations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="dmoj-card p-4 space-y-3">
              <h2 className="font-bold text-sm border-b border-[var(--color-primary25)] pb-1.5">
                Phân bố Rating (Solved vs Chưa AC) — Phát hiện Ngưỡng Kẹt
              </h2>
              {data.rating_buckets.length === 0 ? (
                <p className="text-xs text-[var(--color-primary50)] py-4">Chưa có bài có rating để vẽ biểu đồ.</p>
              ) : (
                <div className="space-y-2">
                  {data.rating_buckets.map((b) => {
                    const sW = Math.round((b.solved / maxBucket) * 100);
                    const fW = Math.round((b.failed / maxBucket) * 100);
                    return (
                      <div key={b.rating} className="flex items-center gap-2 text-xs">
                        <span className="w-12 font-mono font-bold text-right">{b.rating}</span>
                        <div className="flex-1 h-4 bg-[var(--color-primary10)] rounded overflow-hidden flex">
                          <div className="bg-emerald-500 h-full" style={{ width: `${sW}%` }} title={`Solved: ${b.solved}`} />
                          <div className="bg-red-400 h-full" style={{ width: `${fW}%` }} title={`Failed/Unsolved: ${b.failed}`} />
                        </div>
                        <span className="w-16 font-mono text-[11px] text-[var(--color-primary50)]">
                          {b.solved}✓ / {b.failed}✗
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="dmoj-panel overflow-x-auto">
              <div className="px-3 py-2 border-b border-[var(--color-primary25)] font-bold text-sm">
                Bài tập Gợi ý Tiếp theo (Đúng vùng phát triển)
              </div>
              <table className="dmoj-table">
                <thead>
                  <tr>
                    <th>Judge</th>
                    <th>Problem</th>
                    <th>Topic</th>
                    <th>Rating</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recommendations.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-6 text-xs text-[var(--color-primary50)]">
                        Hãy mở trang Problems hoặc Sync tài khoản để hệ thống nạp catalog đề xuất bài!
                      </td>
                    </tr>
                  ) : (
                    data.recommendations.map((r) => (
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
                              title="Mở link gốc"
                              className="text-dimWhite/60 hover:text-white"
                            >
                              <ExternalLink size={12} />
                            </a>
                          </div>
                        </td>
                        <td className="text-xs">{r.target_topic}</td>
                        <td className="font-mono tabular-nums text-xs font-bold">{r.rating ?? "-"}</td>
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
                            className="dmoj-btn dmoj-btn-primary py-1 px-2 text-xs"
                          >
                            <Send size={11} /> Submit
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 12-Topic Mastery Table */}
          <div className="dmoj-panel overflow-x-auto">
            <div className="px-3 py-2 border-b border-[var(--color-primary25)] font-bold text-sm">
              Bảng Năng lực Chi tiết 12 Nhóm Chủ đề
            </div>
            <table className="dmoj-table">
              <thead>
                <tr>
                  <th>Chủ đề</th>
                  <th className="text-right">Ability</th>
                  <th className="text-right">Heat</th>
                  <th className="text-right">AC / Tried</th>
                  <th className="text-right">WA%</th>
                  <th className="text-right">TLE%</th>
                  <th className="text-right">Idle</th>
                  <th>Chẩn đoán & Link học</th>
                </tr>
              </thead>
              <tbody>
                {data.topics.map((t) => (
                  <tr key={t.slug}>
                    <td>
                      <div className="font-semibold">{t.name_vi}</div>
                      <div className="text-[11px] text-[var(--color-primary50)]">{t.name}</div>
                    </td>
                    <td className="text-right font-mono font-bold" style={{ color: getDmojRankColor(t.ability_estimate) }}>
                      {Math.round(t.ability_estimate)}
                    </td>
                    <td className="text-right font-mono text-xs">{t.heat_score}</td>
                    <td className="text-right font-mono text-xs">{t.solved_count}/{t.attempted_count}</td>
                    <td className="text-right font-mono text-xs">{Math.round(t.wa_rate * 100)}%</td>
                    <td className="text-right font-mono text-xs">{Math.round(t.tle_rate * 100)}%</td>
                    <td className="text-right text-xs">{t.days_idle !== null ? `${t.days_idle}d` : "-"}</td>
                    <td className="text-xs max-w-xs">
                      <div className="text-[var(--color-primary66)]">{t.diagnosis}</div>
                      {t.articles[0] && (
                        <a href={t.articles[0].url} target="_blank" rel="noreferrer" className="text-[11px] inline-flex items-center gap-1 mt-0.5">
                          <BookOpen size={11} /> {t.articles[0].title}
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mistake Notes Journal */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form onSubmit={addMistake} className="dmoj-card p-4 space-y-3 h-fit">
              <h2 className="font-bold text-sm border-b border-[var(--color-primary25)] pb-1.5">
                Ghi chú Lỗi Sai Hay Gặp (Mistake Log)
              </h2>
              <div>
                <label className="block text-xs font-bold mb-1">Problem ID (trong hệ thống)</label>
                <input
                  required
                  type="number"
                  value={noteProbId}
                  onChange={(e) => setNoteProbId(e.target.value)}
                  className="dmoj-input w-full"
                  placeholder="ID bài từ Recommendations/Problems"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Mistake Tags</label>
                <input
                  value={noteTags}
                  onChange={(e) => setNoteTags(e.target.value)}
                  className="dmoj-input w-full"
                  placeholder="overflow, off-by-one, wrong-dp-state"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Bài học rút ra</label>
                <textarea
                  required
                  rows={3}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  className="dmoj-input w-full"
                  placeholder="Quên dùng long long khi nhân modulo..."
                />
              </div>
              <button type="submit" className="dmoj-btn dmoj-btn-primary w-full justify-center">
                Lưu Mistake Note
              </button>
            </form>

            <div className="lg:col-span-2 dmoj-panel p-4 space-y-2">
              <h2 className="font-bold text-sm border-b border-[var(--color-primary25)] pb-1.5">
                Nhật ký Lỗi gần đây ({mistakes.length})
              </h2>
              {mistakes.length === 0 ? (
                <p className="text-xs text-[var(--color-primary50)] py-4">
                  Chưa có ghi chú lỗi nào. Ghi lại nguyên nhân WA/TLE giúp tránh lặp lại sai lầm!
                </p>
              ) : (
                <div className="space-y-2">
                  {mistakes.map((m) => (
                    <div key={m.id} className="dmoj-card p-3 flex items-start justify-between gap-2 text-xs">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <PlatformBadge platform={m.problem.platform} />
                          <a href={m.problem.url} target="_blank" rel="noreferrer" className="font-bold">
                            {m.problem.external_id} — {m.problem.title}
                          </a>
                          {m.mistake_tags.map((tag) => (
                            <span key={tag} className="dmoj-badge-wa px-1.5 py-0.5 rounded text-[10px] font-bold">
                              {tag}
                            </span>
                          ))}
                        </div>
                        <p>{m.note_md}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/analytics/mistakes/${m.id}`, { method: "DELETE" });
                          await load();
                        }}
                        className="text-rose-400 p-1"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {submitTarget && (
        <SubmitCodeModal
          problem={submitTarget}
          onClose={() => setSubmitTarget(null)}
          onCompleted={() => load()}
        />
      )}
    </div>
  );
}
