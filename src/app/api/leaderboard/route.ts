import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isAdminAuthenticated } from "@/lib/auth";
import { enforceHeartbeatTimeouts, getEventState } from "@/lib/anticheat";
import { fetchSolvedCountMap, sortRankedStudents } from "@/lib/leaderboard";
import type { LeaderboardEntry, StudentStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const eventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, eventState);

    const admin = isAdminAuthenticated();
    const isAnsweringPhase =
      eventState.status === "running" || eventState.status === "paused";

    // Do not expose leaderboard to students while they are answering
    if (!admin && (isAnsweringPhase || !eventState.leaderboard_visible)) {
      return NextResponse.json({
        visible: false,
        entries: [],
        eventStatus: eventState.status,
      });
    }

    const [{ data, error }, solvedMap] = await Promise.all([
      supabase
        .from("students")
        .select(
          "id, roll_number, name, team_name, status, score, total_time_seconds, created_at"
        ),
      fetchSolvedCountMap(supabase),
    ]);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const enriched = (data ?? []).map((row) => ({
      ...row,
      status: row.status as StudentStatus,
      correct_answers: solvedMap[row.id] ?? 0,
    }));

    const sorted = sortRankedStudents(enriched);

    const entries: LeaderboardEntry[] = sorted.map((row, idx) => ({
      rank: idx + 1,
      id: row.id,
      roll_number: row.roll_number,
      name: row.name,
      team_name: row.team_name,
      status: row.status,
      correct_answers: row.correct_answers,
      score: row.score,
      total_time_seconds: row.total_time_seconds,
    }));

    return NextResponse.json({
      visible: eventState.leaderboard_visible,
      entries,
      eventStatus: eventState.status,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
