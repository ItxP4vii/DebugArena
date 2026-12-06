import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  createAdminSessionToken,
  hashAdminPassword,
  isAdminAuthenticated,
  setAdminCookie,
  verifyAdminPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isAdminAuthenticated()) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";

    if (!currentPassword) {
      return NextResponse.json(
        { error: "Please enter your current admin password." },
        { status: 400 }
      );
    }

    if (newPassword.trim().length < 4) {
      return NextResponse.json(
        { error: "New password must be at least 4 characters." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: stateRow, error: fetchErr } = await supabase
      .from("event_state")
      .select("admin_password_hash")
      .eq("id", 1)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json(
        {
          error:
            "Missing admin_password_hash column in event_state. Run the ALTER TABLE SQL migration in Supabase first.",
        },
        { status: 400 }
      );
    }

    const check = verifyAdminPassword(
      currentPassword,
      stateRow?.admin_password_hash
    );

    if (!check.valid) {
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 403 }
      );
    }

    const newHash = hashAdminPassword(newPassword);
    const { error: updateErr } = await supabase
      .from("event_state")
      .update({
        admin_password_hash: newHash,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    const res = NextResponse.json({
      updated: true,
      message: "Admin password updated successfully.",
    });
    setAdminCookie(res, createAdminSessionToken());
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
