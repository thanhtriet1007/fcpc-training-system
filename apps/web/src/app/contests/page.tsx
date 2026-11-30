"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, CalendarPlus, Download, ExternalLink, RefreshCw, Play } from "lucide-react";
import { API_BASE, apiFetch, formatDuration } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlatformBadge } from "@/components/Badges";

interface ContestItem {
  id: number;
  platform: string;
  external_id: string;
  name: string;
  url: string;
  start_time: string;
  end_time: string;
  duration_seconds: number;
  category: string | null;
  state: "UPCOMING" | "RUNNING" | "FINISHED";
  bookmarked: boolean;
}

export default function ContestsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [items, setItems] = useState<ContestItem[]>([]);
  const [platform, setPlatform] = useState("all");
  const [status, setStatus] = useState("upcoming");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ status });
      if (platform !== "all") params.set("platform", platform);
      const res = await apiFetch<{ items: ContestItem[] }>(`/api/contests?${params.toString()}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }, [platform, status]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await apiFetch("/api/contests/refresh", { method: "POST" });
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const toggleBookmark = async (id: number) => {
    if (!user) return;
    const res = await apiFetch<{ bookmarked: boolean }>(`/api/contests/${id}/bookmark`, {
      method: "POST",
    });
    setItems((prev) => prev.map((c) => (c.id === id ? { ...c, bookmarked: res.bookmarked } : c)));
  };

  const googleCalUrl = (c: ContestItem) => {
    const fmt = (iso: string) =>
      new Date(iso).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: `[${c.platform.toUpperCase()}] ${c.name}`,
      dates: `${fmt(c.start_time)}/${fmt(c.end_time)}`,
      details: `Contest Link: ${c.url}`,
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-primary25)] pb-3">
        <div>
          <h1 className="text-xl font-bold">Contest Calendar</h1>
          <p className="text-xs text-[var(--color-primary50)]">
            Theo dõi lịch thi Codeforces, LeetCode, AtCoder, VNOJ theo múi giờ máy của bạn.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="dmoj-btn dmoj-btn-primary"
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          {refreshing ? "Đang cập nhật..." : "Cập nhật lịch thi"}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="inline-flex border border-[var(--color-primary25)] rounded overflow-hidden">
          {[
            { k: "upcoming", label: "Sắp diễn ra & Đang chạy" },
            { k: "past", label: "Đã kết thúc" },
            { k: "all", label: "Tất cả" },
          ].map((tab) => (
            <button
              key={tab.k}
              type="button"
              onClick={() => setStatus(tab.k)}
              className={`px-3 py-1.5 font-semibold ${
                status === tab.k
                  ? "bg-zinc-100 text-zinc-950"
                  : "bg-[#111318] text-zinc-300"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          className="dmoj-input"
        >
          <option value="all">Tất cả nền tảng</option>
          <option value="codeforces">Codeforces</option>
          <option value="leetcode">LeetCode</option>
          <option value="atcoder">AtCoder</option>
          <option value="vnoj">VNOJ</option>
        </select>
      </div>

      <div className="dmoj-panel overflow-x-auto">
        <table className="dmoj-table">
          <thead>
            <tr>
              <th>Judge</th>
              <th>Contest</th>
              <th>Bắt đầu (Local)</th>
              <th>Thời lượng</th>
              <th>Đếm ngược / Trạng thái</th>
              <th className="text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="text-center py-8 text-[var(--color-primary50)]">
                  Đang đồng bộ lịch contest...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center py-8 text-[var(--color-primary50)]">
                  Chưa có contest phù hợp bộ lọc.
                </td>
              </tr>
            ) : (
              items.map((c) => {
                const startMs = new Date(c.start_time).getTime();
                const endMs = new Date(c.end_time).getTime();
                const diffStart = Math.max(0, Math.floor((startMs - nowMs) / 1000));
                const diffEnd = Math.max(0, Math.floor((endMs - nowMs) / 1000));
                const days = Math.floor(diffStart / 86400);

                return (
                  <tr key={c.id}>
                    <td><PlatformBadge platform={c.platform} /></td>
                    <td>
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold inline-flex items-center gap-1"
                      >
                        {c.name}
                        <ExternalLink size={12} />
                      </a>
                      {c.category && (
                        <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-[var(--color-primary10)] text-[var(--color-primary66)]">
                          {c.category}
                        </span>
                      )}
                    </td>
                    <td className="text-xs whitespace-nowrap">
                      {new Date(c.start_time).toLocaleString("vi-VN")}
                    </td>
                    <td className="font-mono text-xs">{formatDuration(c.duration_seconds)}</td>
                    <td className="font-mono text-xs whitespace-nowrap">
                      {c.state === "RUNNING" ? (
                        <span className="dmoj-badge-ac px-2 py-0.5 rounded font-bold">
                          LIVE · còn {formatDuration(diffEnd)}
                        </span>
                      ) : c.state === "UPCOMING" ? (
                        <span className="font-semibold text-sky-400 tabular-nums">
                          {days > 0 ? `${days}d ` : ""}
                          {formatDuration(diffStart % 86400)}
                        </span>
                      ) : (
                        <span className="text-[var(--color-primary50)]">Ended</span>
                      )}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {user && (
                          <button
                            type="button"
                            onClick={() => toggleBookmark(c.id)}
                            title="Đánh dấu tham gia"
                            className={`dmoj-btn py-1 px-2 ${c.bookmarked ? "dmoj-badge-tle" : ""}`}
                          >
                            <Bookmark size={13} fill={c.bookmarked ? "currentColor" : "none"} />
                          </button>
                        )}
                        <a
                          href={googleCalUrl(c)}
                          target="_blank"
                          rel="noreferrer"
                          title="Thêm vào Google Calendar"
                          className="dmoj-btn py-1 px-2"
                        >
                          <CalendarPlus size={13} />
                        </a>
                        <a
                          href={`${API_BASE}/api/contests/${c.id}/ics`}
                          title="Tải file .ics"
                          className="dmoj-btn py-1 px-2"
                        >
                          <Download size={13} />
                        </a>
                        {c.platform === "codeforces" && c.state === "FINISHED" && (
                          <button
                            type="button"
                            onClick={() => router.push(`/virtual?cf_contest=${c.external_id}`)}
                            className="dmoj-btn dmoj-btn-primary py-1 px-2 text-xs"
                          >
                            <Play size={12} /> Virtual
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
