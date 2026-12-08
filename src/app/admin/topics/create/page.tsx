"use client";

import { useRouter } from "next/navigation";
import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

export default function AdminTopicCreatePage() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("Software Engineering");
  const [difficulty, setDifficulty] = useState("beginner");
  const [description, setDescription] = useState("");
  const [objectivesText, setObjectivesText] = useState("");
  const [selectedVideoId, setSelectedVideoId] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: videosData } = useQuery({
    queryKey: ["admin", "videos"],
    queryFn: () =>
      apiFetch<{ videos: Array<{ id: string; title: string; _count?: { knowledge: number } }> }>(
        "/api/admin/videos"
      )
  });

  const { data: krData } = useQuery({
    queryKey: ["admin", "knowledge", "approved", selectedVideoId],
    queryFn: () => {
      const params = new URLSearchParams({ reviewStatus: "approved" });
      if (selectedVideoId) params.set("sourceVideoId", selectedVideoId);
      return apiFetch<{
        records: Array<{
          id: string;
          title: string;
          knowledgeType: string;
          sourceVideo?: { id: string; title: string };
        }>;
      }>(`/api/admin/knowledge?${params.toString()}`);
    }
  });

  const visibleRecords = useMemo(() => krData?.records ?? [], [krData?.records]);

  const toggleId = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const selectAllVisible = () =>
    setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleRecords.map((r) => r.id)])));

  const clearVisible = () => {
    const visibleSet = new Set(visibleRecords.map((r) => r.id));
    setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ topic: { id: string } }>("/api/admin/topics", {
        method: "POST",
        body: JSON.stringify({
          title,
          subject,
          difficulty,
          description,
          learningObjectives: objectivesText
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          knowledgeRecordIds: selectedIds
        })
      });
      router.push(`/admin/topics/${res.topic.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create topic");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-2xl font-extrabold text-slate-900">Create Structured Topic</h1>
        <form onSubmit={handleSubmit} className="fw-card space-y-4 p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Topic Title</label>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} className="fw-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Subject</label>
              <input required value={subject} onChange={(e) => setSubject(e.target.value)} className="fw-input" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Difficulty</label>
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="fw-input">
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Description</label>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="fw-input" />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Learning Objectives (one per line)</label>
            <textarea rows={3} value={objectivesText} onChange={(e) => setObjectivesText(e.target.value)} className="fw-input" />
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700">
                Link Approved Knowledge Records ({selectedIds.length} selected)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedVideoId}
                  onChange={(e) => setSelectedVideoId(e.target.value)}
                  className="fw-input w-56 py-1.5 text-xs"
                  aria-label="Filter approved knowledge by source video"
                >
                  <option value="">All source videos</option>
                  {(videosData?.videos ?? []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title} {v._count ? `(${v._count.knowledge})` : ""}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={visibleRecords.length === 0}
                  onClick={selectAllVisible}
                  className="fw-btn-secondary px-2.5 py-1 text-xs disabled:opacity-50"
                >
                  Select All ({visibleRecords.length})
                </button>
                <button
                  type="button"
                  disabled={visibleRecords.length === 0}
                  onClick={clearVisible}
                  className="fw-btn-secondary px-2.5 py-1 text-xs disabled:opacity-50"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-3">
              {visibleRecords.length === 0 ? (
                <div className="text-xs text-slate-500">
                  No approved knowledge records found for this filter.
                </div>
              ) : (
                visibleRecords.map((r) => (
                  <label key={r.id} className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                    <input type="checkbox" checked={selectedIds.includes(r.id)} onChange={() => toggleId(r.id)} />
                    <span className="font-semibold text-blue-600">{r.knowledgeType}</span>
                    <span className="flex-1">{r.title}</span>
                    {!selectedVideoId && r.sourceVideo?.title ? (
                      <span className="truncate max-w-[160px] text-[11px] text-slate-400">
                        {r.sourceVideo.title}
                      </span>
                    ) : null}
                  </label>
                ))
              )}
            </div>
          </div>

          {error ? <div className="text-xs text-red-600">{error}</div> : null}

          <button type="submit" disabled={busy} className="fw-btn-primary">
            {busy ? "Creating..." : "Create Topic & Generate Outline"}
          </button>
        </form>
      </div>
    </AdminShell>
  );
}
