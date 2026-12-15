import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventState, StudentRecord, ViolationType } from "./types";

/**
 * Heartbeat inactivity threshold (seconds) = 2 minutes (120s).
 * Students without a heartbeat for > 120s are shown as "Inactive" in the
 * admin panel, but are NOT automatically disqualified.
 */
export const HEARTBEAT_TIMEOUT_SECONDS = 120;

/**
 * Maximum warnings allowed before automatic disqualification:
 * - Strikes 1..5: logged as warnings (student stays active)
 * - Strike 6+: student is disqualified
 */
export const MAX_WARNINGS_BEFORE_DQ = 5;

const IMMEDIATE_DQ_TYPES: ReadonlySet<ViolationType> = new Set<ViolationType>([
  "admin_manual",
]);

/**
 * Fetches the singleton event_state row (id = 1).
 */
export async function getEventState(
  supabase: SupabaseClient
): Promise<EventState> {
  const { data, error } = await supabase
    .from("event_state")
    .select("*")
    .eq("id", 1)
    .single();

  if (error || !data) {
    throw new Error(`Failed to load event_state: ${error?.message}`);
  }
  return data as EventState;
}

/**
 * Inactive students are NOT automatically disqualified.
 * Kept as a no-op hook across API routes; inactivity (> 120s / 2 mins) is
 * surfaced as an "Inactive" indicator in the Admin dashboard instead.
 */
export async function enforceHeartbeatTimeouts(
  _supabase: SupabaseClient,
  _eventState: EventState
): Promise<number> {
  void _supabase;
  void _eventState;
  return 0;
}

/**
 * Records an anti-cheat violation for a student and applies the 5-warning policy:
 *
 * - Immediate DQ triggers:
 *   - admin_manual (manual organizer disqualification)
 *
 * - Five-warning escalation (only enforced while event is 'running'):
 *   - tab_switch, window_blur, fullscreen_exit, tab_closed,
 *     paste_attempt, copy_attempt, cut_attempt, context_menu, devtools_shortcut
 *   - Attempts 1 through 5 are recorded as warnings.
 *   - Attempt 6 disqualifies the student in Postgres.
 *
 * All disqualifications are persisted to Postgres so refreshing or clearing
 * browser storage/JavaScript cannot bypass them.
 */
export async function processStudentViolation(
  supabase: SupabaseClient,
  student: StudentRecord,
  eventState: EventState,
  violationType: ViolationType,
  reason: string
): Promise<{
  status: "active" | "disqualified";
  actionTaken: "ignored" | "warning" | "disqualified";
  warningCount: number;
  disqualificationReason: string | null;
}> {
  // Already disqualified: keep existing DB state and block further changes
  if (student.status === "disqualified") {
    return {
      status: "disqualified",
      actionTaken: "ignored",
      warningCount: student.warning_count,
      disqualificationReason: student.disqualification_reason,
    };
  }

  // Anti-cheat rules apply ONLY after the event has started and is actively running
  if (eventState.status !== "running" && violationType !== "admin_manual") {
    return {
      status: "active",
      actionTaken: "ignored",
      warningCount: student.warning_count,
      disqualificationReason: null,
    };
  }

  const nowIso = new Date().toISOString();
  const isImmediate = IMMEDIATE_DQ_TYPES.has(violationType);

  if (isImmediate) {
    // Disqualify immediately in Postgres
    const { data: updated } = await supabase
      .from("students")
      .update({
        status: "disqualified",
        disqualification_reason: reason,
        disqualified_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", student.id)
      .eq("status", "active")
      .select("id")
      .maybeSingle();

    if (updated) {
      await supabase.from("violations").insert({
        student_id: student.id,
        roll_number: student.roll_number,
        violation_type: violationType,
        reason,
        action_taken: "disqualified",
      });
    }

    return {
      status: "disqualified",
      actionTaken: "disqualified",
      warningCount: student.warning_count,
      disqualificationReason: reason,
    };
  }

  // Five-warning policy: 5 warnings allowed, 6th violation disqualifies
  const nextWarnings = student.warning_count + 1;

  if (nextWarnings > MAX_WARNINGS_BEFORE_DQ) {
    const dqReason = `Exceeded ${MAX_WARNINGS_BEFORE_DQ} warnings (${reason})`;

    await supabase
      .from("students")
      .update({
        status: "disqualified",
        disqualification_reason: dqReason,
        disqualified_at: nowIso,
        warning_count: nextWarnings,
        updated_at: nowIso,
      })
      .eq("id", student.id)
      .eq("status", "active");

    await supabase.from("violations").insert({
      student_id: student.id,
      roll_number: student.roll_number,
      violation_type: violationType,
      reason: dqReason,
      action_taken: "disqualified",
    });

    return {
      status: "disqualified",
      actionTaken: "disqualified",
      warningCount: nextWarnings,
      disqualificationReason: dqReason,
    };
  }

  // Warning 1..5: record warning in DB & violation log without disqualifying
  await supabase
    .from("students")
    .update({
      warning_count: nextWarnings,
      updated_at: nowIso,
    })
    .eq("id", student.id);

  await supabase.from("violations").insert({
    student_id: student.id,
    roll_number: student.roll_number,
    violation_type: violationType,
    reason,
    action_taken: "warning",
  });

  return {
    status: "active",
    actionTaken: "warning",
    warningCount: nextWarnings,
    disqualificationReason: null,
  };
}
