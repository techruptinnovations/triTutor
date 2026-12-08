"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Globe, Plus } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

interface TopicItem {
  id: string;
  title: string;
  subject: string;
  difficulty: string;
  status: string;
  estimatedDurationMin: number;
  _count: { lessons: number; subKnowledge: number; sessions: number };
}

export default function AdminTopicsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["admin", "topics"],
    queryFn: () => apiFetch<{ topics: TopicItem[] }>("/api/admin/topics")
  });

  const publishMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/admin/topics/${id}/publish`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "topics"] })
  });

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Topics &amp; Curriculum</h1>
            <p className="text-sm text-slate-500">
              Publish structured topics built strictly from approved knowledge records.
            </p>
          </div>
          <Link href="/admin/topics/create" className="fw-btn-primary">
            <Plus size={16} /> Create Topic
          </Link>
        </div>

        {publishMut.error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {publishMut.error.message}
          </div>
        ) : null}

        <div className="grid gap-4">
          {(data?.topics ?? []).map((t) => (
            <div key={t.id} className="fw-card flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <BookOpen size={18} />
                </div>
                <div>
                  <Link href={`/admin/topics/${t.id}`} className="text-base font-bold text-slate-900 hover:text-blue-600">
                    {t.title}
                  </Link>
                  <div className="mt-1 text-xs text-slate-500">
                    {t.subject} · {t.difficulty} · {t.estimatedDurationMin} min ·{" "}
                    {t._count.subKnowledge} linked knowledge items · Status: <strong>{t.status}</strong>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link href={`/admin/topics/${t.id}`} className="fw-btn-secondary px-3 py-1.5 text-xs">
                  Manage Outline
                </Link>
                {t.status !== "published" ? (
                  <button
                    type="button"
                    onClick={() => publishMut.mutate(t.id)}
                    className="fw-btn-primary px-3 py-1.5 text-xs"
                  >
                    <Globe size={13} /> Publish
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </AdminShell>
  );
}
