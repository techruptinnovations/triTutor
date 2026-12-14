"use client";

import { useSearchParams } from "next/navigation";
import React, { Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  HelpCircle,
  Layers,
  ListChecks,
  RotateCw,
  Sparkles
} from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/apiClient";

interface ActivitiesResponse {
  topics: Array<{
    id: string;
    title: string;
    subject: string;
    difficulty: string;
    lessons: Array<{ id: string; title: string }>;
  }>;
  selectedTopic: {
    id: string;
    title: string;
    subject: string;
    difficulty: string;
    lessonId: string | null;
  } | null;
  flashcards: Array<{
    id: string;
    badge: string;
    front: string;
    back: string;
    shortcut: string | null;
    menuPath: string | null;
  }>;
  stepChallenges: Array<{
    id: string;
    title: string;
    softwareName: string | null;
    correctSteps: string[];
    shuffledSteps: string[];
  }>;
  recentAttempts: Array<{
    id: string;
    title: string;
    status: string;
    score: number | null;
    passed: boolean | null;
    startedAt: string;
  }>;
}

interface QuizSessionState {
  attemptId: string;
  title: string;
  questions: Array<{
    id: string;
    questionType: string;
    prompt: string;
    options: string[];
    hint?: string | null;
  }>;
  responses: Record<string, string>;
  feedback: Record<string, { text: string; isCorrect: boolean; hint?: string | null }>;
  submittedScore?: number | null;
  passed?: boolean | null;
}

function ActivitiesContent() {
  const searchParams = useSearchParams();
  const initialTopic = searchParams.get("topicId") || "";
  const [selectedTopicId, setSelectedTopicId] = useState(initialTopic);
  const [tab, setTab] = useState<"quiz" | "flashcards" | "steps">("quiz");

  // Quiz state
  const [quiz, setQuiz] = useState<QuizSessionState | null>(null);
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);

  // Flashcards state
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(new Set());

  // Step challenge state
  const [stepOrderMap, setStepOrderMap] = useState<Record<string, string[]>>({});
  const [stepCheckedMap, setStepCheckedMap] = useState<Record<string, boolean | null>>({});

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["student", "activities", selectedTopicId],
    queryFn: () => {
      const qs = selectedTopicId ? `?topicId=${encodeURIComponent(selectedTopicId)}` : "";
      return apiFetch<ActivitiesResponse>(`/api/student/activities${qs}`);
    }
  });

  useEffect(() => {
    if (!selectedTopicId && data?.selectedTopic?.id) {
      setSelectedTopicId(data.selectedTopic.id);
    }
  }, [selectedTopicId, data?.selectedTopic?.id]);

  useEffect(() => {
    setCardIdx(0);
    setFlipped(false);
    setQuiz(null);
    setQuizError(null);
    if (data?.stepChallenges) {
      const init: Record<string, string[]> = {};
      for (const ch of data.stepChallenges) {
        init[ch.id] = [...ch.shuffledSteps];
      }
      setStepOrderMap(init);
      setStepCheckedMap({});
    }
  }, [data?.selectedTopic?.id, data?.stepChallenges]);

  const startQuiz = async () => {
    const lessonId = data?.selectedTopic?.lessonId;
    if (!lessonId) {
      setQuizError("No published lesson found for this topic yet.");
      return;
    }
    setQuizBusy(true);
    setQuizError(null);
    try {
      const res = await apiFetch<{
        attempt: { id: string };
        assessment: {
          title: string;
          questions: Array<{
            id: string;
            questionType: string;
            prompt: string;
            options: string[];
            hint?: string | null;
          }>;
        };
      }>("/api/assessments/start", {
        method: "POST",
        body: JSON.stringify({ lessonId })
      });
      setQuiz({
        attemptId: res.attempt.id,
        title: res.assessment.title,
        questions: res.assessment.questions,
        responses: {},
        feedback: {}
      });
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : "Could not start quiz.");
    } finally {
      setQuizBusy(false);
    }
  };

  const checkAnswer = async (questionId: string, explicitResponse?: string) => {
    if (!quiz) return;
    const response = explicitResponse ?? quiz.responses[questionId];
    if (!response?.trim()) return;
    const res = await apiFetch<{
      answer: { isCorrect: boolean };
      feedback: string;
      hint?: string | null;
    }>(`/api/assessments/${quiz.attemptId}/answer`, {
      method: "POST",
      body: JSON.stringify({ questionId, response })
    });
    setQuiz((prev) =>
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
  };

  const submitQuiz = async () => {
    if (!quiz) return;
    const res = await apiFetch<{ attempt: { score: number; passed: boolean } }>(
      `/api/assessments/${quiz.attemptId}/submit`,
      { method: "POST" }
    );
    setQuiz((prev) =>
      prev
        ? { ...prev, submittedScore: res.attempt.score, passed: res.attempt.passed }
        : null
    );
    void refetch();
  };

  const moveStep = (challengeId: string, index: number, delta: -1 | 1) => {
    setStepOrderMap((prev) => {
      const list = [...(prev[challengeId] ?? [])];
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= list.length) return prev;
      [list[index], list[nextIdx]] = [list[nextIdx], list[index]];
      return { ...prev, [challengeId]: list };
    });
    setStepCheckedMap((prev) => ({ ...prev, [challengeId]: null }));
  };

  const flashcards = data?.flashcards ?? [];
  const activeCard = flashcards[cardIdx] ?? null;

  return (
    <StudentShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              Activities &amp; Quizzes
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Practice with interactive quizzes, flip flashcards, and workflow step challenges grounded in your lessons.
            </p>
          </div>
          {data?.topics.length ? (
            <select
              value={selectedTopicId}
              onChange={(e) => setSelectedTopicId(e.target.value)}
              className="fw-input w-auto min-w-[220px]"
            >
              {data.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.subject})
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("quiz")}
            className={tab === "quiz" ? "fw-btn-primary text-xs" : "fw-btn-secondary text-xs"}
          >
            <ListChecks size={15} /> Interactive Quiz
          </button>
          <button
            type="button"
            onClick={() => setTab("flashcards")}
            className={tab === "flashcards" ? "fw-btn-primary text-xs" : "fw-btn-secondary text-xs"}
          >
            <Layers size={15} /> Flashcards ({flashcards.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("steps")}
            className={tab === "steps" ? "fw-btn-primary text-xs" : "fw-btn-secondary text-xs"}
          >
            <Sparkles size={15} /> Step Order Challenge ({data?.stepChallenges.length ?? 0})
          </button>
        </div>

        {isLoading ? (
          <div className="fw-card p-6 text-sm text-slate-500 dark:text-slate-400">
            Loading activities...
          </div>
        ) : !data?.selectedTopic ? (
          <div className="fw-card p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No published topics available yet. Once an instructor publishes a topic, quizzes and activities will appear here.
          </div>
        ) : tab === "quiz" ? (
          <div className="space-y-4">
            <div className="fw-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {quiz ? quiz.title : `${data.selectedTopic.title} — Knowledge Quiz`}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Test your understanding with multiple-choice and short-answer checks. Passing updates your lesson progress to 100%.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={quizBusy}
                  onClick={() => void startQuiz()}
                  className="fw-btn-primary text-xs"
                >
                  {quizBusy ? "Generating..." : quiz ? "Restart New Quiz" : "Start Quiz"}
                </button>
              </div>

              {quizError ? (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {quizError}
                </div>
              ) : null}

              {quiz ? (
                <div className="mt-6 space-y-4">
                  {quiz.submittedScore !== undefined && quiz.submittedScore !== null ? (
                    <div
                      className={`rounded-xl border p-4 text-sm font-bold ${
                        quiz.passed
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                          : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                      }`}
                    >
                      Final Score: {quiz.submittedScore}% — {quiz.passed ? "Passed! Lesson marked complete." : "Keep practicing and try again."}
                    </div>
                  ) : null}

                  {quiz.questions.map((q, idx) => {
                    const fb = quiz.feedback[q.id];
                    return (
                      <div
                        key={q.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                      >
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                            Question {idx + 1} · {q.questionType === "mcq" ? "Multiple Choice" : "Short Answer"}
                          </span>
                          {fb ? (
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-bold ${
                                fb.isCorrect
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                              }`}
                            >
                              {fb.isCorrect ? "Correct" : "Review"}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{q.prompt}</p>

                        {q.questionType === "mcq" && Array.isArray(q.options) && q.options.length > 0 ? (
                          <div className="mt-3 space-y-2">
                            {q.options.map((opt, optIdx) => {
                              const selected = quiz.responses[q.id] === opt;
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  onClick={() => void checkAnswer(q.id, opt)}
                                  className={`flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition ${
                                    selected
                                      ? fb?.isCorrect
                                        ? "border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-100"
                                        : "border-blue-500 bg-blue-50 text-blue-950 dark:bg-blue-950/60 dark:text-blue-100"
                                      : "border-slate-200 bg-white text-slate-800 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                  }`}
                                >
                                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[10px] font-bold">
                                    {String.fromCharCode(65 + optIdx)}
                                  </span>
                                  <span>{opt}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="mt-3 flex gap-2">
                            <input
                              value={quiz.responses[q.id] ?? ""}
                              onChange={(e) =>
                                setQuiz((p) =>
                                  p ? { ...p, responses: { ...p.responses, [q.id]: e.target.value } } : null
                                )
                              }
                              placeholder="Type your answer..."
                              className="fw-input"
                            />
                            <button
                              type="button"
                              onClick={() => void checkAnswer(q.id)}
                              className="fw-btn-secondary shrink-0 px-3"
                            >
                              Check
                            </button>
                          </div>
                        )}

                        {fb ? (
                          <div className="mt-2.5 space-y-1">
                            <div
                              className={
                                fb.isCorrect
                                  ? "font-medium text-emerald-700 dark:text-emerald-300"
                                  : "font-medium text-amber-700 dark:text-amber-300"
                              }
                            >
                              {fb.text}
                            </div>
                            {fb.hint ? (
                              <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                                <HelpCircle size={13} /> Hint: {fb.hint}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}

                  <button type="button" onClick={() => void submitQuiz()} className="fw-btn-primary text-xs">
                    <CheckCircle2 size={14} /> Submit Quiz &amp; Grade
                  </button>
                </div>
              ) : null}
            </div>

            {data.recentAttempts.length > 0 ? (
              <div className="fw-card p-5">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Recent Quiz Attempts
                </h3>
                <div className="space-y-2 text-xs">
                  {data.recentAttempts.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{a.title}</span>
                      <span className="font-bold text-blue-600 dark:text-blue-400">
                        {a.score !== null ? `${a.score}% (${a.passed ? "Passed" : "Review"})` : a.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : tab === "flashcards" ? (
          <div className="fw-card p-6">
            {!activeCard ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No approved flashcards available for this topic yet.
              </p>
            ) : (
              <div className="space-y-5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Card {cardIdx + 1} of {flashcards.length}
                  </span>
                  <span>
                    Mastered: <strong className="text-emerald-600 dark:text-emerald-400">{masteredIds.size}</strong> / {flashcards.length}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className="flex min-h-[220px] w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-200 bg-slate-50 p-8 text-center transition hover:border-blue-400 dark:border-slate-700 dark:bg-slate-950"
                >
                  <span className="mb-3 rounded-full bg-blue-100 px-3 py-0.5 text-[11px] font-bold uppercase text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                    {flipped ? "Answer" : activeCard.badge}
                  </span>
                  <div className="max-w-xl text-lg font-extrabold text-slate-900 dark:text-white">
                    {flipped ? activeCard.back : activeCard.front}
                  </div>
                  {flipped && (activeCard.menuPath || activeCard.shortcut) ? (
                    <div className="mt-3 text-xs font-mono text-slate-500 dark:text-slate-400">
                      {activeCard.menuPath ? `Menu: ${activeCard.menuPath}` : ""}{" "}
                      {activeCard.shortcut ? `(${activeCard.shortcut})` : ""}
                    </div>
                  ) : null}
                  <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400">
                    <RotateCw size={13} /> Click card to flip
                  </div>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFlipped(false);
                        setCardIdx((i) => (i - 1 + flashcards.length) % flashcards.length);
                      }}
                      className="fw-btn-secondary text-xs"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFlipped(false);
                        setCardIdx((i) => (i + 1) % flashcards.length);
                      }}
                      className="fw-btn-secondary text-xs"
                    >
                      Next
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMasteredIds((prev) => new Set(prev).add(activeCard.id));
                      setFlipped(false);
                      setCardIdx((i) => (i + 1) % flashcards.length);
                    }}
                    className="fw-btn-primary text-xs"
                  >
                    <CheckCircle2 size={14} /> Got It — Next Card
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {!data.stepChallenges.length ? (
              <div className="fw-card p-6 text-sm text-slate-500 dark:text-slate-400">
                No multi-step workflow ordering challenges available for this topic yet.
              </div>
            ) : (
              data.stepChallenges.map((ch) => {
                const currentSteps = stepOrderMap[ch.id] ?? ch.shuffledSteps;
                const checked = stepCheckedMap[ch.id];
                return (
                  <div key={ch.id} className="fw-card p-6">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                          {ch.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Arrange these steps in the correct sequence using the arrows, then verify.
                        </p>
                      </div>
                      {checked === true ? (
                        <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                          Correct Order!
                        </span>
                      ) : checked === false ? (
                        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          Not quite — check the order
                        </span>
                      ) : null}
                    </div>

                    <div className="space-y-2">
                      {currentSteps.map((stepText, idx) => (
                        <div
                          key={`${stepText}-${idx}`}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
                              {idx + 1}
                            </span>
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {stepText}
                            </span>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveStep(ch.id, idx, -1)}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              title="Move up"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              disabled={idx === currentSteps.length - 1}
                              onClick={() => moveStep(ch.id, idx, 1)}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              title="Move down"
                            >
                              <ArrowDown size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-4 flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const ok =
                            currentSteps.length === ch.correctSteps.length &&
                            currentSteps.every((s, i) => s === ch.correctSteps[i]);
                          setStepCheckedMap((prev) => ({ ...prev, [ch.id]: ok }));
                        }}
                        className="fw-btn-primary text-xs"
                      >
                        <CheckCircle2 size={14} /> Verify Sequence
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStepOrderMap((prev) => ({ ...prev, [ch.id]: [...ch.shuffledSteps] }));
                          setStepCheckedMap((prev) => ({ ...prev, [ch.id]: null }));
                        }}
                        className="fw-btn-secondary text-xs"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </StudentShell>
  );
}

export default function StudentActivitiesPage() {
  return (
    <Suspense
      fallback={
        <StudentShell>
          <div className="mx-auto max-w-4xl text-sm text-slate-500">Loading activities...</div>
        </StudentShell>
      }
    >
      <ActivitiesContent />
    </Suspense>
  );
}
