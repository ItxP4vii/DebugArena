import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isAdminAuthenticated } from "@/lib/auth";

export const dynamic = "force-dynamic";

function parseAcceptedAnswers(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof input === "string") {
    return input
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

export async function GET() {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("questions")
    .select("*")
    .order("round_number", { ascending: true })
    .order("order_index", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ questions: data ?? [] });
}

export async function POST(req: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const acceptedAnswers = parseAcceptedAnswers(body.accepted_answers);

    if (
      !body.title?.trim() ||
      !body.buggy_code?.trim() ||
      acceptedAnswers.length === 0
    ) {
      return NextResponse.json(
        {
          error:
            "Title, buggy code, and at least one accepted answer are required.",
        },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("questions")
      .insert({
        title: String(body.title).trim(),
        language: String(body.language || "python").trim(),
        buggy_code: String(body.buggy_code),
        description: String(body.description ?? "").trim(),
        expected_output: String(body.expected_output || "").trim(),
        accepted_answers: acceptedAnswers,
        points: Math.max(0, Number(body.points ?? 100)),
        max_speed_bonus: Math.max(0, Number(body.max_speed_bonus ?? 50)),
        round_number: Math.max(1, Number(body.round_number ?? 1)),
        order_index: Number(body.order_index ?? 1),
        time_limit_seconds: Math.max(10, Number(body.time_limit_seconds ?? 300)),
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ question: data }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) {
      return NextResponse.json({ error: "Question id required." }, { status: 400 });
    }

    const acceptedAnswers = parseAcceptedAnswers(body.accepted_answers);
    if (
      !body.title?.trim() ||
      !body.buggy_code?.trim() ||
      acceptedAnswers.length === 0
    ) {
      return NextResponse.json(
        {
          error:
            "Title, buggy code, and at least one accepted answer are required.",
        },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("questions")
      .update({
        title: String(body.title).trim(),
        language: String(body.language || "python").trim(),
        buggy_code: String(body.buggy_code),
        description: String(body.description ?? "").trim(),
        expected_output: String(body.expected_output || "").trim(),
        accepted_answers: acceptedAnswers,
        points: Math.max(0, Number(body.points ?? 100)),
        max_speed_bonus: Math.max(0, Number(body.max_speed_bonus ?? 50)),
        round_number: Math.max(1, Number(body.round_number ?? 1)),
        order_index: Number(body.order_index ?? 1),
        time_limit_seconds: Math.max(10, Number(body.time_limit_seconds ?? 300)),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ question: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Question id required." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("questions").delete().eq("id", id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
