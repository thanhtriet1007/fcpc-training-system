"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PlusCircle, RefreshCw, ExternalLink, Send } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlatformBadge, VerdictBadge } from "@/components/Badges";
import SubmitCodeModal, { SubmitTargetProblem } from "@/components/SubmitCodeModal";

interface SubmissionRow {
  id: number;
  platform: string;
  external_sub_id: string;
  verdict: string;
  raw_verdict: string | null;
  language: string | null;
  submitted_at: string;
  participant_type: string;
  is_manual_override: boolean;
  problem: {
    id: number;
    platform?: string;
    external_id: string;
    title: string;
    url: string;
    rating: number | null;
    tags: string[];
  };
}

interface RemoteJob {
  id: number;
  relay_provider: string;
  target_oj: string;
  problem_code: string;
  language_id: string;
  remote_run_id: string | null;
  status: string;
  raw_status: string | null;
  runtime_ms: number | null;
  memory_kb: number | null;
  created_at: string;
}

export default function SubmissionsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<SubmissionRow[]>([]);
  const [jobs, setJobs] = useState<RemoteJob[]>([]);
  const [platform, setPlatform] = useState("");
  const [verdict, setVerdict] = useState("");
  const [loading, setLoading] = useState(false);
  const [showManual, setShowManual] = useState(false);

  // Quick Remote Submit launcher
  const [qOj, setQOj] = useState("codeforces");
  const [qCode, setQCode] = useState("");
  const [submitTarget, setSubmitTarget] = useState<SubmitTargetProblem | null>(null);

  // Manual fallback state
  const [mPlatform, setMPlatform] = useState("vnoj");
  const [mExtId, setMExtId] = useState("");
  const [mTitle, setMTitle] = useState("");
  const [mUrl, setMUrl] = useState("");
  const [mVerdict, setMVerdict] = useState("AC");
  const [mRating, setMRating] = useState("");
  const [mTags, setMTags] = useState("dp");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "80" });
      if (platform) params.set("platform", platform);
      if (verdict) params.set("verdict", verdict);
      const [subsRes, jobsRes] = await Promise.all([
        apiFetch<{ items: SubmissionRow[] }>(`/api/submissions?${params.toString()}`),
        apiFetch<{ items: RemoteJob[] }>("/api/submit/jobs"),
      ]);
      setItems(subsRes.items);
      setJobs(jobsRes.items);
    } finally {
      setLoading(false);
    }
  }, [platform, user, verdict]);

  useEffect(() => {
    load();
  }, [load]);

  const submitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    try {
      await apiFetch("/api/sync/manual", {
        method: "POST",
        body: JSON.stringify({
          platform: mPlatform,
          external_id: mExtId,
          title: mTitle,
          url: mUrl || undefined,
          verdict: mVerdict,
          rating: mRating ? parseInt(mRating, 10) : null,
          tags: mTags.split(",").map((s) => s.trim()).filter(Boolean),
        }),
      });
      setMExtId("");
      setMTitle("");
      setMUrl("");
      setShowManual(false);
      setMsg("Đã ghi nhận bài làm thủ công và cập nhật Daily Goal!");
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Lỗi ghi nhận");
    }
  };

  if (!user) {
    return (
      <div className="apple-card p-6 text-center mt-6">
        Vui lòng <Link href="/login" className="font-semibold">Sign In</Link> để xem lịch sử & nộp bài từ xa.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Submissions & Remote Submit</h1>
          <p className="text-[13px] text-[var(--apple-label-secondary)]">
            Nộp code trực tiếp sang các Online Judge qua VJudge API hoặc xem lịch sử bài đã sync.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setShowManual((v) => !v)} className="dmoj-btn">
            <PlusCircle size={14} /> Ghi nhận thủ công
          </button>
          <button
            type="button"
            onClick={async () => {
              setLoading(true);
              await apiFetch("/api/sync/run", { method: "POST" });
              await load();
            }}
            className="dmoj-btn dmoj-btn-primary"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Sync Now
          </button>
        </div>
      </div>

      {/* Quick Remote Submit Launcher */}
      <div className="apple-card p-4 space-y-3">
        <div className="font-semibold text-sm flex items-center gap-2">
          <Send size={15} className="text-[var(--apple-accent)]" />
          Bắn Code Sang Trang Chính Thức (VJudge Relay / Direct)
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select value={qOj} onChange={(e) => setQOj(e.target.value)} className="dmoj-input">
            <option value="codeforces">CodeForces</option>
            <option value="atcoder">AtCoder</option>
            <option value="vnoj">VNOJ</option>
            <option value="cses">CSES</option>
            <option value="uva">UVA</option>
            <option value="spoj">SPOJ</option>
          </select>
          <input
            value={qCode}
            onChange={(e) => setQCode(e.target.value)}
            placeholder="Mã bài (vd: 1950C, abc350_a, qbmax, 1068)…"
            className="dmoj-input flex-1 min-w-[220px] font-mono"
          />
          <button
            type="button"
            disabled={!qCode.trim()}
            onClick={() =>
              setSubmitTarget({
                platform: qOj,
                external_id: qCode.trim(),
                title: `${qOj.toUpperCase()} ${qCode.trim()}`,
                url: `https://vjudge.net/problem/${qOj}-${qCode.trim()}`,
              })
            }
            className="dmoj-btn dmoj-btn-primary"
          >
            <Send size={13} /> Mở Trình Soạn Thảo & Nộp
          </button>
        </div>
      </div>

      {msg && <div className="dmoj-badge-ac px-4 py-2.5 rounded-xl text-xs font-medium">{msg}</div>}

      {showManual && (
        <form onSubmit={submitManual} className="apple-card p-4 space-y-3">
          <div className="font-semibold text-sm">Ghi nhận bài nộp thủ công (VNOJ / Fallback)</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={mPlatform} onChange={(e) => setMPlatform(e.target.value)} className="dmoj-input">
              <option value="vnoj">VNOJ</option>
              <option value="codeforces">Codeforces</option>
              <option value="atcoder">AtCoder</option>
              <option value="leetcode">LeetCode</option>
            </select>
            <input required value={mExtId} onChange={(e) => setMExtId(e.target.value)} className="dmoj-input" placeholder="Mã bài (vd: qbmax)" />
            <select value={mVerdict} onChange={(e) => setMVerdict(e.target.value)} className="dmoj-input">
              <option value="AC">AC</option>
              <option value="WA">WA</option>
              <option value="TLE">TLE</option>
              <option value="CE">CE</option>
            </select>
            <input required value={mTitle} onChange={(e) => setMTitle(e.target.value)} className="dmoj-input" placeholder="Tên bài" />
            <input value={mUrl} onChange={(e) => setMUrl(e.target.value)} className="dmoj-input" placeholder="Link bài (tùy chọn)" />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" value={mRating} onChange={(e) => setMRating(e.target.value)} className="dmoj-input" placeholder="Rating" />
              <input value={mTags} onChange={(e) => setMTags(e.target.value)} className="dmoj-input" placeholder="dp,graphs" />
            </div>
          </div>
          <button type="submit" className="dmoj-btn dmoj-btn-primary">Lưu bài nộp</button>
        </form>
      )}

      {jobs.length > 0 && (
        <div className="apple-inset overflow-x-auto">
          <div className="px-4 py-2.5 border-b border-[var(--apple-separator)] font-semibold text-sm">
            Remote Submit Jobs gần đây
          </div>
          <table className="dmoj-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Target OJ</th>
                <th>Problem</th>
                <th>Run ID</th>
                <th>Verdict</th>
                <th className="text-right">Runtime / Memory</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="text-xs tabular-nums text-[var(--apple-label-secondary)]">
                    {new Date(j.created_at).toLocaleString("vi-VN")}
                  </td>
                  <td><PlatformBadge platform={j.target_oj} /></td>
                  <td className="font-mono text-xs font-semibold">{j.problem_code}</td>
                  <td className="font-mono text-xs tabular-nums">{j.remote_run_id || "—"}</td>
                  <td><VerdictBadge verdict={j.status} /></td>
                  <td className="text-right font-mono text-xs tabular-nums">
                    {j.runtime_ms !== null ? `${j.runtime_ms} ms` : "—"} / {j.memory_kb !== null ? `${j.memory_kb} KB` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="dmoj-input">
          <option value="">Tất cả nền tảng</option>
          <option value="codeforces">Codeforces</option>
          <option value="atcoder">AtCoder</option>
          <option value="leetcode">LeetCode</option>
          <option value="vnoj">VNOJ</option>
          <option value="vjudge">VJudge</option>
        </select>
        <select value={verdict} onChange={(e) => setVerdict(e.target.value)} className="dmoj-input">
          <option value="">Tất cả Verdict</option>
          <option value="AC">AC</option>
          <option value="WA">WA</option>
          <option value="TLE">TLE</option>
          <option value="RTE">RTE</option>
          <option value="CE">CE</option>
        </select>
      </div>

      <div className="apple-inset overflow-x-auto">
        <table className="dmoj-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Judge</th>
              <th>Problem</th>
              <th className="text-right">Rating</th>
              <th>Verdict</th>
              <th>Mode</th>
              <th>Language</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center py-6 text-[var(--apple-label-secondary)]">
                  Chưa có submission nào. Hãy liên kết handle tại <Link href="/profile">Profile</Link> và bấm Sync!
                </td>
              </tr>
            ) : (
              items.map((s) => (
                <tr key={s.id}>
                  <td className="text-xs whitespace-nowrap tabular-nums text-[var(--apple-label-secondary)]">
                    {new Date(s.submitted_at).toLocaleString("vi-VN")}
                  </td>
                  <td><PlatformBadge platform={s.platform} /></td>
                  <td>
                    <div className="inline-flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          setSubmitTarget({
                            platform: s.problem.platform || s.platform,
                            external_id: s.problem.external_id,
                            title: s.problem.title,
                            url: s.problem.url,
                          })
                        }
                        className="font-semibold text-left text-[#5ce1e6] hover:text-[#def9fa]"
                      >
                        {s.problem.external_id} — {s.problem.title}
                      </button>
                      <a
                        href={s.problem.url}
                        target="_blank"
                        rel="noreferrer"
                        title="Mở link gốc"
                        className="text-dimWhite/60 hover:text-white"
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </td>
                  <td className="text-right font-mono text-xs tabular-nums">{s.problem.rating ?? "—"}</td>
                  <td><VerdictBadge verdict={s.verdict} /></td>
                  <td className="text-xs text-[var(--apple-label-secondary)]">
                    {s.is_manual_override ? "REMOTE/MANUAL" : s.participant_type}
                  </td>
                  <td className="text-xs font-mono">{s.language || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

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
