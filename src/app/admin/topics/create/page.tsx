"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";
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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: krData } = useQuery({
    queryKey: ["admin", "knowledge", "approved"],
    queryFn: () =>
      apiFetch<{ records: Array<{ id: string; title: string; knowledgeType: string }> }>(
        "/api/admin/knowledge?reviewStatus=approved"
      )
  });

  const toggleId = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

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

          <div>
            <div className="mb-2 text-xs font-semibold text-slate-700">
              Link Approved Knowledge Records ({selectedIds.length} selected)
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-3">
              {(krData?.records ?? []).map((r) => (
                <label key={r.id} className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={selectedIds.includes(r.id)} onChange={() => toggleId(r.id)} />
                  <span className="font-semibold text-blue-600">{r.knowledgeType}</span>
                  <span>{r.title}</span>
                </label>
              ))}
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
