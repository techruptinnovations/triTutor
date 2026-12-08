"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCheck, CheckCircle2, Plus, Save, XCircle } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

interface KnowledgeItem {
  id: string;
  sourceVideoId: string;
  topicId: string | null;
  knowledgeType: string;
  title: string;
  subtopicLabel: string | null;
  explanation: string;
  content: string;
  softwareName: string | null;
  parameterNames: string[];
  conflictFlag: boolean;
  conflictNote: string | null;
  extractionConfidence: number;
  reviewStatus: string;
  sourceStartMs: number;
  sourceEndMs: number;
  steps: Array<{ stepNumber: number; instruction: string; shortcut: string | null }>;
  evidence: Array<{ id: string; evidenceType: string; quoteText: string | null; startMs: number }>;
  sourceVideo: { id: string; title: string };
}

export default function AdminKnowledgeReviewPage() {
  const qc = useQueryClient();
  const [selectedVideoId, setSelectedVideoId] = useState<string>("");
  const [filterStatus, setFilterStatus] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editExplanation, setEditExplanation] = useState("");
  const [editContent, setEditContent] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualExplanation, setManualExplanation] = useState("");
  const [bulkStatusMsg, setBulkStatusMsg] = useState<string | null>(null);

  const { data: videosData } = useQuery({
    queryKey: ["admin", "videos"],
    queryFn: () =>
      apiFetch<{ videos: Array<{ id: string; title: string; _count?: { knowledge: number } }> }>(
        "/api/admin/videos"
      )
  });

  const { data } = useQuery({
    queryKey: ["admin", "knowledge", selectedVideoId, filterStatus],
    queryFn: () => {
      const params = new URLSearchParams();
      if (selectedVideoId) params.set("sourceVideoId", selectedVideoId);
      if (filterStatus) params.set("reviewStatus", filterStatus);
      const qs = params.toString();
      return apiFetch<{ records: KnowledgeItem[] }>(`/api/admin/knowledge${qs ? `?${qs}` : ""}`);
    }
  });

  const records = useMemo(() => data?.records ?? [], [data?.records]);
  const selected = records.find((r) => r.id === selectedId) ?? records[0] ?? null;
  const pendingInViewCount = useMemo(
    () => records.filter((r) => r.reviewStatus === "pending" || r.reviewStatus === "needs_correction").length,
    [records]
  );

  const { data: detail } = useQuery({
    queryKey: ["admin", "knowledge-detail", selected?.id],
    queryFn: () =>
      apiFetch<{
        record: KnowledgeItem;
        frames: Array<{ id: string; timestampMs: number; signedUrl: string; visionSummary: string }>;
      }>(`/api/admin/knowledge/${selected!.id}`),
    enabled: Boolean(selected?.id)
  });

  const approveMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/admin/knowledge/${id}/approve`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "knowledge"] })
  });

  const approveAllVideoMut = useMutation({
    mutationFn: (sourceVideoId: string) =>
      apiFetch<{ sourceVideoId: string; approvedCount: number }>("/api/admin/knowledge/approve-video", {
        method: "POST",
        body: JSON.stringify({ sourceVideoId })
      }),
    onSuccess: (res) => {
      setBulkStatusMsg(
        res.approvedCount > 0
          ? `Approved ${res.approvedCount} pending record(s) for the selected video.`
          : "All records for this video are already approved or rejected."
      );
      void qc.invalidateQueries({ queryKey: ["admin", "knowledge"] });
      void qc.invalidateQueries({ queryKey: ["admin", "videos"] });
    }
  });

  const rejectMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/admin/knowledge/${id}/reject`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "knowledge"] })
  });

  const saveMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/admin/knowledge/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editTitle || selected?.title,
          explanation: editExplanation || selected?.explanation,
          content: editContent || selected?.content
        })
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "knowledge"] })
  });

  const addManualMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/admin/knowledge", {
        method: "POST",
        body: JSON.stringify({
          sourceVideoId: selectedVideoId || videosData?.videos[0]?.id,
          knowledgeType: "concept",
          title: manualTitle,
          explanation: manualExplanation,
          content: manualExplanation
        })
      }),
    onSuccess: () => {
      setShowManual(false);
      setManualTitle("");
      setManualExplanation("");
      void qc.invalidateQueries({ queryKey: ["admin", "knowledge"] });
    }
  });

  const selectItem = (item: KnowledgeItem) => {
    setSelectedId(item.id);
    setEditTitle(item.title);
    setEditExplanation(item.explanation);
    setEditContent(item.content);
  };

  return (
    <AdminShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Knowledge Review Workbench</h1>
            <p className="text-sm text-slate-500">
              Only <strong>Approved</strong> knowledge can be used by the student AI tutor.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedVideoId}
              onChange={(e) => {
                setSelectedVideoId(e.target.value);
                setSelectedId(null);
                setEditTitle("");
                setEditExplanation("");
                setEditContent("");
                setBulkStatusMsg(null);
              }}
              className="fw-input w-64"
              aria-label="Filter by source video"
            >
              <option value="">All source videos</option>
              {(videosData?.videos ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title} {v._count ? `(${v._count.knowledge})` : ""}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setSelectedId(null);
                setEditTitle("");
                setEditExplanation("");
                setEditContent("");
              }}
              className="fw-input w-44"
            >
              <option value="">All statuses</option>
              <option value="pending">Pending review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
            {selectedVideoId ? (
              <button
                type="button"
                disabled={approveAllVideoMut.isPending || pendingInViewCount === 0}
                onClick={() => approveAllVideoMut.mutate(selectedVideoId)}
                className="fw-btn-primary bg-emerald-600 text-xs hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCheck size={15} />
                {approveAllVideoMut.isPending
                  ? "Approving..."
                  : `Approve All (${pendingInViewCount})`}
              </button>
            ) : null}
            <button type="button" onClick={() => setShowManual((p) => !p)} className="fw-btn-secondary">
              <Plus size={15} /> Add Manual
            </button>
          </div>
        </div>

        {bulkStatusMsg ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
            {bulkStatusMsg}
          </div>
        ) : null}
        {approveAllVideoMut.error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
            {approveAllVideoMut.error.message}
          </div>
        ) : null}

        {showManual ? (
          <div className="fw-card grid gap-3 p-4">
            <input value={manualTitle} onChange={(e) => setManualTitle(e.target.value)} className="fw-input" placeholder="Concept title" />
            <textarea rows={2} value={manualExplanation} onChange={(e) => setManualExplanation(e.target.value)} className="fw-input" placeholder="Verified explanation" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => addManualMut.mutate()} disabled={!videosData?.videos.length || !manualTitle} className="fw-btn-primary">
                Save Manual Knowledge
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-12">
          {/* LEFT PANEL: Hierarchy & Records */}
          <div className="fw-card max-h-[680px] overflow-y-auto p-3 lg:col-span-4">
            <div className="mb-2 px-2 text-xs font-bold uppercase text-slate-500">
              Extracted Records ({records.length})
            </div>
            <div className="space-y-1.5">
              {records.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => selectItem(r)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selected?.id === r.id
                      ? "border-blue-500 bg-blue-50/70"
                      : "border-slate-100 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold uppercase text-blue-600">{r.knowledgeType}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        r.reviewStatus === "approved"
                          ? "bg-emerald-100 text-emerald-700"
                          : r.reviewStatus === "rejected"
                            ? "bg-red-100 text-red-700"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {r.reviewStatus}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900">{r.title}</div>
                  {r.conflictFlag ? (
                    <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                      <AlertTriangle size={12} /> Source conflict flagged
                    </div>
                  ) : null}
                </button>
              ))}
            </div>
          </div>

          {/* CENTER PANEL: Structured Explanation, Steps & Edit */}
          <div className="fw-card p-5 lg:col-span-5">
            {!selected ? (
              <div className="text-sm text-slate-500">Select a knowledge record to review.</div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Title</label>
                  <input
                    value={selectedId === selected.id && editTitle ? editTitle : selected.title}
                    onChange={(e) => {
                      setSelectedId(selected.id);
                      setEditTitle(e.target.value);
                    }}
                    className="fw-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Student Explanation</label>
                  <textarea
                    rows={3}
                    value={selectedId === selected.id && editExplanation ? editExplanation : selected.explanation}
                    onChange={(e) => {
                      setSelectedId(selected.id);
                      setEditExplanation(e.target.value);
                    }}
                    className="fw-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Factual Content &amp; Parameters</label>
                  <textarea
                    rows={3}
                    value={selectedId === selected.id && editContent ? editContent : selected.content}
                    onChange={(e) => {
                      setSelectedId(selected.id);
                      setEditContent(e.target.value);
                    }}
                    className="fw-input"
                  />
                </div>

                {selected.steps.length > 0 ? (
                  <div className="rounded-xl bg-slate-50 p-3 text-xs">
                    <div className="mb-1.5 font-bold text-slate-700">Extracted Steps</div>
                    <ol className="space-y-1 text-slate-600">
                      {selected.steps.map((s) => (
                        <li key={s.stepNumber}>
                          {s.stepNumber}. {s.instruction}
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2 pt-2">
                  <button type="button" onClick={() => saveMut.mutate(selected.id)} className="fw-btn-secondary text-xs">
                    <Save size={14} /> Save Edit
                  </button>
                  <button type="button" onClick={() => approveMut.mutate(selected.id)} className="fw-btn-primary bg-emerald-600 text-xs hover:bg-emerald-700">
                    <CheckCircle2 size={14} /> Approve
                  </button>
                  <button type="button" onClick={() => rejectMut.mutate(selected.id)} className="fw-btn-secondary text-xs text-red-600">
                    <XCircle size={14} /> Reject
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT PANEL: Source Evidence & Frames */}
          <div className="fw-card max-h-[680px] overflow-y-auto p-5 lg:col-span-3">
            <div className="mb-3 text-xs font-bold uppercase text-slate-500">Source Evidence</div>
            {!selected ? null : (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="font-semibold text-slate-900">{selected.sourceVideo.title}</div>
                  <div className="mt-1 text-slate-500">
                    Range: {(selected.sourceStartMs / 1000).toFixed(1)}s – {(selected.sourceEndMs / 1000).toFixed(1)}s · Confidence:{" "}
                    {Math.round(selected.extractionConfidence * 100)}%
                  </div>
                </div>

                {selected.evidence.map((ev) => (
                  <div key={ev.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="font-mono font-bold text-blue-600">
                      {ev.evidenceType} @ {(ev.startMs / 1000).toFixed(1)}s
                    </div>
                    {ev.quoteText ? <p className="mt-1 italic text-slate-700">&ldquo;{ev.quoteText}&rdquo;</p> : null}
                  </div>
                ))}

                {(detail?.frames ?? []).map((f) => (
                  <div key={f.id} className="rounded-xl border border-slate-200 p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.signedUrl} alt={f.visionSummary} className="mb-1.5 h-28 w-full rounded-lg object-cover" />
                    <div className="text-[11px] text-slate-600">{f.visionSummary}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
