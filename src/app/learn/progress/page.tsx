"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/apiClient";

export default function StudentProgressPage() {
  const { data } = useQuery({
    queryKey: ["student", "progress"],
    queryFn: () =>
      apiFetch<{
        progress: Array<{
          id: string;
          status: string;
          percentComplete: number;
          currentPhase: string;
          lastSessionId: string | null;
          lesson: { title: string; topic: { title: string; subject: string } };
        }>;
        attempts: Array<{
          id: string;
          status: string;
          score: number | null;
          passed: boolean | null;
          assessment: { title: string };
        }>;
      }>("/api/student/progress")
  });

  return (
    <StudentShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <h1 className="text-2xl font-extrabold text-slate-900">Learning Progress &amp; Assessments</h1>

        <div className="fw-card p-6">
          <h2 className="mb-4 text-sm font-bold text-slate-900">Lesson Progress</h2>
          {!data?.progress.length ? (
            <p className="text-sm text-slate-500">No active lessons yet. Start a topic from Home.</p>
          ) : (
            <div className="space-y-3">
              {data.progress.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-slate-50 p-4">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{p.lesson.topic.title}</div>
                    <div className="text-xs text-slate-500">
                      Phase: {p.currentPhase} · {p.percentComplete}% complete
                    </div>
                  </div>
                  {p.lastSessionId ? (
                    <Link href={`/learn/classroom/${p.lastSessionId}`} className="fw-btn-primary px-3 py-1.5 text-xs">
                      Resume
                    </Link>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="fw-card p-6">
          <h2 className="mb-4 text-sm font-bold text-slate-900">Practice Assessments</h2>
          {!data?.attempts.length ? (
            <p className="text-sm text-slate-500">Complete practice exercises inside a classroom session.</p>
          ) : (
            <div className="space-y-2 text-sm">
              {data.attempts.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                  <span className="font-semibold text-slate-800">{a.assessment.title}</span>
                  <span className="text-xs font-bold text-blue-600">
                    {a.score !== null ? `${a.score}% (${a.passed ? "Passed" : "Review"})` : a.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </StudentShell>
  );
}
