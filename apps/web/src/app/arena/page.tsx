"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Radio, Shield, Swords, Trophy, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { EsportsMatchData } from "@/components/EsportsBroadcastUI";

interface EsportsLobbyResp {
  profile: { elo: number; wins: number; losses: number } | null;
  leaderboard: Array<{
    username: string;
    display_name: string;
    elo: number;
    wins: number;
    losses: number;
  }>;
  items: EsportsMatchData[];
}

export default function EsportsArenaLobbyPage() {
  const router = useRouter();
  const { user } = useAuth();

  const [data, setData] = useState<EsportsLobbyResp | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Match builder form
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<"lockout" | "tug_of_war">("lockout");
  const [opponentType, setOpponentType] = useState<"ghost_pacer" | "live_handles">("ghost_pacer");
  const [awayName, setAwayName] = useState("");
  const [awayCfHandle, setAwayCfHandle] = useState("");
  const [awayAtcoderHandle, setAwayAtcoderHandle] = useState("");
  const [awayTargetRating, setAwayTargetRating] = useState(1450);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [ratingMin, setRatingMin] = useState(900);
  const [ratingMax, setRatingMax] = useState(1700);
  const [problemCount, setProblemCount] = useState(5);
  const [platforms, setPlatforms] = useState<string[]>(["codeforces", "atcoder"]);
  const [hasDraft, setHasDraft] = useState(true);

  const loadLobby = useCallback(async () => {
    try {
      const res = await apiFetch<EsportsLobbyResp>("/api/esports/matches");
      setData(res);
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    loadLobby();
  }, [loadLobby, user]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError("");
    setBusy(true);
    try {
      const created = await apiFetch<EsportsMatchData>("/api/esports/matches", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim() || null,
          format,
          opponent_type: opponentType,
          away_name: awayName.trim() || null,
          away_handles: {
            codeforces: awayCfHandle.split(",").map((s) => s.trim()).filter(Boolean),
            atcoder: awayAtcoderHandle.split(",").map((s) => s.trim()).filter(Boolean),
          },
          away_target_rating: Number(awayTargetRating),
          duration_minutes: Number(durationMinutes),
          rating_min: Number(ratingMin),
          rating_max: Number(ratingMax),
          problem_count: Number(problemCount),
          platforms: platforms.length > 0 ? platforms : ["codeforces"],
          has_draft: hasDraft,
        }),
      });
      router.push(`/arena/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tạo được trận Esports");
    } finally {
      setBusy(false);
    }
  };

  const togglePlat = (p: string) => {
    setPlatforms((prev) =>
      prev.includes(p) ? (prev.length > 1 ? prev.filter((x) => x !== p) : prev) : [...prev, p]
    );
  };

  const prof = data?.profile;
  const totalPlayed = (prof?.wins ?? 0) + (prof?.losses ?? 0);
  const winRate = totalPlayed > 0 ? Math.round(((prof?.wins ?? 0) / totalPlayed) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-100 text-balance flex items-center gap-2.5">
            <Swords size={22} className="text-sky-400" /> FCPC Esports Arena
          </h1>
          <p className="text-xs text-zinc-400 mt-1 text-pretty">
            Thể thức đối kháng trực tiếp như bóng đá &amp; cờ vua: Pick &amp; Ban Draft, Lockout khóa đề, Tug-of-War đẩy lãnh thổ, thanh Win Probability và Broadcast View cho khán giả.
          </p>
        </div>

        {prof && (
          <div className="flex items-center gap-4 bg-[#111318] border border-white/10 rounded-xl px-4 py-2.5 text-xs">
            <div>
              <div className="text-zinc-400">Esports ELO</div>
              <div className="text-xl font-bold font-mono tabular-nums text-sky-400">{prof.elo}</div>
            </div>
            <div className="h-8 w-px bg-white/10" />
            <div>
              <div className="text-zinc-400">Record</div>
              <div className="font-mono font-semibold text-zinc-100 tabular-nums mt-0.5">
                {prof.wins}W - {prof.losses}L ({winRate}%)
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Match Creator */}
        <div className="lg:col-span-2 space-y-5">
          {!user ? (
            <div className="dmoj-card p-6 text-center space-y-3">
              <p className="text-sm text-zinc-300 text-pretty">
                Đăng nhập để tạo trận Lockout / Tug-of-War, Draft Pick &amp; Ban và tích lũy ELO. Bạn vẫn có thể xem các trận đang phát ở danh sách bên dưới.
              </p>
              <Link href="/login" className="dmoj-btn dmoj-btn-primary hover:no-underline">
                Log in để thi đấu
              </Link>
            </div>
          ) : (
            <form onSubmit={handleCreate} className="dmoj-card p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <h2 className="font-semibold text-sm text-zinc-100">Tạo trận đấu Esports mới</h2>
                <span className="text-[11px] font-mono text-zinc-400">BO1 · 1v1 / Team</span>
              </div>

              {error && <div className="dmoj-badge-wa px-3 py-2 rounded-lg text-xs font-medium">{error}</div>}

              {/* Format Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setFormat("lockout")}
                  className={`p-3.5 rounded-xl border text-left transition-colors ${
                    format === "lockout"
                      ? "bg-[#171a21] border-sky-400/60"
                      : "bg-[#090a0f] border-white/10 hover:border-white/20"
                  }`}
                >
                  <div className="font-semibold text-zinc-100 flex items-center justify-between">
                    <span>Lockout (Khóa đề)</span>
                    <Shield size={14} className="text-sky-400" />
                  </div>
                  <p className="text-zinc-400 mt-1 text-pretty">
                    Ai AC trước ăn trọn điểm (100–500đ) và khóa vĩnh viễn bài đó. Kịch tính từng giây.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setFormat("tug_of_war")}
                  className={`p-3.5 rounded-xl border text-left transition-colors ${
                    format === "tug_of_war"
                      ? "bg-[#171a21] border-sky-400/60"
                      : "bg-[#090a0f] border-white/10 hover:border-white/20"
                  }`}
                >
                  <div className="font-semibold text-zinc-100 flex items-center justify-between">
                    <span>Tug-of-War (Giằng co)</span>
                    <Swords size={14} className="text-rose-400" />
                  </div>
                  <p className="text-zinc-400 mt-1 text-pretty">
                    Tranh giành thanh lãnh thổ 0–100%. Giải đề đẩy sang sân đối thủ, WA bị phản công!
                  </p>
                </button>
              </div>

              {/* Opponent Mode */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">Đối thủ</label>
                  <select
                    value={opponentType}
                    onChange={(e) => setOpponentType(e.target.value as "ghost_pacer" | "live_handles")}
                    className="dmoj-input w-full"
                  >
                    <option value="ghost_pacer">Pro Ghost Pacer (AI theo ngưỡng Rating)</option>
                    <option value="live_handles">Live Rival Handles (Đấu trực tiếp bạn bè)</option>
                  </select>
                </div>

                {opponentType === "ghost_pacer" ? (
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1">
                      Trình độ Ghost Pacer (Rating)
                    </label>
                    <select
                      value={awayTargetRating}
                      onChange={(e) => setAwayTargetRating(Number(e.target.value))}
                      className="dmoj-input w-full"
                    >
                      <option value={1000}>1000 — Newbie Pace</option>
                      <option value={1250}>1250 — Pupil Pace</option>
                      <option value={1450}>1450 — Specialist Pace</option>
                      <option value={1650}>1650 — Expert Pace</option>
                      <option value={1950}>1950 — Candidate Master Pace</option>
                      <option value={2200}>2200 — Master Pace</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1">Tên đội đối thủ</label>
                    <input
                      value={awayName}
                      onChange={(e) => setAwayName(e.target.value)}
                      placeholder="vd: Team BKDN"
                      className="dmoj-input w-full"
                    />
                  </div>
                )}
              </div>

              {opponentType === "live_handles" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#090a0f] border border-white/10 rounded-xl p-3">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                      Rival Codeforces Handles
                    </label>
                    <input
                      value={awayCfHandle}
                      onChange={(e) => setAwayCfHandle(e.target.value)}
                      placeholder="vd: tourist, jiangly"
                      className="dmoj-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                      Rival AtCoder Handles
                    </label>
                    <input
                      value={awayAtcoderHandle}
                      onChange={(e) => setAwayAtcoderHandle(e.target.value)}
                      placeholder="vd: rng_58"
                      className="dmoj-input w-full"
                    />
                  </div>
                </div>
              )}

              {/* Match Parameters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">Thời lượng</label>
                  <select
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="dmoj-input w-full"
                  >
                    <option value={15}>15 phút (Blitz)</option>
                    <option value={30}>30 phút (Standard)</option>
                    <option value={45}>45 phút (Extended)</option>
                    <option value={60}>60 phút (Showmatch)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">Số bài</label>
                  <select
                    value={problemCount}
                    onChange={(e) => setProblemCount(Number(e.target.value))}
                    className="dmoj-input w-full"
                  >
                    <option value={4}>4 bài</option>
                    <option value={5}>5 bài</option>
                    <option value={6}>6 bài</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">Rating Min</label>
                  <input
                    type="number"
                    step={100}
                    min={800}
                    max={2800}
                    value={ratingMin}
                    onChange={(e) => setRatingMin(Number(e.target.value))}
                    className="dmoj-input w-full tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">Rating Max</label>
                  <input
                    type="number"
                    step={100}
                    min={800}
                    max={3500}
                    value={ratingMax}
                    onChange={(e) => setRatingMax(Number(e.target.value))}
                    className="dmoj-input w-full tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-zinc-400">Nguồn đề:</span>
                  {["codeforces", "atcoder", "vnoj"].map((p) => (
                    <label key={p} className="inline-flex items-center gap-1.5 cursor-pointer text-zinc-200">
                      <input
                        type="checkbox"
                        checked={platforms.includes(p)}
                        onChange={() => togglePlat(p)}
                      />
                      {p.toUpperCase()}
                    </label>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-200 font-medium">
                  <input
                    type="checkbox"
                    checked={hasDraft}
                    onChange={(e) => setHasDraft(e.target.checked)}
                  />
                  Bật Pick &amp; Ban Draft + 1.5x Ace
                </label>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Tên trận đấu (tùy chọn, vd: FCPC Showmatch #1)"
                  className="dmoj-input flex-1 text-xs"
                />
                <button type="submit" disabled={busy} className="dmoj-btn dmoj-btn-primary py-2 px-5 shrink-0">
                  <Swords size={14} /> {busy ? "Đang tạo…" : hasDraft ? "Vào phòng Draft" : "Bắt đầu ngay"}
                </button>
              </div>
            </form>
          )}

          {/* Match List */}
          <div className="dmoj-card p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h2 className="font-semibold text-sm text-zinc-100">Các trận Esports gần đây</h2>
              <span className="text-xs text-zinc-400 tabular-nums">{data?.items?.length ?? 0} trận</span>
            </div>

            {!data || data.items.length === 0 ? (
              <p className="text-xs text-zinc-400 py-6 text-center text-pretty">
                Chưa có trận đấu nào. Tạo một trận Lockout hoặc Tug-of-War ở trên để bắt đầu.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.items.map((m) => {
                  const snap = m.snapshot || {};
                  return (
                    <div
                      key={m.id}
                      className="bg-[#090a0f] border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded font-mono font-semibold ${
                              m.status === "RUNNING"
                                ? "dmoj-badge-info"
                                : m.status === "DRAFTING"
                                ? "dmoj-badge-tle"
                                : "dmoj-badge-ac"
                            }`}
                          >
                            {m.status}
                          </span>
                          <span className="font-mono text-zinc-400 uppercase">{m.format}</span>
                          <span className="font-mono text-zinc-500">#{m.share_code}</span>
                        </div>
                        <div className="font-semibold text-sm text-zinc-100 truncate">
                          {m.title}
                        </div>
                        <div className="text-xs text-zinc-400 font-mono tabular-nums">
                          {m.home_name} <strong className="text-sky-400">{snap.home_pts ?? 0}</strong> -{" "}
                          <strong className="text-rose-400">{snap.away_pts ?? 0}</strong> {m.away_name}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Link
                          href={`/arena/${m.id}/broadcast`}
                          className="dmoj-btn text-xs py-1.5 px-3 hover:no-underline"
                        >
                          <Radio size={13} className="text-rose-400" /> Broadcast
                        </Link>
                        <Link
                          href={`/arena/${m.id}`}
                          className="dmoj-btn dmoj-btn-primary text-xs py-1.5 px-3 hover:no-underline"
                        >
                          {m.status === "DRAFTING" ? "Vào Draft" : "Vào trận"}
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar: Leaderboard & Rules */}
        <aside className="space-y-4">
          <div className="dmoj-card p-4 space-y-3">
            <div className="font-semibold text-sm text-zinc-100 flex items-center gap-2 border-b border-white/10 pb-2">
              <Trophy size={15} className="text-amber-400" /> Bảng xếp hạng ELO
            </div>
            <div className="space-y-2 text-xs">
              {(data?.leaderboard || []).map((row, idx) => (
                <div
                  key={row.username}
                  className="flex items-center justify-between bg-[#090a0f] border border-white/10 rounded-lg px-3 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-zinc-500 w-5 tabular-nums">#{idx + 1}</span>
                    <span className="font-medium text-zinc-100 truncate">@{row.username}</span>
                  </div>
                  <div className="font-mono tabular-nums shrink-0">
                    <span className="font-bold text-sky-400">{row.elo}</span>
                    <span className="text-zinc-500 ml-2 text-[11px]">
                      {row.wins}W/{row.losses}L
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="dmoj-card p-4 space-y-2.5 text-xs text-zinc-400">
            <div className="font-semibold text-sm text-zinc-100 flex items-center gap-2 border-b border-white/10 pb-2">
              <Users size={14} className="text-sky-400" /> Luật chơi Esports
            </div>
            <p className="text-pretty">
              <strong className="text-zinc-200">1. Pick &amp; Ban Draft:</strong> Hai đội lần lượt cấm bài tủ của đối phương theo Archetype ([DP], [GRAPH], [DS]...) rồi chọn bài vào trận và gắn thẻ <strong className="text-zinc-200">Ace 1.5x</strong>.
            </p>
            <p className="text-pretty">
              <strong className="text-zinc-200">2. Lockout / Tug-of-War:</strong> Nộp bài trực tiếp trong app qua VJudge hoặc submit trên CF/AtCoder/VNOJ — hệ thống tự đồng bộ bảng điểm, thanh Eval Bar và bình luận trực tiếp.
            </p>
            <p className="text-pretty">
              <strong className="text-zinc-200">3. Broadcast Mode:</strong> Chia sẻ link <code className="font-mono text-zinc-200">/broadcast</code> cho bạn bè hoặc livestream OBS với đầy đủ đồ thị Momentum và Scorebug.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
