"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/apiClient";

export default function StudentTopicDetailPage() {
  const params = useParams<{ id: string }>();
  const { data } = useQuery({
    queryKey: ["student", "topic", params.id],
    queryFn: () =>
      apiFetch<{
        topic: {
          id: string;
          title: string;
          description: string;
          subject: string;
          difficulty: string;
          estimatedDurationMin: number;
          learningObjectives: string[];
          lessons: Array<{
            id: string;
            title: string;
            outlines: Array<{ id: string; phase: string; title: string; promptSummary: string }>;
          }>;
        };
      }>(`/api/student/topics/${params.id}`)
  });

  const t = data?.topic;

  return (
    <StudentShell>
      {!t ? (
        <div className="text-sm text-slate-500">Loading topic details...</div>
      ) : (
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="fw-card p-6">
            <div className="text-xs font-bold uppercase text-blue-600">
              {t.subject} · {t.difficulty} · {t.estimatedDurationMin} min
            </div>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900">{t.title}</h1>
            <p className="mt-2 text-sm text-slate-600">{t.description}</p>

            {Array.isArray(t.learningObjectives) && t.learningObjectives.length > 0 ? (
              <div className="mt-5 space-y-2">
                <div className="text-xs font-bold uppercase text-slate-500">Learning Objectives</div>
                {t.learningObjectives.map((obj, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-sm text-slate-700">
                    <CheckCircle2 size={15} className="text-emerald-600" />
                    {obj}
                  </div>
                ))}
              </div>
            ) : null}

            <div className="mt-6">
              <Link href={`/learn/preferences?topicId=${t.id}`} className="fw-btn-primary">
                Configure Tutor &amp; Start Session <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          <div className="fw-card p-6">
            <h2 className="mb-3 text-sm font-bold text-slate-900">Guided Lesson Stages</h2>
            <div className="space-y-2.5 text-xs">
              {(t.lessons[0]?.outlines ?? []).map((o) => (
                <div key={o.id} className="rounded-xl bg-slate-50 p-3">
                  <div className="font-bold uppercase text-blue-600">
                    {o.phase} — {o.title}
                  </div>
                  <div className="mt-1 text-slate-600">{o.promptSummary}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </StudentShell>
  );
}
