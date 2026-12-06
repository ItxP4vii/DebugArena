"use client";

import React from "react";
import { Trophy, EyeOff, Ban } from "lucide-react";
import type { LeaderboardEntry } from "@/lib/types";

interface LeaderboardPanelProps {
  visible: boolean;
  entries: LeaderboardEntry[];
  currentRollNumber?: string;
}

export default function LeaderboardPanel({
  visible,
  entries,
  currentRollNumber,
}: LeaderboardPanelProps) {
  if (!visible) {
    return (
      <div className="rounded-xl border border-sky-200 bg-white p-6 text-center shadow-sm">
        <EyeOff className="mx-auto mb-2 h-8 w-8 text-blue-400" />
        <p className="text-sm font-semibold text-slate-800">
          Leaderboard Hidden
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Hidden by organizer.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-sky-200 bg-white shadow-sm shadow-blue-900/5">
      <div className="flex items-center justify-between border-b border-sky-100 bg-sky-50 px-4 py-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-semibold text-blue-950">
            Live Leaderboard
          </h3>
        </div>
        <span className="text-xs font-medium text-blue-700">
          {entries.length} participant{entries.length === 1 ? "" : "s"}
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="p-6 text-center text-sm text-slate-500">
          No participants registered yet.
        </div>
      ) : (
        <div className="max-h-[420px] overflow-y-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="sticky top-0 bg-blue-50/95 text-[11px] uppercase tracking-wider text-blue-700">
              <tr>
                <th className="px-3 py-2.5">Rank</th>
                <th className="px-3 py-2.5">Participant</th>
                <th className="px-3 py-2.5 text-right">Correct</th>
                <th className="px-3 py-2.5 text-right">Time</th>
                <th className="px-3 py-2.5 text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sky-100">
              {entries.map((entry) => {
                const isSelf =
                  currentRollNumber &&
                  entry.roll_number === currentRollNumber;
                const isDq = entry.status === "disqualified";

                return (
                  <tr
                    key={entry.id}
                    className={`${
                      isSelf
                        ? "bg-sky-100/70"
                        : isDq
                          ? "bg-rose-50/60 opacity-65"
                          : "hover:bg-sky-50/60"
                    }`}
                  >
                    <td className="px-3 py-2.5 font-mono font-semibold text-blue-800">
                      {isDq ? (
                        <Ban className="h-3.5 w-3.5 text-rose-500" />
                      ) : (
                        entry.rank
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-900">
                          {entry.name}
                        </span>
                        {isSelf && (
                          <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            YOU
                          </span>
                        )}
                        {isDq && (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                            DQ
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {entry.roll_number}
                        {entry.team_name ? ` • ${entry.team_name}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-blue-800">
                      {entry.correct_answers}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-500">
                      {entry.total_time_seconds}s
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-blue-700">
                      {entry.score}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
