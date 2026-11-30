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

  return (
    <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-mono font-medium rounded bg-white/[0.04] text-zinc-300 border border-white/10">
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
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono font-semibold rounded tabular-nums ${cls}`}
    >
      <Icon size={11} />
      {v}
    </span>
  );
}
