"use client";

import React, { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import type { EventStatus } from "@/lib/types";

interface CountdownTimerProps {
  status: EventStatus;
  roundEndsAt: string | null;
  pausedRemainingSeconds: number | null;
  roundDurationSeconds: number;
  serverTimeOffsetMs?: number;
  compact?: boolean;
}

export function formatSecondsMMSS(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function CountdownTimer({
  status,
  roundEndsAt,
  pausedRemainingSeconds,
  roundDurationSeconds,
  serverTimeOffsetMs = 0,
  compact = false,
}: CountdownTimerProps) {
  const computeDisplaySeconds = () => {
    if (status === "waiting") return roundDurationSeconds;
    if (status === "paused") return Math.max(0, pausedRemainingSeconds ?? 0);
    if (status === "ended" || !roundEndsAt) return 0;
    const nowServerMs = Date.now() + serverTimeOffsetMs;
    return Math.max(
      0,
      Math.floor((new Date(roundEndsAt).getTime() - nowServerMs) / 1000)
    );
  };

  const [secondsLeft, setSecondsLeft] = useState<number>(computeDisplaySeconds);

  useEffect(() => {
    setSecondsLeft(computeDisplaySeconds());
    if (status !== "running") return;

    const id = setInterval(() => {
      setSecondsLeft(computeDisplaySeconds());
    }, 500);

    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, roundEndsAt, pausedRemainingSeconds, roundDurationSeconds, serverTimeOffsetMs]);

  const isCritical = status === "running" && secondsLeft <= 30;
  const isWarning = status === "running" && secondsLeft > 30 && secondsLeft <= 60;

  const badgeColors = isCritical
    ? "border-rose-300 bg-rose-50 text-rose-700 animate-pulse"
    : isWarning
      ? "border-amber-300 bg-amber-50 text-amber-800"
      : status === "paused"
        ? "border-amber-300 bg-amber-50 text-amber-800"
        : status === "ended"
          ? "border-slate-200 bg-slate-100 text-slate-600"
          : "border-sky-300 bg-sky-50 text-blue-700";

  return (
    <div
      className={`inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2 shadow-sm ${badgeColors}`}
      aria-label="Round countdown timer"
    >
      <Clock className={compact ? "h-4 w-4" : "h-5 w-5"} />
      <div className="flex flex-col leading-none">
        {!compact && (
          <span className="text-[10px] font-semibold uppercase tracking-wider opacity-80">
            {status === "paused"
              ? "Paused"
              : status === "waiting"
                ? "Round Duration"
                : status === "ended"
                  ? "Time Ended"
                  : "Time Remaining"}
          </span>
        )}
        <span
          className={`font-mono font-bold tracking-tight ${
            compact ? "text-xl" : "text-2xl sm:text-3xl"
          }`}
        >
          {formatSecondsMMSS(secondsLeft)}
        </span>
      </div>
    </div>
  );
}
