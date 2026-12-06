import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  normalizeRollNumber,
  sanitizeEventState,
  setStudentCookie,
  STUDENT_COOKIE_NAME,
} from "@/lib/auth";
import { enforceHeartbeatTimeouts, getEventState } from "@/lib/anticheat";
import { computeRemainingSeconds } from "@/lib/answerChecker";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const rawRoll =
      typeof body.rollNumber === "string" ? body.rollNumber : "";
    const teamName =
      typeof body.teamName === "string" && body.teamName.trim()
        ? body.teamName.trim()
        : null;

    const rollNumber = normalizeRollNumber(rawRoll);

    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: "INVALID_INPUT", message: "Please enter your full name." },
        { status: 400 }
      );
    }

    if (!rollNumber || rollNumber.length < 2) {
      return NextResponse.json(
        { error: "INVALID_INPUT", message: "Please enter a valid roll number." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const rawEventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, rawEventState);
    const eventState = sanitizeEventState(rawEventState);

    const cookieToken = cookies().get(STUDENT_COOKIE_NAME)?.value;
    const nowIso = new Date().toISOString();

    const { data: existing, error: fetchError } = await supabase
      .from("students")
      .select("*")
      .eq("roll_number", rollNumber)
      .maybeSingle();

    if (fetchError) {
      return NextResponse.json(
        { error: "DB_ERROR", message: fetchError.message },
        { status: 500 }
      );
    }

    if (existing) {
      // Disqualified roll numbers cannot log back in unless reinstated by admin
      if (existing.status === "disqualified") {
        return NextResponse.json(
          {
            error: "DISQUALIFIED",
            reason:
              existing.disqualification_reason || "Rule violation detected.",
            message: `Disqualified: ${
              existing.disqualification_reason || "Rule violation."
            } Goodbye, you can leave.`,
          },
          { status: 403 }
        );
      }

      // Single active session check per roll number
      if (existing.session_token) {
        if (cookieToken && cookieToken === existing.session_token) {
          // Same browser session resuming (e.g. after refresh)
          const { data: refreshed } = await supabase
            .from("students")
            .update({
              last_heartbeat: nowIso,
              updated_at: nowIso,
            })
            .eq("id", existing.id)
            .select("*")
            .single();

          const res = NextResponse.json({
            student: refreshed ?? existing,
            eventState: {
              ...eventState,
              remainingSeconds: computeRemainingSeconds(eventState),
              serverTime: nowIso,
            },
          });
          setStudentCookie(res, existing.session_token);
          return res;
        }

        // Reject second login attempt from another browser/device
        return NextResponse.json(
          {
            error: "SESSION_ACTIVE",
            message: `Roll ${rollNumber} is already logged in. Ask admin to reset session.`,
          },
          { status: 409 }
        );
      }

      // Admin cleared session_token -> allow fresh login for this student
      const newToken = crypto.randomUUID();
      const { data: updated, error: updateErr } = await supabase
        .from("students")
        .update({
          name,
          team_name: teamName ?? existing.team_name,
          session_token: newToken,
          last_heartbeat: nowIso,
          updated_at: nowIso,
        })
        .eq("id", existing.id)
        .select("*")
        .single();

      if (updateErr || !updated) {
        return NextResponse.json(
          { error: "DB_ERROR", message: updateErr?.message || "Update failed" },
          { status: 500 }
        );
      }

      const res = NextResponse.json({
        student: updated,
        eventState: {
          ...eventState,
          remainingSeconds: computeRemainingSeconds(eventState),
          serverTime: nowIso,
        },
      });
      setStudentCookie(res, newToken);
      return res;
    }

    // New participant registration
    const sessionToken = crypto.randomUUID();
    const { data: created, error: insertErr } = await supabase
      .from("students")
      .insert({
        name,
        roll_number: rollNumber,
        team_name: teamName,
        session_token: sessionToken,
        rules_accepted: false,
        status: "active",
        last_heartbeat: nowIso,
      })
      .select("*")
      .single();

    if (insertErr || !created) {
      return NextResponse.json(
        { error: "DB_ERROR", message: insertErr?.message || "Login failed" },
        { status: 500 }
      );
    }

    const res = NextResponse.json(
      {
        student: created,
        eventState: {
          ...eventState,
          remainingSeconds: computeRemainingSeconds(eventState),
          serverTime: nowIso,
        },
      },
      { status: 201 }
    );
    setStudentCookie(res, sessionToken);
    return res;
  } catch (err) {
    return NextResponse.json(
      {
        error: "SERVER_ERROR",
        message: err instanceof Error ? err.message : "Unexpected error",
      },
      { status: 500 }
    );
  }
}
