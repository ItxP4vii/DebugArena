"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  LogOut,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  SkipForward,
  Square,
  Trash2,
  UserCheck,
  Users,
  FileCode2,
} from "lucide-react";
import CountdownTimer from "@/components/CountdownTimer";
import type {
  EventState,
  QuestionAdmin,
  StudentRecord,
  ViolationRecord,
} from "@/lib/types";

interface AdminStudentRow extends StudentRecord {
  solved_count: number;
  has_active_session: boolean;
}

interface AdminEventState extends EventState {
  remainingSeconds?: number;
  serverTime?: string;
}

interface QuestionFormState {
  id?: string;
  title: string;
  round_number: number;
  order_index: number;
  language: string;
  buggy_code: string;
  description: string;
  expected_output: string;
  accepted_answers_text: string;
  points: number;
  max_speed_bonus: number;
  time_limit_seconds: number;
}

const EMPTY_QUESTION_FORM: QuestionFormState = {
  title: "",
  round_number: 1,
  order_index: 1,
  language: "python",
  buggy_code: "",
  description: "",
  expected_output: "",
  accepted_answers_text: "",
  points: 100,
  max_speed_bonus: 50,
  time_limit_seconds: 180,
};

function formatAgo(iso: string): string {
  const diffSec = Math.max(
    0,
    Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  );
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export default function AdminPage() {
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [eventState, setEventState] = useState<AdminEventState | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [students, setStudents] = useState<AdminStudentRow[]>([]);
  const [questions, setQuestions] = useState<QuestionAdmin[]>([]);
  const [violations, setViolations] = useState<ViolationRecord[]>([]);

  const [activeTab, setActiveTab] = useState<
    "students" | "participants" | "questions" | "violations" | "settings"
  >("students");
  const [studentSearch, setStudentSearch] = useState("");
  const [studentFilter, setStudentFilter] = useState<
    "all" | "logged_in" | "disqualified"
  >("all");

  // Event settings & per-level timing inputs
  const [durationSecondsInput, setDurationSecondsInput] = useState<number>(600);
  const [eventTitleInput, setEventTitleInput] = useState<string>(
    "College Debugging Challenge"
  );
  const [levelDurationsInput, setLevelDurationsInput] = useState<
    Record<string, number>
  >({});
  const settingsInitializedRef = useRef(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Admin password change state
  const [currentPwInput, setCurrentPwInput] = useState("");
  const [newPwInput, setNewPwInput] = useState("");
  const [confirmPwInput, setConfirmPwInput] = useState("");
  const [pwFeedback, setPwFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  // Question editor modal
  const [showQuestionModal, setShowQuestionModal] = useState(false);
  const [questionForm, setQuestionForm] =
    useState<QuestionFormState>(EMPTY_QUESTION_FORM);
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [savingQuestion, setSavingQuestion] = useState(false);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/dashboard", { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) return;

      const data = await res.json();
      setAuthenticated(true);
      setEventState(data.eventState);
      setStudents(data.students ?? []);
      setQuestions(data.questions ?? []);
      setViolations(data.violations ?? []);

      if (data.eventState?.serverTime) {
        setServerOffsetMs(
          new Date(data.eventState.serverTime).getTime() - Date.now()
        );
      }
      if (data.eventState && !settingsInitializedRef.current) {
        settingsInitializedRef.current = true;
        if (data.eventState.round_duration_seconds) {
          setDurationSecondsInput(data.eventState.round_duration_seconds);
        }
        if (data.eventState.event_title) {
          setEventTitleInput(data.eventState.event_title);
        }
        if (data.eventState.level_durations) {
          setLevelDurationsInput(data.eventState.level_durations);
        }
      }
    } catch {
      // Ignore transient polling error
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  // 5-second short polling on Admin dashboard
  useEffect(() => {
    if (!authenticated) return;
    const id = setInterval(() => {
      fetchDashboard();
    }, 5000);
    return () => clearInterval(id);
  }, [authenticated, fetchDashboard]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "Invalid password.");
        return;
      }
      setPasswordInput("");
      await fetchDashboard();
    } catch {
      setLoginError("Network error logging in.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
  };

  const triggerEventAction = async (
    action: string,
    extra: Record<string, unknown> = {}
  ) => {
    setActionBusy(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/admin/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          roundDurationSeconds: durationSecondsInput,
          eventTitle: eventTitleInput,
          ...extra,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        await fetchDashboard();
        if (data.eventState?.level_durations) {
          setLevelDurationsInput(data.eventState.level_durations);
        }
        setStatusBanner(`Action "${action}" applied.`);
      } else {
        setStatusBanner(data.error || `Failed to run "${action}".`);
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);

    if (newPwInput.trim().length < 4) {
      setPwFeedback({
        type: "error",
        text: "New password must be at least 4 characters.",
      });
      return;
    }

    if (newPwInput !== confirmPwInput) {
      setPwFeedback({
        type: "error",
        text: "New password and confirmation do not match.",
      });
      return;
    }

    setSavingPw(true);
    try {
      const res = await fetch("/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: currentPwInput,
          newPassword: newPwInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPwFeedback({
          type: "error",
          text: data.error || "Failed to update password.",
        });
        return;
      }
      setCurrentPwInput("");
      setNewPwInput("");
      setConfirmPwInput("");
      setPwFeedback({
        type: "success",
        text: data.message || "Admin password updated successfully.",
      });
    } catch {
      setPwFeedback({
        type: "error",
        text: "Network error updating password.",
      });
    } finally {
      setSavingPw(false);
    }
  };

  const handleStudentAction = async (
    studentId: string,
    action: "disqualify" | "reinstate" | "reset_session" | "delete",
    rollNumber: string
  ) => {
    let reason: string | undefined;
    if (action === "disqualify") {
      const input = window.prompt(
        `Enter disqualification reason for ${rollNumber}:`,
        "Manually disqualified by organizer"
      );
      if (input === null) return;
      reason = input;
    } else if (action === "delete") {
      if (!window.confirm(`Delete participant ${rollNumber} and their answers?`)) {
        return;
      }
    }

    const res = await fetch("/api/admin/student", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId, action, reason }),
    });
    if (res.ok) {
      await fetchDashboard();
    }
  };

  const openAddQuestionForLevel = (levelNumber: number) => {
    const levelQuestions = questions.filter(
      (q) => q.round_number === levelNumber
    );
    const nextOrder =
      levelQuestions.reduce((max, q) => Math.max(max, q.order_index), 0) + 1;

    setQuestionForm({
      ...EMPTY_QUESTION_FORM,
      round_number: levelNumber,
      order_index: nextOrder,
    });
    setQuestionError(null);
    setShowQuestionModal(true);
  };

  const handleMoveQuestion = async (
    levelQuestions: QuestionAdmin[],
    index: number,
    direction: -1 | 1
  ) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= levelQuestions.length) return;

    const current = levelQuestions[index];
    const neighbor = levelQuestions[targetIdx];

    const currentOrder = index + 1;
    const neighborOrder = targetIdx + 1;

    await Promise.all([
      fetch("/api/admin/questions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...current,
          order_index: neighborOrder,
        }),
      }),
      fetch("/api/admin/questions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...neighbor,
          order_index: currentOrder,
        }),
      }),
    ]);

    await fetchDashboard();
  };

  const openEditQuestion = (q: QuestionAdmin) => {
    setQuestionForm({
      id: q.id,
      title: q.title,
      round_number: q.round_number,
      order_index: q.order_index,
      language: q.language,
      buggy_code: q.buggy_code,
      description: q.description ?? "",
      expected_output: q.expected_output,
      accepted_answers_text: (q.accepted_answers ?? []).join("\n"),
      points: q.points,
      max_speed_bonus: q.max_speed_bonus,
      time_limit_seconds: q.time_limit_seconds,
    });
    setQuestionError(null);
    setShowQuestionModal(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuestionError(null);
    setSavingQuestion(true);
    try {
      const isEdit = Boolean(questionForm.id);
      const res = await fetch("/api/admin/questions", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: questionForm.id,
          title: questionForm.title,
          round_number: questionForm.round_number,
          order_index: questionForm.order_index,
          language: questionForm.language,
          buggy_code: questionForm.buggy_code,
          description: questionForm.description,
          expected_output: questionForm.expected_output,
          accepted_answers: questionForm.accepted_answers_text,
          points: questionForm.points,
          max_speed_bonus: questionForm.max_speed_bonus,
          time_limit_seconds: questionForm.time_limit_seconds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuestionError(data.error || "Failed to save question.");
        return;
      }
      setShowQuestionModal(false);
      await fetchDashboard();
    } catch {
      setQuestionError("Network error saving question.");
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (id: string, title: string) => {
    if (!window.confirm(`Delete question "${title}"?`)) return;
    const res = await fetch(`/api/admin/questions?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await fetchDashboard();
    }
  };

  const handleDeleteViolation = async (id: string) => {
    const res = await fetch(
      `/api/admin/violations?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setViolations((prev) => prev.filter((v) => v.id !== id));
    }
  };

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f8ff] font-mono text-sm text-blue-700">
        Loading organizer console...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-sky-50 via-[#f4f8ff] to-white px-4">
        <div className="w-full max-w-md rounded-2xl border border-sky-200 bg-white p-6 shadow-xl shadow-blue-900/5 sm:p-8">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-blue-600">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-blue-950">Admin Console</h1>
              <p className="text-xs text-slate-500">
                Enter organizer password to manage the event
              </p>
            </div>
          </div>

          {loginError && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
              {loginError}
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <input
              type="password"
              required
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Admin password"
              className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-blue-500 focus:bg-white"
            />
            <button
              type="submit"
              disabled={loginLoading}
              className="w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
            >
              {loginLoading ? "Verifying..." : "Unlock Admin Panel"}
            </button>
          </form>

          <div className="mt-5 text-center text-xs text-slate-500">
            <Link href="/" className="font-medium text-blue-600 underline hover:text-blue-800">
              Back to Participant Portal
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activeCount = students.filter((s) => s.status === "active").length;
  const dqCount = students.filter((s) => s.status === "disqualified").length;

  const availableLevels = Array.from(
    new Set(
      questions.length > 0
        ? questions.map((q) => Math.max(1, q.round_number || 1))
        : [1]
    )
  ).sort((a, b) => a - b);

  const getConfiguredLevelDuration = (lvl: number): number => {
    const inputVal = levelDurationsInput[String(lvl)];
    if (typeof inputVal === "number" && inputVal >= 10) return inputVal;
    const savedVal = eventState?.level_durations?.[String(lvl)];
    if (typeof savedVal === "number" && savedVal >= 10) return savedVal;
    return durationSecondsInput;
  };

  return (
    <div className="min-h-screen bg-[#f4f8ff] pb-16">
      {/* Header */}
      <header className="border-b border-sky-200 bg-white shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-bold text-blue-950 sm:text-xl">
                DebugArena • Organizer Control Room
              </h1>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase ${
                  eventState?.status === "running"
                    ? "bg-blue-100 text-blue-800"
                    : eventState?.status === "paused"
                      ? "bg-amber-100 text-amber-800"
                      : eventState?.status === "ended"
                        ? "bg-rose-100 text-rose-800"
                        : "bg-sky-100 text-sky-800"
                }`}
              >
                {eventState?.status ?? "waiting"} • Level{" "}
                {eventState?.current_round ?? 1}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Auto-refreshes every 5s • Inactive threshold: 2 mins (no auto-DQ)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {eventState && (
              <CountdownTimer
                status={eventState.status}
                roundEndsAt={eventState.round_ends_at}
                pausedRemainingSeconds={eventState.paused_remaining_seconds}
                roundDurationSeconds={eventState.round_duration_seconds}
                serverTimeOffsetMs={serverOffsetMs}
                compact
              />
            )}

            <a
              href="/api/admin/export"
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:bg-sky-100"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </a>

            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
        {/* Event Lifecycle Controls */}
        <section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-blue-900">
                  Event Title
                </label>
                <input
                  type="text"
                  value={eventTitleInput}
                  onChange={(e) => setEventTitleInput(e.target.value)}
                  className="w-60 rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-blue-900">
                  Round Duration (sec)
                </label>
                <input
                  type="number"
                  min={30}
                  step={30}
                  value={durationSecondsInput}
                  onChange={(e) =>
                    setDurationSecondsInput(Math.max(30, Number(e.target.value)))
                  }
                  className="w-32 rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <button
                disabled={actionBusy}
                onClick={() => triggerEventAction("update_settings")}
                className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-sky-100"
              >
                Save Settings
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {eventState?.status === "running" && (
                <button
                  disabled={actionBusy}
                  onClick={() => triggerEventAction("pause")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-600"
                >
                  <Pause className="h-4 w-4" />
                  Pause
                </button>
              )}

              {eventState?.status === "paused" && (
                <button
                  disabled={actionBusy}
                  onClick={() => triggerEventAction("resume")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
                >
                  <Play className="h-4 w-4" />
                  Resume
                </button>
              )}

              {(eventState?.status === "running" ||
                eventState?.status === "paused") && (
                <button
                  disabled={actionBusy}
                  onClick={() => triggerEventAction("end")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Square className="h-4 w-4" />
                  End Event
                </button>
              )}

              <button
                disabled={actionBusy}
                onClick={() => triggerEventAction("toggle_leaderboard")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-sky-50"
              >
                {eventState?.leaderboard_visible ? (
                  <>
                    <Eye className="h-4 w-4 text-blue-600" />
                    Leaderboard: Visible
                  </>
                ) : (
                  <>
                    <EyeOff className="h-4 w-4 text-slate-400" />
                    Leaderboard: Hidden
                  </>
                )}
              </button>

              <button
                disabled={actionBusy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Reset event back to Waiting Lobby (Level 1)? Participant scores are preserved unless deleted."
                    )
                  ) {
                    triggerEventAction("reset_lobby");
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Lobby
              </button>
            </div>
          </div>

          {/* Start Individual Levels Separately */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-sky-100 pt-4">
            <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950">
              <SkipForward className="h-4 w-4 text-blue-600" />
              Start Level Separately:
            </span>
            {availableLevels.map((lvl) => {
              const lvlSec = getConfiguredLevelDuration(lvl);
              const isCurrentlyRunning =
                eventState?.status === "running" &&
                eventState?.current_round === lvl;

              return (
                <button
                  key={lvl}
                  disabled={actionBusy}
                  onClick={() =>
                    triggerEventAction("start_level", {
                      roundNumber: lvl,
                      levelDurationSeconds: lvlSec,
                    })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                    isCurrentlyRunning
                      ? "bg-blue-700 text-white ring-2 ring-sky-300"
                      : "bg-blue-600 text-white shadow-sm hover:bg-blue-700"
                  }`}
                >
                  <Play className="h-3.5 w-3.5" />
                  {isCurrentlyRunning
                    ? `Restart Level ${lvl} (${lvlSec}s)`
                    : `Start Level ${lvl} (${lvlSec}s)`}
                </button>
              );
            })}
          </div>

          {statusBanner && (
            <p className="mt-3 font-mono text-xs font-medium text-blue-600">
              {statusBanner}
            </p>
          )}
        </section>

        {/* Stats Summary */}
        <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-xl border border-sky-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              Active Participants
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-blue-600">
              {activeCount}
            </div>
          </div>
          <div className="rounded-xl border border-sky-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              Disqualified
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-rose-600">
              {dqCount}
            </div>
          </div>
          <div className="rounded-xl border border-sky-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              Total Questions
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-sky-600">
              {questions.length}
            </div>
          </div>
          <div className="rounded-xl border border-sky-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              Logged Violations
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-600">
              {violations.length}
            </div>
          </div>
        </section>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-200 pb-3">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setActiveTab("students")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "students"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "border border-sky-200 bg-white text-slate-700 hover:bg-sky-50"
              }`}
            >
              <UserCheck className="h-4 w-4" />
              Students List ({students.length})
            </button>
            <button
              onClick={() => setActiveTab("participants")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "participants"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "border border-sky-200 bg-white text-slate-700 hover:bg-sky-50"
              }`}
            >
              <Users className="h-4 w-4" />
              Leaderboard ({students.length})
            </button>
            <button
              onClick={() => setActiveTab("questions")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "questions"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "border border-sky-200 bg-white text-slate-700 hover:bg-sky-50"
              }`}
            >
              <FileCode2 className="h-4 w-4" />
              Questions ({questions.length})
            </button>
            <button
              onClick={() => setActiveTab("violations")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "violations"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "border border-sky-200 bg-white text-slate-700 hover:bg-sky-50"
              }`}
            >
              <AlertOctagon className="h-4 w-4" />
              Violations Log ({violations.length})
            </button>
            <button
              onClick={() => setActiveTab("settings")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "settings"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "border border-sky-200 bg-white text-slate-700 hover:bg-sky-50"
              }`}
            >
              <Settings className="h-4 w-4" />
              Settings & Password
            </button>
          </div>

          <button
            onClick={fetchDashboard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-sky-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Now
          </button>
        </div>

        {/* TAB 0: LOGGED-IN STUDENTS LIST & DETAILS */}
        {activeTab === "students" && (() => {
          const query = studentSearch.trim().toLowerCase();
          const sortedByJoin = [...students].sort(
            (a, b) =>
              new Date(b.created_at).getTime() -
              new Date(a.created_at).getTime()
          );
          const filteredStudents = sortedByJoin.filter((s) => {
            if (
              studentFilter === "logged_in" &&
              !(s.has_active_session && s.status === "active")
            ) {
              return false;
            }
            if (
              studentFilter === "disqualified" &&
              s.status !== "disqualified"
            ) {
              return false;
            }
            if (!query) return true;
            return (
              s.name.toLowerCase().includes(query) ||
              s.roll_number.toLowerCase().includes(query) ||
              (s.team_name ?? "").toLowerCase().includes(query)
            );
          });

          return (
            <div className="space-y-4">
              {/* Search & Filter Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-white p-4 shadow-sm">
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search name, roll no, or team..."
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      ["all", `All (${students.length})`],
                      [
                        "logged_in",
                        `Active Session (${students.filter((s) => s.has_active_session && s.status === "active").length})`,
                      ],
                      ["disqualified", `Disqualified (${dqCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setStudentFilter(key)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                        studentFilter === key
                          ? "bg-blue-600 text-white"
                          : "border border-sky-200 bg-sky-50 text-blue-800 hover:bg-sky-100"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Detailed Logged-In Students Table */}
              <div className="overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-sky-50 text-[11px] uppercase tracking-wider text-blue-800">
                      <tr>
                        <th className="px-4 py-3">S.No</th>
                        <th className="px-4 py-3">Roll Number</th>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Team</th>
                        <th className="px-4 py-3">Login & Rules</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Progress</th>
                        <th className="px-4 py-3">Last Heartbeat</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100">
                      {filteredStudents.length === 0 ? (
                        <tr>
                          <td
                            colSpan={9}
                            className="px-4 py-8 text-center text-sm text-slate-500"
                          >
                            No matching logged-in students found.
                          </td>
                        </tr>
                      ) : (
                        filteredStudents.map((s, idx) => {
                          const hbAgeSec = Math.max(
                            0,
                            Math.floor(
                              (Date.now() -
                                new Date(s.last_heartbeat).getTime()) /
                                1000
                            )
                          );
                          const isOnline =
                            s.status === "active" &&
                            s.has_active_session &&
                            hbAgeSec <= 120;
                          const isInactive =
                            s.status === "active" && hbAgeSec > 120;

                          return (
                            <tr key={s.id} className="hover:bg-sky-50/60">
                              <td className="px-4 py-3 font-mono text-xs text-slate-500">
                                {idx + 1}
                              </td>
                              <td className="px-4 py-3 font-mono font-bold text-blue-950">
                                {s.roll_number}
                              </td>
                              <td className="px-4 py-3 font-semibold text-slate-900">
                                {s.name}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {s.team_name || "—"}
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex flex-col gap-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                        s.has_active_session
                                          ? "bg-blue-100 text-blue-800"
                                          : "bg-slate-100 text-slate-600"
                                      }`}
                                    >
                                      {s.has_active_session
                                        ? "Logged In"
                                        : "Session Reset"}
                                    </span>
                                    <span
                                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                        s.rules_accepted
                                          ? "bg-sky-100 text-sky-800"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {s.rules_accepted
                                        ? "Rules Accepted"
                                        : "Pending Rules"}
                                    </span>
                                  </div>
                                  <span className="font-mono text-[11px] text-slate-400">
                                    Joined{" "}
                                    {new Date(s.created_at).toLocaleTimeString()}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                {s.status === "active" ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Active
                                  </span>
                                ) : (
                                  <div>
                                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                                      <Ban className="h-3 w-3" />
                                      Disqualified
                                    </span>
                                    {s.disqualification_reason && (
                                      <div className="mt-1 max-w-xs text-[11px] text-rose-600">
                                        {s.disqualification_reason}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-700">
                                <div>
                                  {s.solved_count} solved •{" "}
                                  <span className="font-bold text-blue-700">
                                    {s.score} pts
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {s.total_time_seconds}s • {s.warning_count}{" "}
                                  warn
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-500">
                                <span className="inline-flex items-center gap-1.5">
                                  <span
                                    className={`h-2 w-2 rounded-full ${
                                      isOnline
                                        ? "bg-blue-600"
                                        : isInactive
                                          ? "bg-amber-400"
                                          : s.status === "disqualified"
                                            ? "bg-rose-400"
                                            : "bg-slate-300"
                                    }`}
                                  />
                                  {isInactive
                                    ? `Inactive (${formatAgo(s.last_heartbeat)})`
                                    : formatAgo(s.last_heartbeat)}
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  {s.status === "active" ? (
                                    <button
                                      onClick={() =>
                                        handleStudentAction(
                                          s.id,
                                          "disqualify",
                                          s.roll_number
                                        )
                                      }
                                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                    >
                                      Disqualify
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() =>
                                        handleStudentAction(
                                          s.id,
                                          "reinstate",
                                          s.roll_number
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-sky-100"
                                    >
                                      <ShieldCheck className="h-3 w-3" />
                                      Reinstate
                                    </button>
                                  )}

                                  <button
                                    onClick={() =>
                                      handleStudentAction(
                                        s.id,
                                        "reset_session",
                                        s.roll_number
                                      )
                                    }
                                    title="Allow student to log in from a new browser/device"
                                    className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-sky-50"
                                  >
                                    Reset Session
                                  </button>

                                  <button
                                    onClick={() =>
                                      handleStudentAction(
                                        s.id,
                                        "delete",
                                        s.roll_number
                                      )
                                    }
                                    className="rounded-lg border border-slate-200 bg-white p-1 text-slate-400 hover:text-rose-600"
                                    title="Delete participant"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB 1: PARTICIPANTS & LEADERBOARD */}
        {activeTab === "participants" && (
          <div className="overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-sky-50 text-[11px] uppercase tracking-wider text-blue-800">
                  <tr>
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Correct</th>
                    <th className="px-4 py-3 text-right">Time</th>
                    <th className="px-4 py-3 text-right">Points</th>
                    <th className="px-4 py-3 text-center">Warnings</th>
                    <th className="px-4 py-3">Heartbeat</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sky-100">
                  {students.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        No participants have logged in yet.
                      </td>
                    </tr>
                  ) : (
                    students.map((s, idx) => (
                      <tr key={s.id} className="hover:bg-sky-50/60">
                        <td className="px-4 py-3 font-mono font-bold text-blue-900">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">
                            {s.name}
                          </div>
                          <div className="font-mono text-xs text-slate-500">
                            {s.roll_number}
                            {s.team_name ? ` • ${s.team_name}` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {s.status === "active" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                              <CheckCircle2 className="h-3 w-3" />
                              Active
                            </span>
                          ) : (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                                <Ban className="h-3 w-3" />
                                Disqualified
                              </span>
                              {s.disqualification_reason && (
                                <div className="mt-1 max-w-xs text-[11px] text-rose-600">
                                  {s.disqualification_reason}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-blue-800">
                          {s.solved_count}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">
                          {s.total_time_seconds}s
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-blue-700">
                          {s.score}
                        </td>
                        <td className="px-4 py-3 text-center font-mono">
                          <span
                            className={`rounded px-2 py-0.5 text-xs ${
                              s.warning_count > 0
                                ? "bg-amber-100 font-semibold text-amber-800"
                                : "text-slate-400"
                            }`}
                          >
                            {s.warning_count}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500">
                          {formatAgo(s.last_heartbeat)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {s.status === "active" ? (
                              <button
                                onClick={() =>
                                  handleStudentAction(
                                    s.id,
                                    "disqualify",
                                    s.roll_number
                                  )
                                }
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                Disqualify
                              </button>
                            ) : (
                              <button
                                onClick={() =>
                                  handleStudentAction(
                                    s.id,
                                    "reinstate",
                                    s.roll_number
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-sky-100"
                              >
                                <ShieldCheck className="h-3 w-3" />
                                Reinstate
                              </button>
                            )}

                            <button
                              onClick={() =>
                                handleStudentAction(
                                  s.id,
                                  "reset_session",
                                  s.roll_number
                                )
                              }
                              title="Allow student to log in from a new browser/device"
                              className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-sky-50"
                            >
                              Reset Session
                            </button>

                            <button
                              onClick={() =>
                                handleStudentAction(
                                  s.id,
                                  "delete",
                                  s.roll_number
                                )
                              }
                              className="rounded-lg border border-slate-200 bg-white p-1 text-slate-400 hover:text-rose-600"
                              title="Delete participant"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: QUESTIONS MANAGER (LEVEL ORDER: Level 1, Level 2, ..., Level N) */}
        {activeTab === "questions" && (() => {
          const levelMap = new Map<number, QuestionAdmin[]>();
          for (const q of questions) {
            const lvl = Math.max(1, q.round_number || 1);
            const list = levelMap.get(lvl) ?? [];
            list.push(q);
            levelMap.set(lvl, list);
          }

          const sortedLevels = Array.from(levelMap.keys()).sort(
            (a, b) => a - b
          );
          const nextNewLevel =
            sortedLevels.length > 0
              ? sortedLevels[sortedLevels.length - 1] + 1
              : 1;

          return (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950">
                    <Layers className="h-4 w-4 text-blue-600" />
                    Levels:
                  </span>
                  {sortedLevels.length === 0 ? (
                    <span className="text-xs text-slate-500">
                      No levels yet
                    </span>
                  ) : (
                    sortedLevels.map((lvl) => (
                      <span
                        key={lvl}
                        className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold ${
                          eventState?.current_round === lvl
                            ? "bg-blue-600 text-white"
                            : "bg-sky-50 text-blue-800 border border-sky-200"
                        }`}
                      >
                        Level {lvl} ({levelMap.get(lvl)?.length ?? 0})
                      </span>
                    ))
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() =>
                      openAddQuestionForLevel(eventState?.current_round ?? 1)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-sky-100"
                  >
                    <Plus className="h-4 w-4" />
                    Add to Level {eventState?.current_round ?? 1}
                  </button>
                  <button
                    onClick={() => openAddQuestionForLevel(nextNewLevel)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
                  >
                    <Plus className="h-4 w-4" />
                    Add Level {nextNewLevel} Question
                  </button>
                </div>
              </div>

              {sortedLevels.length === 0 ? (
                <div className="rounded-2xl border border-sky-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
                  No questions added yet. Click &quot;Add Level 1 Question&quot;
                  to get started.
                </div>
              ) : (
                sortedLevels.map((lvl) => {
                  const levelQuestions = [...(levelMap.get(lvl) ?? [])].sort(
                    (a, b) => a.order_index - b.order_index
                  );
                  const isActiveLevel = eventState?.current_round === lvl;

                  return (
                    <div
                      key={lvl}
                      className="space-y-4 rounded-2xl border border-sky-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-100 pb-3">
                        <div className="flex items-center gap-2.5">
                          <h3 className="text-base font-bold text-blue-950">
                            Level {lvl}
                          </h3>
                          <span className="rounded-full bg-sky-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-blue-800">
                            {levelQuestions.length} question
                            {levelQuestions.length === 1 ? "" : "s"}
                          </span>
                          {isActiveLevel && (
                            <span className="rounded-full bg-blue-600 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white">
                              Active Level
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/50 px-2.5 py-1">
                            <span className="text-[11px] font-medium text-blue-900">
                              Time (s):
                            </span>
                            <input
                              type="number"
                              min={10}
                              step={30}
                              value={getConfiguredLevelDuration(lvl)}
                              onChange={(e) =>
                                setLevelDurationsInput((prev) => ({
                                  ...prev,
                                  [String(lvl)]: Math.max(
                                    10,
                                    Number(e.target.value)
                                  ),
                                }))
                              }
                              className="w-20 rounded-lg border border-sky-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 outline-none focus:border-blue-500"
                            />
                            <button
                              disabled={actionBusy}
                              onClick={() =>
                                triggerEventAction("set_level_duration", {
                                  levelNumber: lvl,
                                  durationSeconds:
                                    getConfiguredLevelDuration(lvl),
                                })
                              }
                              className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                            >
                              Save
                            </button>
                          </div>

                          <button
                            disabled={actionBusy}
                            onClick={() =>
                              triggerEventAction("start_level", {
                                roundNumber: lvl,
                                levelDurationSeconds:
                                  getConfiguredLevelDuration(lvl),
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Start Level {lvl}
                          </button>

                          <button
                            onClick={() => openAddQuestionForLevel(lvl)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-sky-100"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Question to Level {lvl}
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-4 md:grid-cols-2">
                        {levelQuestions.map((q, qIdx) => (
                          <div
                            key={q.id}
                            className="flex flex-col justify-between rounded-xl border border-sky-200 bg-[#f9fbff] p-4"
                          >
                            <div>
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <span className="rounded bg-sky-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-800">
                                    Level {lvl} • Q{qIdx + 1} (Order{" "}
                                    {q.order_index})
                                  </span>
                                  <h4 className="mt-2 text-base font-bold text-blue-950">
                                    {q.title}
                                  </h4>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button
                                    disabled={qIdx === 0}
                                    onClick={() =>
                                      handleMoveQuestion(
                                        levelQuestions,
                                        qIdx,
                                        -1
                                      )
                                    }
                                    className="rounded-lg border border-sky-200 bg-white p-1.5 text-blue-700 hover:bg-sky-50 disabled:opacity-35"
                                    title="Move up"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    disabled={
                                      qIdx === levelQuestions.length - 1
                                    }
                                    onClick={() =>
                                      handleMoveQuestion(
                                        levelQuestions,
                                        qIdx,
                                        1
                                      )
                                    }
                                    className="rounded-lg border border-sky-200 bg-white p-1.5 text-blue-700 hover:bg-sky-50 disabled:opacity-35"
                                    title="Move down"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    onClick={() => openEditQuestion(q)}
                                    className="rounded-lg border border-sky-200 bg-sky-50 p-1.5 text-blue-700 hover:bg-sky-100"
                                    title="Edit"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    onClick={() =>
                                      handleDeleteQuestion(q.id, q.title)
                                    }
                                    className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                                    title="Delete"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              <pre className="mt-3 max-h-36 overflow-auto rounded-xl border border-sky-100 bg-white p-3 font-mono text-xs text-slate-900">
                                {q.buggy_code}
                              </pre>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sky-100 pt-3 font-mono text-[11px] text-slate-500">
                              <span>
                                {q.points} pts (+{q.max_speed_bonus} bonus) •{" "}
                                {q.time_limit_seconds}s limit
                              </span>
                              <span className="font-semibold text-blue-700">
                                {(q.accepted_answers ?? []).length} accepted
                                answer(s)
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })()}

        {/* TAB 3: VIOLATIONS LOG */}
        {activeTab === "violations" && (
          <div className="overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-sky-50 text-[11px] uppercase tracking-wider text-blue-800">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Roll Number</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3">Action Taken</th>
                    <th className="px-4 py-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sky-100">
                  {violations.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        No anti-cheat violations recorded.
                      </td>
                    </tr>
                  ) : (
                    violations.map((v) => (
                      <tr key={v.id} className="hover:bg-sky-50/60">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                          {new Date(v.created_at).toLocaleTimeString()}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                          {v.roll_number}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-blue-700">
                          {v.violation_type}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{v.reason}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                              v.action_taken === "disqualified"
                                ? "bg-rose-100 text-rose-700"
                                : v.action_taken === "reinstated"
                                  ? "bg-sky-100 text-blue-800"
                                  : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {v.action_taken}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => handleDeleteViolation(v.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                            title="Remove log entry"
                          >
                            <Trash2 className="h-3 w-3" />
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {/* TAB 4: SETTINGS (LEVEL TIMINGS & ADMIN PASSWORD) */}
        {activeTab === "settings" && (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Per-Level Timings */}
            <div className="rounded-2xl border border-sky-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-bold text-blue-950">
                Per-Level Timings
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Configure a different duration (in seconds) for each level.
                Starting a level uses its configured time automatically.
              </p>

              <div className="mt-4 space-y-3">
                {availableLevels.map((lvl) => {
                  const val = getConfiguredLevelDuration(lvl);
                  const mins = Math.floor(val / 60);
                  const secs = val % 60;
                  return (
                    <div
                      key={lvl}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-100 bg-sky-50/50 px-4 py-3"
                    >
                      <div>
                        <div className="text-sm font-bold text-blue-950">
                          Level {lvl}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {mins}m {secs}s
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={10}
                          step={30}
                          value={val}
                          onChange={(e) =>
                            setLevelDurationsInput((prev) => ({
                              ...prev,
                              [String(lvl)]: Math.max(
                                10,
                                Number(e.target.value)
                              ),
                            }))
                          }
                          className="w-28 rounded-xl border border-sky-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-blue-500"
                        />
                        <span className="text-xs text-slate-500">sec</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                disabled={actionBusy}
                onClick={() =>
                  triggerEventAction("update_settings", {
                    levelDurations: availableLevels.reduce<
                      Record<string, number>
                    >((acc, lvl) => {
                      acc[String(lvl)] = getConfiguredLevelDuration(lvl);
                      return acc;
                    }, {}),
                  })
                }
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
              >
                Save All Level Timings & Settings
              </button>
            </div>

            {/* Change Admin Password */}
            <div className="rounded-2xl border border-sky-200 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-2.5">
                <KeyRound className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-bold text-blue-950">
                  Change Admin Password
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Updates the organizer password stored in Supabase (overrides{" "}
                <code>ADMIN_PASSWORD</code> immediately).
              </p>

              {pwFeedback && (
                <div
                  className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                    pwFeedback.type === "success"
                      ? "border-sky-300 bg-sky-50 text-blue-900"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {pwFeedback.text}
                </div>
              )}

              <form onSubmit={handleChangeAdminPassword} className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Current Password *
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPwInput}
                    onChange={(e) => setCurrentPwInput(e.target.value)}
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    New Password *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={newPwInput}
                    onChange={(e) => setNewPwInput(e.target.value)}
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Confirm New Password *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={confirmPwInput}
                    onChange={(e) => setConfirmPwInput(e.target.value)}
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingPw}
                  className="mt-2 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingPw ? "Updating..." : "Update Admin Password"}
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      {/* Add / Edit Question Modal */}
      {showQuestionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-blue-950/35 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-sky-200 bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-blue-950">
              {questionForm.id ? "Edit Question" : "Add New Question"}
            </h2>

            {questionError && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
                {questionError}
              </div>
            )}

            <form onSubmit={handleSaveQuestion} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={questionForm.title}
                    onChange={(e) =>
                      setQuestionForm({ ...questionForm, title: e.target.value })
                    }
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Language
                  </label>
                  <input
                    type="text"
                    value={questionForm.language}
                    onChange={(e) =>
                      setQuestionForm({
                        ...questionForm,
                        language: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Level (1..N)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={questionForm.round_number}
                    onChange={(e) =>
                      setQuestionForm({
                        ...questionForm,
                        round_number: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Order in Level
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={questionForm.order_index}
                    onChange={(e) =>
                      setQuestionForm({
                        ...questionForm,
                        order_index: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Points
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={questionForm.points}
                    onChange={(e) =>
                      setQuestionForm({
                        ...questionForm,
                        points: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Speed Bonus
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={questionForm.max_speed_bonus}
                    onChange={(e) =>
                      setQuestionForm({
                        ...questionForm,
                        max_speed_bonus: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    Time Limit (s)
                  </label>
                  <input
                    type="number"
                    min={10}
                    value={questionForm.time_limit_seconds}
                    onChange={(e) =>
                      setQuestionForm({
                        ...questionForm,
                        time_limit_seconds: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-blue-900">
                  Buggy Code *
                </label>
                <textarea
                  rows={6}
                  required
                  value={questionForm.buggy_code}
                  onChange={(e) =>
                    setQuestionForm({
                      ...questionForm,
                      buggy_code: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-sky-200 bg-sky-50/40 p-3 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-blue-900">
                  Expected Output
                </label>
                <textarea
                  rows={2}
                  value={questionForm.expected_output}
                  onChange={(e) =>
                    setQuestionForm({
                      ...questionForm,
                      expected_output: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-sky-200 bg-sky-50/40 p-3 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-blue-900">
                  Accepted Answers (one valid answer per line; whitespace & case
                  ignored) *
                </label>
                <textarea
                  rows={4}
                  required
                  value={questionForm.accepted_answers_text}
                  onChange={(e) =>
                    setQuestionForm({
                      ...questionForm,
                      accepted_answers_text: e.target.value,
                    })
                  }
                  placeholder={`for i in range(1, n + 1):\nrange(1, n + 1)`}
                  className="w-full rounded-xl border border-sky-200 bg-sky-50/40 p-3 font-mono text-xs text-blue-800 outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuestionModal(false)}
                  className="rounded-xl border border-sky-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-sky-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingQuestion}
                  className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingQuestion ? "Saving..." : "Save Question"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
