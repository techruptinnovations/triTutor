"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/apiClient";

export default function StudentHistoryPage() {
  const { data } = useQuery({
    queryKey: ["student", "history"],
    queryFn: () =>
      apiFetch<{
        sessions: Array<{
          id: string;
          status: string;
          language: string;
          lastActiveAt: string;
          topic: { title: string; subject: string };
          state: { currentPhase: string; currentStep: number; totalSteps: number } | null;
        }>;
      }>("/api/student/history")
  });

  const { data: qData } = useQuery({
    queryKey: ["student", "teacher-questions"],
    queryFn: () =>
      apiFetch<{
        questions: Array<{
          id: string;
          question: string;
          status: string;
          responses: Array<{ id: string; answer: string }>;
        }>;
      }>("/api/student/teacher-questions")
  });

  return (
    <StudentShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <h1 className="text-2xl font-extrabold text-slate-900">Session History &amp; Instructor Answers</h1>

        <div className="fw-card p-6">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Recent Classroom Sessions</h2>
          <div className="space-y-3">
            {(data?.sessions ?? []).map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-4 text-sm">
                <div>
                  <div className="font-bold text-slate-900">{s.topic.title}</div>
                  <div className="text-xs text-slate-500">
                    Stage {s.state?.currentStep ?? 1}/{s.state?.totalSteps ?? 5} ({s.state?.currentPhase ?? "hook"}) ·{" "}
                    {new Date(s.lastActiveAt).toLocaleString()}
                  </div>
                </div>
                <Link href={`/learn/classroom/${s.id}`} className="fw-btn-secondary px-3 py-1.5 text-xs">
                  Open Classroom
                </Link>
              </div>
            ))}
          </div>
        </div>

        <div className="fw-card p-6">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Instructor Escalations</h2>
          <div className="space-y-3 text-xs">
            {(qData?.questions ?? []).map((q) => (
              <div key={q.id} className="rounded-xl border border-slate-200 p-4">
                <div className="font-bold text-slate-900">{q.question}</div>
                <div className="mt-1 text-slate-500">Status: {q.status}</div>
                {q.responses.map((r) => (
                  <div key={r.id} className="mt-2 rounded-lg bg-emerald-50 p-2.5 text-emerald-900">
                    Instructor answer: {r.answer}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </StudentShell>
  );
}
