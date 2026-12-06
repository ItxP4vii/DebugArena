import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isAdminAuthenticated } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const studentId = typeof body.studentId === "string" ? body.studentId : "";
    const action = typeof body.action === "string" ? body.action : "";

    if (!studentId || !action) {
      return NextResponse.json(
        { error: "studentId and action are required." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: student, error: fetchErr } = await supabase
      .from("students")
      .select("*")
      .eq("id", studentId)
      .maybeSingle();

    if (fetchErr || !student) {
      return NextResponse.json({ error: "Student not found." }, { status: 404 });
    }

    const nowIso = new Date().toISOString();

    if (action === "disqualify") {
      const reason =
        typeof body.reason === "string" && body.reason.trim()
          ? body.reason.trim()
          : "Manually disqualified by organizer";

      const { data: updated, error } = await supabase
        .from("students")
        .update({
          status: "disqualified",
          disqualification_reason: reason,
          disqualified_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", studentId)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      await supabase.from("violations").insert({
        student_id: studentId,
        roll_number: student.roll_number,
        violation_type: "admin_manual",
        reason,
        action_taken: "disqualified",
      });

      return NextResponse.json({ student: updated });
    }

    if (action === "reinstate") {
      const reason =
        typeof body.reason === "string" && body.reason.trim()
          ? body.reason.trim()
          : "Reinstated by organizer";

      // Reset warning_count and refresh last_heartbeat so the student is not
      // immediately timed out again by the 20-second lazy heartbeat check.
      const { data: updated, error } = await supabase
        .from("students")
        .update({
          status: "active",
          disqualification_reason: null,
          disqualified_at: null,
          warning_count: 0,
          last_heartbeat: nowIso,
          updated_at: nowIso,
        })
        .eq("id", studentId)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      await supabase.from("violations").insert({
        student_id: studentId,
        roll_number: student.roll_number,
        violation_type: "admin_manual",
        reason,
        action_taken: "reinstated",
      });

      return NextResponse.json({ student: updated });
    }

    if (action === "reset_session") {
      // Clears session_token so the student can log back in from a new browser/device
      const { data: updated, error } = await supabase
        .from("students")
        .update({
          session_token: null,
          last_heartbeat: nowIso,
          updated_at: nowIso,
        })
        .eq("id", studentId)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ student: updated });
    }

    if (action === "delete") {
      const { error } = await supabase
        .from("students")
        .delete()
        .eq("id", studentId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ deleted: true });
    }

    return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
