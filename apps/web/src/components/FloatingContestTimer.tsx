"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Clock, GripHorizontal } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { formatDuration } from "@/lib/api";

export default function FloatingContestTimer() {
  const { activeContest } = useAuth();
  const [remaining, setRemaining] = useState<number>(0);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const dragging = useRef<{ offsetX: number; offsetY: number } | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("contest_timer_pos");
      if (saved) {
        const [l, t] = saved.split(":").map((v) => parseInt(v, 10));
        if (!Number.isNaN(l) && !Number.isNaN(t)) {
          setPos({ left: l, top: t });
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!activeContest) return;
    const tick = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(activeContest.ends_at).getTime() - Date.now()) / 1000)
      );
      setRemaining(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [activeContest]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      const left = Math.max(12, Math.min(window.innerWidth - 260, e.clientX - dragging.current.offsetX));
      const top = Math.max(20, Math.min(window.innerHeight - 120, e.clientY - dragging.current.offsetY));
      setPos({ left, top });
      localStorage.setItem("contest_timer_pos", `${left}:${top}`);
    };
    const onUp = () => {
      dragging.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  if (!activeContest || remaining <= 0) return null;

  return (
    <div
      id="contest-info"
      style={pos ? { left: pos.left, top: pos.top } : { right: 20, bottom: 20 }}
      className="fixed z-40 w-[250px] bg-black-gradient-2 border border-[#5ce1e6]/40 rounded-[16px] p-3.5 text-xs select-none shadow-2xl"
    >
      <div
        onMouseDown={(e) => {
          const rect = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
          dragging.current = {
            offsetX: e.clientX - rect.left,
            offsetY: e.clientY - rect.top,
          };
        }}
        className="flex items-center justify-between cursor-move pb-2 mb-2 border-b border-white/10"
      >
        <span className="font-semibold text-[11px] uppercase tracking-wider text-[#5ce1e6] flex items-center gap-1.5">
          <Clock size={13} /> Live Contest
        </span>
        <GripHorizontal size={14} className="text-dimWhite" />
      </div>
      <div className="space-y-1.5">
        <div className="font-semibold text-[13px] text-white truncate" title={activeContest.title}>
          {activeContest.title}
        </div>
        <div className="flex items-center justify-between pt-0.5">
          <span className="font-mono tabular-nums font-bold text-[18px] text-gradient">
            {formatDuration(remaining)}
          </span>
          <span className="text-[11px] font-medium text-dimWhite tabular-nums">
            {activeContest.solved_count ?? 0}/{activeContest.total_problems ?? 0} AC
          </span>
        </div>
        <div className="pt-1">
          <Link
            href={`/virtual/${activeContest.id}`}
            className="block text-center py-1.5 rounded-[10px] bg-blue-gradient text-[#00040f] font-semibold hover:no-underline"
          >
            Vào phòng thi →
          </Link>
        </div>
      </div>
    </div>
  );
}
