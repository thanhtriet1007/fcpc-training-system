"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, RefreshCw, Send, User as UserIcon, WifiOff, X } from "lucide-react";
import { apiFetch, getDmojRankColor } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const NAV_LINKS = [
  { href: "/", label: "Overview" },
  { href: "/arena", label: "Esports" },
  { href: "/problems", label: "Problems" },
  { href: "/contests", label: "Contests" },
  { href: "/virtual", label: "Virtual" },
  { href: "/analytics", label: "Analytics" },
  { href: "/topics", label: "Topics" },
  { href: "/goals", label: "Daily Goal" },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, backendOffline, logout, refreshUser } = useAuth();
  const [toggle, setToggle] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const bestRating = user?.handles?.reduce<number | null>((acc, h) => {
    if (h.current_rating && (!acc || h.current_rating > acc)) return h.current_rating;
    return acc;
  }, null);

  const handleQuickSync = async () => {
    if (!user) return;
    setSyncing(true);
    try {
      await apiFetch("/api/sync/run", { method: "POST" });
      await refreshUser();
    } catch {
      await refreshUser();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="bg-primary min-h-dvh w-full overflow-x-hidden flex flex-col">
      <div className="sm:px-10 px-5 flex justify-center items-center border-b border-white/[0.08]">
        <nav className="xl:max-w-[1280px] w-full flex py-4 justify-between items-center gap-4 relative">
          <Link href="/" className="flex items-center gap-2.5 hover:no-underline shrink-0">
            <img
              src="/logo.svg"
              alt="FCPC Logo"
              width={36}
              height={36}
              className="size-9 rounded-lg bg-white p-0.5 object-contain shrink-0"
            />
            <span className="font-semibold text-[16px] text-zinc-100">
              FCPC Judge
            </span>
          </Link>

          <ul className="list-none lg:flex hidden justify-center items-center gap-6 flex-1">
            {NAV_LINKS.map((nav) => {
              const active = nav.href === "/" ? pathname === "/" : pathname.startsWith(nav.href);
              return (
                <li key={nav.href}>
                  <Link
                    href={nav.href}
                    className={`text-[13.5px] hover:no-underline transition-colors duration-150 ${
                      active
                        ? "text-sky-400 font-medium"
                        : "text-zinc-400 font-normal hover:text-zinc-100"
                    }`}
                  >
                    {nav.label}
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="hidden lg:flex items-center gap-2 shrink-0">
            {user ? (
              <>
                <Link
                  href="/submissions"
                  className="dmoj-btn text-xs py-1.5 px-3 hover:no-underline"
                >
                  <Send size={13} className="text-sky-400" /> Submit
                </Link>
                <button
                  type="button"
                  onClick={handleQuickSync}
                  disabled={syncing}
                  className="dmoj-btn text-xs py-1.5 px-3"
                  title="Đồng bộ bài làm từ các Judge"
                >
                  <RefreshCw size={13} className={`${syncing ? "animate-spin" : ""} text-sky-400`} />
                  {syncing ? "Syncing…" : "Sync"}
                </button>
                <Link
                  href="/profile"
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#171a21] border border-white/10 hover:border-white/20 hover:no-underline"
                >
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: bestRating ? getDmojRankColor(bestRating) : "#38bdf8" }}
                  />
                  <span className="text-xs font-medium text-zinc-100">{user.username}</span>
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  aria-label="Sign out"
                  title="Sign Out"
                  className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10"
                >
                  <LogOut size={15} />
                </button>
              </>
            ) : (
              <>
                <Link href="/login" className="text-[13.5px] text-zinc-400 hover:text-zinc-100 px-3 py-1.5 hover:no-underline">
                  Log in
                </Link>
                <Link
                  href="/register"
                  className="dmoj-btn dmoj-btn-primary text-[13.5px] py-1.5 px-4 hover:no-underline"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>

          {/* Mobile Menu Toggle */}
          <div className="lg:hidden flex items-center gap-2">
            <button
              type="button"
              onClick={() => setToggle((prev) => !prev)}
              className="p-2 rounded-lg text-zinc-100 hover:bg-white/10"
              aria-label="Toggle Menu"
            >
              {toggle ? <X size={20} /> : <Menu size={20} />}
            </button>

            {toggle && (
              <div className="p-4 bg-[#111318] border border-white/10 absolute top-14 right-0 min-w-[220px] rounded-xl z-50 shadow-lg">
                <ul className="list-none flex flex-col gap-2.5">
                  {NAV_LINKS.map((nav) => {
                    const active = nav.href === "/" ? pathname === "/" : pathname.startsWith(nav.href);
                    return (
                      <li key={nav.href}>
                        <Link
                          href={nav.href}
                          onClick={() => setToggle(false)}
                          className={`block text-[14px] py-0.5 hover:no-underline ${
                            active ? "text-sky-400 font-medium" : "text-zinc-400"
                          }`}
                        >
                          {nav.label}
                        </Link>
                      </li>
                    );
                  })}
                  <li className="border-t border-white/10 pt-2.5 flex flex-col gap-2">
                    {user ? (
                      <>
                        <Link
                          href="/submissions"
                          onClick={() => setToggle(false)}
                          className="text-sm text-sky-400 font-medium"
                        >
                          Remote Submit
                        </Link>
                        <Link
                          href="/profile"
                          onClick={() => setToggle(false)}
                          className="text-sm text-zinc-100 font-medium flex items-center gap-1.5"
                        >
                          <UserIcon size={14} /> Profile (@{user.username})
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setToggle(false);
                            logout();
                          }}
                          className="text-left text-sm text-rose-400"
                        >
                          Sign Out
                        </button>
                      </>
                    ) : (
                      <>
                        <Link href="/login" onClick={() => setToggle(false)} className="text-sm text-zinc-100">
                          Log in
                        </Link>
                        <Link
                          href="/register"
                          onClick={() => setToggle(false)}
                          className="dmoj-btn dmoj-btn-primary text-xs py-2"
                        >
                          Get Started
                        </Link>
                      </>
                    )}
                  </li>
                </ul>
              </div>
            )}
          </div>
        </nav>
      </div>

      {backendOffline && (
        <div className="sm:px-10 px-5 flex justify-center border-b border-amber-400/20 bg-amber-500/10">
          <div className="xl:max-w-[1280px] w-full py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
            <span className="flex items-center gap-2">
              <WifiOff size={14} className="text-amber-400 shrink-0" />
              Backend Worker đang tắt — dữ liệu Streak, Daily Goal & lịch sử nộp bài vẫn lưu an toàn trong DB và sẽ tự đồng bộ lại khi bạn bật Worker.
            </span>
            <button
              type="button"
              onClick={() => refreshUser()}
              className="px-2.5 py-1 rounded-md border border-amber-400/40 text-amber-100 hover:bg-amber-400/15 font-medium"
            >
              Thử kết nối lại
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 sm:px-10 px-5 flex justify-center">
        <div className="xl:max-w-[1280px] w-full py-6">{children}</div>
      </main>

      {!pathname.endsWith("/broadcast") && (
      <footer className="sm:px-10 px-5 flex justify-center border-t border-white/[0.08] mt-10">
        <div className="xl:max-w-[1280px] w-full py-8">
          <div className="flex md:flex-row flex-col gap-8 mb-6 justify-between">
            <div className="max-w-[340px] space-y-2.5">
              <div className="flex items-center gap-2.5">
                <img
                  src="/logo.svg"
                  alt="FCPC Logo"
                  width={32}
                  height={32}
                  className="size-8 rounded-md bg-white p-0.5 object-contain shrink-0"
                />
                <span className="font-semibold text-base text-zinc-100">
                  FCPC Judge
                </span>
              </div>
              <p className="text-zinc-400 text-[13px] leading-relaxed text-pretty">
                Competitive Programming training system: Weakness Analytics, Daily Penalty Engine, Multi-Judge Remote Submit & Virtual ICPC Arena.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-8 text-[13px]">
              <div>
                <h4 className="font-semibold text-zinc-100 mb-2.5">Training</h4>
                <ul className="space-y-2 text-zinc-400">
                  <li><Link href="/analytics" className="text-zinc-400 hover:text-zinc-100">Weakness Analyzer</Link></li>
                  <li><Link href="/goals" className="text-zinc-400 hover:text-zinc-100">Daily Goal & Penalty</Link></li>
                  <li><Link href="/topics" className="text-zinc-400 hover:text-zinc-100">Topics Knowledge Hub</Link></li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-zinc-100 mb-2.5">Compete</h4>
                <ul className="space-y-2 text-zinc-400">
                  <li><Link href="/problems" className="text-zinc-400 hover:text-zinc-100">Problem Archive</Link></li>
                  <li><Link href="/contests" className="text-zinc-400 hover:text-zinc-100">Contest Calendar</Link></li>
                  <li><Link href="/virtual" className="text-zinc-400 hover:text-zinc-100">Mashup & ICPC Virtual</Link></li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-zinc-100 mb-2.5">Judges & Docs</h4>
                <ul className="space-y-2 text-zinc-400">
                  <li><a href="https://codeforces.com" target="_blank" rel="noreferrer" className="text-zinc-400 hover:text-zinc-100">Codeforces</a></li>
                  <li><a href="https://oj.vnoi.info" target="_blank" rel="noreferrer" className="text-zinc-400 hover:text-zinc-100">VNOJ & VNOI Wiki</a></li>
                  <li><a href="https://vjudge.net" target="_blank" rel="noreferrer" className="text-zinc-400 hover:text-zinc-100">VJudge Relay</a></li>
                </ul>
              </div>
            </div>
          </div>

          <div className="pt-5 border-t border-white/[0.08] flex flex-col sm:flex-row justify-between items-center gap-3 text-[12.5px] text-zinc-500">
            <span>2026 FCPC Training System</span>
            <span className="text-zinc-400">Codeforces · AtCoder · LeetCode · VNOJ · CSES</span>
          </div>
        </div>
      </footer>
      )}
    </div>
  );
}
