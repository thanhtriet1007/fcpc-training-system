"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, RefreshCw, Send, User as UserIcon, WifiOff, X } from "lucide-react";
import { apiFetch, getDmojRankColor } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const NAV_LINKS = [
  { href: "/", label: "Overview" },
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
    <div className="bg-primary min-h-screen w-full overflow-x-hidden flex flex-col">
      {/* Top Navbar modeled on itsDaiton/business-website-template Navbar.jsx */}
      <div className="sm:px-12 px-5 flex justify-center items-center border-b border-white/[0.06]">
        <nav className="xl:max-w-[1280px] w-full flex py-5 justify-between items-center gap-4 relative">
          <Link href="/" className="flex items-center gap-2.5 hover:no-underline shrink-0">
            <span className="w-9 h-9 rounded-[10px] bg-blue-gradient text-[#00040f] font-extrabold font-mono text-sm flex items-center justify-center shadow-lg">
              FC
            </span>
            <span className="font-poppins font-semibold text-[18px] text-white tracking-tight">
              FCPC<span className="text-gradient">Judge</span>
            </span>
          </Link>

          <ul className="list-none lg:flex hidden justify-center items-center gap-7 flex-1">
            {NAV_LINKS.map((nav) => {
              const active = nav.href === "/" ? pathname === "/" : pathname.startsWith(nav.href);
              return (
                <li key={nav.href}>
                  <Link
                    href={nav.href}
                    className={`font-poppins text-[14px] hover:no-underline transition-colors ${
                      active
                        ? "text-[#00f6ff] font-semibold"
                        : "text-dimWhite font-normal hover:text-white"
                    }`}
                  >
                    {nav.label}
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            {user ? (
              <>
                <Link
                  href="/submissions"
                  className="dmoj-btn text-xs py-2 px-3 hover:no-underline"
                >
                  <Send size={13} className="text-[#5ce1e6]" /> Submit
                </Link>
                <button
                  type="button"
                  onClick={handleQuickSync}
                  disabled={syncing}
                  className="dmoj-btn text-xs py-2 px-3"
                  title="Đồng bộ bài làm từ các Judge"
                >
                  <RefreshCw size={13} className={`${syncing ? "animate-spin" : ""} text-[#5ce1e6]`} />
                  {syncing ? "Syncing…" : "Sync"}
                </button>
                <Link
                  href="/profile"
                  className="flex items-center gap-2 px-3 py-1.5 rounded-[10px] bg-discount-gradient border border-white/10 hover:border-[#5ce1e6]/50 hover:no-underline"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: bestRating ? getDmojRankColor(bestRating) : "#5ce1e6" }}
                  />
                  <span className="text-xs font-semibold text-white">{user.username}</span>
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  title="Sign Out"
                  className="p-2 rounded-[10px] text-rose-400 hover:bg-rose-500/15"
                >
                  <LogOut size={15} />
                </button>
              </>
            ) : (
              <>
                <Link href="/login" className="text-[14px] text-dimWhite hover:text-white px-3 py-2 hover:no-underline">
                  Log in
                </Link>
                <Link
                  href="/register"
                  className="py-2.5 px-5 bg-blue-gradient font-poppins font-semibold text-[14px] text-primary rounded-[10px] hover:no-underline hover:opacity-90"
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
              className="p-2 rounded-lg text-white hover:bg-white/10"
              aria-label="Toggle Menu"
            >
              {toggle ? <X size={24} /> : <Menu size={24} />}
            </button>

            {toggle && (
              <div className="p-6 bg-black-gradient border border-white/10 absolute top-16 right-0 min-w-[220px] rounded-2xl sidebar-anim z-50 shadow-2xl">
                <ul className="list-none flex flex-col gap-3">
                  {NAV_LINKS.map((nav) => {
                    const active = nav.href === "/" ? pathname === "/" : pathname.startsWith(nav.href);
                    return (
                      <li key={nav.href}>
                        <Link
                          href={nav.href}
                          onClick={() => setToggle(false)}
                          className={`block text-[15px] hover:no-underline ${
                            active ? "text-[#00f6ff] font-semibold" : "text-dimWhite"
                          }`}
                        >
                          {nav.label}
                        </Link>
                      </li>
                    );
                  })}
                  <li className="border-t border-white/10 pt-3 flex flex-col gap-2">
                    {user ? (
                      <>
                        <Link
                          href="/submissions"
                          onClick={() => setToggle(false)}
                          className="text-sm text-[#5ce1e6] font-medium"
                        >
                          Remote Submit
                        </Link>
                        <Link
                          href="/profile"
                          onClick={() => setToggle(false)}
                          className="text-sm text-white font-medium flex items-center gap-1.5"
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
                        <Link href="/login" onClick={() => setToggle(false)} className="text-sm text-white">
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
        <div className="sm:px-12 px-5 flex justify-center border-b border-amber-400/20 bg-amber-500/10">
          <div className="xl:max-w-[1280px] w-full py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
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
      <main className="flex-1 sm:px-12 px-5 flex justify-center">
        <div className="xl:max-w-[1280px] w-full py-7">{children}</div>
      </main>

      {/* Footer modeled on itsDaiton/business-website-template Footer.jsx */}
      <footer className="sm:px-12 px-5 flex justify-center border-t border-white/[0.06] mt-10">
        <div className="xl:max-w-[1280px] w-full py-10">
          <div className="flex md:flex-row flex-col gap-10 mb-8 justify-between">
            <div className="max-w-[340px] space-y-3">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-[8px] bg-blue-gradient text-[#00040f] font-extrabold font-mono text-xs flex items-center justify-center">
                  FC
                </span>
                <span className="font-poppins font-semibold text-lg text-white">
                  FCPC<span className="text-gradient">Judge</span>
                </span>
              </div>
              <p className="text-dimWhite text-[14px] leading-relaxed">
                A unified Competitive Programming training platform: Weakness Analytics, Daily Penalty Engine, Multi-Judge Remote Submit & Virtual ICPC Arena.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-8 text-[14px]">
              <div>
                <h4 className="font-semibold text-white mb-3">Training</h4>
                <ul className="space-y-2 text-dimWhite">
                  <li><Link href="/analytics" className="text-dimWhite hover:text-[#00f6ff]">Weakness Analyzer</Link></li>
                  <li><Link href="/goals" className="text-dimWhite hover:text-[#00f6ff]">Daily Goal & Penalty</Link></li>
                  <li><Link href="/topics" className="text-dimWhite hover:text-[#00f6ff]">Topics Knowledge Hub</Link></li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-white mb-3">Compete</h4>
                <ul className="space-y-2 text-dimWhite">
                  <li><Link href="/problems" className="text-dimWhite hover:text-[#00f6ff]">Problem Archive (16k+)</Link></li>
                  <li><Link href="/contests" className="text-dimWhite hover:text-[#00f6ff]">Contest Calendar</Link></li>
                  <li><Link href="/virtual" className="text-dimWhite hover:text-[#00f6ff]">Mashup & ICPC Virtual</Link></li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-white mb-3">Judges & Docs</h4>
                <ul className="space-y-2 text-dimWhite">
                  <li><a href="https://codeforces.com" target="_blank" rel="noreferrer" className="text-dimWhite hover:text-[#00f6ff]">Codeforces</a></li>
                  <li><a href="https://oj.vnoi.info" target="_blank" rel="noreferrer" className="text-dimWhite hover:text-[#00f6ff]">VNOJ & VNOI Wiki</a></li>
                  <li><a href="https://vjudge.net" target="_blank" rel="noreferrer" className="text-dimWhite hover:text-[#00f6ff]">VJudge Relay</a></li>
                </ul>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-[#3F3E45] flex flex-col sm:flex-row justify-between items-center gap-3 text-[13px] text-dimWhite">
            <span>2026 FCPC Judge Training System · UI inspired by HooBank Template</span>
            <span className="text-gradient font-medium">Codeforces · AtCoder · LeetCode · VNOJ · CSES</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
