import React from "react";
import { Check, X, Clock, AlertTriangle, Code2, Cpu } from "lucide-react";

export function PlatformBadge({ platform }: { platform: string }) {
  const p = platform.toLowerCase();
  const label =
    p === "codeforces"
      ? "Codeforces"
      : p === "atcoder"
      ? "AtCoder"
      : p === "leetcode"
      ? "LeetCode"
      : p === "vnoj"
      ? "VNOJ"
      : p === "cses"
      ? "CSES"
      : p === "vjudge"
      ? "VJudge"
      : p.toUpperCase();

  const colors: Record<string, string> = {
    codeforces: "bg-sky-500/15 text-sky-300 border border-sky-400/30",
    atcoder: "bg-slate-400/15 text-slate-200 border border-slate-400/30",
    leetcode: "bg-amber-500/15 text-amber-300 border border-amber-400/30",
    vnoj: "bg-rose-500/15 text-rose-300 border border-rose-400/30",
    cses: "bg-emerald-500/15 text-emerald-300 border border-emerald-400/30",
    vjudge: "bg-violet-500/15 text-violet-300 border border-violet-400/30",
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold rounded-full ${
        colors[p] || "dmoj-badge-info"
      }`}
    >
      {label}
    </span>
  );
}

export function VerdictBadge({ verdict }: { verdict: string }) {
  const v = verdict.toUpperCase();
  let cls = "dmoj-badge-wa";
  let Icon = X;

  if (v === "AC") {
    cls = "dmoj-badge-ac";
    Icon = Check;
  } else if (v === "TLE" || v === "MLE") {
    cls = "dmoj-badge-tle";
    Icon = Clock;
  } else if (v === "CE") {
    cls = "dmoj-badge-info";
    Icon = Code2;
  } else if (v === "JUDGING" || v === "QUEUED") {
    cls = "dmoj-badge-info";
    Icon = Cpu;
  } else if (v === "RTE") {
    cls = "dmoj-badge-wa";
    Icon = AlertTriangle;
  }

  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-mono font-semibold rounded-full tabular-nums ${cls}`}
    >
      <Icon size={11} />
      {v}
    </span>
  );
}
