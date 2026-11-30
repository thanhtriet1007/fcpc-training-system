"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  DownloadCloud,
  ExternalLink,
  Search,
  Send,
  Shuffle,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlatformBadge } from "@/components/Badges";
import SubmitCodeModal, { SubmitTargetProblem } from "@/components/SubmitCodeModal";

interface ProblemItem {
  id: number;
  platform: string;
  external_id: string;
  title: string;
  url: string;
  rating: number | null;
  tags: string[];
  canonical_topics: string[];
  solved_count_global: number | null;
  user_status: "solved" | "attempted" | "unattempted";
}

interface TopicOption {
  slug: string;
  name: string;
  name_vi: string;
}

const PAGE_SIZE = 50;

export default function ProblemsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<ProblemItem[]>([]);
  const [total, setTotal] = useState(0);
  const [platformCounts, setPlatformCounts] = useState<Record<string, number>>({});
  const [topics, setTopics] = useState<TopicOption[]>([]);
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState("all");
  const [topic, setTopic] = useState("all");
  const [minRating, setMinRating] = useState("");
  const [maxRating, setMaxRating] = useState("");
  const [hideSolved, setHideSolved] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState("");
  const [submitTarget, setSubmitTarget] = useState<SubmitTargetProblem | null>(null);

  useEffect(() => {
    apiFetch<{ topics: TopicOption[] }>("/api/topics")
      .then((res) => setTopics(res.topics))
      .catch(() => {});
  }, []);

  const loadProblems = useCallback(
    async (targetPage = page, pickRandom = false) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String((targetPage - 1) * PAGE_SIZE),
        });
        if (search.trim()) params.set("search", search.trim());
        if (platform !== "all") params.set("platform", platform);
        if (topic !== "all") params.set("topic", topic);
        if (minRating.trim()) params.set("min_rating", minRating.trim());
        if (maxRating.trim()) params.set("max_rating", maxRating.trim());
        if (hideSolved) params.set("hide_solved", "true");
        if (pickRandom) params.set("pick_random", "true");

        const res = await apiFetch<{
          total: number;
          platform_counts?: Record<string, number>;
          items: ProblemItem[];
        }>(`/api/problems?${params.toString()}`);

        if (pickRandom && res.items.length > 0) {
          const picked = res.items[0];
          setSubmitTarget({
            platform: picked.platform,
            external_id: picked.external_id,
            title: picked.title,
            url: picked.url,
          });
        }
        setItems(res.items);
        setTotal(res.total);
        if (res.platform_counts) setPlatformCounts(res.platform_counts);
      } finally {
        setLoading(false);
      }
    },
    [hideSolved, maxRating, minRating, page, platform, search, topic]
  );

  useEffect(() => {
    loadProblems(page, false);
  }, [loadProblems, page]);

  const handleImportFullCatalog = async () => {
    setImporting(true);
    setImportMsg("Đang kéo kho bài từ CF/AC/LC/VNOJ/CSES ở chế độ nền…");
    try {
      await apiFetch("/api/problems/refresh", { method: "POST" });
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const st = await apiFetch<{
          running: boolean;
          result: { added_by_platform: Record<string, number>; total_problems: number } | null;
          error: string | null;
        }>("/api/problems/refresh/status");
        if (!st.running) {
          if (st.error) {
            setImportMsg(st.error);
          } else if (st.result) {
            const summary = Object.entries(st.result.added_by_platform)
              .map(([k, v]) => `${k.toUpperCase()} +${v}`)
              .join(" · ");
            setImportMsg(`Đã nạp kho bài thành công (${summary}). Tổng cộng ${st.result.total_problems} bài.`);
            setPage(1);
            await loadProblems(1, false);
          }
          return;
        }
      }
      setImportMsg("Tiến trình vẫn đang chạy ở backend — hãy F5 lại sau ít phút.");
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : "Nạp kho bài thất bại");
    } finally {
      setImporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-balance tabular-nums">
            Problem Archive ({total.toLocaleString("en-US")})
          </h1>
          <p className="text-[13px] text-[var(--apple-label-secondary)] text-pretty">
            Tổng hợp bài từ Codeforces, AtCoder, LeetCode, VNOJ & CSES — bấm <strong>Submit</strong> để bắn code trực tiếp.
          </p>
        </div>
        <button
          type="button"
          onClick={handleImportFullCatalog}
          disabled={importing}
          className="dmoj-btn dmoj-btn-primary"
        >
          <DownloadCloud size={15} />
          {importing ? "Đang kéo toàn bộ kho bài…" : "Nạp toàn bộ kho bài (CF/AC/LC/VNOJ/CSES)"}
        </button>
      </div>

      {importMsg && (
        <div className="dmoj-badge-ac px-4 py-2.5 rounded-xl text-xs font-medium">{importMsg}</div>
      )}

      {/* Platform Breakdown Chips */}
      {Object.keys(platformCounts).length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setPlatform("all");
              setPage(1);
            }}
            className={`px-3 py-1 rounded-md font-medium border transition-colors ${
              platform === "all"
                ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                : "bg-[#111318] text-zinc-300 border-white/10 hover:border-white/20"
            }`}
          >
            Tất cả ({Object.values(platformCounts).reduce((a, b) => a + b, 0).toLocaleString("en-US")})
          </button>
          {Object.entries(platformCounts)
            .sort((a, b) => b[1] - a[1])
            .map(([plat, cnt]) => (
              <button
                key={plat}
                type="button"
                onClick={() => {
                  setPlatform(plat);
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-md font-medium border tabular-nums transition-colors ${
                  platform === plat
                    ? "bg-zinc-100 text-zinc-950 border-zinc-100"
                    : "bg-[#111318] text-zinc-300 border-white/10 hover:border-white/20"
                }`}
              >
                {plat.toUpperCase()} ({cnt.toLocaleString("en-US")})
              </button>
            ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 items-start">
        <div className="lg:col-span-3 space-y-3">
          <div className="apple-inset overflow-x-auto">
            <table className="dmoj-table">
              <thead>
                <tr>
                  <th className="w-8"></th>
                  <th>Judge</th>
                  <th>Problem</th>
                  <th>Tags</th>
                  <th className="text-right">Rating</th>
                  <th className="text-right">AC</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-[var(--apple-label-secondary)]">
                      Đang tải danh sách bài tập…
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-[var(--apple-label-secondary)]">
                      Không có bài nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  items.map((p) => (
                    <tr key={p.id}>
                      <td className="text-center">
                        {p.user_status === "solved" ? (
                          <Check size={15} className="text-[var(--apple-green)] inline" />
                        ) : p.user_status === "attempted" ? (
                          <CircleDot size={14} className="text-[var(--apple-orange)] inline" />
                        ) : null}
                      </td>
                      <td><PlatformBadge platform={p.platform} /></td>
                      <td>
                        <div className="inline-flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              setSubmitTarget({
                                platform: p.platform,
                                external_id: p.external_id,
                                title: p.title,
                                url: p.url,
                              })
                            }
                            className="font-medium text-left text-zinc-100 hover:text-sky-400 inline-flex items-center gap-1.5"
                          >
                            <span className="font-mono text-xs text-zinc-400 tabular-nums">
                              {p.external_id}
                            </span>
                            <span>{p.title}</span>
                          </button>
                          <a
                            href={p.url}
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
                      <td className="text-xs">
                        <div className="flex flex-wrap gap-1">
                          {(p.tags || []).slice(0, 2).map((t) => (
                            <span
                              key={t}
                              className="px-2 py-0.5 rounded bg-white/[0.05] text-[11px] text-zinc-400"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="text-right font-mono tabular-nums font-semibold text-xs">
                        {p.rating ?? "—"}
                      </td>
                      <td className="text-right font-mono tabular-nums text-xs text-[var(--apple-label-secondary)]">
                        {p.solved_count_global?.toLocaleString("en-US") ?? "—"}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setSubmitTarget({
                              platform: p.platform,
                              external_id: p.external_id,
                              title: p.title,
                              url: p.url,
                            })
                          }
                          className="dmoj-btn dmoj-btn-primary py-1 px-2.5 text-xs"
                        >
                          <Send size={11} /> {user ? "Đọc & Nộp" : "Đọc đề"}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          <div className="flex items-center justify-between text-xs px-1">
            <span className="text-[var(--apple-label-secondary)] tabular-nums">
              Trang {page} / {totalPages} ({total.toLocaleString("en-US")} bài)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="dmoj-btn py-1 px-3 text-xs"
              >
                <ChevronLeft size={14} /> Trước
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="dmoj-btn py-1 px-3 text-xs"
              >
                Sau <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Apple Inspector Filter Card */}
        <aside className="apple-card p-4 space-y-3.5 lg:sticky lg:top-[76px]">
          <div className="font-semibold text-sm pb-2 border-b border-[var(--apple-separator)]">
            Filter Problems
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">Tìm kiếm</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setPage(1);
                    loadProblems(1, false);
                  }
                }}
                placeholder="Tên hoặc mã bài…"
                className="dmoj-input w-full"
              />
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  loadProblems(1, false);
                }}
                className="dmoj-btn px-3"
              >
                <Search size={14} />
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">Nền tảng</label>
            <select
              value={platform}
              onChange={(e) => {
                setPlatform(e.target.value);
                setPage(1);
              }}
              className="dmoj-input w-full"
            >
              <option value="all">Tất cả</option>
              <option value="codeforces">Codeforces</option>
              <option value="atcoder">AtCoder</option>
              <option value="leetcode">LeetCode</option>
              <option value="vnoj">VNOJ</option>
              <option value="cses">CSES</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">Chủ đề</label>
            <select
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value);
                setPage(1);
              }}
              className="dmoj-input w-full"
            >
              <option value="all">Tất cả chủ đề</option>
              {topics.map((t) => (
                <option key={t.slug} value={t.slug}>{t.name_vi}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">Min Rating</label>
              <input
                type="number"
                step={100}
                placeholder="800"
                value={minRating}
                onChange={(e) => {
                  setMinRating(e.target.value);
                  setPage(1);
                }}
                className="dmoj-input w-full tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">Max Rating</label>
              <input
                type="number"
                step={100}
                placeholder="3500"
                value={maxRating}
                onChange={(e) => {
                  setMaxRating(e.target.value);
                  setPage(1);
                }}
                className="dmoj-input w-full tabular-nums"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={hideSolved}
              onChange={(e) => {
                setHideSolved(e.target.checked);
                setPage(1);
              }}
            />
            Ẩn bài đã giải (Hide solved)
          </label>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPage(1);
                loadProblems(1, false);
              }}
              className="dmoj-btn dmoj-btn-primary flex-1"
            >
              Áp dụng
            </button>
            <button
              type="button"
              onClick={() => loadProblems(1, true)}
              className="dmoj-btn"
              title="Mở ngẫu nhiên"
            >
              <Shuffle size={14} /> Random
            </button>
          </div>
        </aside>
      </div>

      {submitTarget && (
        <SubmitCodeModal
          problem={submitTarget}
          onClose={() => setSubmitTarget(null)}
          onCompleted={() => loadProblems(page, false)}
        />
      )}
    </div>
  );
}
