export type EventStatus = "waiting" | "running" | "paused" | "ended";

export type StudentStatus = "active" | "disqualified";

export type ViolationAction = "warning" | "disqualified" | "reinstated";

export type ViolationType =
  | "tab_switch"
  | "window_blur"
  | "fullscreen_exit"
  | "heartbeat_timeout"
  | "tab_closed"
  | "paste_attempt"
  | "copy_attempt"
  | "cut_attempt"
  | "context_menu"
  | "devtools_shortcut"
  | "admin_manual";

export interface EventState {
  id: number;
  event_title: string;
  status: EventStatus;
  current_round: number;
  round_duration_seconds: number;
  level_durations?: Record<string, number>;
  round_started_at: string | null;
  round_ends_at: string | null;
  paused_remaining_seconds: number | null;
  leaderboard_visible: boolean;
  updated_at: string;
}

export interface AvailableLevelSummary {
  level: number;
  questionCount: number;
  durationSeconds: number;
}

export interface StudentRecord {
  id: string;
  name: string;
  roll_number: string;
  team_name: string | null;
  session_token: string | null;
  rules_accepted: boolean;
  status: StudentStatus;
  disqualification_reason: string | null;
  disqualified_at: string | null;
  warning_count: number;
  score: number;
  total_time_seconds: number;
  last_heartbeat: string;
  created_at: string;
  updated_at: string;
}

/**
 * Public question shape returned to student clients.
 * accepted_answers is intentionally omitted so it can never leak to the browser.
 */
export interface QuestionPublic {
  id: string;
  round_number: number;
  order_index: number;
  title: string;
  language: string;
  buggy_code: string;
  description?: string;
  expected_output: string;
  points: number;
  max_speed_bonus: number;
  time_limit_seconds: number;
}

export interface QuestionAdmin extends QuestionPublic {
  accepted_answers: string[];
  created_at: string;
  updated_at: string;
}

export interface StudentAnswerSummary {
  question_id: string;
  submitted_answer: string;
  is_correct: boolean;
  points_awarded: number;
  speed_bonus_awarded: number;
  time_taken_seconds: number;
  attempts: number;
  submitted_at: string;
}

export interface ViolationRecord {
  id: string;
  student_id: string;
  roll_number: string;
  violation_type: string;
  reason: string;
  action_taken: ViolationAction;
  created_at: string;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  roll_number: string;
  name: string;
  team_name: string | null;
  status: StudentStatus;
  correct_answers: number;
  score: number;
  total_time_seconds: number;
}
