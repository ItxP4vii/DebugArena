import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  getLevelDurationSeconds,
  isAdminAuthenticated,
  sanitizeEventState,
} from "@/lib/auth";
import { getEventState } from "@/lib/anticheat";
import { computeRemainingSeconds } from "@/lib/answerChecker";

export const dynamic = "force-dynamic";

function sanitizeLevelDurations(
  input: unknown,
  existing: Record<string, number> = {}
): Record<string, number> {
  const result: Record<string, number> = { ...existing };
  if (!input || typeof input !== "object") return result;

  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    const lvl = Number(key);
    const sec = Number(val);
    if (Number.isInteger(lvl) && lvl >= 1 && Number.isFinite(sec) && sec >= 10) {
      result[String(lvl)] = Math.round(sec);
    }
  }
  return result;
}

export async function POST(req: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const action = typeof body.action === "string" ? body.action : "";
    const supabase = getSupabaseAdmin();
    const eventState = await getEventState(supabase);
    const now = new Date();
    const nowIso = now.toISOString();

    const defaultDurationSeconds =
      typeof body.roundDurationSeconds === "number" &&
      body.roundDurationSeconds > 0
        ? Math.round(body.roundDurationSeconds)
        : eventState.round_duration_seconds;

    if (action === "start" || action === "start_level") {
      const roundNumber =
        typeof body.roundNumber === "number" && body.roundNumber >= 1
          ? Math.round(body.roundNumber)
          : eventState.current_round;

      // Use explicit override if provided, else per-level configured duration, else default
      const levelDuration =
        typeof body.levelDurationSeconds === "number" &&
        body.levelDurationSeconds >= 10
          ? Math.round(body.levelDurationSeconds)
          : getLevelDurationSeconds(eventState, roundNumber);

      const endsAt = new Date(
        now.getTime() + levelDuration * 1000
      ).toISOString();

      // Refresh active students' heartbeats so nobody times out on level start
      await supabase
        .from("students")
        .update({ last_heartbeat: nowIso, updated_at: nowIso })
        .eq("status", "active");

      const { data, error } = await supabase
        .from("event_state")
        .update({
          status: "running",
          current_round: roundNumber,
          round_duration_seconds: levelDuration,
          round_started_at: nowIso,
          round_ends_at: endsAt,
          paused_remaining_seconds: null,
          updated_at: nowIso,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    if (action === "pause") {
      const remaining = computeRemainingSeconds(eventState, now.getTime());
      const { data, error } = await supabase
        .from("event_state")
        .update({
          status: "paused",
          paused_remaining_seconds: remaining,
          updated_at: nowIso,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    if (action === "resume") {
      const remaining = Math.max(
        1,
        eventState.paused_remaining_seconds ?? eventState.round_duration_seconds
      );
      const endsAt = new Date(now.getTime() + remaining * 1000).toISOString();

      await supabase
        .from("students")
        .update({ last_heartbeat: nowIso, updated_at: nowIso })
        .eq("status", "active");

      const { data, error } = await supabase
        .from("event_state")
        .update({
          status: "running",
          round_ends_at: endsAt,
          paused_remaining_seconds: null,
          updated_at: nowIso,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    if (action === "next_round") {
      const nextRound =
        typeof body.roundNumber === "number" && body.roundNumber >= 1
          ? Math.round(body.roundNumber)
          : eventState.current_round + 1;
      const levelDuration = getLevelDurationSeconds(eventState, nextRound);
      const endsAt = new Date(
        now.getTime() + levelDuration * 1000
      ).toISOString();

      await supabase
        .from("students")
        .update({ last_heartbeat: nowIso, updated_at: nowIso })
        .eq("status", "active");

      const { data, error } = await supabase
        .from("event_state")
        .update({
          status: "running",
          current_round: nextRound,
          round_duration_seconds: levelDuration,
          round_started_at: nowIso,
          round_ends_at: endsAt,
          paused_remaining_seconds: null,
          updated_at: nowIso,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    if (action === "end") {
      const { data, error } = await supabase
        .from("event_state")
        .update({
          status: "ended",
          round_ends_at: nowIso,
          paused_remaining_seconds: 0,
          updated_at: nowIso,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    if (action === "reset_lobby") {
      const level1Duration = getLevelDurationSeconds(
        {
          round_duration_seconds: defaultDurationSeconds,
          level_durations: eventState.level_durations,
        },
        1
      );
      const { data, error } = await supabase
        .from("event_state")
        .update({
          status: "waiting",
          current_round: 1,
          round_duration_seconds: level1Duration,
          round_started_at: null,
          round_ends_at: null,
          paused_remaining_seconds: null,
          updated_at: nowIso,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    if (action === "toggle_leaderboard") {
      const nextVisible =
        typeof body.visible === "boolean"
          ? body.visible
          : !eventState.leaderboard_visible;

      const { data, error } = await supabase
        .from("event_state")
        .update({
          leaderboard_visible: nextVisible,
          updated_at: nowIso,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    if (action === "set_level_duration") {
      const levelNumber = Math.max(1, Math.round(Number(body.levelNumber ?? 1)));
      const levelDuration = Math.max(
        10,
        Math.round(Number(body.durationSeconds ?? defaultDurationSeconds))
      );

      const nextDurations = sanitizeLevelDurations(
        { [String(levelNumber)]: levelDuration },
        eventState.level_durations ?? {}
      );

      const { data, error } = await supabase
        .from("event_state")
        .update({
          level_durations: nextDurations,
          updated_at: nowIso,
        })
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json(
          {
            error:
              error.message.includes("level_durations")
                ? "Missing level_durations column in event_state. Run the ALTER TABLE SQL migration in Supabase."
                : error.message,
          },
          { status: 500 }
        );
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    if (action === "update_settings") {
      const title =
        typeof body.eventTitle === "string" && body.eventTitle.trim()
          ? body.eventTitle.trim()
          : eventState.event_title;

      const updateFields: Record<string, unknown> = {
        event_title: title,
        round_duration_seconds: defaultDurationSeconds,
        updated_at: nowIso,
      };

      if (body.levelDurations && typeof body.levelDurations === "object") {
        updateFields.level_durations = sanitizeLevelDurations(
          body.levelDurations,
          eventState.level_durations ?? {}
        );
      }

      const { data, error } = await supabase
        .from("event_state")
        .update(updateFields)
        .eq("id", 1)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ eventState: sanitizeEventState(data) });
    }

    return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
