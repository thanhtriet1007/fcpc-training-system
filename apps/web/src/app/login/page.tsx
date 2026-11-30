"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { UserProfile, useAuth } from "@/lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const { loginWithToken } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await apiFetch<{ access_token: string; user: UserProfile }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      });
      loginWithToken(res.access_token, res.user);
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-8">
      <h1 className="text-xl font-bold pb-2 mb-4 border-b border-[var(--color-primary25)]">
        Log in to FCPC Judge
      </h1>
      <form onSubmit={onSubmit} className="dmoj-card p-5 space-y-4">
        {error && (
          <div className="dmoj-badge-wa px-3 py-2 rounded text-xs font-medium">{error}</div>
        )}
        <div>
          <label className="block text-xs font-bold mb-1">Username hoặc Email</label>
          <input
            type="text"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="dmoj-input w-full"
            placeholder="vd: coder1"
          />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Mật khẩu</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="dmoj-input w-full"
            placeholder="••••••••"
          />
        </div>
        <div className="flex items-center justify-between pt-1">
          <button type="submit" disabled={busy} className="dmoj-btn dmoj-btn-primary">
            {busy ? "Đang đăng nhập..." : "Log in"}
          </button>
          <Link href="/register" className="text-xs">
            Chưa có tài khoản? Sign up
          </Link>
        </div>
      </form>
    </div>
  );
}
