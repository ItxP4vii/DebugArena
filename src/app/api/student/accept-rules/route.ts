import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getAuthenticatedStudent } from "@/lib/auth";
import { enforceHeartbeatTimeouts, getEventState } from "@/lib/anticheat";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const supabase = getSupabaseAdmin();
    const student = await getAuthenticatedStudent(supabase);
    if (!student) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "No active student session." },
        { status: 401 }
      );
    }

    const eventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, eventState);

    const { data: latestStudent } = await supabase
      .from("students")
      .select("*")
      .eq("id", student.id)
      .single();

    if (!latestStudent || latestStudent.status === "disqualified") {
      return NextResponse.json(
        {
          error: "DISQUALIFIED",
          reason:
            latestStudent?.disqualification_reason ||
            student.disqualification_reason,
        },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error } = await supabase
      .from("students")
      .update({
        rules_accepted: true,
        last_heartbeat: nowIso,
        updated_at: nowIso,
      })
      .eq("id", student.id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ student: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
