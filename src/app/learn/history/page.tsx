"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Presentation } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch, apiUrl } from "@/lib/apiClient";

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
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Session History &amp; Instructor Answers</h1>

        <div className="fw-card p-6">
          <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">Recent Classroom Sessions</h2>
          <div className="space-y-3">
            {(data?.sessions ?? []).map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800/70">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">{s.topic.title}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Stage {s.state?.currentStep ?? 1}/{s.state?.totalSteps ?? 5} ({s.state?.currentPhase ?? "hook"}) ·{" "}
                    {new Date(s.lastActiveAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={apiUrl(`/api/tutor/sessions/${s.id}/materials?format=slides`)}
                    download
                    className="fw-btn-secondary px-2.5 py-1.5 text-xs"
                    title="Download Slides"
                  >
                    <Presentation size={13} /> Slides
                  </a>
                  <a
                    href={apiUrl(`/api/tutor/sessions/${s.id}/materials?format=handout`)}
                    download
                    className="fw-btn-secondary px-2.5 py-1.5 text-xs"
                    title="Download Handout"
                  >
                    <FileText size={13} /> Handout
                  </a>
                  <a
                    href={apiUrl(`/api/tutor/sessions/${s.id}/materials?format=notes`)}
                    download
                    className="fw-btn-secondary px-2.5 py-1.5 text-xs"
                    title="Download Study Notes"
                  >
                    <Download size={13} /> Notes
                  </a>
                  <Link href={`/learn/classroom/${s.id}`} className="fw-btn-primary px-3 py-1.5 text-xs">
                    Open Classroom
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="fw-card p-6">
          <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">Instructor Escalations</h2>
          <div className="space-y-3 text-xs">
            {(qData?.questions ?? []).map((q) => (
              <div key={q.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <div className="font-bold text-slate-900 dark:text-white">{q.question}</div>
                <div className="mt-1 text-slate-500 dark:text-slate-400">Status: {q.status}</div>
                {q.responses.map((r) => (
                  <div key={r.id} className="mt-2 rounded-lg bg-emerald-50 p-2.5 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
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
