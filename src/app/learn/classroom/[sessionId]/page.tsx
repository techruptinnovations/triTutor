"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  HelpCircle,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  PauseCircle,
  Send,
  Sparkles,
  Square,
  Volume2
} from "lucide-react";
import { RoleGate } from "@/components/RoleGate";
import { WhiteboardRenderer } from "@/components/WhiteboardRenderer";
import { apiFetch } from "@/lib/apiClient";
import { BoardBlockSnapshot } from "@/server/services/whiteboard.service";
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

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const VOICE_BADGE_COLORS: Record<VoiceSessionState, string> = {
  idle: "bg-slate-100 text-slate-700",
  connecting: "bg-amber-100 text-amber-800",
  listening: "bg-emerald-100 text-emerald-700",
  processing: "bg-blue-100 text-blue-700",
  speaking: "bg-indigo-100 text-indigo-700",
  interrupted: "bg-orange-100 text-orange-800",
  reconnecting: "bg-amber-100 text-amber-800",
  ended: "bg-slate-200 text-slate-600",
  failed: "bg-red-100 text-red-700"
};

function ClassroomInner({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [blocks, setBlocks] = useState<BoardBlockSnapshot[]>([]);
  const [highlightedTarget, setHighlightedTarget] = useState<string | null>(null);
  const [lastSeq, setLastSeq] = useState(0);
  const [historyCutoffSeq, setHistoryCutoffSeq] = useState<number | null>(null);
  const [focusLatestOnly, setFocusLatestOnly] = useState(true);
  const [allEvents, setAllEvents] = useState<PersistedVisualEvent[]>([]);

  const [voiceState, setVoiceState] = useState<VoiceSessionState>("idle");
  const [transportLabel, setTransportLabel] = useState("Ready (Voice or Text)");
  const [voiceSessionId, setVoiceSessionId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [inputText, setInputText] = useState("");
  const [isStudentSpeakingLive, setIsStudentSpeakingLive] = useState(false);
  const [liveStudentTranscript, setLiveStudentTranscript] = useState<string | null>(null);
  const [liveTutorTranscript, setLiveTutorTranscript] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Practice Quiz State
  const [quizState, setQuizState] = useState<{
    attemptId: string;
    questions: Array<{ id: string; prompt: string; questionType: string; options: string[] }>;
    responses: Record<string, string>;
    feedback: Record<string, string>;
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
  const toolTurnPendingSyncRef = useRef(false);
  const lastSpokenStudentTranscriptRef = useRef<string | null>(null);
  const activeResponseRef = useRef(false);
  const pendingResponseCreateRef = useRef<Record<string, unknown> | null>(null);
  const turnQueueRef = useRef<Promise<void>>(Promise.resolve());
  const boardBottomRef = useRef<HTMLDivElement | null>(null);
  const transcriptBottomRef = useRef<HTMLDivElement | null>(null);

  const applyEventsToBoard = useCallback((events: PersistedVisualEvent[]) => {
    const fresh = events.filter((e) => !seenSeqRef.current.has(e.sequenceNumber));
    if (fresh.length === 0) return;

    fresh.forEach((e) => seenSeqRef.current.add(e.sequenceNumber));
    setAllEvents((prev) => [...prev, ...fresh].sort((a, b) => a.sequenceNumber - b.sequenceNumber));
    setLastSeq((prev) => Math.max(prev, ...fresh.map((f) => f.sequenceNumber)));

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
    if (res.session.whiteboardState?.snapshot?.blocks) {
      setBlocks(res.session.whiteboardState.snapshot.blocks);
      setHighlightedTarget(res.session.whiteboardState.snapshot.highlightedTarget ?? null);
      setLastSeq(res.session.whiteboardState.lastSequenceNumber);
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
    }
  }, [sessionId, applyEventsToBoard]);

  useEffect(() => {
    if (loadedSessionRef.current === sessionId) return;
    loadedSessionRef.current = sessionId;
    void loadSession().catch((e) => setErrorMsg(e instanceof Error ? e.message : "Failed to load classroom"));
  }, [sessionId, loadSession]);

  // Elapsed timer while not paused/ended
  useEffect(() => {
    const timer = setInterval(() => {
      if (!isPaused && session?.status !== "ended") setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isPaused, session?.status]);

  // Periodically poll missed events on reconnect fallback
  useEffect(() => {
    const poller = setInterval(async () => {
      if (isPaused) return;
      const res = await apiFetch<{ events: PersistedVisualEvent[] }>(
        `/api/tutor/sessions/${sessionId}/board/events?after=${lastSeq}`
      ).catch(() => null);
      if (res?.events.length) applyEventsToBoard(res.events);
    }, 5000);
    return () => clearInterval(poller);
  }, [sessionId, lastSeq, isPaused, applyEventsToBoard]);

  const setMicEnabled = (enabled: boolean) => {
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = enabled;
    });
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
    if (rtcAudioRef.current) {
      rtcAudioRef.current.muted = true;
    }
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
    setMicEnabled(true);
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
    u.rate = session?.pace === "slow" ? 0.88 : session?.pace === "fast" ? 1.15 : 1.0;
    u.onstart = () => setVoiceState("speaking");
    u.onend = () => setVoiceState("idle");
    u.onerror = () => setVoiceState("idle");
    window.speechSynthesis.speak(u);
  };

  const sendTextTurn = async (text: string, actionHint?: "repeat" | "simpler" | "practice" | "next") => {
    if (!text.trim() || !session) return;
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

      const refreshed = await apiFetch<{ session: SessionDetail }>(`/api/tutor/sessions/${sessionId}`);
      setSession(refreshed.session);
      setLiveStudentTranscript(null);

      if (session.mode !== "text") {
        speakBrowserFallback(res.speech);
      } else {
        setVoiceState("idle");
      }
    } catch (err) {
      setLiveStudentTranscript(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to send message");
      setVoiceState("failed");
    } finally {
      setBusy(false);
    }
  };

  const startVoiceConnection = async () => {
    if (voiceState === "listening" || voiceState === "connecting" || voiceState === "speaking") {
      // Stop active recording / close RTC cleanly
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
        // Track cleanup happens inside recorder.onstop after flushing the audio blob
        return;
      }
      dcRef.current?.close();
      dcRef.current = null;
      pcRef.current?.close();
      pcRef.current = null;
      setMicEnabled(false);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      activeResponseRef.current = false;
      pendingResponseCreateRef.current = null;
      lastSpokenStudentTranscriptRef.current = null;
      turnQueueRef.current = Promise.resolve();
      setIsStudentSpeakingLive(false);
      setLiveStudentTranscript(null);
      setLiveTutorTranscript(null);
      setVoiceState("idle");
      return;
    }

    setErrorMsg(null);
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
        setTransportLabel("WebRTC Realtime Voice");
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
          const lastTutorMsg = [...(session?.messages ?? [])]
            .reverse()
            .find((m) => m.role === "tutor")?.content;
          safeSendResponseCreate(dc, {
            tool_choice: "none",
            instructions: lastTutorMsg
              ? `Speak this welcome naturally in your warm tutor voice, then wait for the student: "${lastTutorMsg}"`
              : "Warmly greet the student and ask if they are ready to start the lesson."
          });
        };

        dc.onmessage = async (event) => {
          const evt = JSON.parse(event.data) as {
            type: string;
            name?: string;
            call_id?: string;
            arguments?: string;
            transcript?: string;
            delta?: string;
            error?: { message?: string };
          };
          if (evt.type === "response.created") {
            activeResponseRef.current = true;
          } else if (evt.type === "input_audio_buffer.speech_started") {
            setVoiceState("listening");
            setIsStudentSpeakingLive(true);
            lastSpokenStudentTranscriptRef.current = null;
            setLiveStudentTranscript("");
            setLiveTutorTranscript(null);
          } else if (evt.type === "input_audio_buffer.speech_stopped") {
            setIsStudentSpeakingLive(false);
          } else if (evt.type === "conversation.item.input_audio_transcription.delta" && evt.delta) {
            setLiveStudentTranscript((prev) => (prev ?? "") + evt.delta);
          } else if (evt.type === "conversation.item.input_audio_transcription.completed" && evt.transcript) {
            const clean = evt.transcript.trim();
            setIsStudentSpeakingLive(false);
            lastSpokenStudentTranscriptRef.current = clean;
            setLiveStudentTranscript(clean);
          } else if (evt.type === "response.output_audio.delta" || evt.type === "response.audio.delta") {
            if (rtcAudioRef.current) rtcAudioRef.current.muted = false;
            setVoiceState("speaking");
            setLiveTutorTranscript((prev) => prev ?? "");
          } else if (
            (evt.type === "response.output_audio_transcript.delta" ||
              evt.type === "response.audio_transcript.delta") &&
            evt.delta
          ) {
            setLiveTutorTranscript((prev) => (prev ?? "") + evt.delta);
          } else if (
            (evt.type === "response.output_audio_transcript.done" ||
              evt.type === "response.audio_transcript.done") &&
            evt.transcript
          ) {
            setLiveTutorTranscript(evt.transcript.trim());
          } else if (evt.type === "response.done" || evt.type === "response.cancelled") {
            activeResponseRef.current = false;
            setMicEnabled(true);
            setVoiceState("listening");
            setIsStudentSpeakingLive(false);
            if (toolTurnPendingSyncRef.current) {
              toolTurnPendingSyncRef.current = false;
              const refreshed = await apiFetch<{ session: SessionDetail }>(`/api/tutor/sessions/${sessionId}`).catch(
                () => null
              );
              if (refreshed?.session) {
                setSession(refreshed.session);
                setLiveStudentTranscript(null);
                setLiveTutorTranscript(null);
              }
            } else {
              setLiveTutorTranscript((prev) => (prev ? prev : null));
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
            const rawArgs = evt.arguments || "{}";
            // Serialize voice turns so rapid pauses never send concurrent out-of-order requests
            turnQueueRef.current = turnQueueRef.current.then(async () => {
              try {
                const args = JSON.parse(rawArgs) as { studentQuery?: string };
                if (!lastSpokenStudentTranscriptRef.current) {
                  await new Promise((r) => setTimeout(r, 300));
                }
                const rawSpoken = lastSpokenStudentTranscriptRef.current;
                lastSpokenStudentTranscriptRef.current = null;

                // Ignore pure non-Latin ASR noise when the lesson is in English/Spanish/French
                const langPrefix = (session?.language || "en").split(/[-_]/)[0].toLowerCase();
                const isLatinSession = langPrefix === "en" || langPrefix === "es" || langPrefix === "fr";
                if (rawSpoken && isLatinSession && !/[a-zA-Z0-9]/.test(rawSpoken)) {
                  setLiveStudentTranscript(null);
                  setErrorMsg("Didn't catch that clearly in English — please speak again.");
                  dc.send(
                    JSON.stringify({
                      type: "conversation.item.create",
                      item: {
                        type: "function_call_output",
                        call_id: callId,
                        output: JSON.stringify({
                          groundedAnswer: "I didn't catch that clearly. Could you repeat your question?"
                        })
                      }
                    })
                  );
                  safeSendResponseCreate(dc, {
                    tool_choice: "none",
                    instructions: "Politely say you didn't catch that clearly and ask the student to repeat."
                  });
                  return;
                }

                const spokenText = rawSpoken || args.studentQuery || "";
                if (spokenText) {
                  setLiveStudentTranscript(spokenText);
                }
                const turn = await apiFetch<{ speech: string; visualEvents: PersistedVisualEvent[] }>(
                  `/api/tutor/sessions/${sessionId}/message`,
                  {
                    method: "POST",
                    body: JSON.stringify({ text: spokenText, inputMode: "voice" })
                  }
                );
                // Update whiteboard BEFORE instructing Realtime to speak the grounded answer
                toolTurnPendingSyncRef.current = true;
                applyEventsToBoard(turn.visualEvents);
                setLiveTutorTranscript("");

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
                  instructions: `Deliver ONLY this verified tutor response naturally and almost verbatim in your voice, without adding outside facts or changing topics: "${turn.speech}"`
                });
              } catch (err) {
                setErrorMsg(err instanceof Error ? err.message : "Failed to fetch grounded answer.");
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
        // Fallback push-to-talk MediaRecorder -> Whisper STT + Orchestrator + OpenAI TTS MP3
        setTransportLabel(`Fallback STT/TTS (${creds.reason})`);
        const recorder = new MediaRecorder(micStream);
        recorderRef.current = recorder;
        const chunks: BlobPart[] = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          const mimeType = recorder.mimeType || "audio/webm";
          setMicEnabled(false);
      streamRef.current?.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          recorderRef.current = null;

          setVoiceState("processing");
          try {
            const blob = new Blob(chunks, { type: mimeType });
            if (blob.size < 200) {
              setErrorMsg("No audio captured — click Speak, talk into your mic, then click Stop Mic / Send.");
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
        setVoiceState("listening");
      }
    } catch (err) {
      setMicEnabled(false);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setErrorMsg(err instanceof Error ? err.message : "Microphone permission denied or voice unavailable.");
      setVoiceState("failed");
    }
  };

  const startPracticeQuiz = async () => {
    if (!session?.lesson?.id) return;
    try {
      const res = await apiFetch<{
        attempt: { id: string };
        assessment: { questions: Array<{ id: string; prompt: string; questionType: string; options: string[] }> };
      }>("/api/assessments/start", {
        method: "POST",
        body: JSON.stringify({ lessonId: session.lesson.id, sessionId: session.id })
      });
      setQuizState({
        attemptId: res.attempt.id,
        questions: res.assessment.questions,
        responses: {},
        feedback: {}
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to load practice exercise");
    }
  };

  const submitQuizAnswer = async (questionId: string) => {
    if (!quizState) return;
    const response = quizState.responses[questionId];
    if (!response?.trim()) return;
    const res = await apiFetch<{ feedback: string }>(`/api/assessments/${quizState.attemptId}/answer`, {
      method: "POST",
      body: JSON.stringify({ questionId, response })
    });
    setQuizState((prev) =>
      prev ? { ...prev, feedback: { ...prev.feedback, [questionId]: res.feedback } } : null
    );
  };

  const finalizeQuiz = async () => {
    if (!quizState) return;
    const res = await apiFetch<{ attempt: { score: number; passed: boolean } }>(
      `/api/assessments/${quizState.attemptId}/submit`,
      { method: "POST" }
    );
    setQuizState((prev) =>
      prev ? { ...prev, submittedScore: res.attempt.score, passed: res.attempt.passed } : null
    );
  };

  const visibleBlocks = useMemo(() => {
    let computed: BoardBlockSnapshot[];
    if (historyCutoffSeq === null) {
      computed = blocks;
    } else {
      // Replay up to selected event sequence for revisiting earlier board states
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

    if (focusLatestOnly && historyCutoffSeq === null && computed.length > 0) {
      let lastHeadingIdx = -1;
      for (let i = computed.length - 1; i >= 0; i--) {
        if (computed[i].eventType === "heading") {
          lastHeadingIdx = i;
          break;
        }
      }
      return lastHeadingIdx >= 0 ? computed.slice(lastHeadingIdx) : computed.slice(-4);
    }

    return computed;
  }, [blocks, historyCutoffSeq, allEvents, focusLatestOnly]);

  useEffect(() => {
    if (historyCutoffSeq === null) {
      boardBottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [visibleBlocks.length, lastSeq, historyCutoffSeq]);

  useEffect(() => {
    transcriptBottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [session?.messages.length, isStudentSpeakingLive, liveStudentTranscript, liveTutorTranscript]);

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");

  return (
    <div ref={rootRef} className="flex min-h-screen flex-col bg-slate-100 md:h-screen md:overflow-hidden">
      <audio ref={rtcAudioRef} autoPlay playsInline className="hidden" />
      {/* Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
        <div className="flex items-center gap-3">
          <Link href="/learn" className="flex items-center gap-2 text-slate-900">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Sparkles size={16} />
            </div>
            <span className="text-sm font-extrabold tracking-tight">TRI Tutor</span>
          </Link>
          <span className="text-slate-300">|</span>
          <div>
            <div className="text-sm font-bold text-slate-900">{session?.topic.title ?? "Loading..."}</div>
            <div className="text-[11px] text-slate-500">
              {session?.topic.subject} · Stage {session?.state?.currentStep ?? 1}/{session?.state?.totalSteps ?? 5} ({session?.state?.currentPhase ?? "hook"})
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono font-bold text-slate-700">
            {mins}:{secs}
          </span>
          <span className={`rounded-full px-3 py-1 font-bold capitalize ${VOICE_BADGE_COLORS[voiceState]}`}>
            Voice: {voiceState}
          </span>
          <button
            type="button"
            onClick={() => rootRef.current?.requestFullscreen().catch(() => undefined)}
            className="fw-btn-secondary px-2.5 py-1.5 text-xs"
            title="Fullscreen"
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            onClick={async () => {
              if (voiceSessionId) {
                await apiFetch(`/api/voice/sessions/${voiceSessionId}/end`, { method: "POST" }).catch(() => undefined);
              }
              await apiFetch(`/api/tutor/sessions/${sessionId}/end`, { method: "POST" }).catch(() => undefined);
              router.push("/learn/progress");
            }}
            className="fw-btn-secondary px-3 py-1.5 text-xs text-red-600"
          >
            End Lesson
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="grid flex-1 gap-4 p-4 md:min-h-0 md:grid-cols-12">
        {/* LEFT / CENTER: Interactive Whiteboard */}
        <section className="flex flex-col gap-3 md:col-span-8 md:min-h-0">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-700">
              <Volume2 size={14} className="text-blue-600" />
              <span>{transportLabel}</span>
            </div>
            {allEvents.length > 0 ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFocusLatestOnly((p) => !p)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    focusLatestOnly
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {focusLatestOnly ? "Current Board" : "Full History"}
                </button>
                <span className="text-slate-500">Board Step:</span>
                <select
                  value={historyCutoffSeq ?? ""}
                  onChange={(e) => setHistoryCutoffSeq(e.target.value ? Number(e.target.value) : null)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs"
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
          </div>

          <div className="fw-card min-h-[420px] flex-1 overflow-y-auto p-4 md:min-h-0">
            <WhiteboardRenderer blocks={visibleBlocks} highlightedTarget={highlightedTarget} />
            <div ref={boardBottomRef} />

            {quizState ? (
              <div className="mt-6 rounded-2xl border border-blue-200 bg-blue-50/40 p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-slate-900">Guided Practice Check</h3>
                  {quizState.submittedScore !== undefined && quizState.submittedScore !== null ? (
                    <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700">
                      Score: {quizState.submittedScore}% ({quizState.passed ? "Passed" : "Needs Review"})
                    </span>
                  ) : null}
                </div>
                <div className="space-y-4">
                  {quizState.questions.map((q) => (
                    <div key={q.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
                      <div className="font-bold text-slate-900">{q.prompt}</div>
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
                        <button type="button" onClick={() => void submitQuizAnswer(q.id)} className="fw-btn-secondary px-3">
                          Check
                        </button>
                      </div>
                      {quizState.feedback[q.id] ? (
                        <div className="mt-2 text-blue-700">{quizState.feedback[q.id]}</div>
                      ) : null}
                    </div>
                  ))}
                  <button type="button" onClick={() => void finalizeQuiz()} className="fw-btn-primary text-xs">
                    <CheckCircle2 size={14} /> Submit Practice Assessment
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* RIGHT PANEL: Conversation & Lesson Outline */}
        <aside className="flex flex-col gap-4 md:col-span-4 md:min-h-0">
          <div className="fw-card flex min-h-[260px] flex-1 flex-col p-4 md:min-h-0">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase text-slate-500">
              <MessageSquare size={14} className="text-blue-600" />
              Live Conversation Transcript
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1 text-xs">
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
                    {m.role === "student" ? "You" : "TRI Tutor"}
                  </div>
                  <div className="leading-relaxed">{m.content}</div>
                </div>
              ))}
              {isStudentSpeakingLive || liveStudentTranscript !== null ? (
                <div className="ml-6 rounded-xl bg-blue-500/90 p-3 text-white">
                  <div className="mb-0.5 text-[10px] font-bold uppercase opacity-75">
                    {isStudentSpeakingLive ? "You (Speaking live...)" : "You (Live)"}
                  </div>
                  <div className="leading-relaxed">
                    {liveStudentTranscript || "Listening to your voice..."}
                  </div>
                </div>
              ) : null}
              {liveTutorTranscript !== null ? (
                <div className="mr-6 rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-slate-800">
                  <div className="mb-0.5 text-[10px] font-bold uppercase text-blue-600">
                    TRI Tutor (Speaking live)
                  </div>
                  <div className="leading-relaxed">
                    {liveTutorTranscript || "Preparing grounded explanation..."}
                  </div>
                </div>
              ) : null}
              <div ref={transcriptBottomRef} />
            </div>
          </div>

          <div className="fw-card shrink-0 max-h-[220px] overflow-y-auto p-4 text-xs">
            <div className="mb-2 font-bold uppercase text-slate-500">Lesson Navigation</div>
            <div className="space-y-1.5">
              {(session?.lesson?.outlines ?? []).map((o) => {
                const isCurrent = session?.state?.currentPhase === o.phase;
                return (
                  <div
                    key={o.id}
                    className={`rounded-lg px-2.5 py-2 ${
                      isCurrent ? "bg-blue-50 font-bold text-blue-700" : "text-slate-600"
                    }`}
                  >
                    {o.phase.toUpperCase()} — {o.title}
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </div>

      {/* Bottom Controls Dock */}
      <footer className="border-t border-slate-200 bg-white px-5 py-3">
        {errorMsg ? (
          <div className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">{errorMsg}</div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void startVoiceConnection()}
            className={`fw-btn-primary px-4 ${
              voiceState === "listening" || voiceState === "speaking" ? "bg-red-600 hover:bg-red-700" : ""
            }`}
          >
            {voiceState === "listening" || voiceState === "speaking" ? <MicOff size={16} /> : <Mic size={16} />}
            {voiceState === "listening" || voiceState === "speaking" ? "Stop Mic / Send" : "Speak"}
          </button>

          <button
            type="button"
            onClick={() => void stopSpeakingImmediately()}
            className="fw-btn-secondary border-orange-300 text-orange-700"
          >
            <Square size={14} /> Interrupt
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = inputText;
              setInputText("");
              void sendTextTurn(q);
            }}
            className="flex flex-1 min-w-[220px] gap-2"
          >
            <input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Interrupt, ask a question, or answer your tutor..."
              className="fw-input"
              disabled={busy}
            />
            <button type="submit" disabled={busy || !inputText.trim()} className="fw-btn-primary px-4">
              <Send size={15} />
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendTextTurn("Please explain that more simply.", "simpler")}
              className="fw-btn-secondary px-3 py-1.5 text-xs"
            >
              Explain Simpler
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendTextTurn("Can you repeat that step?", "repeat")}
              className="fw-btn-secondary px-3 py-1.5 text-xs"
            >
              Repeat
            </button>
            <button
              type="button"
              onClick={() => void startPracticeQuiz()}
              className="fw-btn-secondary px-3 py-1.5 text-xs"
            >
              Practice This
            </button>
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              className="fw-btn-secondary px-3 py-1.5 text-xs"
            >
              <PauseCircle size={14} /> {isPaused ? "Resume" : "Pause"}
            </button>
            <Link
              href="/learn/history"
              className="fw-btn-secondary px-3 py-1.5 text-xs"
              title="View instructor answers"
            >
              <HelpCircle size={14} /> Help
            </Link>
          </div>
        </div>
      </footer>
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
