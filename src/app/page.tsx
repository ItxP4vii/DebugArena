"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Code2,
  Layers,
  Loader2,
  Maximize,
  Play,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trophy,
  XCircle,
} from "lucide-react";
import CodeEditorBlock from "@/components/CodeEditorBlock";
import CountdownTimer from "@/components/CountdownTimer";
import LeaderboardPanel from "@/components/LeaderboardPanel";
import type {
  AvailableLevelSummary,
  EventState,
  LeaderboardEntry,
  QuestionPublic,
  StudentAnswerSummary,
  StudentStatus,
  ViolationType,
} from "@/lib/types";

interface ClientStudent {
  id: string;
  name: string;
  roll_number: string;
  team_name: string | null;
  rules_accepted: boolean;
  status: StudentStatus;
  disqualification_reason: string | null;
  warning_count: number;
  score: number;
  total_time_seconds: number;
}

interface ClientEventState extends EventState {
  remainingSeconds?: number;
  serverTime?: string;
}

interface RunResult {
  running: boolean;
  ok: boolean;
  output: string;
  previewHtml?: string;
  error: string | null;
  matchesExpected: boolean;
}

function getFileExtension(language: string): string {
  const norm = language.trim().toLowerCase();
  if (norm === "python" || norm === "py") return "py";
  if (norm === "html") return "html";
  if (norm === "css") return "css";
  if (norm === "c") return "c";
  if (norm === "cpp" || norm === "c++") return "cpp";
  if (norm === "javascript" || norm === "js") return "js";
  return norm || "txt";
}

function normalizeRunOutput(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

export default function StudentPortalPage() {
  const [booting, setBooting] = useState(true);
  const [student, setStudent] = useState<ClientStudent | null>(null);
  const [eventState, setEventState] = useState<ClientEventState | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [questions, setQuestions] = useState<QuestionPublic[]>([]);
  const [availableLevels, setAvailableLevels] = useState<
    AvailableLevelSummary[]
  >([]);
  const [answers, setAnswers] = useState<StudentAnswerSummary[]>([]);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>("");

  // Login form state
  const [nameInput, setNameInput] = useState("");
  const [rollInput, setRollInput] = useState("");
  const [teamInput, setTeamInput] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // Rules & fullscreen state
  const [rulesChecked, setRulesChecked] = useState(false);
  const [acceptingRules, setAcceptingRules] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(true);

  // Answer & live execution state (keyed by questionId so switching tabs preserves edits)
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [runResults, setRunResults] = useState<Record<string, RunResult>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const runCounterRef = useRef(0);
  const autoAdvanceTimerRef = useRef<number | null>(null);

  // Anti-cheat warning toast
  const [warningToast, setWarningToast] = useState<string | null>(null);

  // Leaderboard state
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboardVisible, setLeaderboardVisible] = useState(true);
  const [leaderboardEntries, setLeaderboardEntries] = useState<
    LeaderboardEntry[]
  >([]);

  // Refs to prevent duplicate violation bursts and stale closures in listeners
  const violationInFlightRef = useRef(false);
  const lastViolationSentMsRef = useRef(0);
  const wasInFullscreenDuringRunRef = useRef(false);
  const armedAfterMsRef = useRef(0);
  const studentRef = useRef<ClientStudent | null>(null);
  const eventStatusRef = useRef<EventState["status"] | undefined>(undefined);

  studentRef.current = student;
  eventStatusRef.current = eventState?.status;

  const isLoggedIn = Boolean(student);
  const isStudentActive = student?.status === "active";
  const isRulesAccepted = student?.rules_accepted === true;
  const eventStatus = eventState?.status;

  const reportViolation = useCallback(
    async (type: ViolationType, reason: string) => {
      const currentStudent = studentRef.current;
      const currentEventStatus = eventStatusRef.current;
      if (!currentStudent || currentStudent.status !== "active") return;
      if (currentEventStatus !== "running") return;

      // Cooldown prevents simultaneous blur + visibilitychange + fullscreenchange
      // from consuming multiple warnings for a single user action.
      const now = Date.now();
      if (violationInFlightRef.current) return;
      if (now - lastViolationSentMsRef.current < 1200) return;

      violationInFlightRef.current = true;
      lastViolationSentMsRef.current = now;

      try {
        const res = await fetch("/api/student/violation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({ type, reason }),
        });
        if (!res.ok) return;

        const data = await res.json();
        if (data.status === "disqualified") {
          setStudent((prev) =>
            prev
              ? {
                  ...prev,
                  status: "disqualified",
                  disqualification_reason: data.disqualificationReason,
                  warning_count: data.warningCount,
                }
              : prev
          );
          setWarningToast(null);
        } else if (data.actionTaken === "warning") {
          setStudent((prev) =>
            prev ? { ...prev, warning_count: data.warningCount } : prev
          );
          setWarningToast(
            Number(data.warningCount ?? 1) < 5
              ? `Warning ${data.warningCount}/5: ${reason}`
              : `Final Warning (5/5): ${reason}`
          );
        }
      } catch {
        // Ignore transient network failure
      } finally {
        violationInFlightRef.current = false;
      }
    },
    []
  );

  const syncFullscreenState = useCallback(() => {
    if (typeof document === "undefined") return;
    const supported = Boolean(
      document.fullscreenEnabled &&
      typeof document.documentElement.requestFullscreen === "function"
    );
    setFullscreenSupported(supported);
    const active = Boolean(document.fullscreenElement);

    const currentStudent = studentRef.current;
    const currentEventStatus = eventStatusRef.current;
    if (
      active &&
      currentEventStatus === "running" &&
      currentStudent?.status === "active" &&
      currentStudent?.rules_accepted
    ) {
      wasInFullscreenDuringRunRef.current = true;
    } else if (
      !active &&
      supported &&
      wasInFullscreenDuringRunRef.current &&
      currentEventStatus === "running" &&
      currentStudent?.status === "active" &&
      currentStudent?.rules_accepted
    ) {
      // Immediately disqualify on fullscreen exit before React state re-renders
      reportViolation("fullscreen_exit", "Exited fullscreen mode");
    }

    setIsFullscreen(active);
  }, [reportViolation]);

  useEffect(() => {
    syncFullscreenState();
    document.addEventListener("fullscreenchange", syncFullscreenState);
    return () =>
      document.removeEventListener("fullscreenchange", syncFullscreenState);
  }, [syncFullscreenState]);

  const requestFullscreenSafely = useCallback(async () => {
    try {
      if (
        typeof document !== "undefined" &&
        document.fullscreenEnabled &&
        !document.fullscreenElement &&
        document.documentElement.requestFullscreen
      ) {
        // Brief 600ms grace only for OS fullscreen transition blur
        armedAfterMsRef.current = Date.now() + 600;
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Browser may block fullscreen if gesture/policy restricts it
    }
  }, []);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch("/api/student/state", { cache: "no-store" });
      if (res.status === 401) {
        setStudent(null);
        setEventState(null);
        setQuestions([]);
        setAnswers([]);
        return;
      }
      if (!res.ok) return;

      const data = await res.json();
      setStudent(data.student);
      setEventState(data.eventState);

      if (data.eventState?.serverTime) {
        setServerOffsetMs(
          new Date(data.eventState.serverTime).getTime() - Date.now()
        );
      }

      const incomingQuestions: QuestionPublic[] = data.questions ?? [];
      const incomingAnswers: StudentAnswerSummary[] = data.answers ?? [];
      setAvailableLevels(data.availableLevels ?? []);
      setQuestions(incomingQuestions);
      setAnswers(incomingAnswers);

      if (incomingQuestions.length > 0) {
        setDrafts((prev) => {
          const next = { ...prev };
          for (const q of incomingQuestions) {
            if (next[q.id] === undefined) {
              next[q.id] = q.buggy_code;
            }
          }
          return next;
        });
        setSelectedQuestionId((prev) =>
          incomingQuestions.some((q) => q.id === prev)
            ? prev
            : incomingQuestions[0].id
        );
      }

      if (data.student?.status === "active") {
        violationInFlightRef.current = false;
      }

      return { questions: incomingQuestions, answers: incomingAnswers };
    } catch {
      // Ignore transient network errors; next 5s poll will retry
      return null;
    } finally {
      setBooting(false);
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const res = await fetch("/api/leaderboard", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setLeaderboardVisible(Boolean(data.visible));
      setLeaderboardEntries(data.entries ?? []);
    } catch {
      // Ignore transient error
    }
  }, []);

  // Initial session recovery
  useEffect(() => {
    fetchState();
  }, [fetchState]);

  // 5-second short polling for event state & student status
  useEffect(() => {
    if (!isLoggedIn) return;
    const id = setInterval(() => {
      fetchState();
    }, 5000);
    return () => clearInterval(id);
  }, [isLoggedIn, fetchState]);

  // 5-second short polling for leaderboard only when NOT actively answering
  useEffect(() => {
    if (
      !isLoggedIn ||
      eventStatus === "running" ||
      eventStatus === "paused"
    ) {
      return;
    }
    fetchLeaderboard();
    const id = setInterval(() => {
      fetchLeaderboard();
    }, 5000);
    return () => clearInterval(id);
  }, [isLoggedIn, eventStatus, fetchLeaderboard]);

  // 5-second heartbeat while logged in (server enforces 20s timeout lazily)
  useEffect(() => {
    if (!isLoggedIn) return;

    const sendHeartbeat = async () => {
      try {
        const res = await fetch("/api/student/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: "heartbeat" }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.status === "disqualified") {
            setStudent((prev) =>
              prev
                ? {
                  ...prev,
                  status: "disqualified",
                  disqualification_reason:
                    data.disqualificationReason ??
                    prev.disqualification_reason,
                }
                : prev
            );
          }
        }
      } catch {
        // Network error; if offline >20s, server marks student DQ lazily
      }
    };

    const id = setInterval(sendHeartbeat, 5000);
    return () => clearInterval(id);
  }, [isLoggedIn]);

  // Arm tab-leave, window-blur, pagehide, and restricted-action listeners
  // whenever the event is actively running for an active, rules-accepted student.
  const examMonitoringArmed =
    isLoggedIn &&
    isStudentActive &&
    isRulesAccepted &&
    eventStatus === "running";

  // Keep wasInFullscreenDuringRunRef synced when round starts while already fullscreen
  useEffect(() => {
    if (examMonitoringArmed && isFullscreen) {
      wasInFullscreenDuringRunRef.current = true;
    } else if (!examMonitoringArmed) {
      wasInFullscreenDuringRunRef.current = false;
    }
  }, [examMonitoringArmed, isFullscreen]);

  // navigator.sendBeacon on pagehide when event is actively running
  useEffect(() => {
    if (!examMonitoringArmed) return;

    const handlePageHide = () => {
      try {
        const blob = new Blob([JSON.stringify({ event: "pagehide" })], {
          type: "application/json",
        });
        navigator.sendBeacon("/api/student/heartbeat", blob);
      } catch {
        // Fallback handled by 20s heartbeat timeout
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [examMonitoringArmed]);

  useEffect(() => {
    if (!examMonitoringArmed) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        reportViolation(
          "tab_switch",
          "Switched browser tab or minimized window"
        );
      }
    };

    const handleWindowBlur = () => {
      if (Date.now() < armedAfterMsRef.current) return;
      reportViolation(
        "window_blur",
        "Window lost focus (switched window or application)"
      );
    };

    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      reportViolation("paste_attempt", "Attempted to paste content");
    };

    const handleCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      reportViolation("copy_attempt", "Attempted to copy content");
    };

    const handleCut = (e: ClipboardEvent) => {
      e.preventDefault();
      reportViolation("cut_attempt", "Attempted to cut content");
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      reportViolation("context_menu", "Opened right-click context menu");
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const isDevtools =
        e.key === "F12" ||
        (ctrlOrMeta && e.shiftKey && ["I", "J", "C"].includes(key)) ||
        (e.metaKey && e.altKey && ["I", "J", "C", "U"].includes(key)) ||
        (ctrlOrMeta && key === "U");

      if (isDevtools) {
        e.preventDefault();
        reportViolation(
          "devtools_shortcut",
          `Pressed restricted shortcut (${e.key})`
        );
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    document.addEventListener("paste", handlePaste);
    document.addEventListener("copy", handleCopy);
    document.addEventListener("cut", handleCut);
    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("paste", handlePaste);
      document.removeEventListener("copy", handleCopy);
      document.removeEventListener("cut", handleCut);
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [examMonitoringArmed, reportViolation]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await fetch("/api/student/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nameInput,
          rollNumber: rollInput,
          teamName: teamInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.message || "Unable to login.");
        return;
      }
      setStudent(data.student);
      setEventState(data.eventState);
      if (data.eventState?.serverTime) {
        setServerOffsetMs(
          new Date(data.eventState.serverTime).getTime() - Date.now()
        );
      }
      await fetchState();
    } catch {
      setLoginError("Network error while logging in.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleAcceptRules = async () => {
    if (!rulesChecked) return;
    setAcceptingRules(true);
    try {
      await requestFullscreenSafely();
      const res = await fetch("/api/student/accept-rules", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setStudent(data.student);
        await fetchState();
      }
    } finally {
      setAcceptingRules(false);
    }
  };

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
      }
    };
  }, []);

  const handleRunCode = useCallback(
    (question: QuestionPublic) => {
      const lang = question.language.trim().toLowerCase();
      const codeToRun = drafts[question.id] ?? question.buggy_code;

      if (lang === "html" || lang === "css") {
        const previewHtml =
          lang === "html"
            ? codeToRun
            : `<!DOCTYPE html><html><head><style>body{font-family:sans-serif;padding:12px;margin:0;}${codeToRun}</style></head><body><div class="card"><h3 class="title">Preview Title</h3><p>Testing your CSS rule</p></div></body></html>`;

        setRunResults((prev) => ({
          ...prev,
          [question.id]: {
            running: false,
            ok: true,
            output: "",
            previewHtml,
            error: null,
            matchesExpected: false,
          },
        }));
        return;
      }

      if (lang !== "python") {
        setRunResults((prev) => ({
          ...prev,
          [question.id]: {
            running: false,
            ok: true,
            output:
              "In-browser execution is available for Python, HTML, and CSS. Review your C fix carefully and click Submit Fix.",
            error: null,
            matchesExpected: false,
          },
        }));
        return;
      }

      const runId = ++runCounterRef.current;

      setRunResults((prev) => ({
        ...prev,
        [question.id]: {
          running: true,
          ok: true,
          output: "",
          error: null,
          matchesExpected: false,
        },
      }));

      if (!workerRef.current) {
        workerRef.current = new Worker("/pyodide-worker.js");
      }
      const worker = workerRef.current;

      const timeoutId = window.setTimeout(() => {
        if (runCounterRef.current !== runId) return;
        worker.terminate();
        workerRef.current = null;
        setRunResults((prev) => ({
          ...prev,
          [question.id]: {
            running: false,
            ok: false,
            output: "",
            error: "Timed out (3s) — possible infinite loop.",
            matchesExpected: false,
          },
        }));
      }, 3000);

      worker.onmessage = (event: MessageEvent) => {
        const payload = event.data;
        if (!payload || payload.id !== runId) return;
        window.clearTimeout(timeoutId);

        const actualOut = String(payload.output ?? "");
        const expectedOut = question.expected_output ?? "";
        const matches =
          Boolean(payload.ok) &&
          expectedOut.length > 0 &&
          normalizeRunOutput(actualOut) === normalizeRunOutput(expectedOut);

        setRunResults((prev) => ({
          ...prev,
          [question.id]: {
            running: false,
            ok: Boolean(payload.ok),
            output: actualOut,
            error: payload.ok
              ? payload.stderr
                ? String(payload.stderr)
                : null
              : String(payload.error ?? "Runtime error"),
            matchesExpected: matches,
          },
        }));
      };

      worker.onerror = (err) => {
        window.clearTimeout(timeoutId);
        worker.terminate();
        workerRef.current = null;
        setRunResults((prev) => ({
          ...prev,
          [question.id]: {
            running: false,
            ok: false,
            output: "",
            error: err.message || "Failed to start Python runner.",
            matchesExpected: false,
          },
        }));
      };

      worker.postMessage({ id: runId, code: codeToRun });
    },
    [drafts]
  );

  const handleSubmitAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetQuestion =
      questions.find((q) => q.id === selectedQuestionId) ?? questions[0];
    if (!targetQuestion) return;
    const answerText = drafts[targetQuestion.id] ?? targetQuestion.buggy_code;
    if (!answerText.trim()) return;

    setSubmitting(true);
    setSubmitFeedback(null);
    try {
      const res = await fetch("/api/student/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: targetQuestion.id,
          answer: answerText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.error === "DISQUALIFIED") {
          setStudent((prev) =>
            prev
              ? {
                ...prev,
                status: "disqualified",
                disqualification_reason: data.reason,
              }
              : prev
          );
          return;
        }
        setSubmitFeedback({
          type: "error",
          text: data.message || "Submission rejected.",
        });
        return;
      }

      const refreshed = await fetchState();
      await fetchLeaderboard();

      if (data.isCorrect) {
        const latestQuestions = refreshed?.questions ?? questions;
        const latestAnswers = refreshed?.answers ?? answers;
        const solvedIds = new Set(
          latestAnswers
            .filter((a) => a.is_correct)
            .map((a) => a.question_id)
        );
        solvedIds.add(targetQuestion.id);

        const currentIdx = latestQuestions.findIndex(
          (q) => q.id === targetQuestion.id
        );
        const orderedCandidates =
          currentIdx >= 0
            ? [
              ...latestQuestions.slice(currentIdx + 1),
              ...latestQuestions.slice(0, currentIdx),
            ]
            : latestQuestions;
        const nextUnsolved = orderedCandidates.find(
          (q) => !solvedIds.has(q.id)
        );

        if (nextUnsolved) {
          setSubmitFeedback({
            type: "success",
            text: `${data.message} → ${nextUnsolved.title}`,
          });
          if (autoAdvanceTimerRef.current !== null) {
            window.clearTimeout(autoAdvanceTimerRef.current);
          }
          autoAdvanceTimerRef.current = window.setTimeout(() => {
            setSelectedQuestionId(nextUnsolved.id);
            setSubmitFeedback(null);
          }, 1000);
        } else {
          setSubmitFeedback({
            type: "success",
            text: `${data.message} — Level complete!`,
          });
        }
      } else {
        setSubmitFeedback({
          type: "error",
          text: data.message,
        });
      }
    } catch {
      setSubmitFeedback({
        type: "error",
        text: "Network error submitting answer.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f8ff]">
        <div className="flex items-center gap-3 font-mono text-sm text-blue-700">
          <Terminal className="h-5 w-5 animate-pulse text-blue-600" />
          <span>Initializing DebugArena session...</span>
        </div>
      </div>
    );
  }

  // 1. LOGIN SCREEN
  if (!student) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-sky-50 via-[#f4f8ff] to-white px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-sky-200 bg-white p-6 shadow-xl shadow-blue-900/5 sm:p-8">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-blue-600">
              <Code2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-blue-950">
                DebugArena
              </h1>
              <p className="text-xs text-slate-500">
                College Debugging Challenge • Participant Login
              </p>
            </div>
          </div>

          {loginError && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
              <Ban className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-blue-900">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-blue-900">
                Roll Number *
              </label>
              <input
                type="text"
                required
                value={rollInput}
                onChange={(e) => setRollInput(e.target.value)}
                placeholder="e.g. CS21B042"
                className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3.5 py-2.5 font-mono text-sm uppercase text-slate-900 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-blue-900">
                Team Name{" "}
                <span className="normal-case text-slate-400">(optional)</span>
              </label>
              <input
                type="text"
                value={teamInput}
                onChange={(e) => setTeamInput(e.target.value)}
                placeholder="e.g. NullPointers"
                className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
            >
              {loginLoading ? "Joining..." : "Join Debugging Event"}
            </button>
          </form>

          <div className="mt-6 border-t border-sky-100 pt-4 text-center text-xs text-slate-500">
            One active session is permitted per roll number.{" "}
            <Link
              href="/admin"
              className="font-medium text-blue-600 underline hover:text-blue-800"
            >
              Organizer Admin
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // 2. DISQUALIFIED SCREEN (checked on every poll & API call)
  if (student.status === "disqualified") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f4f8ff] px-4 py-10">
        <div className="w-full max-w-lg rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-xl shadow-rose-900/5 sm:p-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-rose-600">
            <Ban className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold text-rose-800">
            Disqualified
          </h1>
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 font-mono text-sm text-rose-800">
            You were disqualified:{" "}
            {student.disqualification_reason || "Rule violation."}
          </p>
          <p className="mt-4 text-base font-semibold text-blue-950">
            Goodbye, you can leave.
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Blocked for{" "}
            <span className="font-mono font-semibold text-slate-800">
              {student.roll_number}
            </span>
            . Ask organizer if accidental.
          </p>
          <div className="mt-6 flex items-center justify-center gap-6 border-t border-rose-100 pt-4 font-mono text-xs text-slate-500">
            <span>Score: {student.score}</span>
            <span>Time: {student.total_time_seconds}s</span>
          </div>
        </div>
      </div>
    );
  }

  // 3. RULES ACCEPTANCE SCREEN
  if (!student.rules_accepted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f8ff] px-4 py-10">
        <div className="w-full max-w-xl rounded-2xl border border-sky-200 bg-white p-6 shadow-xl shadow-blue-900/5 sm:p-8">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-blue-600">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-blue-950">
                Contest Rules
              </h1>
              <p className="text-xs text-slate-500">
                {student.name} ({student.roll_number})
              </p>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-sky-100 bg-sky-50/60 p-4 text-sm text-slate-700">
            <p className="font-semibold text-amber-800">
              5 Warnings Limit (6th = Disqualified):
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700 sm:text-sm">
              <li>
                No tab/window switching, fullscreen exit, copy/paste,
                right-click, or DevTools.
              </li>
              <li>20s+ disconnect also disqualifies you.</li>
            </ul>
          </div>

          <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 text-sm text-slate-800">
            <input
              type="checkbox"
              checked={rulesChecked}
              onChange={(e) => setRulesChecked(e.target.checked)}
              className="mt-1 h-4 w-4 accent-blue-600"
            />
            <span>I agree to stay in fullscreen on this tab.</span>
          </label>

          <button
            onClick={handleAcceptRules}
            disabled={!rulesChecked || acceptingRules}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Maximize className="h-4 w-4" />
            {acceptingRules
              ? "Entering Fullscreen..."
              : "Accept Rules & Enter Fullscreen"}
          </button>
        </div>
      </div>
    );
  }

  // 4. FULLSCREEN GATE WHEN EVENT IS RUNNING (e.g., started while in lobby or after reinstate)
  if (
    eventState?.status === "running" &&
    fullscreenSupported &&
    !isFullscreen
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f8ff] px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-sky-200 bg-white p-6 text-center shadow-xl shadow-blue-900/5 sm:p-8">
          <Maximize className="mx-auto mb-3 h-10 w-10 text-blue-600" />
          <h2 className="text-xl font-bold text-blue-950">
            Fullscreen Required
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Level {eventState.current_round} is live. Enter fullscreen to
            continue.
          </p>
          <p className="mt-2 text-xs font-medium text-amber-700">
            Warnings: {student.warning_count}/5
          </p>
          {warningToast && (
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              {warningToast}
            </div>
          )}
          <button
            onClick={requestFullscreenSafely}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
          >
            <Maximize className="h-4 w-4" />
            Enter Fullscreen & Continue
          </button>
        </div>
      </div>
    );
  }

  const activeQuestion =
    questions.find((q) => q.id === selectedQuestionId) ?? questions[0] ?? null;
  const activeAnswer = activeQuestion
    ? answers.find((a) => a.question_id === activeQuestion.id)
    : undefined;

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f8ff]">
      {/* Persistent Warning Banner */}
      <div className="bg-rose-600 px-4 py-2 text-center text-xs font-semibold tracking-wide text-white sm:text-sm">
        <span className="inline-flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-100" />
          5 warnings max — 6th violation disqualifies you.
        </span>
      </div>

      {/* Warning Toast for 1st strike */}
      {warningToast && (
        <div className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-center text-xs font-semibold text-amber-900 sm:text-sm">
          {warningToast}
        </div>
      )}

      {/* Top Contest Header */}
      <header className="sticky top-0 z-20 border-b border-sky-200 bg-white/95 shadow-sm backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-blue-600">
              <Code2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold text-blue-950 sm:text-base">
                  {eventState?.event_title ?? "College Debugging Challenge"}
                </h1>
                <span className="rounded-md border border-sky-200 bg-sky-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-800">
                  LEVEL {eventState?.current_round ?? 1}
                </span>
              </div>
              <p className="font-mono text-xs text-slate-500">
                {student.name} • {student.roll_number}
                {student.team_name ? ` • ${student.team_name}` : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {student.warning_count > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-800">
                  Warnings
                </div>
                <div className="font-mono text-sm font-bold text-amber-900">
                  {student.warning_count}/5
                </div>
              </div>
            )}

            <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-blue-700">
                Your Score
              </div>
              <div className="font-mono text-lg font-bold text-blue-700">
                {student.score} pts
              </div>
            </div>

            {eventState && (
              <CountdownTimer
                status={eventState.status}
                roundEndsAt={eventState.round_ends_at}
                pausedRemainingSeconds={eventState.paused_remaining_seconds}
                roundDurationSeconds={eventState.round_duration_seconds}
                serverTimeOffsetMs={serverOffsetMs}
              />
            )}

            {eventState?.status !== "running" &&
              eventState?.status !== "paused" && (
                <button
                  onClick={() => setShowLeaderboard((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-xs font-semibold text-blue-700 shadow-sm transition hover:bg-sky-50"
                >
                  <Trophy className="h-4 w-4 text-blue-600" />
                  <span className="hidden sm:inline">Leaderboard</span>
                </button>
              )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-4 py-6">
        {/* Small Container Box Showing Available Levels */}
        {availableLevels.length > 0 && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-white px-4 py-3 shadow-sm ${eventState?.status === "running"
                ? "w-full"
                : eventState?.status === "ended"
                  ? "mx-auto max-w-3xl"
                  : "mx-auto max-w-2xl"
              }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-950">
              <Layers className="h-4 w-4 text-blue-600" />
              <span>Available Levels</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {availableLevels.map((lvl) => {
                const isActive =
                  eventState?.current_round === lvl.level &&
                  (eventState?.status === "running" ||
                    eventState?.status === "paused");
                const mins = Math.floor(lvl.durationSeconds / 60);
                const secs = lvl.durationSeconds % 60;
                const timeLabel =
                  secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;

                return (
                  <div
                    key={lvl.level}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 font-mono text-xs transition ${isActive
                        ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                        : "border-sky-200 bg-sky-50 text-blue-900"
                      }`}
                  >
                    <span className="font-bold">Level {lvl.level}</span>
                    <span
                      className={`text-[11px] ${isActive ? "text-blue-100" : "text-slate-500"
                        }`}
                    >
                      {lvl.questionCount}Q • {timeLabel}
                    </span>
                    {isActive && (
                      <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                        {eventState?.status === "paused" ? "Paused" : "Live"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* WAITING LOBBY */}
        {eventState?.status === "waiting" && (
          <div className="mx-auto max-w-2xl rounded-2xl border border-sky-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-sky-200 bg-sky-50 text-blue-600">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-bold text-blue-950">
              Waiting Lobby
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Stay here. Level 1 starts soon.
            </p>
            <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-4 py-1.5 font-mono text-xs font-medium text-blue-700">
              <span className="h-2 w-2 animate-ping rounded-full bg-blue-600" />
              Connected
            </div>
            {showLeaderboard && (
              <div className="mt-6 text-left">
                <LeaderboardPanel
                  visible={leaderboardVisible}
                  entries={leaderboardEntries}
                  currentRollNumber={student.roll_number}
                />
              </div>
            )}
          </div>
        )}

        {/* PAUSED STATE */}
        {eventState?.status === "paused" && (
          <div className="mx-auto max-w-xl rounded-2xl border border-amber-300 bg-white p-8 text-center shadow-sm">
            <h2 className="text-xl font-bold text-amber-800">Event Paused</h2>
            <p className="mt-2 text-sm text-slate-600">
              Timer frozen. Please wait.
            </p>
          </div>
        )}

        {/* ENDED STATE */}
        {eventState?.status === "ended" && (
          <div className="mx-auto max-w-3xl space-y-6">
            <div className="rounded-2xl border border-sky-200 bg-white p-6 text-center shadow-sm">
              <h2 className="text-2xl font-bold text-blue-950">
                Event Concluded!
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Final Score:{" "}
                <span className="font-mono font-bold text-blue-700">
                  {student.score} pts
                </span>{" "}
                • Total Time:{" "}
                <span className="font-mono font-semibold text-slate-900">
                  {student.total_time_seconds}s
                </span>
              </p>
            </div>
            <LeaderboardPanel
              visible={leaderboardVisible}
              entries={leaderboardEntries}
              currentRollNumber={student.roll_number}
            />
          </div>
        )}

        {/* RUNNING STATE (leaderboard hidden from students while answering) */}
        {eventState?.status === "running" && (
          <div className="grid grid-cols-1 gap-6">
            <div>
              {questions.length === 0 ? (
                <div className="rounded-2xl border border-sky-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
                  No questions found for Level {eventState.current_round}. Wait
                  for the organizer to add challenges.
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Question Selector Tabs */}
                  <div className="flex flex-wrap gap-2">
                    {questions.map((q, idx) => {
                      const ans = answers.find((a) => a.question_id === q.id);
                      const isSelected = activeQuestion?.id === q.id;
                      const isSolved = Boolean(ans?.is_correct);

                      return (
                        <button
                          key={q.id}
                          onClick={() => {
                            if (autoAdvanceTimerRef.current !== null) {
                              window.clearTimeout(autoAdvanceTimerRef.current);
                              autoAdvanceTimerRef.current = null;
                            }
                            setSelectedQuestionId(q.id);
                            setSubmitFeedback(null);
                          }}
                          className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-xs font-semibold transition ${isSelected
                              ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                              : isSolved
                                ? "border-sky-300 bg-sky-50 text-blue-800 hover:bg-sky-100"
                                : "border-sky-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-sky-50"
                            }`}
                        >
                          {isSolved ? (
                            <CheckCircle2
                              className={`h-3.5 w-3.5 ${isSelected ? "text-white" : "text-blue-600"
                                }`}
                            />
                          ) : (
                            <span
                              className={
                                isSelected ? "text-blue-100" : "text-slate-400"
                              }
                            >
                              Q{idx + 1}
                            </span>
                          )}
                          <span>{q.title}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] ${isSelected
                                ? "bg-blue-700 text-white"
                                : "bg-sky-100 text-blue-800"
                              }`}
                          >
                            {q.points}+{q.max_speed_bonus}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Question Workspace */}
                  {activeQuestion && (
                    <div className="space-y-5 rounded-2xl border border-sky-200 bg-white p-5 shadow-sm sm:p-6">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="text-lg font-bold text-blue-950 sm:text-xl">
                            {activeQuestion.title}
                          </h2>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-700">
                            {activeQuestion.points} pts
                          </span>
                          <span className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-700">
                            +{activeQuestion.max_speed_bonus} speed bonus
                          </span>
                        </div>
                      </div>

                      {/* Interactive Code Editor (student debugs directly inside the question) */}
                      <CodeEditorBlock
                        code={
                          drafts[activeQuestion.id] ?? activeQuestion.buggy_code
                        }
                        language={activeQuestion.language}
                        title={`${activeQuestion.title
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "_")}.${getFileExtension(
                            activeQuestion.language
                          )}`}
                        editable={!activeAnswer?.is_correct}
                        onChange={(nextCode) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [activeQuestion.id]: nextCode,
                          }))
                        }
                        onReset={() => {
                          setDrafts((prev) => ({
                            ...prev,
                            [activeQuestion.id]: activeQuestion.buggy_code,
                          }));
                          setSubmitFeedback(null);
                        }}
                      />

                      {/* Expected Output & Live Run Output */}
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4">
                          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-blue-800">
                            Expected Output
                          </div>
                          <pre className="whitespace-pre-wrap font-mono text-xs font-medium text-blue-950 sm:text-sm">
                            {activeQuestion.expected_output || "N/A"}
                          </pre>
                        </div>

                        <div className="rounded-xl border border-sky-200 bg-white p-4">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-800">
                              Your Run Output
                            </span>
                            {runResults[activeQuestion.id] &&
                              !runResults[activeQuestion.id].running &&
                              activeQuestion.language.toLowerCase() ===
                              "python" && (
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-semibold ${runResults[activeQuestion.id]
                                      .matchesExpected
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-amber-100 text-amber-800"
                                    }`}
                                >
                                  {runResults[activeQuestion.id].matchesExpected
                                    ? "Matches Expected"
                                    : "Output Differs"}
                                </span>
                              )}
                          </div>

                          {!runResults[activeQuestion.id] ? (
                            <p className="font-mono text-xs text-slate-400">
                              {activeQuestion.language.toLowerCase() === "c"
                                ? 'Edit the code and click "Submit Fix".'
                                : 'Edit the code and click "Run Code" / "Preview".'}
                            </p>
                          ) : runResults[activeQuestion.id].running ? (
                            <div className="flex items-center gap-2 font-mono text-xs text-blue-600">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Running...
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {runResults[activeQuestion.id].previewHtml && (
                                <iframe
                                  title="HTML/CSS Preview"
                                  sandbox=""
                                  srcDoc={
                                    runResults[activeQuestion.id].previewHtml
                                  }
                                  className="h-36 w-full rounded-lg border border-sky-200 bg-white"
                                />
                              )}
                              {runResults[activeQuestion.id].output && (
                                <pre className="whitespace-pre-wrap font-mono text-xs text-slate-900 sm:text-sm">
                                  {runResults[activeQuestion.id].output}
                                </pre>
                              )}
                              {runResults[activeQuestion.id].error && (
                                <pre className="whitespace-pre-wrap rounded-lg bg-rose-50 p-2 font-mono text-xs text-rose-700">
                                  {runResults[activeQuestion.id].error}
                                </pre>
                              )}
                              {!runResults[activeQuestion.id].output &&
                                !runResults[activeQuestion.id].previewHtml &&
                                !runResults[activeQuestion.id].error && (
                                  <p className="font-mono text-xs text-slate-400">
                                    (no output)
                                  </p>
                                )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Run & Submit Controls */}
                      {activeAnswer?.is_correct ? (
                        <div className="flex items-center justify-between rounded-xl border border-sky-300 bg-sky-50 p-4">
                          <div className="flex items-center gap-3">
                            <CheckCircle2 className="h-5 w-5 text-blue-600" />
                            <div>
                              <div className="text-sm font-semibold text-blue-950">
                                Solved! +{activeAnswer.points_awarded} pts (+
                                {activeAnswer.speed_bonus_awarded} speed bonus)
                              </div>
                              <div className="font-mono text-xs text-blue-700">
                                Fix accepted: {activeAnswer.submitted_answer}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono text-xs font-medium text-blue-700">
                            {activeAnswer.time_taken_seconds}s
                          </span>
                        </div>
                      ) : (
                        <form onSubmit={handleSubmitAnswer} className="space-y-3">
                          {submitFeedback && (
                            <div
                              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${submitFeedback.type === "success"
                                  ? "border-sky-300 bg-sky-50 text-blue-900"
                                  : "border-rose-200 bg-rose-50 text-rose-800"
                                }`}
                            >
                              {submitFeedback.type === "success" ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-600" />
                              ) : (
                                <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                              )}
                              <span>{submitFeedback.text}</span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-3">
                              {["python", "html", "css"].includes(
                                activeQuestion.language.toLowerCase()
                              ) && (
                                  <button
                                    type="button"
                                    onClick={() => handleRunCode(activeQuestion)}
                                    disabled={
                                      runResults[activeQuestion.id]?.running
                                    }
                                    className="inline-flex items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-sky-100 disabled:opacity-50"
                                  >
                                    {runResults[activeQuestion.id]?.running ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <Play className="h-4 w-4" />
                                    )}
                                    {activeQuestion.language.toLowerCase() ===
                                      "python"
                                      ? "Run Code"
                                      : "Preview"}
                                  </button>
                                )}

                              <button
                                type="submit"
                                disabled={
                                  submitting ||
                                  !(
                                    drafts[activeQuestion.id] ??
                                    activeQuestion.buggy_code
                                  ).trim()
                                }
                                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Send className="h-4 w-4" />
                                {submitting ? "Checking..." : "Submit Fix"}
                              </button>
                            </div>

                            {activeAnswer && activeAnswer.attempts > 0 && (
                              <span className="font-mono text-xs text-slate-500">
                                Attempts: {activeAnswer.attempts}
                              </span>
                            )}
                          </div>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
