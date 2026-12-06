import crypto from "crypto";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventState, StudentRecord } from "./types";

export const STUDENT_COOKIE_NAME = "dbg_student_session";
export const ADMIN_COOKIE_NAME = "dbg_admin_session";

export function normalizeRollNumber(roll: string): string {
  return roll.trim().toUpperCase().replace(/\s+/g, "");
}

/**
 * Hashes an admin password using random 16-byte salt + scrypt.
 */
export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verifies a password against DB-stored scrypt hash if present,
 * otherwise falls back to process.env.ADMIN_PASSWORD.
 */
export function verifyAdminPassword(
  password: string,
  storedHash?: string | null
): { valid: boolean; misconfigured?: boolean } {
  if (storedHash && storedHash.startsWith("scrypt:")) {
    const parts = storedHash.split(":");
    if (parts.length !== 3) return { valid: false };
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (derived.length !== expectedBuf.length) return { valid: false };
    return { valid: crypto.timingSafeEqual(derived, expectedBuf) };
  }

  const envPassword = process.env.ADMIN_PASSWORD;
  if (!envPassword) {
    return { valid: false, misconfigured: true };
  }

  const providedHash = crypto.createHash("sha256").update(password).digest();
  const expectedHash = crypto.createHash("sha256").update(envPassword).digest();
  return { valid: crypto.timingSafeEqual(providedHash, expectedHash) };
}

/**
 * Strips sensitive columns (e.g. admin_password_hash) from event_state
 * before returning it in any API response.
 */
export function sanitizeEventState(
  raw: EventState & { admin_password_hash?: string | null }
): EventState {
  const { admin_password_hash: _ignored, ...safeState } = raw;
  void _ignored;
  return {
    ...safeState,
    level_durations: safeState.level_durations ?? {},
  };
}

/**
 * Resolves the configured duration for a specific level, falling back to
 * round_duration_seconds when no per-level duration is set.
 */
export function getLevelDurationSeconds(
  eventState: Pick<EventState, "round_duration_seconds" | "level_durations">,
  levelNumber: number
): number {
  const custom = eventState.level_durations?.[String(levelNumber)];
  if (typeof custom === "number" && Number.isFinite(custom) && custom > 0) {
    return Math.round(custom);
  }
  return eventState.round_duration_seconds;
}

function getSigningSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    `${process.env.ADMIN_PASSWORD || "fallback"}-${process.env.SUPABASE_SERVICE_ROLE_KEY || "secret"}`
  );
}

/**
 * Creates an HMAC-SHA256 signed admin session token.
 * Stateless across Vercel serverless invocations.
 */
export function createAdminSessionToken(): string {
  const issuedAt = Date.now().toString();
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`admin:${issuedAt}`)
    .digest("hex");
  return `${issuedAt}.${sig}`;
}

export function verifyAdminSessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [issuedAt, providedSig] = parts;
  const ageMs = Date.now() - Number(issuedAt);
  // Expire admin cookie after 24 hours
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > 24 * 60 * 60 * 1000) {
    return false;
  }

  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`admin:${issuedAt}`)
    .digest("hex");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function isAdminAuthenticated(): boolean {
  const cookieStore = cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(token);
}

function isHttpsRequest(): boolean {
  try {
    const proto = headers().get("x-forwarded-proto");
    if (proto) return proto.split(",")[0].trim() === "https";
  } catch {
    // Ignore outside request context
  }
  return process.env.VERCEL === "1";
}

export function setAdminCookie(res: NextResponse, token: string): void {
  res.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(),
    path: "/",
    maxAge: 60 * 60 * 24, // 24h
  });
}

export function clearAdminCookie(res: NextResponse): void {
  res.cookies.set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(),
    path: "/",
    maxAge: 0,
  });
}

export function setStudentCookie(res: NextResponse, sessionToken: string): void {
  res.cookies.set(STUDENT_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(),
    path: "/",
    maxAge: 60 * 60 * 12, // 12h
  });
}

export function clearStudentCookie(res: NextResponse): void {
  res.cookies.set(STUDENT_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(),
    path: "/",
    maxAge: 0,
  });
}

/**
 * Resolves the authenticated student from the HTTP-only cookie (or fallback token).
 * Returns null if missing or if the admin reset the student's session_token.
 */
export async function getAuthenticatedStudent(
  supabase: SupabaseClient,
  fallbackToken?: string
): Promise<StudentRecord | null> {
  const cookieStore = cookies();
  const token = cookieStore.get(STUDENT_COOKIE_NAME)?.value || fallbackToken;
  if (!token) return null;

  const { data, error } = await supabase
    .from("students")
    .select("*")
    .eq("session_token", token)
    .maybeSingle();

  if (error || !data) return null;
  return data as StudentRecord;
}
