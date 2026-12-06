import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getAuthenticatedStudent } from "@/lib/auth";
import {
  enforceHeartbeatTimeouts,
  getEventState,
  processStudentViolation,
} from "@/lib/anticheat";
import { computeRemainingSeconds } from "@/lib/answerChecker";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    // Support both JSON fetch and navigator.sendBeacon (which may send text/plain)
    let payload: { event?: string; sessionToken?: string } = {};
    try {
      const raw = await req.text();
      if (raw) {
        payload = JSON.parse(raw);
      }
    } catch {
      payload = {};
    }

    const supabase = getSupabaseAdmin();
    const student = await getAuthenticatedStudent(supabase, payload.sessionToken);
    if (!student) {
      return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    }

    const eventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, eventState);

    // Re-fetch student after lazy timeout sweep
    const { data: freshStudent } = await supabase
      .from("students")
      .select("*")
      .eq("id", student.id)
      .maybeSingle();

    if (!freshStudent) {
      return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    }

    // If pagehide beacon arrived while the event is running and student already
    // entered the exam, mark as disqualified for leaving/closing the tab.
    if (
      payload.event === "pagehide" &&
      eventState.status === "running" &&
      freshStudent.rules_accepted &&
      freshStudent.status === "active"
    ) {
      const result = await processStudentViolation(
        supabase,
        freshStudent,
        eventState,
        "tab_closed",
        "Closed tab or navigated away from the exam page"
      );

      return NextResponse.json({
        status: result.status,
        disqualificationReason: result.disqualificationReason,
        warningCount: result.warningCount,
        eventStatus: eventState.status,
      });
    }

    if (freshStudent.status === "active") {
      const nowIso = new Date().toISOString();
      await supabase
        .from("students")
        .update({ last_heartbeat: nowIso, updated_at: nowIso })
        .eq("id", freshStudent.id);
    }

    return NextResponse.json({
      status: freshStudent.status,
      disqualificationReason: freshStudent.disqualification_reason,
      warningCount: freshStudent.warning_count,
      score: freshStudent.score,
      eventStatus: eventState.status,
      remainingSeconds: computeRemainingSeconds(eventState),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
