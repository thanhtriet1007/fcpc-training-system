"use client";

import React from "react";

export interface HeatmapDay {
  date: string;
  ac: number;
  submissions: number;
  level: number;
}

const LEVEL_COLORS = [
  "var(--heatmap-0)",
  "var(--heatmap-1)",
  "var(--heatmap-2)",
  "var(--heatmap-3)",
  "var(--heatmap-4)",
];

export default function ActivityHeatmap({ days }: { days: HeatmapDay[] }) {
  if (!days.length) {
    return (
      <div className="text-xs text-[var(--color-primary50)] py-4">
        Chưa có dữ liệu submission để hiển thị heatmap.
      </div>
    );
  }

  // Group into 7-day columns (Sunday -> Saturday aligned)
  const firstDay = new Date(days[0].date + "T00:00:00");
  const startPad = firstDay.getDay();
  const padded: Array<HeatmapDay | null> = [...Array(startPad).fill(null), ...days];
  const weeks: Array<Array<HeatmapDay | null>> = [];
  for (let i = 0; i < padded.length; i += 7) {
    weeks.push(padded.slice(i, i + 7));
  }

  const totalAc = days.reduce((s, d) => s + d.ac, 0);
  const activeDays = days.filter((d) => d.ac > 0).length;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between text-xs text-[var(--color-primary50)]">
        <span>
          <strong>{totalAc}</strong> lượt AC trong 365 ngày qua ({activeDays} ngày hoạt động)
        </span>
        <div className="flex items-center gap-1">
          <span>Ít</span>
          {LEVEL_COLORS.map((c, idx) => (
            <span
              key={idx}
              className="inline-block w-2.5 h-2.5 rounded-[2px]"
              style={{ backgroundColor: c }}
            />
          ))}
          <span>Nhiều</span>
        </div>
      </div>
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-[3px]">
          {weeks.map((week, wi) => (
            <div key={wi} className="flex flex-col gap-[3px]">
              {week.map((day, di) =>
                day ? (
                  <div
                    key={day.date}
                    title={`${day.date}: ${day.ac} AC / ${day.submissions} submissions`}
                    className="w-[11px] h-[11px] rounded-[2px] transition-transform hover:scale-125"
                    style={{ backgroundColor: LEVEL_COLORS[day.level] || LEVEL_COLORS[0] }}
                  />
                ) : (
                  <div key={`pad-${wi}-${di}`} className="w-[11px] h-[11px]" />
                )
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
