import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventState, StudentRecord, ViolationType } from "./types";

/**
 * Heartbeat timeout threshold (seconds).
 * Clients send a heartbeat every 5s. Because Vercel Serverless Functions have
 * no background cron jobs on the free Hobby plan, we enforce missed heartbeats
 * LAZILY whenever any student, leaderboard, or admin API endpoint is hit.
 */
export const HEARTBEAT_TIMEOUT_SECONDS = 20;

/**
 * Maximum warnings allowed before automatic disqualification:
 * - Strikes 1..5: logged as warnings (student stays active)
 * - Strike 6+: student is disqualified
 */
export const MAX_WARNINGS_BEFORE_DQ = 5;

const IMMEDIATE_DQ_TYPES: ReadonlySet<ViolationType> = new Set<ViolationType>([
  "heartbeat_timeout",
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
 * LAZY HEARTBEAT TIMEOUT ENFORCEMENT
 *
 * Called on every API request (heartbeat, student state, answer submission,
 * leaderboard poll, admin dashboard poll, CSV export).
 *
 * How it works:
 * 1. Only runs while event_state.status === 'running' (students in the
 *    waiting lobby or during a pause are NOT timed out).
 * 2. Finds all 'active' students whose last_heartbeat is older than 20 seconds.
 * 3. Atomically updates those students to status = 'disqualified' in Postgres
 *    (filtering with .eq('status', 'active') prevents duplicate violation logs
 *    if two concurrent requests run at the exact same millisecond).
 * 4. Inserts a violation audit record for each newly disqualified student.
 */
export async function enforceHeartbeatTimeouts(
  supabase: SupabaseClient,
  eventState: EventState
): Promise<number> {
  if (eventState.status !== "running") {
    return 0;
  }

  const now = new Date();
  const cutoffIso = new Date(
    now.getTime() - HEARTBEAT_TIMEOUT_SECONDS * 1000
  ).toISOString();
  const reason = `Connection lost or browser closed (no heartbeat for ${HEARTBEAT_TIMEOUT_SECONDS}s)`;

  // Atomically flip active stale students -> disqualified and return affected rows
  const { data: timedOutStudents, error } = await supabase
    .from("students")
    .update({
      status: "disqualified",
      disqualification_reason: reason,
      disqualified_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq("status", "active")
    .lt("last_heartbeat", cutoffIso)
    .select("id, roll_number");

  if (error || !timedOutStudents || timedOutStudents.length === 0) {
    return 0;
  }

  const violationRows = timedOutStudents.map((s) => ({
    student_id: s.id,
    roll_number: s.roll_number,
    violation_type: "heartbeat_timeout",
    reason,
    action_taken: "disqualified",
  }));

  await supabase.from("violations").insert(violationRows);
  return timedOutStudents.length;
}

/**
 * Records an anti-cheat violation for a student and applies the 5-warning policy:
 *
 * - Immediate DQ triggers:
 *   - heartbeat_timeout (offline / browser closed for 20s)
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
