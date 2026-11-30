"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { UserProfile, useAuth } from "@/lib/auth";

export default function RegisterPage() {
  const router = useRouter();
  const { loginWithToken } = useAuth();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [timezone, setTimezone] = useState("Asia/Ho_Chi_Minh");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await apiFetch<{ access_token: string; user: UserProfile }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          username,
          email,
          display_name: displayName || username,
          password,
          timezone,
        }),
      });
      loginWithToken(res.access_token, res.user);
      router.push("/profile");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng ký thất bại");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-8">
      <h1 className="text-xl font-bold pb-2 mb-4 border-b border-[var(--color-primary25)]">
        Create FCPC Training Account
      </h1>
      <form onSubmit={onSubmit} className="dmoj-card p-5 space-y-3.5">
        {error && (
          <div className="dmoj-badge-wa px-3 py-2 rounded text-xs font-medium">{error}</div>
        )}
        <div>
          <label className="block text-xs font-bold mb-1">Username</label>
          <input
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="dmoj-input w-full"
            placeholder="a-z, 0-9, _ . -"
          />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="dmoj-input w-full"
            placeholder="you@example.com"
          />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Tên hiển thị</label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="dmoj-input w-full"
            placeholder="Tùy chọn"
          />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Múi giờ (tính Daily Goal)</label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="dmoj-input w-full"
          >
            <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh (UTC+7)</option>
            <option value="Asia/Tokyo">Asia/Tokyo (UTC+9)</option>
            <option value="UTC">UTC</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Mật khẩu (≥ 6 ký tự)</label>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="dmoj-input w-full"
          />
        </div>
        <div className="flex items-center justify-between pt-1">
          <button type="submit" disabled={busy} className="dmoj-btn dmoj-btn-primary">
            {busy ? "Đang tạo..." : "Sign up"}
          </button>
          <Link href="/login" className="text-xs">
            Đã có tài khoản? Log in
          </Link>
        </div>
      </form>
    </div>
  );
}
