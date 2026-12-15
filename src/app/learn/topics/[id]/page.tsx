"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Download, FileText, Presentation } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch, apiUrl } from "@/lib/apiClient";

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
            <div className="text-xs font-bold uppercase text-blue-600 dark:text-blue-400">
              {t.subject} · {t.difficulty} · {t.estimatedDurationMin} min
            </div>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">{t.title}</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t.description}</p>

            {Array.isArray(t.learningObjectives) && t.learningObjectives.length > 0 ? (
              <div className="mt-5 space-y-2">
                <div className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">Learning Objectives</div>
                {t.learningObjectives.map((obj, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400" />
                    {obj}
                  </div>
                ))}
              </div>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link href={`/learn/preferences?topicId=${t.id}`} className="fw-btn-primary">
                Configure Tutor &amp; Start Session <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          <div className="fw-card p-6">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Downloadable Slides, Handouts &amp; Notes
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Save verified course slides, a printable study handout, or Markdown revision notes for offline review.
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <a
                href={apiUrl(`/api/student/topics/${t.id}/materials?format=slides`)}
                download
                className="fw-btn-secondary text-xs"
              >
                <Presentation size={14} /> Download Slides (.html)
              </a>
              <a
                href={apiUrl(`/api/student/topics/${t.id}/materials?format=handout`)}
                download
                className="fw-btn-secondary text-xs"
              >
                <FileText size={14} /> Download Handout (.html)
              </a>
              <a
                href={apiUrl(`/api/student/topics/${t.id}/materials?format=notes`)}
                download
                className="fw-btn-secondary text-xs"
              >
                <Download size={14} /> Download Study Notes (.md)
              </a>
            </div>
          </div>

          <div className="fw-card p-6">
            <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">Guided Lesson Stages</h2>
            <div className="space-y-2.5 text-xs">
              {(t.lessons[0]?.outlines ?? []).map((o) => (
                <div key={o.id} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                  <div className="font-bold uppercase text-blue-600 dark:text-blue-400">
                    {o.phase} — {o.title}
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-slate-300">{o.promptSummary}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </StudentShell>
  );
}
