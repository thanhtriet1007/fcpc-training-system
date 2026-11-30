"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import katex from "katex";
import renderMathInElement from "katex/contrib/auto-render";
import {
  Check,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Globe,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { apiFetch } from "@/lib/api";

export interface StatementSection {
  title: string;
  html: string;
}

export interface StatementSample {
  input: string;
  output: string;
}

export interface StatementVersion {
  key: string;
  version: string;
  lang: string;
  lang_display: string;
  author: string;
  official: boolean;
  remarks: string;
}

export interface ProblemStatementPayload {
  platform: string;
  external_id: string;
  title: string;
  url?: string | null;
  time_limit?: string | null;
  memory_limit?: string | null;
  source?: string | null;
  lang?: string | null;
  sections: StatementSection[];
  samples: StatementSample[];
  versions: StatementVersion[];
  selected_desc_key?: string | null;
  requires_auth?: boolean;
  message?: string;
  fetched_from?: string;
  cached?: boolean;
}

export default function ProblemStatementView({
  platform,
  externalId,
  fallbackTitle,
  fallbackUrl,
  onTitleResolved,
}: {
  platform: string;
  externalId: string;
  fallbackTitle?: string;
  fallbackUrl?: string;
  onTitleResolved?: (title: string) => void;
}) {
  const [data, setData] = useState<ProblemStatementPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const loadStatement = useCallback(
    async (opts?: { refresh?: boolean; descKey?: string }) => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (opts?.refresh) params.set("refresh", "true");
        if (opts?.descKey) params.set("desc_key", opts.descKey);
        const qs = params.toString() ? `?${params.toString()}` : "";
        const res = await apiFetch<ProblemStatementPayload>(
          `/api/problems/${encodeURIComponent(platform)}/${encodeURIComponent(externalId)}/statement${qs}`
        );
        setData(res);
        if (res.selected_desc_key) setSelectedKey(res.selected_desc_key);
        if (res.title && onTitleResolved) onTitleResolved(res.title);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không tải được đề bài.");
      } finally {
        setLoading(false);
      }
    },
    [externalId, onTitleResolved, platform]
  );

  useEffect(() => {
    setSelectedKey("");
    loadStatement();
  }, [loadStatement]);

  useEffect(() => {
    if (!bodyRef.current || !data?.sections?.length) return;
    try {
      // Handle CSES-style <span class="math ..."> and AtCoder <var>...</var>
      // even when already cached without delimiters
      const mathSpans = bodyRef.current.querySelectorAll<HTMLElement>(
        ".math, .math-inline, .math-display, var"
      );
      mathSpans.forEach((el) => {
        if (el.querySelector(".katex")) return;
        if (el.tagName === "VAR" && el.children.length > 0) return;
        let tex = (el.textContent || "").trim();
        if (!tex) return;
        const isDisplay = el.classList.contains("math-display");
        if (tex.startsWith("$$") && tex.endsWith("$$") && tex.length >= 4) {
          tex = tex.slice(2, -2).trim();
        } else if (tex.startsWith("$") && tex.endsWith("$") && tex.length >= 2) {
          tex = tex.slice(1, -1).trim();
        } else if (tex.startsWith("\\(") && tex.endsWith("\\)") && tex.length >= 4) {
          tex = tex.slice(2, -2).trim();
        } else if (tex.startsWith("\\[") && tex.endsWith("\\]") && tex.length >= 4) {
          tex = tex.slice(2, -2).trim();
        }
        katex.render(tex, el, { displayMode: isDisplay, throwOnError: false });
      });

      renderMathInElement(bodyRef.current, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "$", right: "$", display: false },
          { left: "\\[", right: "\\]", display: true },
          { left: "\\(", right: "\\)", display: false },
        ],
        ignoredTags: ["script", "noscript", "style", "textarea", "code", "option"],
        ignoredClasses: ["sample-io", "no-math"],
        throwOnError: false,
      });
    } catch {
      // keep raw HTML if KaTeX fails on malformed snippet
    }
  }, [data]);

  const handleCopy = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(tag);
      setTimeout(() => setCopiedIdx((prev) => (prev === tag ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  if (loading && !data) {
    return (
      <div className="py-12 flex flex-col items-center justify-center gap-3 text-dimWhite">
        <Loader2 size={24} className="animate-spin text-sky-400" />
        <div className="text-xs">Đang crawl đề bài {platform.toUpperCase()} {externalId}…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-3 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
        <div className="font-semibold flex items-center gap-2">
          <ShieldAlert size={16} className="text-rose-400" />
          Không crawl được đề bài: {error}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => loadStatement({ refresh: true })}
            className="dmoj-btn text-xs py-1.5 px-3"
          >
            <RefreshCw size={12} /> Thử lại
          </button>
          {fallbackUrl && (
            <a
              href={fallbackUrl}
              target="_blank"
              rel="noreferrer"
              className="dmoj-btn text-xs py-1.5 px-3 hover:no-underline"
            >
              Mở link gốc <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>
    );
  }

  if (data?.requires_auth) {
    return (
      <div className="space-y-3 p-4 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-100">
        <div className="font-semibold flex items-center gap-2">
          <ShieldAlert size={16} className="text-amber-400" />
          {data.message || "VJudge yêu cầu session cookie để đọc đề bài này trực tiếp trong app."}
        </div>
        <p className="text-amber-200/80">
          Các judge như AtCoder, CSES và LeetCode đọc được trực tiếp; riêng Codeforces / VNOJ được mirror sạch qua VJudge Cookie bạn đã gắn.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/profile" className="dmoj-btn dmoj-btn-primary text-xs py-1.5 px-3 hover:no-underline">
            Cấu hình VJudge Cookie
          </Link>
          {(data.url || fallbackUrl) && (
            <a
              href={data.url || fallbackUrl}
              target="_blank"
              rel="noreferrer"
              className="dmoj-btn text-xs py-1.5 px-3 hover:no-underline"
            >
              Mở link gốc <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>
    );
  }

  const samples = data?.samples || [];

  return (
    <div className="space-y-4">
      {/* Header metadata & controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
          {data?.time_limit && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] border border-white/10 font-mono text-zinc-200 tabular-nums">
              <Clock size={11} className="text-zinc-400" /> {data.time_limit}
            </span>
          )}
          {data?.memory_limit && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] border border-white/10 font-mono text-zinc-200 tabular-nums">
              <HardDrive size={11} className="text-zinc-400" /> {data.memory_limit}
            </span>
          )}
          {data?.cached && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] border border-white/10 text-zinc-300"
              title="Đề đã được lưu cục bộ trong DB — mở lại không cần mạng"
            >
              <Database size={11} className="text-emerald-400" /> Offline Ready
            </span>
          )}
          {data?.source && <span className="text-zinc-500 truncate max-w-[260px]">{data.source}</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data?.versions && data.versions.length > 1 && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Globe size={12} className="text-zinc-400" />
              <select
                value={selectedKey}
                onChange={(e) => {
                  const key = e.target.value;
                  setSelectedKey(key);
                  loadStatement({ descKey: key });
                }}
                className="bg-[#090912] border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white"
              >
                {data.versions.map((v) => (
                  <option key={v.key} value={v.key}>
                    {v.lang_display}
                    {v.official ? " (Official)" : v.author ? ` · ${v.author}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={() => loadStatement({ refresh: true, descKey: selectedKey || undefined })}
            disabled={loading}
            className="dmoj-btn text-[11px] py-1 px-2.5"
            title="Crawl lại đề mới nhất từ nguồn"
          >
            <RefreshCw size={11} className={loading ? "animate-spin" : ""} /> Tải lại đề
          </button>
          {(data?.url || fallbackUrl) && (
            <a
              href={data?.url || fallbackUrl}
              target="_blank"
              rel="noreferrer"
              className="dmoj-btn text-[11px] py-1 px-2.5 hover:no-underline"
            >
              Link gốc <ExternalLink size={11} />
            </a>
          )}
        </div>
      </div>

      {/* Problem Statement Sections */}
      {data?.sections && data.sections.length > 0 ? (
        <div ref={bodyRef} className="statement-prose space-y-5">
          {data.sections.map((sec, idx) => (
            <section key={`${idx}-${sec.title}`} className="space-y-2">
              {sec.title && (
                <h3 className="text-[15px] font-semibold text-zinc-100 border-b border-white/[0.08] pb-1">
                  {sec.title}
                </h3>
              )}
              <div dangerouslySetInnerHTML={{ __html: sec.html }} />
            </section>
          ))}
        </div>
      ) : (
        <div className="py-8 px-4 text-center text-xs text-zinc-400 space-y-3 bg-[#111318] border border-white/10 rounded-xl">
          <p className="text-pretty max-w-md mx-auto">
            {data?.message || (
              <>
                Chưa trích xuất được nội dung cho bài <strong className="text-zinc-200">{fallbackTitle || externalId}</strong>.
              </>
            )}
          </p>
          {(data?.url || fallbackUrl) && (
            <div>
              <a
                href={data?.url || fallbackUrl}
                target="_blank"
                rel="noreferrer"
                className="dmoj-btn dmoj-btn-primary text-xs py-1.5 px-3.5 hover:no-underline inline-flex items-center gap-1.5"
              >
                Mở link gốc <ExternalLink size={12} />
              </a>
            </div>
          )}
        </div>
      )}

      {/* Quick Copy Sample Test Cases */}
      {samples.length > 0 && (
        <div className="pt-3 border-t border-white/10 space-y-2.5">
          <div className="text-xs font-semibold uppercase text-sky-400">
            Sample Test Cases (Copy nhanh)
          </div>
          <div className="space-y-2.5">
            {samples.map((smp, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 md:grid-cols-2 gap-2.5 bg-[#050711] border border-white/10 rounded-xl p-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-dimWhite">
                    <span className="font-semibold">Input #{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(smp.input, `in-${idx}`)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.06] hover:bg-white/15 text-zinc-300"
                    >
                      {copiedIdx === `in-${idx}` ? <Check size={11} /> : <Copy size={11} />}
                      {copiedIdx === `in-${idx}` ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <pre className="font-mono text-xs text-slate-200 whitespace-pre-wrap overflow-x-auto bg-white/[0.03] rounded-lg p-2">
                    {smp.input}
                  </pre>
                </div>
                {smp.output !== "" && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-dimWhite">
                      <span className="font-semibold">Output #{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(smp.output, `out-${idx}`)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.06] hover:bg-white/15 text-zinc-300"
                      >
                        {copiedIdx === `out-${idx}` ? <Check size={11} /> : <Copy size={11} />}
                        {copiedIdx === `out-${idx}` ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre className="font-mono text-xs text-slate-200 whitespace-pre-wrap overflow-x-auto bg-white/[0.03] rounded-lg p-2">
                      {smp.output}
                    </pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
