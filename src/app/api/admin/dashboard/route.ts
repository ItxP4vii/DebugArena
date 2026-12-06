import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isAdminAuthenticated, sanitizeEventState } from "@/lib/auth";
import { enforceHeartbeatTimeouts, getEventState } from "@/lib/anticheat";
import { computeRemainingSeconds } from "@/lib/answerChecker";
import { fetchSolvedCountMap, sortRankedStudents } from "@/lib/leaderboard";
import type { StudentStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const eventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, eventState);

    const [studentsRes, questionsRes, violationsRes, solvedCountMap] =
      await Promise.all([
        supabase.from("students").select("*"),
        supabase
          .from("questions")
          .select("*")
          .order("round_number", { ascending: true })
          .order("order_index", { ascending: true })
          .order("created_at", { ascending: true }),
        supabase
          .from("violations")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(150),
        fetchSolvedCountMap(supabase),
      ]);

    const enrichedStudents = (studentsRes.data ?? []).map((s) => ({
      ...s,
      status: s.status as StudentStatus,
      correct_answers: solvedCountMap[s.id] ?? 0,
      solved_count: solvedCountMap[s.id] ?? 0,
      has_active_session: Boolean(s.session_token),
      session_token: undefined, // Never send raw session tokens to admin UI
    }));

    const students = sortRankedStudents(enrichedStudents);

    const safeEventState = sanitizeEventState(eventState);
    const nowMs = Date.now();
    return NextResponse.json({
      eventState: {
        ...safeEventState,
        remainingSeconds: computeRemainingSeconds(safeEventState, nowMs),
        serverTime: new Date(nowMs).toISOString(),
      },
      students,
      questions: questionsRes.data ?? [],
      violations: violationsRes.data ?? [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
