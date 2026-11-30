"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Code2,
  Loader2,
  Maximize2,
  Send,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlatformBadge, VerdictBadge } from "@/components/Badges";
import ProblemStatementView from "@/components/ProblemStatementView";

export interface SubmitTargetProblem {
  platform: string;
  external_id: string;
  title: string;
  url: string;
  virtual_session_id?: number;
}

interface RemoteOjEntry {
  name: string;
  languages: Record<string, string>;
}

interface SubmitJob {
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
  error_message: string | null;
}

const DEFAULT_CPP_TEMPLATE = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    
    return 0;
}
`;

export default function ProblemWorkspace({
  problem,
  mode = "modal",
  onClose,
  onCompleted,
}: {
  problem: SubmitTargetProblem;
  mode?: "modal" | "page";
  onClose?: () => void;
  onCompleted?: () => void;
}) {
  const { user } = useAuth();
  const [resolvedTitle, setResolvedTitle] = useState(problem.title);
  const [mobileTab, setMobileTab] = useState<"statement" | "code">("statement");

  const [relay, setRelay] = useState<"vjudge" | "vnoj_direct">("vjudge");
  const [ojs, setOjs] = useState<Record<string, RemoteOjEntry>>({});
  const [liveLanguages, setLiveLanguages] = useState<Record<string, string> | null>(null);
  const [languageId, setLanguageId] = useState("");
  const [sourceCode, setSourceCode] = useState(DEFAULT_CPP_TEMPLATE);
  const [submitting, setSubmitting] = useState(false);
  const [job, setJob] = useState<SubmitJob | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setResolvedTitle(problem.title);
  }, [problem.title]);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      apiFetch<{ ojs: Record<string, RemoteOjEntry> }>("/api/submit/vjudge/remote-ojs").catch(() => null),
      apiFetch<{ languages?: Record<string, string> }>(
        `/api/submit/vjudge/problem/${encodeURIComponent(problem.platform)}/${encodeURIComponent(problem.external_id)}`
      ).catch(() => null),
    ]).then(([ojRes, probRes]) => {
      if (ojRes?.ojs) setOjs(ojRes.ojs);
      if (probRes?.languages && Object.keys(probRes.languages).length > 0) {
        setLiveLanguages(probRes.languages);
        const preferred =
          Object.entries(probRes.languages).find(
            ([, name]) => name.includes("G++20") || name.includes("C++ 20") || name.includes("C++20")
          )?.[0] || Object.keys(probRes.languages)[0];
        setLanguageId(preferred);
        return;
      }
      const key =
        Object.keys(ojRes?.ojs || {}).find(
          (k) => k.toLowerCase() === problem.platform.toLowerCase()
        ) || "CodeForces";
      const langs = ojRes?.ojs?.[key]?.languages || {};
      setLanguageId(Object.keys(langs)[0] || "89");
    });
  }, [problem.external_id, problem.platform, user]);

  const matchedOjKey =
    Object.keys(ojs).find((k) => k.toLowerCase() === problem.platform.toLowerCase()) ||
    "CodeForces";
  const langOptions = liveLanguages || ojs[matchedOjKey]?.languages || {
    "89": "GNU G++20 13.2 (64 bit, winlibs)",
    "91": "GNU G++23 14.2 (64 bit, msys2)",
    "54": "GNU G++17 7.3.0",
    "31": "Python 3.13.2",
    "70": "PyPy 3.10",
  };

  useEffect(() => {
    if (!job || (job.status !== "JUDGING" && job.status !== "QUEUED")) return;
    const timer = setInterval(async () => {
      try {
        const updated = await apiFetch<SubmitJob>(`/api/submit/jobs/${job.id}/poll`);
        setJob(updated);
        if (updated.status !== "JUDGING" && updated.status !== "QUEUED") {
          clearInterval(timer);
          if (onCompleted) onCompleted();
        }
      } catch {
        // keep polling briefly
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [job, onCompleted]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    setJob(null);
    try {
      const created = await apiFetch<SubmitJob>("/api/submit/remote", {
        method: "POST",
        body: JSON.stringify({
          target_oj: problem.platform,
          problem_code: problem.external_id,
          problem_title: resolvedTitle || problem.title,
          problem_url: problem.url,
          language_id: languageId,
          source_code: sourceCode,
          relay_provider: relay,
          virtual_session_id: problem.virtual_session_id || null,
        }),
      });
      setJob(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gửi bài thất bại");
    } finally {
      setSubmitting(false);
    }
  };

  const fullPageHref = `/problems/${encodeURIComponent(problem.platform)}/${encodeURIComponent(problem.external_id)}`;

  return (
    <div
      className={
        mode === "modal"
          ? "bg-black-gradient-2 border border-[#5ce1e6]/30 rounded-[20px] w-full max-w-[1320px] h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          : "bg-[#090814] border border-white/10 rounded-[20px] w-full flex flex-col overflow-hidden"
      }
    >
      {/* Workspace Header */}
      <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 bg-[#11101d] shrink-0">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {mode === "page" && (
              <Link href="/problems" className="text-xs text-dimWhite hover:text-white inline-flex items-center gap-1 mr-1">
                <ArrowLeft size={13} /> Kho bài
              </Link>
            )}
            <PlatformBadge platform={problem.platform} />
            <span className="font-mono text-xs text-dimWhite">{problem.external_id}</span>
          </div>
          <h2 className="font-semibold text-[16px] text-white truncate mt-1">
            {resolvedTitle || problem.external_id}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {/* Mobile View Toggle */}
          <div className="flex lg:hidden rounded-lg bg-[#090814] p-0.5 border border-white/10 text-xs">
            <button
              type="button"
              onClick={() => setMobileTab("statement")}
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 ${
                mobileTab === "statement" ? "bg-blue-gradient text-[#00040f] font-semibold" : "text-dimWhite"
              }`}
            >
              <BookOpen size={12} /> Đề bài
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("code")}
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 ${
                mobileTab === "code" ? "bg-blue-gradient text-[#00040f] font-semibold" : "text-dimWhite"
              }`}
            >
              <Code2 size={12} /> Code
            </button>
          </div>

          {mode === "modal" && (
            <Link
              href={fullPageHref}
              onClick={onClose}
              className="dmoj-btn text-xs py-1.5 px-3 hover:no-underline hidden sm:inline-flex"
              title="Mở trang giải bài toàn màn hình"
            >
              <Maximize2 size={12} /> Toàn màn hình
            </Link>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-dimWhite hover:text-white hover:bg-white/10"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      {/* Split-Pane Content */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 bg-[#090814] ${
          mode === "modal" ? "overflow-hidden" : ""
        }`}
      >
        {/* Left Pane: Crawled Statement */}
        <div
          className={`lg:col-span-7 p-5 border-b lg:border-b-0 lg:border-r border-white/10 ${
            mode === "modal" ? "overflow-y-auto" : ""
          } ${mobileTab === "statement" ? "block" : "hidden lg:block"}`}
        >
          <ProblemStatementView
            platform={problem.platform}
            externalId={problem.external_id}
            fallbackTitle={problem.title}
            fallbackUrl={problem.url}
            onTitleResolved={(t) => setResolvedTitle(t)}
          />
        </div>

        {/* Right Pane: Code Editor & Remote Submission */}
        <div
          className={`lg:col-span-5 p-5 flex flex-col bg-[#0b0a17] ${
            mode === "modal" ? "overflow-y-auto" : "lg:sticky lg:top-4 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto"
          } ${mobileTab === "code" ? "block" : "hidden lg:flex"}`}
        >
          {!user ? (
            <div className="my-auto text-center space-y-3 p-6 rounded-2xl border border-white/10 bg-[#11101d]">
              <div className="text-sm font-semibold text-white">Đăng nhập để nộp code trực tiếp</div>
              <p className="text-xs text-dimWhite">
                Bạn vẫn đọc đề bài đầy đủ ở khung bên trái; khi đăng nhập và gắn VJudge Cookie, hệ thống sẽ bắn code thẳng sang judge và chấm tự động.
              </p>
              <Link href="/login" onClick={onClose} className="dmoj-btn dmoj-btn-primary text-xs px-4 py-2 hover:no-underline inline-flex">
                Đăng nhập ngay
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4 flex-1 flex flex-col">
              {error && (
                <div className="dmoj-badge-wa px-4 py-3 rounded-xl text-xs space-y-1">
                  <div className="font-semibold">{error}</div>
                  <div>
                    Cấu hình Cookie / tài khoản VJudge tại{" "}
                    <Link href="/profile" onClick={onClose} className="underline font-semibold text-[#5ce1e6]">
                      Profile → Remote Judge Auth
                    </Link>.
                  </div>
                </div>
              )}

              {job && (
                <div className="bg-discount-gradient border border-[#5ce1e6]/30 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {job.status === "JUDGING" || job.status === "QUEUED" ? (
                      <Loader2 size={18} className="animate-spin text-[#5ce1e6]" />
                    ) : (
                      <CheckCircle2
                        size={18}
                        className={job.status === "AC" ? "text-[#5ce1e6]" : "text-rose-400"}
                      />
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <VerdictBadge verdict={job.status} />
                        <span className="text-xs font-medium text-white">{job.raw_status}</span>
                      </div>
                      <div className="text-[11px] text-dimWhite font-mono mt-0.5">
                        Run ID: {job.remote_run_id}
                        {job.runtime_ms !== null && ` · ${job.runtime_ms} ms`}
                        {job.memory_kb !== null && ` · ${job.memory_kb} KB`}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1 text-dimWhite">
                    Cơ chế bắn code (Relay)
                  </label>
                  <select
                    value={relay}
                    onChange={(e) => setRelay(e.target.value as "vjudge" | "vnoj_direct")}
                    className="dmoj-input w-full"
                  >
                    <option value="vjudge">VJudge Relay (CodeForces, AtCoder, CSES, VNOJ, UVA…)</option>
                    {problem.platform.toLowerCase() === "vnoj" && (
                      <option value="vnoj_direct">VNOJ Direct Session (oj.vnoi.info)</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-dimWhite">
                    Ngôn ngữ / Compiler
                  </label>
                  <select
                    value={languageId}
                    onChange={(e) => setLanguageId(e.target.value)}
                    className="dmoj-input w-full"
                  >
                    {Object.entries(langOptions).map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex-1 flex flex-col min-h-[260px]">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-dimWhite">Source Code</label>
                  <span className="text-[11px] text-dimWhite/60 font-mono">
                    {sourceCode.length} chars · Hỗ trợ phím Tab
                  </span>
                </div>
                <textarea
                  required
                  rows={16}
                  value={sourceCode}
                  onChange={(e) => setSourceCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Tab") {
                      e.preventDefault();
                      const el = e.currentTarget;
                      const s = el.selectionStart;
                      const end = el.selectionEnd;
                      setSourceCode(sourceCode.substring(0, s) + "    " + sourceCode.substring(end));
                      setTimeout(() => {
                        el.selectionStart = el.selectionEnd = s + 4;
                      }, 0);
                    }
                  }}
                  className="dmoj-input w-full flex-1 font-mono text-[13px] leading-relaxed"
                  spellCheck={false}
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                {onClose ? (
                  <button type="button" onClick={onClose} className="dmoj-btn">
                    Đóng
                  </button>
                ) : (
                  <span className="text-[11px] text-dimWhite/70">Chấm trực tiếp qua Relay</span>
                )}
                <button
                  type="submit"
                  disabled={submitting || !sourceCode.trim()}
                  className="dmoj-btn dmoj-btn-primary px-6 py-2.5"
                >
                  {submitting ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> Submitting…
                    </>
                  ) : (
                    <>
                      <Send size={14} /> Submit to Official Judge
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
