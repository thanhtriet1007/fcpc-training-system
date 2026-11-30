"use client";

import React from "react";
import { useParams } from "next/navigation";
import ProblemWorkspace from "@/components/ProblemWorkspace";

function defaultJudgeUrl(platform: string, externalId: string): string {
  const p = platform.toLowerCase();
  if (p === "codeforces") {
    const m = /^(\d+)([A-Za-z]\w*)$/.exec(externalId);
    return m
      ? `https://codeforces.com/problemset/problem/${m[1]}/${m[2]}`
      : `https://vjudge.net/problem/CodeForces-${externalId}`;
  }
  if (p === "vnoj") return `https://oj.vnoi.info/problem/${externalId}`;
  if (p === "cses") return `https://cses.fi/problemset/task/${externalId}`;
  if (p === "leetcode") return `https://leetcode.com/problems/${externalId}/`;
  return `https://vjudge.net/problem/${platform}-${externalId}`;
}

export default function ProblemDetailPage() {
  const params = useParams();
  const platform = decodeURIComponent(String(params.platform || "codeforces"));
  const externalId = decodeURIComponent(String(params.external_id || ""));

  return (
    <div className="space-y-4">
      <ProblemWorkspace
        problem={{
          platform,
          external_id: externalId,
          title: externalId,
          url: defaultJudgeUrl(platform, externalId),
        }}
        mode="page"
      />
    </div>
  );
}
