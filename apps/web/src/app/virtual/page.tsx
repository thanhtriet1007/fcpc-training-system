"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Play, Swords, Trophy, Users, ExternalLink } from "lucide-react";
import { apiFetch, formatDuration } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface VirtualSessionSummary {
  id: number;
  mode: string;
  title: string;
  scoring_rule: string;
  duration_seconds: number;
  started_at: string;
  ends_at: string;
  status: string;
  problem_list: Array<{ external_id: string }>;
  result_snapshot: {
    solved_count?: number;
    total_penalty?: number;
    total_points?: number;
    virtual_rank?: number | null;
  };
}

interface CfPastContest {
  id: number;
  name: string;
  category: string | null;
  duration_seconds: number;
  url: string;
}

function VirtualLobbyContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, setActiveContest } = useAuth();

  const initialCf = searchParams.get("cf_contest") || "";
  const initialTopic = searchParams.get("topic") || "";

  const [tab, setTab] = useState<"mashup" | "cf" | "icpc">(initialCf ? "cf" : "mashup");
  const [sessions, setSessions] = useState<VirtualSessionSummary[]>([]);
  const [topics, setTopics] = useState<Array<{ slug: string; name_vi: string }>>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Mashup form
  const [mashTitle, setMashTitle] = useState("Theme Mashup 2h");
  const [mashDur, setMashDur] = useState(120);
  const [mashRatings, setMashRatings] = useState("1100,1300,1500,1700");
  const [mashPlatforms, setMashPlatforms] = useState<string[]>(["codeforces", "atcoder"]);
  const [mashTopic, setMashTopic] = useState(initialTopic);
  const [teamCfHandles, setTeamCfHandles] = useState("");
  const [teamVnojHandles, setTeamVnojHandles] = useState("");

  // CF Virtual form
  const [cfContestId, setCfContestId] = useState(initialCf);
  const [cfPast, setCfPast] = useState<CfPastContest[]>([]);
  const [cfDiv, setCfDiv] = useState("all");
  const [cfSearch, setCfSearch] = useState("");

  // ICPC Virtual form
  const [icpcTitle, setIcpcTitle] = useState("ICPC 5h Team Training");
  const [icpcGymId, setIcpcGymId] = useState("");
  const [icpcDur, setIcpcDur] = useState(300);
  const [icpcFreeze, setIcpcFreeze] = useState(60);

  const loadSessions = useCallback(async () => {
    if (!user) return;
    const res = await apiFetch<{ items: VirtualSessionSummary[] }>("/api/virtual/sessions");
    setSessions(res.items);
  }, [user]);

  useEffect(() => {
    apiFetch<{ topics: Array<{ slug: string; name_vi: string }> }>("/api/topics")
      .then((r) => setTopics(r.topics))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadSessions().catch(() => {});
  }, [loadSessions]);

  const loadCfPast = async (gym = false) => {
    setError("");
    try {
      const params = new URLSearchParams({ gym: gym ? "true" : "false" });
      if (cfDiv !== "all") params.set("division", cfDiv);
      if (cfSearch.trim()) params.set("search", cfSearch.trim());
      const res = await apiFetch<{ items: CfPastContest[] }>(`/api/contests/cf-past?${params.toString()}`);
      setCfPast(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được danh sách CF");
    }
  };

  if (!user) {
    return (
      <div className="dmoj-card p-6 text-center mt-6">
        Vui lòng <Link href="/login" className="font-bold">Log in</Link> để tạo Mashup & Virtual Contest.
      </div>
    );
  }

  const parseTeamHandles = () => ({
    codeforces: teamCfHandles.split(",").map((s) => s.trim()).filter(Boolean),
    vnoj: teamVnojHandles.split(",").map((s) => s.trim()).filter(Boolean),
  });

  const startSessionAndGo = (s: VirtualSessionSummary) => {
    setActiveContest({
      id: s.id,
      title: s.title,
      mode: s.mode,
      ends_at: s.ends_at,
      status: s.status,
      solved_count: 0,
      total_problems: s.problem_list?.length ?? 0,
    });
    router.push(`/virtual/${s.id}`);
  };

  const handleCreateMashup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const ratings = mashRatings
        .split(",")
        .map((x) => parseInt(x.trim(), 10))
        .filter((x) => !Number.isNaN(x));
      const res = await apiFetch<VirtualSessionSummary>("/api/virtual/mashup", {
        method: "POST",
        body: JSON.stringify({
          title: mashTitle,
          duration_minutes: Number(mashDur),
          problem_ratings: ratings,
          platforms: mashPlatforms,
          topics: mashTopic ? [mashTopic] : [],
          team_handles: parseTeamHandles(),
          scoring_rule: "icpc",
        }),
      });
      startSessionAndGo(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tạo Mashup thất bại");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCfVirtual = async (cid: number) => {
    setError("");
    setBusy(true);
    try {
      const res = await apiFetch<VirtualSessionSummary>("/api/virtual/cf-import", {
        method: "POST",
        body: JSON.stringify({
          contest_id: cid,
          team_handles: parseTeamHandles(),
        }),
      });
      startSessionAndGo(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import CF contest thất bại");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIcpc = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await apiFetch<VirtualSessionSummary>("/api/virtual/icpc-create", {
        method: "POST",
        body: JSON.stringify({
          title: icpcTitle,
          source_contest_id: icpcGymId.trim() || null,
          duration_minutes: Number(icpcDur),
          freeze_minutes_before_end: Number(icpcFreeze),
          team_handles: parseTeamHandles(),
        }),
      });
      startSessionAndGo(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tạo ICPC Virtual thất bại");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--color-primary25)] pb-3">
        <h1 className="text-xl font-bold">Mashup & Remote Virtual Contest Arena</h1>
        <p className="text-xs text-[var(--color-primary50)]">
          Tự động loại bài đã giải của cả đội, thi ảo Codeforces Div (so rank gốc) hoặc ICPC 5h (chấm penalty + đóng băng bảng điểm).
        </p>
      </div>

      {error && <div className="dmoj-badge-wa px-3 py-2 rounded text-xs font-medium">{error}</div>}

      <div className="flex flex-wrap gap-2">
        {[
          { k: "mashup", label: "Mashup Generator", icon: Swords },
          { k: "cf", label: "Codeforces Div Virtual", icon: Play },
          { k: "icpc", label: "ICPC Team Virtual (5h)", icon: Trophy },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.k}
              type="button"
              onClick={() => setTab(item.k as "mashup" | "cf" | "icpc")}
              className={`dmoj-btn ${tab === item.k ? "dmoj-btn-primary" : ""}`}
            >
              <Icon size={14} /> {item.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 dmoj-card p-5 space-y-4">
          {/* Shared Team Handles */}
          <div className="dmoj-panel p-3 space-y-2">
            <div className="text-xs font-bold flex items-center gap-1.5">
              <Users size={14} className="text-[#5ce1e6]" />
              Team Handles (tùy chọn — gộp submission của cả team khi thi nhóm & chống trùng đề)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <input
                value={teamCfHandles}
                onChange={(e) => setTeamCfHandles(e.target.value)}
                placeholder="Extra CF handles (vd: teammate1, teammate2)"
                className="dmoj-input"
              />
              <input
                value={teamVnojHandles}
                onChange={(e) => setTeamVnojHandles(e.target.value)}
                placeholder="Extra VNOJ handles (vd: vnoj_mate)"
                className="dmoj-input"
              />
            </div>
          </div>

          {tab === "mashup" && (
            <form onSubmit={handleCreateMashup} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Tên phòng Mashup</label>
                  <input required value={mashTitle} onChange={(e) => setMashTitle(e.target.value)} className="dmoj-input w-full" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Thời lượng (phút)</label>
                  <input type="number" min={15} max={480} value={mashDur} onChange={(e) => setMashDur(Number(e.target.value))} className="dmoj-input w-full" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Rating từng bài (cách nhau dấu phẩy)</label>
                  <input required value={mashRatings} onChange={(e) => setMashRatings(e.target.value)} className="dmoj-input w-full font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Tập trung chủ đề (tuỳ chọn)</label>
                  <select value={mashTopic} onChange={(e) => setMashTopic(e.target.value)} className="dmoj-input w-full">
                    <option value="">Ngẫu nhiên mọi chủ đề</option>
                    {topics.map((t) => (
                      <option key={t.slug} value={t.slug}>{t.name_vi}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="font-bold">Nguồn đề:</span>
                {["codeforces", "atcoder", "cses", "vnoj", "leetcode"].map((p) => (
                  <label key={p} className="flex items-center gap-1.5 uppercase cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mashPlatforms.includes(p)}
                      onChange={(e) => {
                        if (e.target.checked) setMashPlatforms([...mashPlatforms, p]);
                        else if (mashPlatforms.length > 1) setMashPlatforms(mashPlatforms.filter((x) => x !== p));
                      }}
                    />
                    {p}
                  </label>
                ))}
              </div>
              <button type="submit" disabled={busy} className="dmoj-btn dmoj-btn-primary">
                <Swords size={14} /> {busy ? "Đang chọn đề..." : "Tạo & Bắt đầu Mashup"}
              </button>
            </form>
          )}

          {tab === "cf" && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2 items-end">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-bold mb-1">Nhập Codeforces Contest ID (Div 1/2/3/4 hoặc Gym)</label>
                  <input
                    type="number"
                    value={cfContestId}
                    onChange={(e) => setCfContestId(e.target.value)}
                    placeholder="vd: 1950"
                    className="dmoj-input w-full font-mono"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy || !cfContestId}
                  onClick={() => handleCreateCfVirtual(Number(cfContestId))}
                  className="dmoj-btn dmoj-btn-primary"
                >
                  <Play size={14} /> {busy ? "Đang import..." : "Bắt đầu Virtual"}
                </button>
              </div>

              <div className="border-t border-[var(--color-primary25)] pt-3 space-y-2">
                <div className="flex flex-wrap gap-2 items-center text-xs">
                  <select value={cfDiv} onChange={(e) => setCfDiv(e.target.value)} className="dmoj-input">
                    <option value="all">Tất cả Div</option>
                    <option value="Div. 1">Div. 1</option>
                    <option value="Div. 2">Div. 2</option>
                    <option value="Div. 3">Div. 3</option>
                    <option value="Div. 4">Div. 4</option>
                    <option value="Educational">Educational</option>
                  </select>
                  <input
                    value={cfSearch}
                    onChange={(e) => setCfSearch(e.target.value)}
                    placeholder="Tìm tên contest..."
                    className="dmoj-input flex-1"
                  />
                  <button type="button" onClick={() => loadCfPast(false)} className="dmoj-btn">
                    Tìm CF Rounds
                  </button>
                  <button type="button" onClick={() => loadCfPast(true)} className="dmoj-btn">
                    Tìm ICPC Gym
                  </button>
                </div>

                {cfPast.length > 0 && (
                  <div className="max-h-72 overflow-y-auto dmoj-panel">
                    <table className="dmoj-table">
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>Contest</th>
                          <th>Thời lượng</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {cfPast.slice(0, 30).map((c) => (
                          <tr key={c.id}>
                            <td className="font-mono text-xs">{c.id}</td>
                            <td className="text-xs font-semibold">{c.name}</td>
                            <td className="font-mono text-xs">{formatDuration(c.duration_seconds)}</td>
                            <td className="text-right">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleCreateCfVirtual(c.id)}
                                className="dmoj-btn dmoj-btn-primary py-0.5 px-2 text-xs"
                              >
                                Virtual
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "icpc" && (
            <form onSubmit={handleCreateIcpc} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Tên kỳ thi ICPC</label>
                  <input required value={icpcTitle} onChange={(e) => setIcpcTitle(e.target.value)} className="dmoj-input w-full" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">CF Gym / Contest ID (để trống = tự sinh bộ 10 bài ICPC)</label>
                  <input value={icpcGymId} onChange={(e) => setIcpcGymId(e.target.value)} placeholder="vd: 104854" className="dmoj-input w-full font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Thời lượng (phút)</label>
                  <input type="number" min={30} max={600} value={icpcDur} onChange={(e) => setIcpcDur(Number(e.target.value))} className="dmoj-input w-full" />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Đóng băng bảng điểm trước khi hết giờ (phút)</label>
                  <input type="number" min={0} max={120} value={icpcFreeze} onChange={(e) => setIcpcFreeze(Number(e.target.value))} className="dmoj-input w-full" />
                </div>
              </div>
              <button type="submit" disabled={busy} className="dmoj-btn dmoj-btn-primary">
                <Trophy size={14} /> {busy ? "Đang khởi tạo..." : "Bắt đầu ICPC Virtual"}
              </button>
            </form>
          )}
        </div>

        {/* Past & Running Sessions */}
        <div className="dmoj-card p-4 space-y-3 h-fit">
          <h2 className="font-bold text-sm border-b border-[var(--color-primary25)] pb-2">
            Phiên Thi Gần Đây ({sessions.length})
          </h2>
          {sessions.length === 0 ? (
            <p className="text-xs text-[var(--color-primary50)]">Chưa có phiên Mashup / Virtual nào.</p>
          ) : (
            <div className="space-y-2">
              {sessions.slice(0, 12).map((s) => (
                <Link
                  key={s.id}
                  href={`/virtual/${s.id}`}
                  className="block dmoj-panel p-2.5 hover:border-[#5ce1e6]/50 no-underline"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs truncate text-[var(--color-link75)]">{s.title}</span>
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                        s.status === "RUNNING" ? "dmoj-badge-ac" : "dmoj-badge-info"
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--color-primary50)] mt-1 flex justify-between">
                    <span>
                      {s.mode.toUpperCase()} · {s.result_snapshot?.solved_count ?? 0}/{s.problem_list?.length ?? 0} AC
                    </span>
                    <span>
                      {s.result_snapshot?.virtual_rank ? `Rank #${s.result_snapshot.virtual_rank}` : `Pen ${s.result_snapshot?.total_penalty ?? 0}`}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function VirtualPage() {
  return (
    <Suspense fallback={<div className="dmoj-card p-6 text-center mt-6">Đang tải Virtual Arena...</div>}>
      <VirtualLobbyContent />
    </Suspense>
  );
}
