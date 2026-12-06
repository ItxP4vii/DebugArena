import type { SupabaseClient } from "@supabase/supabase-js";
import type { StudentStatus } from "./types";

export interface RankableStudent {
  id: string;
  status: StudentStatus;
  score: number;
  total_time_seconds: number;
  created_at: string;
  correct_answers: number;
}

/**
 * Fetches count of solved (is_correct = true) answers per student_id.
 */
export async function fetchSolvedCountMap(
  supabase: SupabaseClient
): Promise<Record<string, number>> {
  const { data } = await supabase
    .from("answers")
    .select("student_id")
    .eq("is_correct", true);

  const map: Record<string, number> = {};
  for (const row of data ?? []) {
    map[row.student_id] = (map[row.student_id] ?? 0) + 1;
  }
  return map;
}

/**
 * Sorts participants on the leaderboard by:
 * 1. Active status first (disqualified students placed below active ones)
 * 2. Correct answers count (descending)
 * 3. Total time in seconds (ascending)
 * 4. Points / score (descending)
 * 5. Registration timestamp (ascending tie-breaker)
 */
export function sortRankedStudents<T extends RankableStudent>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === "active" ? -1 : 1;
    }
    if (b.correct_answers !== a.correct_answers) {
      return b.correct_answers - a.correct_answers;
    }
    if (a.total_time_seconds !== b.total_time_seconds) {
      return a.total_time_seconds - b.total_time_seconds;
    }
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });
}
