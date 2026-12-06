import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  createAdminSessionToken,
  setAdminCookie,
  verifyAdminPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const password = typeof body.password === "string" ? body.password : "";

    let storedHash: string | null = null;
    try {
      const supabase = getSupabaseAdmin();
      const { data } = await supabase
        .from("event_state")
        .select("admin_password_hash")
        .eq("id", 1)
        .maybeSingle();
      if (data && typeof data.admin_password_hash === "string") {
        storedHash = data.admin_password_hash;
      }
    } catch {
      // Fallback to ADMIN_PASSWORD env var if column is not added yet
    }

    const result = verifyAdminPassword(password, storedHash);
    if (result.misconfigured) {
      return NextResponse.json(
        { error: "ADMIN_PASSWORD is not configured on the server." },
        { status: 500 }
      );
    }

    if (!result.valid) {
      return NextResponse.json(
        { error: "Invalid admin password." },
        { status: 401 }
      );
    }

    const token = createAdminSessionToken();
    const res = NextResponse.json({ authenticated: true });
    setAdminCookie(res, token);
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}
