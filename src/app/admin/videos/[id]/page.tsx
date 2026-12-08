"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

interface VideoDetail {
  id: string;
  title: string;
  subject: string;
  status: string;
  privatePlaybackUrl: string;
  segments: Array<{ id: string; startMs: number; endMs: number; text: string }>;
  frames: Array<{ id: string; timestampMs: number; ocrText: string; visionSummary: string; signedUrl: string }>;
  knowledge: Array<{ id: string; title: string; knowledgeType: string; reviewStatus: string }>;
}

export default function AdminVideoDetailPage() {
  const params = useParams<{ id: string }>();
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "video", params.id],
    queryFn: () => apiFetch<VideoDetail>(`/api/admin/videos/${params.id}`)
  });

  return (
    <AdminShell>
      {isLoading || !data ? (
        <div className="text-sm text-slate-500">Loading private source video evidence...</div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900">{data.title}</h1>
              <p className="text-xs text-slate-500">
                Instructor-only view · {data.segments.length} transcript segments · {data.frames.length} extracted frames
              </p>
            </div>
            <Link href="/admin/knowledge" className="fw-btn-primary">
              Review Extracted Knowledge ({data.knowledge.length})
            </Link>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="fw-card p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">Private Source Recording</h2>
              <video controls src={data.privatePlaybackUrl} className="w-full rounded-xl bg-black" />
            </div>

            <div className="fw-card max-h-[420px] overflow-y-auto p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">Timestamped Transcript</h2>
              <div className="space-y-2 text-xs">
                {data.segments.map((s) => (
                  <div key={s.id} className="rounded-xl bg-slate-50 p-2.5">
                    <span className="mr-2 font-mono font-bold text-blue-600">
                      {(s.startMs / 1000).toFixed(1)}s
                    </span>
                    <span className="text-slate-700">{s.text}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="fw-card p-5">
            <h2 className="mb-4 text-sm font-bold text-slate-900">Scene-Detected Extracted Frames &amp; OCR</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.frames.map((f) => (
                <div key={f.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.signedUrl} alt={f.visionSummary} className="mb-2 h-36 w-full rounded-lg object-cover" />
                  <div className="font-mono font-bold text-blue-600">{(f.timestampMs / 1000).toFixed(1)}s</div>
                  <div className="mt-1 font-medium text-slate-800">{f.visionSummary}</div>
                  {f.ocrText ? <div className="mt-1 truncate text-slate-500">OCR: {f.ocrText}</div> : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
