import type { EventState } from "./types";

/**
 * Normalizes student and accepted answers for fair, deterministic comparison:
 * - Converts CRLF to LF
 * - Trims leading/trailing whitespace on each line
 * - Collapses consecutive spaces/tabs into a single space
 * - Drops empty lines
 * - Lowercases everything
 */
export function normalizeAnswer(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim().replace(/[ \t]+/g, " "))
    .filter((line) => line.length > 0)
    .join("\n")
    .toLowerCase();
}

/**
 * Single-line collapsed variant so multi-line vs single-line spacing differences
 * still match when appropriate.
 */
export function normalizeCollapsed(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Checks whether a student's submitted answer matches ANY of the accepted answers.
 * Does NOT execute student code.
 */
export function isAnswerAccepted(
  submitted: string,
  acceptedAnswers: string[]
): boolean {
  const normSubmitted = normalizeAnswer(submitted);
  if (!normSubmitted) return false;

  const collapsedSubmitted = normalizeCollapsed(submitted);

  return acceptedAnswers.some((accepted) => {
    const normAccepted = normalizeAnswer(accepted);
    if (!normAccepted) return false;
    return (
      normSubmitted === normAccepted ||
      collapsedSubmitted === normalizeCollapsed(accepted)
    );
  });
}

function toNormalizedLines(raw: string): string[] {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim().replace(/[ \t]+/g, " "))
    .filter((line) => line.length > 0);
}

/**
 * Extracts the changed line(s) when a student edits the buggy code in-place
 * inside the code editor, by stripping identical prefix and suffix lines.
 */
export function extractChangedLines(
  submittedCode: string,
  buggyCode: string
): string[] {
  const buggyLines = toNormalizedLines(buggyCode);
  const subLines = toNormalizedLines(submittedCode);

  let prefix = 0;
  while (
    prefix < buggyLines.length &&
    prefix < subLines.length &&
    buggyLines[prefix].toLowerCase() === subLines[prefix].toLowerCase()
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < buggyLines.length - prefix &&
    suffix < subLines.length - prefix &&
    buggyLines[buggyLines.length - 1 - suffix].toLowerCase() ===
      subLines[subLines.length - 1 - suffix].toLowerCase()
  ) {
    suffix++;
  }

  return subLines.slice(prefix, subLines.length - suffix);
}

/**
 * Verifies an in-editor code fix against accepted_answers without executing
 * student code on the server:
 * 1. Checks if the full submission matches any accepted answer.
 * 2. Extracts only the modified lines relative to buggy_code and checks those
 *    against accepted_answers (rejects unedited buggy code or hardcoded prints).
 */
export function isCodeFixAccepted(
  submittedCode: string,
  buggyCode: string,
  acceptedAnswers: string[]
): { accepted: boolean; summaryAnswer: string } {
  const changed = extractChangedLines(submittedCode, buggyCode);
  const summaryAnswer =
    changed.length > 0 ? changed.join("\n") : submittedCode.trim();

  if (isAnswerAccepted(submittedCode, acceptedAnswers)) {
    return { accepted: true, summaryAnswer };
  }

  // Unedited buggy code cannot pass
  if (changed.length === 0) {
    return { accepted: false, summaryAnswer };
  }

  if (isAnswerAccepted(changed.join("\n"), acceptedAnswers)) {
    return { accepted: true, summaryAnswer };
  }

  return { accepted: false, summaryAnswer };
}

/**
 * Computes remaining seconds from the server-authoritative round_ends_at timestamp.
 * Refreshing the browser cannot alter this value.
 */
export function computeRemainingSeconds(
  eventState: EventState,
  nowMs: number = Date.now()
): number {
  if (eventState.status === "waiting") {
    return eventState.round_duration_seconds;
  }
  if (eventState.status === "paused") {
    return Math.max(0, eventState.paused_remaining_seconds ?? 0);
  }
  if (eventState.status === "ended" || !eventState.round_ends_at) {
    return 0;
  }

  const endMs = new Date(eventState.round_ends_at).getTime();
  return Math.max(0, Math.floor((endMs - nowMs) / 1000));
}

/**
 * Calculates speed bonus proportionally from remaining round time:
 * - Answering immediately awards ~100% of max_speed_bonus
 * - Answering at 0s remaining awards 0 speed bonus
 */
export function calculateSpeedBonus(
  maxSpeedBonus: number,
  eventState: EventState,
  nowMs: number = Date.now()
): { speedBonus: number; timeTakenSeconds: number } {
  const remainingSeconds = computeRemainingSeconds(eventState, nowMs);
  const duration = Math.max(1, eventState.round_duration_seconds);
  const ratio = Math.min(1, Math.max(0, remainingSeconds / duration));
  const speedBonus = Math.round(maxSpeedBonus * ratio);
  const timeTakenSeconds = Math.max(1, duration - remainingSeconds);

  return { speedBonus, timeTakenSeconds };
}
