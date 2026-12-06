import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isAdminAuthenticated } from "@/lib/auth";
import { enforceHeartbeatTimeouts, getEventState } from "@/lib/anticheat";
import { fetchSolvedCountMap, sortRankedStudents } from "@/lib/leaderboard";
import type { StudentStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

function csvCell(value: unknown): string {
  const str = String(value ?? "");
  // Prevent CSV formula injection when opened in Excel/Sheets
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function GET() {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const eventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, eventState);

    const [{ data: rawStudents, error }, solvedMap] = await Promise.all([
      supabase.from("students").select("*"),
      fetchSolvedCountMap(supabase),
    ]);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const students = sortRankedStudents(
      (rawStudents ?? []).map((s) => ({
        ...s,
        status: s.status as StudentStatus,
        correct_answers: solvedMap[s.id] ?? 0,
      }))
    );

    const headers = [
      "Rank",
      "Roll Number",
      "Name",
      "Team",
      "Status",
      "Correct Answers",
      "Total Time (s)",
      "Points",
      "Warnings",
      "Disqualification Reason",
      "Last Heartbeat",
    ];

    const rows = students.map((s, idx) =>
      [
        idx + 1,
        s.roll_number,
        s.name,
        s.team_name ?? "",
        s.status,
        s.correct_answers,
        s.total_time_seconds,
        s.score,
        s.warning_count,
        s.disqualification_reason ?? "",
        s.last_heartbeat,
      ]
        .map(csvCell)
        .join(",")
    );

    const csvContent = [headers.map(csvCell).join(","), ...rows].join("\r\n");

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="debugging-event-results.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
