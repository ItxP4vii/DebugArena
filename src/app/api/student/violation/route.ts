import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getAuthenticatedStudent } from "@/lib/auth";
import {
  enforceHeartbeatTimeouts,
  getEventState,
  processStudentViolation,
} from "@/lib/anticheat";
import type { ViolationType } from "@/lib/types";

export const dynamic = "force-dynamic";

const ALLOWED_CLIENT_VIOLATIONS: ReadonlySet<ViolationType> = new Set<ViolationType>([
  "tab_switch",
  "window_blur",
  "fullscreen_exit",
  "tab_closed",
  "paste_attempt",
  "copy_attempt",
  "cut_attempt",
  "context_menu",
  "devtools_shortcut",
]);

export async function POST(req: Request) {
  try {
    let body: { type?: string; reason?: string } = {};
    try {
      const raw = await req.text();
      if (raw) body = JSON.parse(raw);
    } catch {
      body = {};
    }

    const type = body.type as ViolationType;
    const reason =
      typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim().slice(0, 250)
        : "Anti-cheat policy violation";

    if (!type || !ALLOWED_CLIENT_VIOLATIONS.has(type)) {
      return NextResponse.json(
        { error: "INVALID_VIOLATION_TYPE" },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const student = await getAuthenticatedStudent(supabase);
    if (!student) {
      return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    }

    const eventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, eventState);

    const { data: freshStudent } = await supabase
      .from("students")
      .select("*")
      .eq("id", student.id)
      .maybeSingle();

    if (!freshStudent) {
      return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    }

    const result = await processStudentViolation(
      supabase,
      freshStudent,
      eventState,
      type,
      reason
    );

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
