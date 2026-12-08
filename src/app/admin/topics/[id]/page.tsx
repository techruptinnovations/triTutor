"use client";

import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

export default function AdminTopicDetailPage() {
  const params = useParams<{ id: string }>();
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["admin", "topic", params.id],
    queryFn: () =>
      apiFetch<{
        topic: {
          id: string;
          title: string;
          subject: string;
          difficulty: string;
          status: string;
          description: string;
          lessons: Array<{
            id: string;
            title: string;
            outlines: Array<{ id: string; phase: string; title: string; promptSummary: string }>;
          }>;
          subKnowledge: Array<{ id: string; title: string; reviewStatus: string; explanation: string }>;
        };
      }>(`/api/admin/topics/${params.id}`)
  });

  const publishMut = useMutation({
    mutationFn: () => apiFetch(`/api/admin/topics/${params.id}/publish`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "topic", params.id] })
  });

  const t = data?.topic;

  return (
    <AdminShell>
      {!t ? (
        <div className="text-sm text-slate-500">Loading topic...</div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900">{t.title}</h1>
              <p className="text-sm text-slate-500">
                {t.subject} · {t.difficulty} · Status: <strong>{t.status}</strong>
              </p>
            </div>
            {t.status !== "published" ? (
              <button type="button" onClick={() => publishMut.mutate()} className="fw-btn-primary">
                <Globe size={15} /> Publish for Students
              </button>
            ) : null}
          </div>

          {publishMut.error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {publishMut.error.message}
            </div>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="fw-card p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">Guided Teaching Outline</h2>
              {(t.lessons[0]?.outlines ?? []).map((o) => (
                <div key={o.id} className="mb-2.5 rounded-xl bg-slate-50 p-3 text-xs">
                  <div className="font-bold uppercase text-blue-600">{o.phase} — {o.title}</div>
                  <div className="mt-1 text-slate-600">{o.promptSummary}</div>
                </div>
              ))}
            </div>

            <div className="fw-card p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                Linked Knowledge ({t.subKnowledge.length})
              </h2>
              <div className="space-y-2.5 text-xs">
                {t.subKnowledge.map((k) => (
                  <div key={k.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between font-bold text-slate-900">
                      <span>{k.title}</span>
                      <span className="text-emerald-700">{k.reviewStatus}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{k.explanation}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
