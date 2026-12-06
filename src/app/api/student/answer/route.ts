import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getAuthenticatedStudent } from "@/lib/auth";
import { enforceHeartbeatTimeouts, getEventState } from "@/lib/anticheat";
import {
  calculateSpeedBonus,
  computeRemainingSeconds,
  isCodeFixAccepted,
} from "@/lib/answerChecker";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const questionId =
      typeof body.questionId === "string" ? body.questionId : "";
    const submittedAnswer =
      typeof body.answer === "string" ? body.answer : "";

    if (!questionId || !submittedAnswer.trim()) {
      return NextResponse.json(
        { error: "INVALID_INPUT", message: "Please enter an answer before submitting." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const student = await getAuthenticatedStudent(supabase);
    if (!student) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "Session expired." },
        { status: 401 }
      );
    }

    const eventState = await getEventState(supabase);
    await enforceHeartbeatTimeouts(supabase, eventState);

    // Re-fetch student to enforce database disqualification state on every API call
    const { data: freshStudent } = await supabase
      .from("students")
      .select("*")
      .eq("id", student.id)
      .single();

    if (!freshStudent || freshStudent.status === "disqualified") {
      return NextResponse.json(
        {
          error: "DISQUALIFIED",
          reason:
            freshStudent?.disqualification_reason ||
            "Disqualified from event.",
          message: `You were disqualified: ${
            freshStudent?.disqualification_reason || "Disqualified from event."
          }`,
        },
        { status: 403 }
      );
    }

    if (!freshStudent.rules_accepted) {
      return NextResponse.json(
        { error: "RULES_NOT_ACCEPTED", message: "Accept the event rules first." },
        { status: 403 }
      );
    }

    if (eventState.status !== "running") {
      return NextResponse.json(
        {
          error: "EVENT_NOT_RUNNING",
          message: `Submissions are closed while event is ${eventState.status}.`,
        },
        { status: 400 }
      );
    }

    const nowMs = Date.now();
    if (computeRemainingSeconds(eventState, nowMs) <= 0) {
      return NextResponse.json(
        {
          error: "TIME_EXPIRED",
          message: "Round timer has expired. Submissions are closed.",
        },
        { status: 400 }
      );
    }

    // Refresh heartbeat on active submission
    await supabase
      .from("students")
      .update({
        last_heartbeat: new Date(nowMs).toISOString(),
        updated_at: new Date(nowMs).toISOString(),
      })
      .eq("id", freshStudent.id);

    // Fetch question (server-only, includes buggy_code and accepted_answers)
    const { data: question, error: qError } = await supabase
      .from("questions")
      .select(
        "id, round_number, buggy_code, accepted_answers, points, max_speed_bonus"
      )
      .eq("id", questionId)
      .maybeSingle();

    if (qError || !question) {
      return NextResponse.json(
        { error: "NOT_FOUND", message: "Question not found." },
        { status: 404 }
      );
    }

    if (question.round_number !== eventState.current_round) {
      return NextResponse.json(
        {
          error: "WRONG_ROUND",
          message: "This question does not belong to the active round.",
        },
        { status: 400 }
      );
    }

    // Check existing answer row
    const { data: existingAnswer } = await supabase
      .from("answers")
      .select("*")
      .eq("student_id", freshStudent.id)
      .eq("question_id", question.id)
      .maybeSingle();

    if (existingAnswer?.is_correct) {
      return NextResponse.json(
        {
          error: "ALREADY_SOLVED",
          message: "You have already solved this question.",
        },
        { status: 400 }
      );
    }

    const acceptedList = Array.isArray(question.accepted_answers)
      ? question.accepted_answers.map(String)
      : [];

    const { accepted: correct, summaryAnswer } = isCodeFixAccepted(
      submittedAnswer,
      question.buggy_code,
      acceptedList
    );
    const nextAttempts = (existingAnswer?.attempts ?? 0) + 1;
    const nowIso = new Date(nowMs).toISOString();

    if (correct) {
      const { speedBonus, timeTakenSeconds } = calculateSpeedBonus(
        question.max_speed_bonus,
        eventState,
        nowMs
      );

      const { error: upsertErr } = await supabase.from("answers").upsert(
        {
          student_id: freshStudent.id,
          question_id: question.id,
          round_number: question.round_number,
          submitted_answer: summaryAnswer,
          is_correct: true,
          points_awarded: question.points,
          speed_bonus_awarded: speedBonus,
          time_taken_seconds: timeTakenSeconds,
          attempts: nextAttempts,
          submitted_at: nowIso,
        },
        { onConflict: "student_id,question_id" }
      );

      if (upsertErr) {
        return NextResponse.json(
          { error: "DB_ERROR", message: upsertErr.message },
          { status: 500 }
        );
      }

      // Recompute authoritative total score & total time from all solved answers
      const { data: solvedRows } = await supabase
        .from("answers")
        .select("points_awarded, speed_bonus_awarded, time_taken_seconds")
        .eq("student_id", freshStudent.id)
        .eq("is_correct", true);

      const totalScore = (solvedRows ?? []).reduce(
        (acc, row) => acc + row.points_awarded + row.speed_bonus_awarded,
        0
      );
      const totalTime = (solvedRows ?? []).reduce(
        (acc, row) => acc + row.time_taken_seconds,
        0
      );

      await supabase
        .from("students")
        .update({
          score: totalScore,
          total_time_seconds: totalTime,
          updated_at: nowIso,
        })
        .eq("id", freshStudent.id);

      return NextResponse.json({
        isCorrect: true,
        pointsAwarded: question.points,
        speedBonusAwarded: speedBonus,
        timeTakenSeconds,
        attempts: nextAttempts,
        newScore: totalScore,
        message: `Correct! +${question.points} pts (+${speedBonus} bonus)`,
      });
    }

    // Incorrect answer — record attempt so student can retry
    await supabase.from("answers").upsert(
      {
        student_id: freshStudent.id,
        question_id: question.id,
        round_number: question.round_number,
        submitted_answer: submittedAnswer.trim(),
        is_correct: false,
        points_awarded: 0,
        speed_bonus_awarded: 0,
        time_taken_seconds: 0,
        attempts: nextAttempts,
        submitted_at: nowIso,
      },
      { onConflict: "student_id,question_id" }
    );

    return NextResponse.json({
      isCorrect: false,
      pointsAwarded: 0,
      speedBonusAwarded: 0,
      attempts: nextAttempts,
      newScore: freshStudent.score,
      message: "Incorrect. Try again.",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
