"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, Save, CheckCircle2, AlertTriangle, KeyRound, ShieldCheck } from "lucide-react";
import { apiFetch, getDmojRankColor } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const PLATFORMS = [
  { key: "codeforces", label: "Codeforces Handle", placeholder: "vd: tourist", supportsCookie: false },
  { key: "atcoder", label: "AtCoder Username", placeholder: "vd: tourist", supportsCookie: false },
  { key: "leetcode", label: "LeetCode Username", placeholder: "vd: neal_wu", supportsCookie: false },
  { key: "vnoj", label: "VNOJ Handle (oj.vnoi.info)", placeholder: "vd: vnoi_user", supportsCookie: true },
];

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const [handles, setHandles] = useState<Record<string, string>>({
    codeforces: "",
    atcoder: "",
    leetcode: "",
    vnoj: "",
  });
  const [vnojCookie, setVnojCookie] = useState("");
  const [vjUser, setVjUser] = useState("");
  const [vjPass, setVjPass] = useState("");
  const [vjCookie, setVjCookie] = useState("");
  const [vjAccounts, setVjAccounts] = useState<Array<{ oj: string; binding_id: number; account_id: string; runtime_status: string }>>([]);
  const [vjSessionValid, setVjSessionValid] = useState<boolean | null>(null);

  const [displayName, setDisplayName] = useState("");
  const [timezone, setTimezone] = useState("Asia/Ho_Chi_Minh");
  const [saving, setSaving] = useState(false);
  const [savingVj, setSavingVj] = useState(false);
  const [vjMsg, setVjMsg] = useState("");
  const [vjErr, setVjErr] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState("");
  const [errMsg, setErrMsg] = useState("");
  const [syncResult, setSyncResult] = useState<Array<{ platform: string; status: string; added?: number; error?: string }>>([]);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.display_name);
    setTimezone(user.timezone);
    const map: Record<string, string> = { codeforces: "", atcoder: "", leetcode: "", vnoj: "" };
    for (const h of user.handles) {
      if (h.platform === "vjudge") {
        setVjUser(h.handle);
        if (h.has_session_cookie) {
          apiFetch<{ session_valid: boolean; accounts: Array<{ oj: string; binding_id: number; account_id: string; runtime_status: string }> }>("/api/submit/vjudge/remote-accounts")
            .then((res) => {
              setVjSessionValid(res.session_valid);
              setVjAccounts(res.accounts || []);
            })
            .catch(() => {});
        }
      } else {
        map[h.platform] = h.handle;
      }
    }
    setHandles(map);
  }, [user]);

  if (!user) {
    return (
      <div className="apple-card p-8 text-center space-y-3 mt-6">
        <p className="text-[15px]">Vui lòng đăng nhập để quản lý hồ sơ và phiên nộp bài từ xa.</p>
        <Link href="/login" className="dmoj-btn dmoj-btn-primary hover:no-underline">Sign In</Link>
      </div>
    );
  }

  const saveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    setErrMsg("");
    try {
      await apiFetch("/api/auth/preferences", {
        method: "PATCH",
        body: JSON.stringify({ display_name: displayName, timezone }),
      });
      await apiFetch("/api/auth/handles", {
        method: "PUT",
        body: JSON.stringify({
          handles: Object.entries(handles).map(([platform, handle]) => ({
            platform,
            handle,
            session_cookie: platform === "vnoj" && vnojCookie.trim() ? vnojCookie.trim() : undefined,
          })),
        }),
      });
      setVnojCookie("");
      await refreshUser();
      setMsg("Đã lưu hồ sơ & danh sách handles.");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Lỗi khi lưu");
    } finally {
      setSaving(false);
    }
  };

  const connectVjudge = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVj(true);
    setVjMsg("");
    setVjErr("");
    try {
      await apiFetch("/api/submit/vjudge/auth", {
        method: "POST",
        body: JSON.stringify({
          username: vjUser,
          password: vjPass || "",
          session_cookie: vjCookie.trim() || null,
        }),
      });
      setVjPass("");
      setVjCookie("");
      await refreshUser();
      setVjMsg("Đã kết nối VJudge Relay thành công! Bạn có thể nộp bài trực tiếp trong app.");
    } catch (err) {
      setVjErr(err instanceof Error ? err.message : "Không thể kết nối VJudge");
    } finally {
      setSavingVj(false);
    }
  };

  const linkVjudgeReadOnly = async () => {
    if (!vjUser.trim()) {
      setVjErr("Vui lòng nhập VJudge Username.");
      return;
    }
    setSavingVj(true);
    setVjMsg("");
    setVjErr("");
    try {
      await apiFetch("/api/auth/handles", {
        method: "PUT",
        body: JSON.stringify({
          handles: [{ platform: "vjudge", handle: vjUser.trim() }],
        }),
      });
      await refreshUser();
      setVjMsg("Đã lưu VJudge Username để đồng bộ thống kê solveDetail.");
    } catch (err) {
      setVjErr(err instanceof Error ? err.message : "Không thể lưu handle");
    } finally {
      setSavingVj(false);
    }
  };

  const runSync = async (platform?: string) => {
    setSyncing(true);
    setMsg("");
    setErrMsg("");
    try {
      const q = platform ? `?platform=${platform}` : "";
      const res = await apiFetch<{ sync_results: Array<{ platform: string; status: string; added?: number; error?: string }> }>(
        `/api/sync/run${q}`,
        { method: "POST" }
      );
      setSyncResult(res.sync_results);
      await refreshUser();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Sync thất bại");
    } finally {
      setSyncing(false);
    }
  };

  const vjLinked = user.handles.find((h) => h.platform === "vjudge");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-balance">Profile & Remote Judge Auth</h1>
          <p className="text-[13px] text-[var(--apple-label-secondary)]">
            Liên kết handle để Checker đồng bộ lịch sử và kết nối VJudge / VNOJ Session để bắn code trực tiếp từ app.
          </p>
        </div>
        <button
          type="button"
          disabled={syncing}
          onClick={() => runSync()}
          className="dmoj-btn dmoj-btn-primary"
        >
          <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
          {syncing ? "Syncing…" : "Sync All Judges"}
        </button>
      </div>

      {msg && <div className="dmoj-badge-ac px-4 py-2.5 rounded-xl text-xs font-medium">{msg}</div>}
      {errMsg && <div className="dmoj-badge-wa px-4 py-2.5 rounded-xl text-xs font-medium">{errMsg}</div>}

      {syncResult.length > 0 && (
        <div className="apple-card p-4 space-y-1.5 text-xs">
          <div className="font-semibold">Kết quả đồng bộ vừa chạy:</div>
          {syncResult.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              {r.status === "ok" ? (
                <CheckCircle2 size={14} className="text-[var(--apple-green)]" />
              ) : (
                <AlertTriangle size={14} className="text-[var(--apple-orange)]" />
              )}
              <span className="font-semibold uppercase">{r.platform}:</span>
              {r.status === "ok" ? (
                <span>+{r.added ?? 0} submissions mới</span>
              ) : (
                <span className="text-[var(--apple-red)]">{r.error || r.status}</span>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* VJudge Relay Auth Card */}
          <form onSubmit={connectVjudge} className="apple-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--apple-separator)]">
              <div className="flex items-center gap-2">
                <KeyRound size={17} className="text-[var(--apple-accent)]" />
                <h2 className="font-semibold text-[15px]">VJudge Relay Session (Bắn code sang nhiều Judge)</h2>
              </div>
              {vjLinked?.has_session_cookie && (
                <span className={`${vjSessionValid === false ? "dmoj-badge-wa" : "dmoj-badge-ac"} px-2 py-0.5 rounded text-[11px] font-semibold inline-flex items-center gap-1`}>
                  <ShieldCheck size={12} /> {vjSessionValid === false ? "Session Expired" : "Session Active"}
                </span>
              )}
            </div>
            {vjAccounts.length > 0 && (
              <div className="bg-[#090a0f] border border-white/10 rounded-lg p-3 text-xs space-y-1.5">
                <div className="font-semibold text-zinc-200">Tài khoản đã Bind trên VJudge:</div>
                <div className="flex flex-wrap gap-2">
                  {vjAccounts.map((a) => (
                    <span
                      key={`${a.oj}-${a.binding_id}`}
                      className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                        a.runtime_status === "READY" ? "dmoj-badge-ac" : "dmoj-badge-tle"
                      }`}
                    >
                      {a.oj}: {a.account_id} ({a.runtime_status})
                    </span>
                  ))}
                </div>
              </div>
            )}
            <p className="text-xs text-[var(--apple-label-secondary)]">
              Giống cơ chế <code className="font-mono">Vjudge-api</code>: kết nối tài khoản <code className="font-mono">vjudge.net</code> để gửi bài trực tiếp sang Codeforces, AtCoder, VNOJ, CSES, UVA…
              Nếu VJudge bật Cloudflare Turnstile/CAPTCHA khi đăng nhập, hãy đăng nhập trên trình duyệt và dán chuỗi cookie <code className="font-mono">JSESSIONID=...; JSESSlONID=...</code> vào ô bên dưới.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">VJudge Username</label>
                <input required value={vjUser} onChange={(e) => setVjUser(e.target.value)} className="dmoj-input w-full" placeholder="vd: rahathossain690" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">Password (nếu không dùng Cookie)</label>
                <input type="password" value={vjPass} onChange={(e) => setVjPass(e.target.value)} className="dmoj-input w-full" placeholder="Tùy chọn nếu dán Cookie" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">
                VJudge Session Cookie (khuyên dùng nếu gặp Turnstile)
              </label>
              <input
                value={vjCookie}
                onChange={(e) => setVjCookie(e.target.value)}
                className="dmoj-input w-full font-mono text-xs"
                placeholder="JSESSIONID=...; JSESSlONID=..."
              />
              <p className="text-[11px] text-zinc-400 mt-1.5">
                Khuyên dùng: nạp extension <code className="font-mono text-zinc-200">apps/extension</code> vào Chrome/Edge (<code className="font-mono text-zinc-200">chrome://extensions</code> → Developer Mode → Load unpacked) để tự động sync cookie khi đăng nhập <code className="font-mono text-zinc-200">vjudge.net</code> / <code className="font-mono text-zinc-200">oj.vnoi.info</code> mà không cần mở F12. Backend cũng tự ping keep-alive mỗi 15 phút.
              </p>
            </div>
            {vjMsg && <div className="dmoj-badge-ac px-3 py-2 rounded-xl text-xs font-medium">{vjMsg}</div>}
            {vjErr && <div className="dmoj-badge-wa px-3 py-2 rounded-xl text-xs font-medium">{vjErr}</div>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={savingVj} className="dmoj-btn dmoj-btn-primary">
                <KeyRound size={14} /> {savingVj ? "Đang kết nối…" : "Lưu & Kết nối VJudge"}
              </button>
              <button type="button" disabled={savingVj} onClick={linkVjudgeReadOnly} className="dmoj-btn">
                Chỉ gắn Username (Sync Stats)
              </button>
            </div>
          </form>

          {/* Handles & Preferences */}
          <form onSubmit={saveAll} className="apple-card p-5 space-y-4">
            <h2 className="font-semibold text-[15px] pb-2 border-b border-[var(--apple-separator)]">
              Thông tin cá nhân & Handles đồng bộ
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">Tên hiển thị</label>
                <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="dmoj-input w-full" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-[var(--apple-label-secondary)]">Múi giờ</label>
                <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className="dmoj-input w-full">
                  <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh (UTC+7)</option>
                  <option value="Asia/Tokyo">Asia/Tokyo (UTC+9)</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              {PLATFORMS.map((p) => {
                const linked = user.handles.find((h) => h.platform === p.key);
                return (
                  <div key={p.key} className="rounded-xl p-3.5 bg-[var(--apple-surface-secondary)] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold">{p.label}</label>
                      {linked && (
                        <div className="flex items-center gap-2 text-xs tabular-nums">
                          {linked.current_rating !== null && (
                            <span className="font-bold" style={{ color: getDmojRankColor(linked.current_rating) }}>
                              Rating {linked.current_rating}
                            </span>
                          )}
                          {linked.has_session_cookie && (
                            <span className="dmoj-badge-ac px-2 py-0.5 rounded text-[10px] font-semibold">Cookie OK</span>
                          )}
                          <button type="button" onClick={() => runSync(p.key)} disabled={syncing} className="text-xs underline">
                            Sync riêng
                          </button>
                        </div>
                      )}
                    </div>
                    <input
                      type="text"
                      value={handles[p.key] || ""}
                      onChange={(e) => setHandles({ ...handles, [p.key]: e.target.value })}
                      placeholder={p.placeholder}
                      className="dmoj-input w-full bg-[var(--apple-surface)]"
                    />
                    {p.supportsCookie && (
                      <input
                        type="text"
                        value={vnojCookie}
                        onChange={(e) => setVnojCookie(e.target.value)}
                        placeholder="Optional VNOJ cookie (sessionid=...; csrftoken=...) để submit thẳng sang oj.vnoi.info"
                        className="dmoj-input w-full bg-[var(--apple-surface)] font-mono text-xs"
                      />
                    )}
                    {linked?.last_sync_error && (
                      <div className="text-[11px] text-[var(--apple-red)]">
                        Lỗi sync gần nhất: {linked.last_sync_error}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <button type="submit" disabled={saving} className="dmoj-btn dmoj-btn-primary">
              <Save size={14} /> {saving ? "Saving…" : "Lưu cấu hình & Handles"}
            </button>
          </form>
        </div>

        <div className="apple-card p-5 space-y-3 h-fit">
          <h2 className="font-semibold text-[15px] pb-2 border-b border-[var(--apple-separator)]">
            Tài khoản & Bảo mật
          </h2>
          <div className="text-xs space-y-2">
            <div><span className="text-[var(--apple-label-secondary)]">Username:</span> <strong>{user.username}</strong></div>
            <div><span className="text-[var(--apple-label-secondary)]">Email:</span> {user.email}</div>
            <div><span className="text-[var(--apple-label-secondary)]">Múi giờ:</span> {user.timezone}</div>
          </div>
          <hr className="border-[var(--apple-separator)]" />
          <p className="text-xs text-[var(--apple-label-secondary)] leading-relaxed">
            Cookie phiên VJudge / VNOJ chỉ được lưu cục bộ trong database cá nhân của bạn để gửi code thay thao tác mở tab trình duyệt.
            Hệ thống không tự vượt CAPTCHA/Turnstile mà luôn báo rõ nếu cần làm mới cookie.
          </p>
        </div>
      </div>
    </div>
  );
}
