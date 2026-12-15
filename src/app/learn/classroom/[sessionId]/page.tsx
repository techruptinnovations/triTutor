"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { jsonrepair } from "jsonrepair";
import {
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  ChevronDown,
  Download,
  Eraser,
  FileText,
  HelpCircle,
  History,
  ListChecks,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  PauseCircle,
  Pencil,
  PlayCircle,
  Presentation,
  Send,
  Square,
  Type,
  Wrench,
  X
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { RoleGate } from "@/components/RoleGate";
import { WhiteboardRenderer } from "@/components/WhiteboardRenderer";
import { apiFetch, apiUrl } from "@/lib/apiClient";
import { BoardBlockSnapshot } from "@/server/services/whiteboard.service";
import { buildLanguageLockDirective } from "@/shared/language";
import { PersistedVisualEvent, VoiceSessionState } from "@/shared/visualContract";

interface SessionDetail {
  id: string;
  topicId: string;
  lessonId: string | null;
  mode: "voice" | "text" | "voice_and_text";
  language: string;
  pace: string;
  status: string;
  topic: { id: string; title: string; subject: string; difficulty: string; learningObjectives: string[] };
  lesson: {
    id: string;
    title: string;
    outlines: Array<{ id: string; phase: string; title: string; promptSummary: string }>;
  } | null;
  state: { currentPhase: string; currentStep: number; totalSteps: number; adaptationLevel: string } | null;
  messages: Array<{ id: string; role: string; content: string; abstained: boolean }>;
  whiteboardState: {
    lastSequenceNumber: number;
    snapshot: { blocks: BoardBlockSnapshot[]; highlightedTarget: string | null };
  } | null;
}

function parseToolArgs(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    return JSON.parse(jsonrepair(cleaned)) as Record<string, unknown>;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const STAGES: Array<{ id: string; label: string }> = [
  { id: "hook", label: "Hook" },
  { id: "concept", label: "Concept" },
  { id: "example_1", label: "Example 1" },
  { id: "example_2", label: "Example 2" },
  { id: "practice", label: "Practice" },
  { id: "misconception", label: "Misconception" },
  { id: "recap", label: "Recap" }
];

const PACE_ORDER = ["slow", "normal", "fast"] as const;

function ClassroomInner({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [blocks, setBlocks] = useState<BoardBlockSnapshot[]>([]);
  const [highlightedTarget, setHighlightedTarget] = useState<string | null>(null);
  const [lastSeq, setLastSeq] = useState(0);
  const [historyCutoffSeq, setHistoryCutoffSeq] = useState<number | null>(null);
  const [focusLatestOnly, setFocusLatestOnly] = useState(true);
  const [allEvents, setAllEvents] = useState<PersistedVisualEvent[]>([]);

  // Crimsora-style board state
  const [pinnedQuestion, setPinnedQuestion] = useState<string | null>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [pace, setPace] = useState<"slow" | "normal" | "fast">("normal");
  const [pencilActive, setPencilActive] = useState(false);
  const [hasInk, setHasInk] = useState(false);
  const [stickyNotes, setStickyNotes] = useState<Array<{ id: string; text: string }>>([]);
  const [addingNote, setAddingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [uploadedProblemImage, setUploadedProblemImage] = useState<string | null>(null);

  // Voice & Messaging state
  const [voiceState, setVoiceState] = useState<VoiceSessionState>("idle");
  const [transportLabel, setTransportLabel] = useState("Ready");
  const [voiceSessionId, setVoiceSessionId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isResuming, setIsResuming] = useState(false);
  const [inputText, setInputText] = useState("");
  const [isStudentSpeakingLive, setIsStudentSpeakingLive] = useState(false);
  const [liveStudentTranscript, setLiveStudentTranscript] = useState<string | null>(null);
  const [liveTutorTranscript, setLiveTutorTranscript] = useState<string | null>(null);
  const [lastSubtitle, setLastSubtitle] = useState<{ speaker: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Practice & Chapter Activity State
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityToast, setActivityToast] = useState<string | null>(null);
  const [stepDrafts, setStepDrafts] = useState<Record<string, string[]>>({});
  const [quizState, setQuizState] = useState<{
    attemptId: string;
    title: string;
    chapterNumber: number;
    totalChapters: number;
    chapterTitle: string;
    activityType: string;
    nextChapter: { chapterNumber: number; chapterTitle: string; activityType: string } | null;
    questions: Array<{
      id: string;
      prompt: string;
      questionType: string;
      options: string[];
      hint?: string | null;
    }>;
    responses: Record<string, string>;
    feedback: Record<string, { text: string; isCorrect: boolean; hint?: string | null }>;
    submittedScore?: number | null;
    passed?: boolean | null;
  } | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const rtcAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const seenSeqRef = useRef<Set<number>>(new Set());
  const loadedSessionRef = useRef<string | null>(null);
  const lastSpokenStudentTranscriptRef = useRef<string | null>(null);
  const isMutedRef = useRef(false);
  const hasStartedRef = useRef(false);
  const isPausedRef = useRef(false);
  const isResumingRef = useRef(false);
  const resumeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectAsResumeRef = useRef(false);
  const liveTutorTranscriptRef = useRef<string>("");
  const activeResponseRef = useRef(false);
  const pendingResponseCreateRef = useRef<Record<string, unknown> | null>(null);
  const turnQueueRef = useRef<Promise<void>>(Promise.resolve());
  const voiceLogQueueRef = useRef<Promise<void>>(Promise.resolve());
  const loggedStudentItemIdsRef = useRef<Set<string>>(new Set());
  const pendingTranscriptionRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  const boardBottomRef = useRef<HTMLDivElement | null>(null);
  const transcriptBottomRef = useRef<HTMLDivElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingInkRef = useRef(false);
  const problemInputRef = useRef<HTMLInputElement | null>(null);

  const applyEventsToBoard = useCallback((events: PersistedVisualEvent[]) => {
    const fresh = events.filter((e) => !seenSeqRef.current.has(e.sequenceNumber));
    if (fresh.length === 0) return;

    fresh.forEach((e) => seenSeqRef.current.add(e.sequenceNumber));
    setAllEvents((prev) => [...prev, ...fresh].sort((a, b) => a.sequenceNumber - b.sequenceNumber));
    setLastSeq((prev) => Math.max(prev, ...fresh.map((f) => f.sequenceNumber)));

    // Reset pinned question on clear_board, then pin if a new practice_question was emitted
    for (const evt of fresh) {
      if (evt.eventType === "clear_board") {
        setPinnedQuestion(null);
      } else if (evt.eventType === "practice_question") {
        const prompt = (evt.payload as Record<string, unknown>).prompt;
        if (typeof prompt === "string" && prompt.trim()) {
          setPinnedQuestion(prompt.trim());
        }
      }
    }

    setBlocks((prev) => {
      let next = [...prev];
      for (const evt of fresh) {
        const p = evt.payload as Record<string, unknown>;
        if (evt.eventType === "clear_board") {
          next = [];
          setHighlightedTarget(null);
        } else if (evt.eventType === "remove_block") {
          next = next.filter((b) => b.blockId !== String(p.blockId));
        } else if (evt.eventType === "highlight") {
          const target = String(p.target ?? "");
          setHighlightedTarget(target);
          next = next.map((b) => ({
            ...b,
            highlighted:
              b.blockId === target || JSON.stringify(b.payload).toLowerCase().includes(target.toLowerCase())
          }));
        } else {
          const blockId = String(p.blockId ?? `blk-${evt.sequenceNumber}`);
          const idx = next.findIndex((b) => b.blockId === blockId);
          const item: BoardBlockSnapshot = { blockId, eventType: evt.eventType, payload: { ...p, blockId } };
          if (idx >= 0) next[idx] = item;
          else next.push(item);
        }
      }
      return next;
    });
  }, []);

  const loadSession = useCallback(async () => {
    const res = await apiFetch<{ session: SessionDetail }>(`/api/tutor/sessions/${sessionId}`);
    setSession(res.session);
    const initiallyPaused = res.session.status === "paused";
    if (initiallyPaused) {
      hasStartedRef.current = true;
      setHasStarted(true);
      isPausedRef.current = true;
      setIsPaused(true);
    } else {
      hasStartedRef.current = false;
      setHasStarted(false);
      isPausedRef.current = false;
      setIsPaused(false);
    }
    if (res.session.pace === "slow" || res.session.pace === "normal" || res.session.pace === "fast") {
      setPace(res.session.pace);
    }
    if (res.session.whiteboardState?.snapshot?.blocks) {
      setBlocks(res.session.whiteboardState.snapshot.blocks);
      setHighlightedTarget(res.session.whiteboardState.snapshot.highlightedTarget ?? null);
      setLastSeq(res.session.whiteboardState.lastSequenceNumber);
      const pinned = res.session.whiteboardState.snapshot.blocks.find(
        (b) => b.eventType === "practice_question" && b.blockId === "active-check"
      );
      if (pinned && typeof pinned.payload?.prompt === "string") {
        setPinnedQuestion(pinned.payload.prompt);
      }
    }
    if (res.session.messages.length > 0) {
      const lastMsg = res.session.messages[res.session.messages.length - 1];
      setLastSubtitle({
        speaker: lastMsg.role === "student" ? "You" : "Lighthouse Tutor",
        text: lastMsg.content
      });
    }

    const evRes = await apiFetch<{ events: PersistedVisualEvent[] }>(
      `/api/tutor/sessions/${sessionId}/board/events?after=0`
    );
    evRes.events.forEach((e) => seenSeqRef.current.add(e.sequenceNumber));
    setAllEvents(evRes.events);

    if (res.session.messages.length === 0) {
      const started = await apiFetch<{
        latestSpeech: string;
        visualEvents: PersistedVisualEvent[];
        session: SessionDetail;
      }>(`/api/tutor/sessions/${sessionId}/start`, { method: "POST" });
      setSession(started.session);
      applyEventsToBoard(started.visualEvents);
      if (started.latestSpeech) {
        setLastSubtitle({ speaker: "Lighthouse Tutor", text: started.latestSpeech });
      }
    }
  }, [sessionId, applyEventsToBoard]);

  useEffect(() => {
    if (loadedSessionRef.current === sessionId) return;
    loadedSessionRef.current = sessionId;
    void loadSession().catch((e) => setErrorMsg(e instanceof Error ? e.message : "Failed to load classroom"));
  }, [sessionId, loadSession]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (hasStarted && !isPaused && !isResuming && session?.status !== "ended") {
        setElapsedSec((s) => s + 1);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [hasStarted, isPaused, isResuming, session?.status]);

  useEffect(() => {
    return () => {
      if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const poller = setInterval(async () => {
      if (!hasStarted || isPaused || isResuming) return;
      const res = await apiFetch<{ events: PersistedVisualEvent[] }>(
        `/api/tutor/sessions/${sessionId}/board/events?after=${lastSeq}`
      ).catch(() => null);
      if (res?.events.length) applyEventsToBoard(res.events);
    }, 5000);
    return () => clearInterval(poller);
  }, [sessionId, lastSeq, hasStarted, isPaused, isResuming, applyEventsToBoard]);

  const markTutorAlive = useCallback(() => {
    if (resumeTimeoutRef.current) {
      clearTimeout(resumeTimeoutRef.current);
      resumeTimeoutRef.current = null;
    }
    if (!hasStartedRef.current) {
      hasStartedRef.current = true;
      setHasStarted(true);
    }
    if (isResumingRef.current) {
      isResumingRef.current = false;
      setIsResuming(false);
    }
    if (isPausedRef.current) {
      isPausedRef.current = false;
      setIsPaused(false);
    }
  }, []);

  const setMicEnabled = (enabled: boolean) => {
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = enabled;
    });
  };

  const togglePause = async () => {
    if (!hasStartedRef.current && !isPausedRef.current) return;
    if (isResumingRef.current) return;

    const nextPaused = !isPausedRef.current;

    if (nextPaused) {
      isPausedRef.current = true;
      setIsPaused(true);
      setIsStudentSpeakingLive(false);
      setMicEnabled(false);
      if (rtcAudioRef.current) rtcAudioRef.current.muted = true;
      pendingResponseCreateRef.current = null;
      if (dcRef.current && dcRef.current.readyState === "open") {
        dcRef.current.send(JSON.stringify({ type: "input_audio_buffer.clear" }));
        dcRef.current.send(JSON.stringify({ type: "response.cancel" }));
        dcRef.current.send(JSON.stringify({ type: "output_audio_buffer.clear" }));
      }
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window && window.speechSynthesis.speaking) {
        window.speechSynthesis.pause();
      }
      if (pcRef.current) {
        setVoiceState("idle");
      }

      const res = await apiFetch<{ session: { status: string } }>(`/api/tutor/sessions/${sessionId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "paused" })
      }).catch(() => null);
      if (res?.session) {
        setSession((prev) => (prev ? { ...prev, status: res.session.status } : prev));
      }
      return;
    }

    // Resume: keep timer stopped while waking the tutor first; start timer once tutor is alive
    isResumingRef.current = true;
    setIsResuming(true);

    const res = await apiFetch<{ session: { status: string } }>(`/api/tutor/sessions/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "active" })
    }).catch(() => null);
    if (res?.session) {
      setSession((prev) => (prev ? { ...prev, status: res.session.status } : prev));
    }

    if (pcRef.current && dcRef.current && dcRef.current.readyState === "open") {
      isPausedRef.current = false;
      setMicEnabled(!isMutedRef.current);
      if (rtcAudioRef.current) rtcAudioRef.current.muted = false;
      setVoiceState("connecting");
      if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
      resumeTimeoutRef.current = setTimeout(() => {
        markTutorAlive();
        setVoiceState(pcRef.current ? "listening" : "idle");
      }, 5000);
      const langLock = buildLanguageLockDirective(session?.language);
      safeSendResponseCreate(dcRef.current, {
        tool_choice: "none",
        instructions:
          `${langLock} The student just clicked Resume after pausing the lesson. Welcome them back briefly in one warm sentence and continue right where you left off.`
      });
    } else if (
      audioRef.current &&
      audioRef.current.paused &&
      audioRef.current.currentTime > 0 &&
      !audioRef.current.ended
    ) {
      isPausedRef.current = false;
      setVoiceState("speaking");
      await audioRef.current.play().catch(() => undefined);
      markTutorAlive();
    } else if (typeof window !== "undefined" && "speechSynthesis" in window && window.speechSynthesis.paused) {
      isPausedRef.current = false;
      window.speechSynthesis.resume();
      setVoiceState("speaking");
      markTutorAlive();
    } else if (session?.mode === "text") {
      markTutorAlive();
    } else {
      isPausedRef.current = false;
      await startVoiceConnection({ isResume: true });
    }
  };

  const toggleMuteMic = () => {
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    if (!isPausedRef.current) {
      setMicEnabled(!nextMuted);
    }
    if (nextMuted) {
      setIsStudentSpeakingLive(false);
      if (dcRef.current && dcRef.current.readyState === "open") {
        dcRef.current.send(JSON.stringify({ type: "input_audio_buffer.clear" }));
      }
    }
  };

  const safeSendResponseCreate = (dc: RTCDataChannel, responsePayload: Record<string, unknown>) => {
    if (dc.readyState !== "open") return;
    if (activeResponseRef.current) {
      pendingResponseCreateRef.current = responsePayload;
      dc.send(JSON.stringify({ type: "response.cancel" }));
      return;
    }
    dc.send(JSON.stringify({ type: "response.create", response: responsePayload }));
  };

  const stopSpeakingImmediately = async () => {
    if (rtcAudioRef.current) rtcAudioRef.current.muted = true;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    pendingResponseCreateRef.current = null;
    if (dcRef.current && dcRef.current.readyState === "open") {
      dcRef.current.send(JSON.stringify({ type: "response.cancel" }));
      dcRef.current.send(JSON.stringify({ type: "output_audio_buffer.clear" }));
    }
    setMicEnabled(!isMutedRef.current);
    setVoiceState(pcRef.current ? "listening" : "interrupted");
    await apiFetch(`/api/tutor/sessions/${sessionId}/interrupt`, { method: "POST" }).catch(() => undefined);
  };

  const speakBrowserFallback = (text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setVoiceState("idle");
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = session?.language || "en";
    u.rate = pace === "slow" ? 0.88 : pace === "fast" ? 1.15 : 1.0;
    u.onstart = () => setVoiceState("speaking");
    u.onend = () => setVoiceState("idle");
    u.onerror = () => setVoiceState("idle");
    window.speechSynthesis.speak(u);
  };

  const cyclePace = async () => {
    const next = PACE_ORDER[(PACE_ORDER.indexOf(pace) + 1) % PACE_ORDER.length];
    setPace(next);
    await apiFetch("/api/student/preferences", {
      method: "PATCH",
      body: JSON.stringify({ pace: next })
    }).catch(() => undefined);
  };

  const sendTextTurn = async (text: string, actionHint?: "repeat" | "simpler" | "practice" | "next") => {
    if (!text.trim() || !session || isPausedRef.current) return;
    setBusy(true);
    setErrorMsg(null);
    setLiveStudentTranscript(text.trim());
    setLiveTutorTranscript(null);
    await stopSpeakingImmediately();
    setVoiceState("processing");

    try {
      const res = await apiFetch<{
        speech: string;
        visualEvents: PersistedVisualEvent[];
        lessonState: { phase: string; currentStep: number; totalSteps: number };
      }>(`/api/tutor/sessions/${sessionId}/message`, {
        method: "POST",
        body: JSON.stringify({ text, inputMode: "text", ...(actionHint ? { actionHint } : {}) })
      });
      setHistoryCutoffSeq(null);
      applyEventsToBoard(res.visualEvents);
      const activityEvt = res.visualEvents.find((e) => e.eventType === "chapter_activity");
      if (activityEvt) {
        void startChapterActivity(
          activityEvt.payload as {
            chapterNumber?: number;
            chapterTitle?: string;
            knowledgeRecordIds?: string[];
            activityType?: "mcq_quiz" | "scenario_check" | "step_order" | "diagnostic_mcq";
          }
        );
      }

      const refreshed = await apiFetch<{ session: SessionDetail }>(`/api/tutor/sessions/${sessionId}`);
      setSession(refreshed.session);
      setLiveStudentTranscript(null);
      setLastSubtitle({ speaker: "Lighthouse Tutor", text: res.speech });

      if (session.mode !== "text") {
        speakBrowserFallback(res.speech);
      } else {
        setVoiceState("idle");
      }
      markTutorAlive();
    } catch (err) {
      setLiveStudentTranscript(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to send message");
      setVoiceState("failed");
    } finally {
      setBusy(false);
    }
  };

  const startVoiceConnection = async (options?: { isResume?: boolean }) => {
    if (voiceState === "listening" || voiceState === "connecting" || voiceState === "speaking") {
      if (options?.isResume) return;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
        return;
      }
      dcRef.current?.close();
      dcRef.current = null;
      pcRef.current?.close();
      pcRef.current = null;
      setMicEnabled(false);
      isMutedRef.current = false;
      setIsMuted(false);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      activeResponseRef.current = false;
      pendingResponseCreateRef.current = null;
      lastSpokenStudentTranscriptRef.current = null;
      liveTutorTranscriptRef.current = "";
      turnQueueRef.current = Promise.resolve();
      voiceLogQueueRef.current = Promise.resolve();
      pendingTranscriptionRef.current?.resolve();
      pendingTranscriptionRef.current = null;
      setIsStudentSpeakingLive(false);
      setLiveStudentTranscript(null);
      setLiveTutorTranscript(null);
      setVoiceState("idle");
      setTransportLabel("Ready");
      return;
    }

    connectAsResumeRef.current = Boolean(options?.isResume);
    setErrorMsg(null);
    isMutedRef.current = false;
    setIsMuted(false);
    setVoiceState("connecting");

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      streamRef.current = micStream;

      const vsRes = await apiFetch<{ voiceSession: { id: string } }>("/api/voice/sessions", {
        method: "POST",
        body: JSON.stringify({ tutorSessionId: sessionId, language: session?.language })
      });
      setVoiceSessionId(vsRes.voiceSession.id);

      const creds = await apiFetch<
        | { mode: "webrtc_realtime"; clientSecret: string; model: string }
        | { mode: "ws_stt_tts_fallback"; reason: string }
      >(`/api/voice/sessions/${vsRes.voiceSession.id}/credentials`, { method: "POST" });

      if (creds.mode === "webrtc_realtime") {
        setTransportLabel("Live Realtime Voice");
        const pc = new RTCPeerConnection();
        pcRef.current = pc;

        const audioEl = rtcAudioRef.current ?? document.createElement("audio");
        audioEl.autoplay = true;
        audioEl.muted = false;
        pc.ontrack = (e) => {
          audioEl.srcObject = e.streams[0];
          void audioEl.play().catch(() => undefined);
        };

        micStream.getTracks().forEach((track) => pc.addTrack(track, micStream));
        const dc = pc.createDataChannel("oai-events");
        dcRef.current = dc;

        dc.onopen = () => {
          const isResumingConnect = connectAsResumeRef.current;
          connectAsResumeRef.current = false;
          if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
          resumeTimeoutRef.current = setTimeout(() => {
            markTutorAlive();
          }, 5000);

          const langLock = buildLanguageLockDirective(session?.language);
          const lastTutorMsg = [...(session?.messages ?? [])]
            .reverse()
            .find((m) => m.role === "tutor")?.content;
          safeSendResponseCreate(dc, {
            tool_choice: "none",
            instructions: isResumingConnect
              ? `${langLock} The student just clicked Resume to continue the lesson. Greet them back warmly in one short sentence and continue right where you left off.`
              : lastTutorMsg
                ? `${langLock} Speak this welcome naturally in your warm tutor voice, then wait for the student: "${lastTutorMsg}"`
                : `${langLock} Warmly greet the student and ask if they are ready to start the lesson.`
          });
        };

        const beginPendingTranscription = () => {
          pendingTranscriptionRef.current?.resolve();
          let resolveFn!: () => void;
          const promise = new Promise<void>((res) => {
            resolveFn = res;
          });
          pendingTranscriptionRef.current = { promise, resolve: resolveFn };
        };

        const resolvePendingTranscription = () => {
          pendingTranscriptionRef.current?.resolve();
          pendingTranscriptionRef.current = null;
        };

        dc.onmessage = async (event) => {
          const evt = JSON.parse(event.data) as {
            type: string;
            item_id?: string;
            name?: string;
            call_id?: string;
            arguments?: string;
            transcript?: string;
            delta?: string;
            error?: { message?: string };
          };

          if (evt.type === "response.created") {
            activeResponseRef.current = true;
            liveTutorTranscriptRef.current = "";
          } else if (evt.type === "input_audio_buffer.speech_started") {
            if (isMutedRef.current || isPausedRef.current) return;
            setVoiceState("listening");
            setIsStudentSpeakingLive(true);
            setLiveStudentTranscript("");
            setLiveTutorTranscript(null);
            beginPendingTranscription();
          } else if (evt.type === "input_audio_buffer.speech_stopped") {
            setIsStudentSpeakingLive(false);
            if (!pendingTranscriptionRef.current) {
              beginPendingTranscription();
            }
          } else if (evt.type === "input_audio_buffer.committed") {
            if (!pendingTranscriptionRef.current) {
              beginPendingTranscription();
            }
          } else if (evt.type === "conversation.item.input_audio_transcription.delta" && evt.delta) {
            setLiveStudentTranscript((prev) => {
              const next = (prev ?? "") + evt.delta;
              setLastSubtitle({ speaker: "You", text: next });
              return next;
            });
          } else if (evt.type === "conversation.item.input_audio_transcription.failed") {
            setIsStudentSpeakingLive(false);
            resolvePendingTranscription();
          } else if (evt.type === "conversation.item.input_audio_transcription.completed" && evt.transcript) {
            const clean = evt.transcript.trim();
            setIsStudentSpeakingLive(false);
            if (!clean || !/[\p{L}\p{N}]/u.test(clean)) {
              setLiveStudentTranscript(null);
              resolvePendingTranscription();
            } else if (!evt.item_id || !loggedStudentItemIdsRef.current.has(evt.item_id)) {
              if (evt.item_id) loggedStudentItemIdsRef.current.add(evt.item_id);
              lastSpokenStudentTranscriptRef.current = clean;
              setLiveStudentTranscript(clean);
              setLastSubtitle({ speaker: "You", text: clean });
              resolvePendingTranscription();

              voiceLogQueueRef.current = voiceLogQueueRef.current.then(async () => {
                await apiFetch(`/api/tutor/sessions/${sessionId}/voice-log`, {
                  method: "POST",
                  body: JSON.stringify({ studentText: clean })
                }).catch(() => undefined);
                const refreshed = await apiFetch<{ session: SessionDetail }>(
                  `/api/tutor/sessions/${sessionId}`
                ).catch(() => null);
                if (refreshed?.session) {
                  setSession(refreshed.session);
                  setLiveStudentTranscript((curr) => (curr === clean ? null : curr));
                }
              });
            } else {
              resolvePendingTranscription();
            }
          } else if (evt.type === "response.output_audio.delta" || evt.type === "response.audio.delta") {
            if (isPausedRef.current) {
              if (rtcAudioRef.current) rtcAudioRef.current.muted = true;
              if (dc.readyState === "open") {
                dc.send(JSON.stringify({ type: "response.cancel" }));
                dc.send(JSON.stringify({ type: "output_audio_buffer.clear" }));
              }
              return;
            }
            if (rtcAudioRef.current) rtcAudioRef.current.muted = false;
            markTutorAlive();
            setVoiceState("speaking");
            setLiveTutorTranscript((prev) => prev ?? "");
          } else if (
            (evt.type === "response.output_audio_transcript.delta" ||
              evt.type === "response.audio_transcript.delta") &&
            evt.delta
          ) {
            liveTutorTranscriptRef.current += evt.delta;
            setLiveTutorTranscript(liveTutorTranscriptRef.current);
            setLastSubtitle({ speaker: "Lighthouse Tutor", text: liveTutorTranscriptRef.current });
          } else if (
            (evt.type === "response.output_audio_transcript.done" ||
              evt.type === "response.audio_transcript.done") &&
            evt.transcript
          ) {
            liveTutorTranscriptRef.current = evt.transcript.trim();
            setLiveTutorTranscript(liveTutorTranscriptRef.current);
            if (liveTutorTranscriptRef.current) {
              setLastSubtitle({ speaker: "Lighthouse Tutor", text: liveTutorTranscriptRef.current });
            }
          } else if (evt.type === "response.done" || evt.type === "response.cancelled") {
            activeResponseRef.current = false;
            if (!isPausedRef.current) {
              markTutorAlive();
            }
            setVoiceState(isPausedRef.current ? "idle" : "listening");
            setIsStudentSpeakingLive(false);

            const spokenTutor = liveTutorTranscriptRef.current.trim();
            liveTutorTranscriptRef.current = "";
            if (spokenTutor) {
              const pendingTx = pendingTranscriptionRef.current?.promise;
              voiceLogQueueRef.current = voiceLogQueueRef.current.then(async () => {
                if (pendingTx) {
                  await Promise.race([
                    pendingTx,
                    new Promise<void>((res) => setTimeout(res, 1500))
                  ]);
                }
                await apiFetch(`/api/tutor/sessions/${sessionId}/voice-log`, {
                  method: "POST",
                  body: JSON.stringify({ tutorText: spokenTutor })
                }).catch(() => undefined);

                const refreshed = await apiFetch<{ session: SessionDetail }>(
                  `/api/tutor/sessions/${sessionId}`
                ).catch(() => null);
                if (refreshed?.session) {
                  setSession(refreshed.session);
                  setLiveTutorTranscript(null);
                }
              });
            }

            if (pendingResponseCreateRef.current) {
              const nextPayload = pendingResponseCreateRef.current;
              pendingResponseCreateRef.current = null;
              safeSendResponseCreate(dc, nextPayload);
            }
          } else if (evt.type === "error" && evt.error?.message) {
            setErrorMsg(evt.error.message);
          } else if (evt.type === "response.function_call_arguments.done" && evt.call_id) {
            const callId = evt.call_id;
            const toolName = evt.name || "draw_on_whiteboard";
            const rawArgs = evt.arguments || "{}";

            turnQueueRef.current = turnQueueRef.current.then(async () => {
              try {
                const args = parseToolArgs(rawArgs) as {
                  clearBoard?: boolean;
                  phase?: string;
                  activeQuestion?: string;
                  visualEvents?: unknown[];
                  studentQuestion?: string;
                  studentQuery?: string;
                  chapterNumber?: number;
                  chapterTitle?: string;
                  knowledgeRecordIds?: string[];
                  activityType?: "mcq_quiz" | "scenario_check" | "step_order" | "diagnostic_mcq";
                };

                if (toolName === "draw_on_whiteboard") {
                  const res = await apiFetch<{ visualEvents: PersistedVisualEvent[]; drawnCount: number }>(
                    `/api/tutor/sessions/${sessionId}/board/draw`,
                    {
                      method: "POST",
                      body: JSON.stringify({
                        clearBoard: Boolean(args.clearBoard),
                        phase: args.phase,
                        activeQuestion: args.activeQuestion,
                        visualEvents: Array.isArray(args.visualEvents) ? args.visualEvents : []
                      })
                    }
                  );
                  setHistoryCutoffSeq(null);
                  applyEventsToBoard(res.visualEvents);
                  if (
                    args.activeQuestion &&
                    res.visualEvents.some((e) => e.eventType === "practice_question")
                  ) {
                    setPinnedQuestion(args.activeQuestion);
                  }
                  if (args.phase) {
                    setSession((prev) =>
                      prev && prev.state
                        ? { ...prev, state: { ...prev.state, currentPhase: args.phase! } }
                        : prev
                    );
                  }
                  const hasFailure = res.drawnCount === 0;
                  dc.send(
                    JSON.stringify({
                      type: "conversation.item.create",
                      item: {
                        type: "function_call_output",
                        call_id: callId,
                        output: JSON.stringify(
                          hasFailure
                            ? {
                                ok: false,
                                drawnCount: 0,
                                error:
                                  "No valid visual blocks were drawn. Ensure each item in visualEvents has valid type and payload (e.g. svg_diagram with svgMarkup, diagram with nodes/edges, table with headers/rows, or heading with text)."
                              }
                            : { ok: true, drawnCount: res.visualEvents.length }
                        )
                      }
                    })
                  );
                  safeSendResponseCreate(dc, {
                    tool_choice: hasFailure ? "auto" : "none"
                  });
                } else if (toolName === "launch_chapter_activity") {
                  const loaded = await startChapterActivity({
                    chapterNumber: args.chapterNumber,
                    chapterTitle: args.chapterTitle,
                    knowledgeRecordIds: args.knowledgeRecordIds,
                    activityType: args.activityType
                  });
                  dc.send(
                    JSON.stringify({
                      type: "conversation.item.create",
                      item: {
                        type: "function_call_output",
                        call_id: callId,
                        output: JSON.stringify(
                          loaded
                            ? {
                                ok: true,
                                openedOnRightPanel: true,
                                chapterNumber: loaded.chapterNumber,
                                activityType: loaded.activityType,
                                questionCount: loaded.questions.length
                              }
                            : { ok: false, error: "Unable to open chapter activity." }
                        )
                      }
                    })
                  );
                  safeSendResponseCreate(dc, {
                    tool_choice: "none",
                    instructions: `${buildLanguageLockDirective(session?.language)} You just opened the interactive ${loaded?.activityType ?? "quiz"} activity for Chapter ${loaded?.chapterNumber ?? args.chapterNumber ?? 1} ('${loaded?.chapterTitle ?? args.chapterTitle ?? ""}') on the right-side panel. Briefly tell the student in 1-2 sentences to answer the quiz on the right before moving on, and STOP teaching until they submit.`
                  });
                } else if (toolName === "escalate_unverified_question") {
                  const q = args.studentQuestion || lastSpokenStudentTranscriptRef.current || "";
                  if (q) {
                    await apiFetch(`/api/tutor/sessions/${sessionId}/voice-log`, {
                      method: "POST",
                      body: JSON.stringify({ escalateQuestion: q })
                    }).catch(() => undefined);
                  }
                  dc.send(
                    JSON.stringify({
                      type: "conversation.item.create",
                      item: {
                        type: "function_call_output",
                        call_id: callId,
                        output: JSON.stringify({ escalated: true })
                      }
                    })
                  );
                  safeSendResponseCreate(dc, {
                    tool_choice: "none",
                    instructions:
                      `${buildLanguageLockDirective(session?.language)} Politely tell the student this question is not in the approved course material and you have logged it for their instructor.`
                  });
                } else {
                  const turn = await apiFetch<{ speech: string; visualEvents: PersistedVisualEvent[] }>(
                    `/api/tutor/sessions/${sessionId}/message`,
                    {
                      method: "POST",
                      body: JSON.stringify({
                        text: lastSpokenStudentTranscriptRef.current || args.studentQuery || "",
                        inputMode: "voice"
                      })
                    }
                  );
                  applyEventsToBoard(turn.visualEvents);
            const activityEvt = turn.visualEvents.find((e) => e.eventType === "chapter_activity");
            if (activityEvt) {
              void startChapterActivity(
                activityEvt.payload as {
                  chapterNumber?: number;
                  chapterTitle?: string;
                  knowledgeRecordIds?: string[];
                  activityType?: "mcq_quiz" | "scenario_check" | "step_order" | "diagnostic_mcq";
                }
              );
            }
                  dc.send(
                    JSON.stringify({
                      type: "conversation.item.create",
                      item: {
                        type: "function_call_output",
                        call_id: callId,
                        output: JSON.stringify({ groundedAnswer: turn.speech })
                      }
                    })
                  );
                  safeSendResponseCreate(dc, {
                    tool_choice: "none",
                    instructions: `${buildLanguageLockDirective(session?.language)} Deliver ONLY this verified tutor response naturally: "${turn.speech}"`
                  });
                }
              } catch (err) {
                const msg = err instanceof Error ? err.message : "Failed to update whiteboard.";
                setErrorMsg(msg);
                if (dc.readyState === "open") {
                  dc.send(
                    JSON.stringify({
                      type: "conversation.item.create",
                      item: {
                        type: "function_call_output",
                        call_id: callId,
                        output: JSON.stringify({ ok: false, error: msg })
                      }
                    })
                  );
                  safeSendResponseCreate(dc, { tool_choice: "none" });
                }
              }
            });
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const sdpRes = await fetch("https://api.openai.com/v1/realtime/calls", {
          method: "POST",
          body: offer.sdp,
          headers: {
            Authorization: `Bearer ${creds.clientSecret}`,
            "Content-Type": "application/sdp"
          }
        });
        if (!sdpRes.ok) {
          const errText = await sdpRes.text().catch(() => "");
          throw new Error(`Realtime WebRTC handshake failed (${sdpRes.status}): ${errText.slice(0, 140)}`);
        }
        const answerSdp = await sdpRes.text();
        await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
        setVoiceState("listening");
      } else {
        setTransportLabel("Push-to-Talk STT/TTS");
        const recorder = new MediaRecorder(micStream);
        recorderRef.current = recorder;
        const chunks: BlobPart[] = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          const mimeType = recorder.mimeType || "audio/webm";
          setMicEnabled(false);
          isMutedRef.current = false;
          setIsMuted(false);
          streamRef.current?.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          recorderRef.current = null;

          setVoiceState("processing");
          try {
            const blob = new Blob(chunks, { type: mimeType });
            if (blob.size < 200) {
              setErrorMsg("No audio captured — click Speak, talk into your mic, then click Stop.");
              setVoiceState("idle");
              return;
            }
            const buffer = await blob.arrayBuffer();
            const base64 = arrayBufferToBase64(buffer);

            const turn = await apiFetch<{
              transcript: string;
              speech: string;
              visualEvents: PersistedVisualEvent[];
              audioBase64: string | null;
              audioMimeType: string | null;
            }>(`/api/voice/sessions/${vsRes.voiceSession.id}/audio-turn`, {
              method: "POST",
              body: JSON.stringify({ audioBase64: base64, mimeType })
            });
            applyEventsToBoard(turn.visualEvents);
            const activityEvt = turn.visualEvents.find((e) => e.eventType === "chapter_activity");
            if (activityEvt) {
              void startChapterActivity(
                activityEvt.payload as {
                  chapterNumber?: number;
                  chapterTitle?: string;
                  knowledgeRecordIds?: string[];
                  activityType?: "mcq_quiz" | "scenario_check" | "step_order" | "diagnostic_mcq";
                }
              );
            }
            const refreshed = await apiFetch<{ session: SessionDetail }>(`/api/tutor/sessions/${sessionId}`);
            setSession(refreshed.session);

            if (turn.audioBase64 && turn.audioMimeType) {
              const audio = new Audio(`data:${turn.audioMimeType};base64,${turn.audioBase64}`);
              audioRef.current = audio;
              setVoiceState("speaking");
              audio.onended = () => setVoiceState("idle");
              audio.onerror = () => speakBrowserFallback(turn.speech);
              await audio.play().catch(() => speakBrowserFallback(turn.speech));
            } else {
              speakBrowserFallback(turn.speech);
            }
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Voice turn failed — try typing below.");
            setVoiceState("failed");
          }
        };

        recorder.start();
        markTutorAlive();
        setVoiceState("listening");
      }
    } catch (err) {
      if (resumeTimeoutRef.current) {
        clearTimeout(resumeTimeoutRef.current);
        resumeTimeoutRef.current = null;
      }
      isResumingRef.current = false;
      setIsResuming(false);
      setMicEnabled(false);
      isMutedRef.current = false;
      setIsMuted(false);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setErrorMsg(err instanceof Error ? err.message : "Microphone permission denied or voice unavailable.");
      setVoiceState("failed");
    }
  };

  const handleUploadProblem = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) return;
      setUploadedProblemImage(dataUrl);
      if (dcRef.current && dcRef.current.readyState === "open") {
        dcRef.current.send(
          JSON.stringify({
            type: "conversation.item.create",
            item: {
              type: "message",
              role: "user",
              content: [
                { type: "input_image", image_url: dataUrl },
                {
                  type: "input_text",
                  text: "I uploaded an image of a problem/code I am working on. Please examine it and guide me using our approved lesson concepts."
                }
              ]
            }
          })
        );
        safeSendResponseCreate(dcRef.current, { tool_choice: "auto" });
      }
    };
    reader.readAsDataURL(file);
  };

  // Freehand pencil annotation handlers
  const handleInkDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pencilActive || !inkCanvasRef.current) return;
    const canvas = inkCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
      canvas.width = Math.round(rect.width);
      canvas.height = Math.round(rect.height);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawingInkRef.current = true;
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
  };

  const handleInkMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingInkRef.current || !inkCanvasRef.current) return;
    const canvas = inkCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
    setHasInk(true);
  };

  const clearInk = () => {
    if (!inkCanvasRef.current) return;
    const ctx = inkCanvasRef.current.getContext("2d");
    ctx?.clearRect(0, 0, inkCanvasRef.current.width, inkCanvasRef.current.height);
    setHasInk(false);
  };

  const startChapterActivity = async (params?: {
    chapterNumber?: number;
    chapterTitle?: string;
    knowledgeRecordIds?: string[];
    activityType?: "mcq_quiz" | "scenario_check" | "step_order" | "diagnostic_mcq";
  }) => {
    setActivityLoading(true);
    setTranscriptOpen(false);
    setActivityOpen(true);
    try {
      const res = await apiFetch<{
        attempt: { id: string };
        chapterNumber: number;
        totalChapters: number;
        chapterTitle: string;
        activityType: string;
        nextChapter: { chapterNumber: number; chapterTitle: string; activityType: string } | null;
        assessment: {
          title: string;
          questions: Array<{
            id: string;
            prompt: string;
            questionType: string;
            options: string[];
            hint?: string | null;
          }>;
        };
      }>(`/api/tutor/sessions/${sessionId}/activity/chapter`, {
        method: "POST",
        body: JSON.stringify(params ?? {})
      });
      const drafts: Record<string, string[]> = {};
      for (const q of res.assessment.questions) {
        if (q.questionType === "step_order" && Array.isArray(q.options)) {
          drafts[q.id] = [...q.options];
        }
      }
      setStepDrafts(drafts);
      const nextState = {
        attemptId: res.attempt.id,
        title: res.assessment.title,
        chapterNumber: res.chapterNumber,
        totalChapters: res.totalChapters,
        chapterTitle: res.chapterTitle,
        activityType: res.activityType,
        nextChapter: res.nextChapter,
        questions: res.assessment.questions,
        responses: {},
        feedback: {}
      };
      setQuizState(nextState);
      return nextState;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to load chapter activity");
      return null;
    } finally {
      setActivityLoading(false);
    }
  };

  const startPracticeQuiz = () => startChapterActivity();

  const moveStepDraft = (questionId: string, index: number, delta: -1 | 1) => {
    setStepDrafts((prev) => {
      const list = [...(prev[questionId] ?? [])];
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= list.length) return prev;
      [list[index], list[nextIdx]] = [list[nextIdx], list[index]];
      return { ...prev, [questionId]: list };
    });
  };

  const submitQuizAnswer = async (questionId: string, explicitResponse?: string) => {
    if (!quizState) return;
    const response = explicitResponse ?? quizState.responses[questionId];
    if (!response?.trim()) return;
    const question = quizState.questions.find((q) => q.id === questionId);

    const res = await apiFetch<{
      answer: { isCorrect: boolean };
      feedback: string;
      hint?: string | null;
      conceptContext?: { title: string; explanation: string };
    }>(`/api/assessments/${quizState.attemptId}/answer`, {
      method: "POST",
      body: JSON.stringify({ questionId, response })
    });

    setQuizState((prev) =>
      prev
        ? {
            ...prev,
            responses: { ...prev.responses, [questionId]: response },
            feedback: {
              ...prev.feedback,
              [questionId]: {
                text: res.feedback,
                isCorrect: res.answer.isCorrect,
                hint: res.hint
              }
            }
          }
        : null
    );

    // On wrong answer: tutor explains the underlying concept ONLY via voice (no whiteboard draw, no direct answer) so student can retry
    if (!res.answer.isCorrect) {
      const langLock = buildLanguageLockDirective(session?.language);
      const conceptInfo = `${res.conceptContext?.title ?? ""}: ${res.conceptContext?.explanation ?? res.hint ?? ""}`.trim();
      if (dcRef.current && dcRef.current.readyState === "open") {
        safeSendResponseCreate(dcRef.current, {
          tool_choice: "none",
          instructions: `${langLock} The student answered "${response}" for the quiz question "${question?.prompt ?? ""}", which is incorrect. Explain the underlying concept (${conceptInfo}) warmly and clearly ONLY through voice so they understand why and can retry. CRITICAL: Do NOT call draw_on_whiteboard, do NOT tell them the exact option letter or direct answer—just explain the concept and invite them to try again.`
        });
      } else if (session?.mode !== "text" && conceptInfo) {
        speakBrowserFallback(
          `Not quite right yet. Think about this concept: ${res.conceptContext?.explanation || res.hint || res.feedback}. Try selecting another answer!`
        );
      }
    }
  };

  const finalizeQuiz = async () => {
    if (!quizState) return;
    const currentQuiz = quizState;
    const res = await apiFetch<{
      attempt: { score: number; passed: boolean };
      correctCount: number;
      totalQuestions: number;
      sessionSummary?: {
        completedQuizzes: number;
        totalChapters: number;
        averageScore: number;
        allChaptersCompleted: boolean;
        chapterScores: Array<{ title: string; score: number; passed: boolean }>;
      } | null;
    }>(`/api/assessments/${currentQuiz.attemptId}/submit`, { method: "POST" });

    const score = res.attempt.score;
    const correctCount = res.correctCount ?? 0;
    const totalQ = res.totalQuestions ?? currentQuiz.questions.length;

    // Close right-side Activity & Transcript drawers so the whiteboard returns full-width / fullscreen
    setActivityOpen(false);
    setTranscriptOpen(false);
    setQuizState(null);

    const summaryText = res.sessionSummary?.allChaptersCompleted
      ? `Topic Complete! Chapter ${currentQuiz.chapterNumber} Score: ${score}% (${correctCount}/${totalQ}) · Overall Average: ${res.sessionSummary.averageScore}%`
      : `Chapter ${currentQuiz.chapterNumber} Quiz Score: ${score}% (${correctCount}/${totalQ}) — Continuing to next chapter...`;
    setActivityToast(summaryText);
    setTimeout(() => setActivityToast(null), 7000);

    const langLock = buildLanguageLockDirective(session?.language);
    if (dcRef.current && dcRef.current.readyState === "open") {
      if (currentQuiz.nextChapter && !res.sessionSummary?.allChaptersCompleted) {
        safeSendResponseCreate(dcRef.current, {
          tool_choice: "auto",
          instructions: `${langLock} The student just submitted Chapter ${currentQuiz.chapterNumber} ('${currentQuiz.chapterTitle}') quiz and scored ${score}% (${correctCount} out of ${totalQ} correct). First warmly announce their score (${score}%), then IMMEDIATELY transition to teaching Chapter ${currentQuiz.nextChapter.chapterNumber}: '${currentQuiz.nextChapter.chapterTitle}' by calling draw_on_whiteboard (clearBoard=true) and explaining it clearly.`
        });
      } else {
        const breakdown = (res.sessionSummary?.chapterScores ?? [])
          .map((c) => `${c.title}: ${c.score}%`)
          .join(", ");
        safeSendResponseCreate(dcRef.current, {
          tool_choice: "auto",
          instructions: `${langLock} The student just submitted the final Chapter ${currentQuiz.chapterNumber} quiz with ${score}% (${correctCount}/${totalQ}) and completed all ${res.sessionSummary?.totalChapters ?? currentQuiz.totalChapters} chapters! Their overall topic average score is ${res.sessionSummary?.averageScore ?? score}% (${breakdown}). Warmly announce their final quiz score, overall topic average, strengths, and key takeaways, and draw a celebratory final Recap on the whiteboard via draw_on_whiteboard.`
        });
      }
    } else if (!res.sessionSummary?.allChaptersCompleted && currentQuiz.nextChapter) {
      void sendTextTurn(
        `I submitted Chapter ${currentQuiz.chapterNumber} quiz (${score}%). Please tell me my score and teach Chapter ${currentQuiz.nextChapter.chapterNumber}: ${currentQuiz.nextChapter.chapterTitle}.`,
        "next"
      );
    } else {
      void sendTextTurn(
        `I finished the final chapter quiz with ${score}% (overall average ${res.sessionSummary?.averageScore ?? score}%). Please share my final score and topic summary!`
      );
    }
  };

  const visibleBlocks = useMemo(() => {
    let computed: BoardBlockSnapshot[];
    if (historyCutoffSeq === null) {
      computed = blocks;
    } else {
      const subset = allEvents.filter((e) => e.sequenceNumber <= historyCutoffSeq);
      const out: BoardBlockSnapshot[] = [];
      for (const evt of subset) {
        const p = evt.payload as Record<string, unknown>;
        if (evt.eventType === "clear_board") out.length = 0;
        else if (evt.eventType !== "highlight" && evt.eventType !== "remove_block") {
          const blockId = String(p.blockId ?? `blk-${evt.sequenceNumber}`);
          const idx = out.findIndex((b) => b.blockId === blockId);
          const item = { blockId, eventType: evt.eventType, payload: { ...p, blockId } };
          if (idx >= 0) out[idx] = item;
          else out.push(item);
        }
      }
      computed = out;
    }

    // Hide the pinned active-check duplicate block if pinnedQuestion is shown above
    const filtered = pinnedQuestion
      ? computed.filter((b) => !(b.eventType === "practice_question" && b.blockId === "active-check"))
      : computed;

    if (focusLatestOnly && historyCutoffSeq === null && filtered.length > 0) {
      let lastHeadingIdx = -1;
      for (let i = filtered.length - 1; i >= 0; i--) {
        if (filtered[i].eventType === "heading") {
          lastHeadingIdx = i;
          break;
        }
      }
      return lastHeadingIdx >= 0 ? filtered.slice(lastHeadingIdx) : filtered.slice(-4);
    }

    return filtered;
  }, [blocks, historyCutoffSeq, allEvents, focusLatestOnly, pinnedQuestion]);

  useEffect(() => {
    if (historyCutoffSeq === null) {
      boardBottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [visibleBlocks.length, lastSeq, historyCutoffSeq]);

  useEffect(() => {
    transcriptBottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [session?.messages.length, isStudentSpeakingLive, liveStudentTranscript, liveTutorTranscript, transcriptOpen]);

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");
  const messageCount = session?.messages.length ?? 0;
  const latestStudentMessage = useMemo(() => {
    const msgs = session?.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === "student") return msgs[i].content;
    }
    return null;
  }, [session?.messages]);

  const latestTutorMessage = useMemo(() => {
    const msgs = session?.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === "tutor") return msgs[i].content;
    }
    return null;
  }, [session?.messages]);

  const studentAnswerDisplay = isStudentSpeakingLive
    ? liveStudentTranscript || "Listening to you..."
    : liveStudentTranscript?.trim() || latestStudentMessage;

  const activeSubtitle = liveTutorTranscript
    ? { speaker: "Lighthouse Tutor", text: liveTutorTranscript }
    : voiceState === "processing"
      ? { speaker: "Lighthouse Tutor", text: "Thinking..." }
      : latestTutorMessage
        ? { speaker: "Lighthouse Tutor", text: latestTutorMessage }
        : lastSubtitle?.speaker === "Lighthouse Tutor"
          ? lastSubtitle
          : null;

  const isMicActive = voiceState === "listening" || voiceState === "connecting" || voiceState === "speaking";

  return (
    <div ref={rootRef} className="flex h-screen flex-col overflow-hidden bg-white">
      <audio ref={rtcAudioRef} autoPlay playsInline className="hidden" />
      <input
        ref={problemInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadProblem(f);
          e.target.value = "";
        }}
      />

      {/* TOP HEADER BAR (Crimsora-inspired) */}
      <header className="fw-no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Link href="/learn" className="flex items-center gap-2 text-slate-900">
            <BrandLogo size="sm" showText={false} />
          </Link>
          <div>
            <div className="text-sm font-extrabold leading-tight text-slate-900">
              {session?.topic.title ?? "Loading..."}
            </div>
            <div className="text-[11px] text-slate-500">
              {session?.topic.subject} · {session?.topic.difficulty}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setTranscriptOpen((p) => {
                const next = !p;
                if (next) setActivityOpen(false);
                return next;
              });
            }}
            className={`relative inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-semibold transition ${
              transcriptOpen
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
            title="Toggle Transcript"
          >
            <MessageSquare size={15} />
            <span className="rounded-full bg-blue-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
              {messageCount}
            </span>
          </button>

          <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono font-semibold text-slate-700">
            {mins}:{secs} / 30:00
          </span>

          <button
            type="button"
            onClick={() => {
              if (activityOpen) {
                setActivityOpen(false);
              } else if (quizState) {
                setTranscriptOpen(false);
                setActivityOpen(true);
              } else {
                void startChapterActivity();
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold transition ${
              activityOpen
                ? "border-indigo-500 bg-indigo-600 text-white"
                : "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
            }`}
            title="Launch interactive chapter quiz and activities"
          >
            <ListChecks size={14} /> Activity
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMaterialsOpen((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 font-semibold text-blue-700 transition hover:bg-blue-100"
              title="Download Slides, Handout, and Study Notes"
            >
              <Download size={14} /> Slides &amp; Notes <ChevronDown size={13} />
            </button>
            {materialsOpen ? (
              <div className="absolute right-0 top-10 z-40 w-56 space-y-1 rounded-2xl border border-slate-200 bg-white p-2 text-xs shadow-xl">
                <a
                  href={apiUrl(`/api/tutor/sessions/${sessionId}/materials?format=slides`)}
                  download
                  onClick={() => setMaterialsOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Presentation size={14} /> Download Slides (.html)
                </a>
                <a
                  href={apiUrl(`/api/tutor/sessions/${sessionId}/materials?format=handout`)}
                  download
                  onClick={() => setMaterialsOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                >
                  <FileText size={14} /> Download Handout (.html)
                </a>
                <a
                  href={apiUrl(`/api/tutor/sessions/${sessionId}/materials?format=notes`)}
                  download
                  onClick={() => setMaterialsOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Download size={14} /> Download Notes (.md)
                </a>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="fw-btn-secondary px-3 py-1.5 text-xs"
          >
            <Download size={14} /> Export PDF
          </button>

          <button
            type="button"
            onClick={() => problemInputRef.current?.click()}
            className="fw-btn-secondary px-3 py-1.5 text-xs"
          >
            <Camera size={14} /> Upload Problem
          </button>

          <button
            type="button"
            onClick={() => void cyclePace()}
            className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 transition hover:bg-amber-100"
            title="Click to switch pace"
          >
            Pace: {pace}
          </button>

          {!hasStarted ? (
            <button
              type="button"
              disabled={voiceState === "connecting"}
              onClick={() => {
                if (session?.mode === "text") {
                  markTutorAlive();
                } else {
                  void startVoiceConnection();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
              title="Connect mic and start lesson"
            >
              <PlayCircle size={14} />
              {voiceState === "connecting" ? "Starting..." : "Start"}
            </button>
          ) : (
            <button
              type="button"
              disabled={isResuming}
              onClick={() => void togglePause()}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold transition disabled:opacity-60 ${
                isPaused
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
              title={isResuming ? "Waking tutor..." : isPaused ? "Resume session" : "Pause session"}
            >
              {isPaused || isResuming ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
              {isResuming ? "Resuming..." : isPaused ? "Resume" : "Pause"}
            </button>
          )}

          <button
            type="button"
            onClick={async () => {
              if (voiceSessionId) {
                await apiFetch(`/api/voice/sessions/${voiceSessionId}/end`, { method: "POST" }).catch(() => undefined);
              }
              await apiFetch(`/api/tutor/sessions/${sessionId}/end`, { method: "POST" }).catch(() => undefined);
              router.push("/learn/progress");
            }}
            className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 transition hover:bg-red-100"
          >
            End
          </button>
        </div>
      </header>

      {/* HORIZONTAL STAGE PROGRESS PILLS */}
      <div className="fw-no-print flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {STAGES.map((st) => {
            const isCurrent = session?.state?.currentPhase === st.id;
            return (
              <span
                key={st.id}
                className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                  isCurrent
                    ? "bg-slate-900 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-500"
                }`}
              >
                {st.label}
              </span>
            );
          })}
        </div>
        <div className="shrink-0 font-mono text-xs font-semibold text-slate-500">
          {session?.state?.currentStep ?? 1}/{session?.state?.totalSteps ?? 7}
        </div>
      </div>

      {/* FULL-WIDTH WIDESCREEN WHITEBOARD + OPTIONAL DOCKED TRANSCRIPT */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          className="fw-print-board relative flex-1 min-w-0 overflow-y-auto px-5 pb-32 pt-4"
          style={{
            backgroundColor: "#ffffff",
            backgroundImage:
              "linear-gradient(to right, #f1f5f9 1px, transparent 1px), linear-gradient(to bottom, #f1f5f9 1px, transparent 1px)",
            backgroundSize: "24px 24px"
          }}
        >
          {/* LEFT-ALIGNED FULL-WIDTH WIDESCREEN WHITEBOARD SURFACE */}
          <div className="relative w-full">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              {/* Pinned Yellow Comprehension Check Banner */}
              {pinnedQuestion ? (
                <div className="flex min-w-[260px] flex-1 items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs shadow-sm">
                  <div className="flex items-center gap-2.5 font-semibold text-amber-950">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-400 text-[11px] font-extrabold text-amber-950">
                      Q
                    </span>
                    <span>{pinnedQuestion}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPinnedQuestion(null)}
                    className="rounded-lg p-1 text-amber-700 hover:bg-amber-200/60"
                    title="Dismiss question"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <div />
              )}

              {/* FLOATING TOP-RIGHT BOARD TOOLBAR */}
              <div className="fw-no-print relative ml-auto flex shrink-0 flex-col items-end gap-2">
          <div className="flex items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-md backdrop-blur">
            <button
              type="button"
              onClick={() => setPencilActive((p) => !p)}
              className={`rounded-xl p-2 transition ${
                pencilActive ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
              title="Toggle Sketch Pen"
            >
              <Pencil size={15} />
            </button>
            {hasInk ? (
              <button
                type="button"
                onClick={clearInk}
                className="rounded-xl p-2 text-red-600 hover:bg-red-50"
                title="Clear Sketch Ink"
              >
                <Eraser size={15} />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setAddingNote((p) => !p)}
              className={`rounded-xl p-2 transition ${
                addingNote ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
              title="Add Text Note"
            >
              <Type size={15} />
            </button>
            <button
              type="button"
              onClick={() => setFocusLatestOnly((p) => !p)}
              className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                focusLatestOnly ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-100"
              }`}
              title="Toggle Current Board vs Full History"
            >
              <History size={14} className="inline mr-1" />
              {focusLatestOnly ? "Current" : "All"}
            </button>
            <button
              type="button"
              onClick={() => rootRef.current?.requestFullscreen().catch(() => undefined)}
              className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
              title="Fullscreen"
            >
              <Maximize2 size={15} />
            </button>
            <button
              type="button"
              onClick={() => setToolsOpen((p) => !p)}
              className={`rounded-xl p-2 transition ${
                toolsOpen ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-100"
              }`}
              title="Board Tools & Practice"
            >
              <Wrench size={15} />
            </button>
          </div>

                {toolsOpen ? (
                  <div className="absolute right-0 top-12 z-30 w-64 space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-lg">
              {allEvents.length > 0 ? (
                <div>
                  <label className="mb-1 block font-bold text-slate-700">Replay Board Step</label>
                  <select
                    value={historyCutoffSeq ?? ""}
                    onChange={(e) => setHistoryCutoffSeq(e.target.value ? Number(e.target.value) : null)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                  >
                    <option value="">Live (Step #{lastSeq})</option>
                    {allEvents.map((e) => (
                      <option key={e.id} value={e.sequenceNumber}>
                        #{e.sequenceNumber} · {e.eventType}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    void startPracticeQuiz();
                  }}
                  className="fw-btn-primary w-full py-1.5 text-xs"
                >
                  Practice This Lesson
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setToolsOpen(false);
                    void sendTextTurn("Please explain that more simply.", "simpler");
                  }}
                  className="fw-btn-secondary w-full py-1.5 text-xs"
                >
                  Explain Simpler
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setToolsOpen(false);
                    void sendTextTurn("Can you repeat that step?", "repeat");
                  }}
                  className="fw-btn-secondary w-full py-1.5 text-xs"
                >
                  Repeat Step
                </button>
                <Link href="/learn/history" className="fw-btn-secondary w-full py-1.5 text-xs">
                  <HelpCircle size={13} /> Instructor Q&amp;A History
                </Link>
              </div>
              <div className="border-t border-slate-100 pt-2.5">
                <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Download Study Materials
                </div>
                <div className="flex flex-col gap-1.5">
                  <a
                    href={apiUrl(`/api/tutor/sessions/${sessionId}/materials?format=slides`)}
                    download
                    className="fw-btn-secondary w-full py-1.5 text-xs"
                  >
                    <Presentation size={13} /> Slides (.html)
                  </a>
                  <a
                    href={apiUrl(`/api/tutor/sessions/${sessionId}/materials?format=handout`)}
                    download
                    className="fw-btn-secondary w-full py-1.5 text-xs"
                  >
                    <FileText size={13} /> Handout (.html)
                  </a>
                  <a
                    href={apiUrl(`/api/tutor/sessions/${sessionId}/materials?format=notes`)}
                    download
                    className="fw-btn-secondary w-full py-1.5 text-xs"
                  >
                    <Download size={13} /> Study Notes (.md)
                  </a>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

          {/* Add Note Inline Prompt */}
          {addingNote ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!noteDraft.trim()) return;
                setStickyNotes((prev) => [...prev, { id: String(Date.now()), text: noteDraft.trim() }]);
                setNoteDraft("");
                setAddingNote(false);
              }}
              className="fw-no-print mb-4 flex gap-2 rounded-2xl border border-blue-200 bg-blue-50/70 p-3"
            >
              <input
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Type a sticky note on the whiteboard..."
                className="fw-input bg-white text-xs"
                autoFocus
              />
              <button type="submit" className="fw-btn-primary px-3 py-1.5 text-xs">
                Pin Note
              </button>
            </form>
          ) : null}

          {/* Student Sticky Notes */}
          {stickyNotes.length > 0 ? (
            <div className="mb-4 flex flex-wrap gap-2">
              {stickyNotes.map((n) => (
                <div
                  key={n.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950 shadow-sm"
                >
                  <span>{n.text}</span>
                  <button
                    type="button"
                    onClick={() => setStickyNotes((prev) => prev.filter((x) => x.id !== n.id))}
                    className="text-amber-700 hover:text-amber-950"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {/* Uploaded Problem Image Preview */}
          {uploadedProblemImage ? (
            <div className="mb-4 rounded-2xl border border-blue-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-700">
                <span>Uploaded Student Problem</span>
                <button
                  type="button"
                  onClick={() => setUploadedProblemImage(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X size={14} />
                </button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={uploadedProblemImage}
                alt="Uploaded problem"
                className="max-h-64 rounded-xl border border-slate-200 object-contain"
              />
            </div>
          ) : null}

          {/* Main Whiteboard Blocks */}
          <div className="relative rounded-3xl border border-slate-200/90 bg-white/95 p-6 shadow-sm">
            {activityToast ? (
              <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 shadow-sm">
                <span>{activityToast}</span>
                <button
                  type="button"
                  onClick={() => setActivityToast(null)}
                  className="text-emerald-700 hover:text-emerald-950"
                >
                  <X size={14} />
                </button>
              </div>
            ) : null}
            <WhiteboardRenderer
              blocks={visibleBlocks}
              highlightedTarget={highlightedTarget}
              sessionId={sessionId}
            />

            {/* Freehand Sketch Overlay */}
            <canvas
              ref={inkCanvasRef}
              onPointerDown={handleInkDown}
              onPointerMove={handleInkMove}
              onPointerUp={() => {
                drawingInkRef.current = false;
              }}
              onPointerLeave={() => {
                drawingInkRef.current = false;
              }}
              className={`absolute inset-0 h-full w-full rounded-3xl ${
                pencilActive ? "cursor-crosshair pointer-events-auto" : "pointer-events-none"
              }`}
            />
          </div>

          <div ref={boardBottomRef} />
        </div>
        </div>

        {/* DOCKED RIGHT CHAPTER ACTIVITY & QUIZ DRAWER */}
        {activityOpen ? (
          <aside className="fw-no-print flex w-[420px] max-w-full shrink-0 flex-col border-l border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                  <ListChecks size={14} />
                  {quizState
                    ? `Chapter ${quizState.chapterNumber} of ${quizState.totalChapters} Activity`
                    : "Chapter Activity"}
                </div>
                {quizState ? (
                  <div className="mt-0.5 text-xs font-semibold text-slate-700">
                    {quizState.chapterTitle} ·{" "}
                    <span className="capitalize text-indigo-600">
                      {quizState.activityType.replace(/_/g, " ")}
                    </span>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setActivityOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                title="Close and expand whiteboard"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4 pb-28 text-xs">
              {activityLoading || !quizState ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-slate-500">
                  {activityLoading ? "Generating chapter activity..." : "Preparing questions..."}
                </div>
              ) : (
                <>
                  {quizState.questions.map((q, idx) => {
                    const fb = quizState.feedback[q.id];
                    const draftSteps = stepDrafts[q.id] ?? q.options ?? [];
                    return (
                      <div
                        key={q.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                            Question {idx + 1} ·{" "}
                            {q.questionType === "step_order"
                              ? "Order Steps"
                              : q.questionType === "mcq"
                                ? "Multiple Choice"
                                : "Short Answer"}
                          </span>
                          {fb ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                fb.isCorrect
                                  ? "bg-emerald-100 text-emerald-700"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {fb.isCorrect ? "Correct" : "Try Again"}
                            </span>
                          ) : null}
                        </div>

                        <div className="text-sm font-bold text-slate-900">{q.prompt}</div>

                        {q.questionType === "mcq" && Array.isArray(q.options) && q.options.length > 0 ? (
                          <div className="mt-2.5 space-y-1.5">
                            {q.options.map((opt, optIdx) => {
                              const selected = quizState.responses[q.id] === opt;
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  onClick={() => void submitQuizAnswer(q.id, opt)}
                                  className={`flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-left transition ${
                                    selected
                                      ? fb?.isCorrect
                                        ? "border-emerald-500 bg-emerald-50 font-semibold text-emerald-950"
                                        : "border-amber-500 bg-amber-50 font-semibold text-amber-950"
                                      : "border-slate-200 bg-white text-slate-800 hover:border-blue-300"
                                  }`}
                                >
                                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-current text-[10px] font-bold">
                                    {String.fromCharCode(65 + optIdx)}
                                  </span>
                                  <span>{opt}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : q.questionType === "step_order" ? (
                          <div className="mt-2.5 space-y-2">
                            {draftSteps.map((stepText, sIdx) => (
                              <div
                                key={`${stepText}-${sIdx}`}
                                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                                    {sIdx + 1}
                                  </span>
                                  <span className="text-slate-800">{stepText}</span>
                                </div>
                                <div className="flex shrink-0 gap-1">
                                  <button
                                    type="button"
                                    disabled={sIdx === 0}
                                    onClick={() => moveStepDraft(q.id, sIdx, -1)}
                                    className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                  >
                                    <ArrowUp size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={sIdx === draftSteps.length - 1}
                                    onClick={() => moveStepDraft(q.id, sIdx, 1)}
                                    className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                  >
                                    <ArrowDown size={11} />
                                  </button>
                                </div>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => void submitQuizAnswer(q.id, draftSteps.join(" || "))}
                              className="fw-btn-secondary w-full py-1.5 text-xs"
                            >
                              Check Step Order
                            </button>
                          </div>
                        ) : (
                          <div className="mt-2 flex gap-2">
                            <input
                              value={quizState.responses[q.id] ?? ""}
                              onChange={(e) =>
                                setQuizState((p) =>
                                  p ? { ...p, responses: { ...p.responses, [q.id]: e.target.value } } : null
                                )
                              }
                              placeholder="Type your answer..."
                              className="fw-input"
                            />
                            <button
                              type="button"
                              onClick={() => void submitQuizAnswer(q.id)}
                              className="fw-btn-secondary px-3"
                            >
                              Check
                            </button>
                          </div>
                        )}

                        {fb ? (
                          <div className="mt-2 space-y-1">
                            <div
                              className={`font-semibold ${
                                fb.isCorrect ? "text-emerald-700" : "text-amber-800"
                              }`}
                            >
                              {fb.text}
                            </div>
                            {!fb.isCorrect && fb.hint ? (
                              <div className="flex items-center gap-1 text-[11px] text-slate-600">
                                <HelpCircle size={12} /> Hint: {fb.hint}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => void finalizeQuiz()}
                    className="fw-btn-primary w-full py-2.5 text-xs"
                  >
                    <CheckCircle2 size={14} /> Submit Chapter Quiz &amp; Continue
                  </button>
                </>
              )}
            </div>
          </aside>
        ) : null}

        {/* DOCKED RIGHT TRANSCRIPT DRAWER (never overlaps whiteboard) */}
        {transcriptOpen && !activityOpen ? (
          <aside className="fw-no-print flex w-96 max-w-full shrink-0 flex-col border-l border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-600">
                <MessageSquare size={14} className="text-blue-600" />
                Live Conversation Transcript
              </div>
              <button
                type="button"
                onClick={() => setTranscriptOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4 pb-24 text-xs">
              {(session?.messages ?? []).map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-3 ${
                    m.role === "student"
                      ? "ml-6 bg-blue-600 text-white"
                      : "mr-6 border border-slate-200 bg-slate-50 text-slate-800"
                  }`}
                >
                  <div className="mb-0.5 text-[10px] font-bold uppercase opacity-75">
                    {m.role === "student" ? "You" : "Lighthouse Tutor"}
                  </div>
                  <div className="leading-relaxed">{m.content}</div>
                </div>
              ))}
              {isStudentSpeakingLive || liveStudentTranscript !== null ? (
                <div className="ml-6 rounded-xl bg-blue-500/90 p-3 text-white">
                  <div className="mb-0.5 text-[10px] font-bold uppercase opacity-75">
                    {isStudentSpeakingLive ? "You (Speaking live...)" : "You (Live)"}
                  </div>
                  <div className="leading-relaxed">{liveStudentTranscript || "Listening to your voice..."}</div>
                </div>
              ) : null}
              {liveTutorTranscript !== null ? (
                <div className="mr-6 rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-slate-800">
                  <div className="mb-0.5 text-[10px] font-bold uppercase text-blue-600">Lighthouse Tutor (Speaking)</div>
                  <div className="leading-relaxed">{liveTutorTranscript || "Speaking..."}</div>
                </div>
              ) : null}
              <div ref={transcriptBottomRef} />
            </div>
          </aside>
        ) : null}
      </div>

      {/* FLOATING CRIMSORA-STYLE BOTTOM VOICE PILL */}
      <div className="fw-no-print pointer-events-none fixed inset-x-0 bottom-4 z-30 flex flex-col items-center px-4">
        {errorMsg ? (
          <div className="pointer-events-auto mb-2 max-w-2xl rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs text-red-700 shadow">
            {errorMsg}
          </div>
        ) : null}

        {!hasStarted ? (
          <div className="pointer-events-auto mb-2 flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50/95 px-4 py-1.5 text-xs font-semibold text-blue-900 shadow-md backdrop-blur">
            <span>
              {voiceState === "connecting"
                ? "Connecting microphone and starting Lighthouse Tutor..."
                : "Mic is not connected yet — click Start to connect your mic and begin."}
            </span>
            {voiceState !== "connecting" ? (
              <button
                type="button"
                onClick={() => {
                  if (session?.mode === "text") {
                    markTutorAlive();
                  } else {
                    void startVoiceConnection();
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
              >
                <PlayCircle size={12} /> Start
              </button>
            ) : null}
          </div>
        ) : isResuming ? (
          <div className="pointer-events-auto mb-2 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/95 px-4 py-1.5 text-xs font-semibold text-blue-900 shadow-md backdrop-blur">
            <span>Waking Lighthouse Tutor — timer will resume as soon as tutor speaks...</span>
          </div>
        ) : isPaused ? (
          <div className="pointer-events-auto mb-2 flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50/95 px-4 py-1.5 text-xs font-semibold text-amber-900 shadow-md backdrop-blur">
            <span>Session paused — mic, tutor speech, and timer are stopped.</span>
            <button
              type="button"
              onClick={() => void togglePause()}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
            >
              <PlayCircle size={12} /> Resume
            </button>
          </div>
        ) : null}

        {!transcriptOpen && studentAnswerDisplay ? (
          <div className="pointer-events-auto mb-1.5 max-w-3xl rounded-xl border border-blue-500/40 bg-blue-600/95 px-3.5 py-1.5 text-center text-xs leading-relaxed text-white shadow-md backdrop-blur">
            <span className="mr-1.5 font-bold text-blue-100">
              {isStudentSpeakingLive ? "You (Speaking):" : "You:"}
            </span>
            <span className="line-clamp-2">{studentAnswerDisplay}</span>
          </div>
        ) : null}

        {activeSubtitle && activeSubtitle.text ? (
          <div className="pointer-events-auto mb-2 max-w-3xl rounded-xl border border-slate-700/70 bg-slate-900/90 px-4 py-2 text-center text-xs leading-relaxed text-white shadow-lg backdrop-blur">
            <span className="mr-1.5 font-bold text-sky-300">{activeSubtitle.speaker}:</span>
            <span>{activeSubtitle.text}</span>
          </div>
        ) : null}

        <div className="pointer-events-auto flex w-full max-w-3xl flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200 bg-white/95 px-3.5 py-2 shadow-xl backdrop-blur">
          <div className="flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                isResuming
                  ? "bg-blue-500 animate-pulse"
                  : isPaused
                    ? "bg-amber-500"
                    : !hasStarted && voiceState !== "connecting"
                      ? "bg-slate-400"
                      : isMicActive && isMuted
                        ? "bg-amber-500"
                        : voiceState === "speaking" || voiceState === "listening"
                          ? "bg-emerald-500 animate-pulse"
                          : voiceState === "connecting" || voiceState === "processing"
                            ? "bg-amber-500 animate-pulse"
                            : voiceState === "failed"
                              ? "bg-red-500"
                              : "bg-slate-400"
              }`}
            />
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
              {isResuming
                ? "RESUMING"
                : isPaused
                  ? "PAUSED"
                  : isMicActive && isMuted
                    ? "MUTED"
                    : !hasStarted && voiceState === "idle"
                      ? "NOT STARTED"
                      : voiceState === "idle"
                        ? transportLabel
                        : voiceState}
            </span>
          </div>

          {voiceState === "speaking" || voiceState === "listening" ? (
            <div className="flex h-4 items-center gap-0.5" aria-hidden="true">
              {[0, 150, 300, 100].map((delay, i) => (
                <span
                  key={i}
                  className="fw-wave-bar h-3.5 w-0.5 rounded-full bg-blue-600"
                  style={{ animationDelay: `${delay}ms` }}
                />
              ))}
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = inputText;
              setInputText("");
              void sendTextTurn(q);
            }}
            className="flex min-w-[180px] flex-1 items-center gap-1.5"
          >
            <input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isPaused ? "Session paused — click Resume to continue." : "Type here if you can't speak."}
              className="w-full rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-400"
              disabled={busy || isPaused}
            />
            <button
              type="submit"
              disabled={busy || isPaused || !inputText.trim()}
              className="rounded-xl p-2 text-blue-600 transition hover:bg-blue-50 disabled:opacity-40"
              title="Send message"
            >
              <Send size={15} />
            </button>
          </form>

          {voiceState === "speaking" ? (
            <button
              type="button"
              onClick={() => void stopSpeakingImmediately()}
              className="rounded-xl border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
              title="Interrupt tutor"
            >
              <Square size={12} className="inline mr-1" /> Interrupt
            </button>
          ) : null}

          {isMicActive ? (
            <button
              type="button"
              onClick={toggleMuteMic}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                isMuted
                  ? "border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200"
                  : "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
              title={isMuted ? "Unmute your microphone" : "Mute your microphone so AI speaks without interruption"}
            >
              {isMuted ? <MicOff size={15} /> : <Mic size={15} />}
              <span className="hidden sm:inline">{isMuted ? "Unmute" : "Mute"}</span>
            </button>
          ) : null}

          <button
            type="button"
            disabled={(isPaused && !isMicActive) || isResuming}
            onClick={() => void startVoiceConnection()}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-45 ${
              isMicActive
                ? "bg-red-600 text-white hover:bg-red-700"
                : "bg-blue-600 text-white hover:bg-blue-700"
            }`}
            title={isMicActive ? "End Live Voice" : hasStarted ? "Reconnect Mic" : "Start Lesson & Connect Mic"}
          >
            {isMicActive ? <Square size={14} /> : <Mic size={15} />}
            <span className="hidden sm:inline">{isMicActive ? "Stop" : hasStarted ? "Speak" : "Start"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function StudentClassroomPage() {
  const params = useParams<{ sessionId: string }>();
  return (
    <RoleGate allowedRoles={["student", "admin", "instructor", "platform_admin"]}>
      {() => <ClassroomInner sessionId={params.sessionId} />}
    </RoleGate>
  );
}
