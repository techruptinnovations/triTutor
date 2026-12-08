"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Film, Play, Trash2, UploadCloud } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

interface SourceVideoItem {
  id: string;
  title: string;
  subject: string;
  softwareDomain: string | null;
  status: string;
  durationSeconds: number | null;
  sizeBytes: number;
  createdAt: string;
  _count: { knowledge: number; frames: number; segments: number };
}

export default function AdminVideosPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "videos"],
    queryFn: () => apiFetch<{ videos: SourceVideoItem[] }>("/api/admin/videos")
  });

  const processMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/admin/videos/${id}/process`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "videos"] })
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/admin/videos/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "videos"] })
  });

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Private Source Videos</h1>
            <p className="text-sm text-slate-500">
              Instructor uploads only. Stored privately in S3/local vault — never visible to students.
            </p>
          </div>
          <Link href="/admin/videos/upload" className="fw-btn-primary">
            <UploadCloud size={16} /> Upload Video
          </Link>
        </div>

        {processMut.isError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {processMut.error instanceof Error ? processMut.error.message : "Failed to start processing."}
          </div>
        ) : null}

        <div className="grid gap-4">
          {isLoading ? (
            <div className="fw-card p-6 text-sm text-slate-500">Loading source videos...</div>
          ) : !data?.videos.length ? (
            <div className="fw-card p-10 text-center text-sm text-slate-500">
              No source videos uploaded yet.
            </div>
          ) : (
            data.videos.map((v) => (
              <div key={v.id} className="fw-card flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                    <Film size={19} />
                  </div>
                  <div>
                    <Link href={`/admin/videos/${v.id}`} className="text-base font-bold text-slate-900 hover:text-blue-600">
                      {v.title}
                    </Link>
                    <div className="mt-1 text-xs text-slate-500">
                      {v.subject} {v.softwareDomain ? `· ${v.softwareDomain}` : ""} ·{" "}
                      {(v.sizeBytes / (1024 * 1024)).toFixed(1)} MB · Status: <strong>{v.status}</strong> ·{" "}
                      {v._count.knowledge} knowledge items
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link href={`/admin/videos/${v.id}`} className="fw-btn-secondary px-3 py-1.5 text-xs">
                    Inspect Evidence
                  </Link>
                  <button
                    type="button"
                    onClick={() => processMut.mutate(v.id)}
                    className="fw-btn-primary px-3 py-1.5 text-xs"
                  >
                    <Play size={13} /> Process
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMut.mutate(v.id)}
                    className="fw-btn-secondary px-3 py-1.5 text-xs text-red-600"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </AdminShell>
  );
}
