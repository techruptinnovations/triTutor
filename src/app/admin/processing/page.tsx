"use client";

import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

interface ProcessingJob {
  id: string;
  status: string;
  currentStep: string;
  progressPercent: number;
  lastError: string | null;
  createdAt: string;
  sourceVideo: { id: string; title: string; originalFilename: string };
}

export default function AdminProcessingPage() {
  const { data, refetch } = useQuery({
    queryKey: ["admin", "processing"],
    queryFn: () => apiFetch<{ jobs: ProcessingJob[] }>("/api/admin/processing"),
    refetchInterval: 4000
  });

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Video Processing Queue</h1>
            <p className="text-sm text-slate-500">
              BullMQ worker pipeline: FFprobe → Audio → Whisper → Scene Detection → Vision AI → Knowledge.
            </p>
          </div>
          <button type="button" onClick={() => refetch()} className="fw-btn-secondary">
            <RefreshCw size={15} /> Refresh
          </button>
        </div>

        <div className="fw-card overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Video</th>
                <th className="px-5 py-3">Stage</th>
                <th className="px-5 py-3">Progress</th>
                <th className="px-5 py-3">Error / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.jobs ?? []).map((j) => (
                <tr key={j.id}>
                  <td className="px-5 py-3 font-semibold text-slate-900">{j.sourceVideo.title}</td>
                  <td className="px-5 py-3 text-xs">{j.status}</td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full bg-blue-600" style={{ width: `${j.progressPercent}%` }} />
                      </div>
                      <span className="text-xs font-semibold">{j.progressPercent}%</span>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xs text-red-600">{j.lastError ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
