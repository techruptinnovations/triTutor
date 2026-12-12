"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { UploadCloud } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

export default function AdminVideoUploadPage() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("Software Engineering");
  const [softwareDomain, setSoftwareDomain] = useState("React / Node.js");
  const [difficulty, setDifficulty] = useState("beginner");
  const [language, setLanguage] = useState("en");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleUploadAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setStatusMsg(`Initializing private upload (${i + 1}/${files.length}): ${file.name}...`);
        setProgress(15);

        const init = await apiFetch<{
          video: { id: string };
          upload: { uploadUrl: string; headers: Record<string, string> };
        }>("/api/admin/videos/upload", {
          method: "POST",
          body: JSON.stringify({
            title: files.length === 1 && title.trim() ? title.trim() : file.name,
            description,
            subject,
            softwareDomain,
            difficulty,
            language,
            originalFilename: file.name,
            mimeType: file.type || "video/mp4",
            sizeBytes: file.size
          })
        });

        setStatusMsg(`Uploading ${file.name} to encrypted private storage...`);
        setProgress(50);

        const putRes = await fetch(init.upload.uploadUrl, {
          method: "PUT",
          headers: init.upload.headers,
          body: file
        });
        if (!putRes.ok) throw new Error(`File upload failed (${putRes.status})`);

        setStatusMsg(`Queueing FFmpeg + Whisper + Vision AI extraction job...`);
        setProgress(85);
        await apiFetch(`/api/admin/videos/${init.video.id}/process`, { method: "POST" });
      }
      setProgress(100);
      router.push("/admin/processing");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Upload Source Educational Video</h1>
          <p className="text-sm text-slate-500">
            Supports MP4, MOV, WebM, and MKV. Lighthouse Tutor extracts transcripts, frames, and structured
            knowledge privately.
          </p>
        </div>

        <form onSubmit={handleUploadAll} className="fw-card space-y-4 p-6">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center transition hover:border-blue-400">
            <UploadCloud size={30} className="mb-2 text-blue-600" />
            <span className="text-sm font-semibold text-slate-800">
              {files.length > 0
                ? `${files.length} file(s) selected: ${files.map((f) => f.name).join(", ")}`
                : "Click to select MP4 / MOV / WebM / MKV videos"}
            </span>
            <input
              type="file"
              multiple
              accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              className="hidden"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Title</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className="fw-input" placeholder="e.g. React State & Hooks Lesson" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Subject</label>
              <input required value={subject} onChange={(e) => setSubject(e.target.value)} className="fw-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Software / Domain</label>
              <input value={softwareDomain} onChange={(e) => setSoftwareDomain(e.target.value)} className="fw-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Difficulty</label>
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="fw-input">
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Language</label>
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className="fw-input">
                <option value="en">English</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
                <option value="hi">Hindi</option>
              </select>
            </div>
          </div>

          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="fw-input"
            placeholder="Optional instructor notes or syllabus focus..."
          />

          {statusMsg ? (
            <div className="rounded-xl bg-blue-50 p-3 text-xs font-semibold text-blue-700">
              <div>{statusMsg} ({progress}%)</div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-blue-200">
                <div className="h-full bg-blue-600 transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {error}
            </div>
          ) : null}

          <button type="submit" disabled={busy || files.length === 0} className="fw-btn-primary w-full py-2.5">
            {busy ? "Uploading & Processing..." : "Upload & Start AI Knowledge Extraction"}
          </button>
        </form>
      </div>
    </AdminShell>
  );
}
