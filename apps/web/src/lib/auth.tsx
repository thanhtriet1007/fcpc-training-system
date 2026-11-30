"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ApiError, apiFetch, getToken, setToken } from "./api";

const CACHED_USER_KEY = "fcpc_cached_user";

function readCachedUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: UserProfile | null): void {
  if (typeof window === "undefined") return;
  if (user) localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(CACHED_USER_KEY);
}

export interface LinkedHandle {
  id: number;
  platform: string;
  handle: string;
  current_rating: number | null;
  max_rating: number | null;
  rank_title: string | null;
  avatar_url: string | null;
  last_synced_at: string | null;
  last_sync_status: string | null;
  last_sync_error: string | null;
  has_session_cookie?: boolean;
}

export interface UserProfile {
  id: number;
  username: string;
  email: string;
  display_name: string;
  role: string;
  timezone: string;
  theme_pref: "light" | "dark";
  handles: LinkedHandle[];
}

export interface ActiveContestBanner {
  id: number;
  title: string;
  mode: string;
  ends_at: string;
  status: string;
  solved_count?: number;
  total_problems?: number;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  backendOffline: boolean;
  theme: "light" | "dark";
  toggleTheme: () => void;
  loginWithToken: (token: string, user: UserProfile) => void;
  refreshUser: () => Promise<void>;
  logout: () => void;
  activeContest: ActiveContestBanner | null;
  setActiveContest: (c: ActiveContestBanner | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [backendOffline, setBackendOffline] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeContest, setActiveContest] = useState<ActiveContestBanner | null>(null);

  const applyTheme = useCallback((t: "light" | "dark") => {
    setTheme(t);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", t);
      localStorage.setItem("fcpc_theme", t);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getToken();
    if (!token) {
      writeCachedUser(null);
      setUser(null);
      setBackendOffline(false);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<UserProfile>("/api/auth/me");
      setUser(me);
      writeCachedUser(me);
      setBackendOffline(false);
      if (me.theme_pref === "dark" || me.theme_pref === "light") {
        applyTheme(me.theme_pref);
      }
      // Check if user has a running virtual contest for floating DMOJ timer
      try {
        const res = await apiFetch<{ items: Array<{ id: number; title: string; mode: string; ends_at: string; status: string; problem_list: unknown[]; result_snapshot?: { solved_count?: number } }> }>("/api/virtual/sessions");
        const running = res.items.find((s) => s.status === "RUNNING" && new Date(s.ends_at).getTime() > Date.now());
        if (running) {
          setActiveContest({
            id: running.id,
            title: running.title,
            mode: running.mode,
            ends_at: running.ends_at,
            status: running.status,
            solved_count: running.result_snapshot?.solved_count ?? 0,
            total_problems: running.problem_list?.length ?? 0,
          });
        } else {
          setActiveContest(null);
        }
      } catch {
        // ignore if sessions unavailable
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setToken(null);
        writeCachedUser(null);
        setUser(null);
        setActiveContest(null);
        setBackendOffline(false);
      } else {
        // Backend is temporarily offline or restarting: keep JWT & cached profile
        setBackendOffline(true);
        setUser((prev) => prev ?? readCachedUser());
      }
    } finally {
      setLoading(false);
    }
  }, [applyTheme]);

  useEffect(() => {
    const savedTheme = typeof window !== "undefined" ? localStorage.getItem("fcpc_theme") : null;
    if (savedTheme === "dark" || savedTheme === "light") {
      applyTheme(savedTheme);
    }
    refreshUser();
  }, [applyTheme, refreshUser]);

  useEffect(() => {
    if (!backendOffline) return;
    const retry = () => {
      refreshUser();
    };
    const intervalId = setInterval(retry, 8000);
    window.addEventListener("focus", retry);
    window.addEventListener("online", retry);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", retry);
      window.removeEventListener("online", retry);
    };
  }, [backendOffline, refreshUser]);

  const toggleTheme = useCallback(() => {
    const next = theme === "light" ? "dark" : "light";
    applyTheme(next);
    if (getToken()) {
      apiFetch("/api/auth/preferences", {
        method: "PATCH",
        body: JSON.stringify({ theme_pref: next }),
      }).catch(() => {});
    }
  }, [applyTheme, theme]);

  const loginWithToken = useCallback(
    (token: string, u: UserProfile) => {
      setToken(token);
      setUser(u);
      writeCachedUser(u);
      setBackendOffline(false);
      if (u.theme_pref === "dark" || u.theme_pref === "light") {
        applyTheme(u.theme_pref);
      }
    },
    [applyTheme]
  );

  const logout = useCallback(() => {
    setToken(null);
    writeCachedUser(null);
    if (typeof window !== "undefined") {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith("fcpc_cached_goal_")) {
          localStorage.removeItem(k);
        }
      });
    }
    setUser(null);
    setActiveContest(null);
    setBackendOffline(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        backendOffline,
        theme,
        toggleTheme,
        loginWithToken,
        refreshUser,
        logout,
        activeContest,
        setActiveContest,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
