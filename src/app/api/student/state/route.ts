import crypto from "crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  getAuthenticatedStudent,
  getLevelDurationSeconds,
  sanitizeEventState,
} from "@/lib/auth";
import { enforceHeartbeatTimeouts, getEventState } from "@/lib/anticheat";
import { computeRemainingSeconds } from "@/lib/answerChecker";
import type { AvailableLevelSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Deterministically shuffles a round's questions per (studentId, roundNumber)
 * using Fisher-Yates seeded from SHA-256 so each student receives a different
 * question order while staying stable across 5-second polls and refreshes.
 */
function shuffleQuestionsForStudent<T extends { id: string }>(
  items: T[],
  studentId: string,
  roundNumber: number
): T[] {
  const arr = [...items];
  if (arr.length <= 1) return arr;

  // Deterministic Fisher-Yates shuffle seeded per (studentId, roundNumber)
  for (let i = arr.length - 1; i > 0; i--) {
    const digest = crypto
      .createHash("sha256")
      .update(`${studentId}:${roundNumber}:${i}`)
      .digest();
    const j = digest.readUInt32BE(0) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }

  // Ensure the shuffled order never stays identical to the base admin order
  const unchanged = arr.every((q, idx) => q.id === items[idx].id);
  if (unchanged) {
    const first = arr.shift()!;
    arr.push(first);
  }

  return arr;
}

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const student = await getAuthenticatedStudent(supabase);
    if (!student) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "Session expired or reset." },
        { status: 401 }
      );
    }

    const rawEventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, rawEventState);
    const eventState = sanitizeEventState(rawEventState);

    // Re-fetch student so lazy timeouts or admin actions reflect immediately
    const { data: freshStudent } = await supabase
      .from("students")
      .select("*")
      .eq("id", student.id)
      .maybeSingle();

    if (!freshStudent) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "Student record not found." },
        { status: 401 }
      );
    }

    const nowMs = Date.now();
    const remainingSeconds = computeRemainingSeconds(eventState, nowMs);

    // Summarize available levels (level number, question count, level duration)
    // without leaking any question titles, code, or accepted answers.
    const { data: levelRows } = await supabase
      .from("questions")
      .select("round_number");

    const countByLevel = new Map<number, number>();
    for (const row of levelRows ?? []) {
      const lvl = Math.max(1, Number(row.round_number) || 1);
      countByLevel.set(lvl, (countByLevel.get(lvl) ?? 0) + 1);
    }

    const availableLevels: AvailableLevelSummary[] = Array.from(
      countByLevel.entries()
    )
      .sort(([a], [b]) => a - b)
      .map(([level, questionCount]) => ({
        level,
        questionCount,
        durationSeconds: getLevelDurationSeconds(eventState, level),
      }));

    let questions: unknown[] = [];
    let answers: unknown[] = [];

    // Only expose round questions once event is active/paused/ended, student
    // accepted the rules, and student is NOT disqualified.
    if (
      eventState.status !== "waiting" &&
      freshStudent.status === "active" &&
      freshStudent.rules_accepted
    ) {
      // SECURITY: Explicitly select public columns ONLY — never accepted_answers!
      const { data: qData } = await supabase
        .from("questions")
        .select(
          "id, round_number, order_index, title, language, buggy_code, expected_output, points, max_speed_bonus, time_limit_seconds"
        )
        .eq("round_number", eventState.current_round)
        .order("order_index", { ascending: true })
        .order("created_at", { ascending: true });

      questions = shuffleQuestionsForStudent(
        qData ?? [],
        freshStudent.id,
        eventState.current_round
      );

      const { data: aData } = await supabase
        .from("answers")
        .select(
          "question_id, submitted_answer, is_correct, points_awarded, speed_bonus_awarded, time_taken_seconds, attempts, submitted_at"
        )
        .eq("student_id", freshStudent.id)
        .eq("round_number", eventState.current_round);

      answers = aData ?? [];
    }

    return NextResponse.json(
      {
        student: {
          id: freshStudent.id,
          name: freshStudent.name,
          roll_number: freshStudent.roll_number,
          team_name: freshStudent.team_name,
          rules_accepted: freshStudent.rules_accepted,
          status: freshStudent.status,
          disqualification_reason: freshStudent.disqualification_reason,
          warning_count: freshStudent.warning_count,
          score: freshStudent.score,
          total_time_seconds: freshStudent.total_time_seconds,
        },
        eventState: {
          ...eventState,
          remainingSeconds,
          serverTime: new Date(nowMs).toISOString(),
        },
        availableLevels,
        questions,
        answers,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
