"use client";

import { useQuery } from "@tanstack/react-query";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

export default function AdminSettingsPage() {
  const { data } = useQuery({
    queryKey: ["health"],
    queryFn: () =>
      apiFetch<{
        status: string;
        database: boolean;
        providers: { openai: boolean; anthropic: boolean; gemini: boolean; realtimeVoice: boolean };
      }>("/api/health")
  });

  return (
    <AdminShell>
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-2xl font-extrabold text-slate-900">Platform Configuration &amp; Providers</h1>
        <div className="fw-card space-y-3 p-6 text-sm">
          <div className="flex items-center justify-between">
            <span>PostgreSQL + pgvector Connection</span>
            <span className="font-bold text-emerald-700">{data?.database ? "Connected" : "Offline"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>OpenAI (Whisper, Embeddings, TTS, Realtime)</span>
            <span className="font-bold">{data?.providers.openai ? "Configured" : "Key Missing"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Anthropic Claude (Multimodal Extraction &amp; Tutor)</span>
            <span className="font-bold">{data?.providers.anthropic ? "Configured" : "Key Missing"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Google Gemini (Vision Frame Analysis)</span>
            <span className="font-bold">{data?.providers.gemini ? "Configured" : "Fallback Mode"}</span>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
