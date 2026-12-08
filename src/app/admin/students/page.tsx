"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, UserPlus } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

export default function AdminStudentsAndQuestionsPage() {
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [promote, setPromote] = useState<Record<string, boolean>>({});
  const [copiedOrg, setCopiedOrg] = useState(false);
  const [studentEmail, setStudentEmail] = useState("");
  const [studentFirstName, setStudentFirstName] = useState("");
  const [studentPassword, setStudentPassword] = useState("");
  const [addStudentMsg, setAddStudentMsg] = useState<string | null>(null);

  const { data: studentsData } = useQuery({
    queryKey: ["admin", "students"],
    queryFn: () =>
      apiFetch<{
        organizationId: string;
        students: Array<{
          id: string;
          user: { id: string; email: string; firstName: string; lastName: string; progress: Array<{ percentComplete: number }> };
        }>;
      }>("/api/admin/students")
  });

  const addStudentMut = useMutation({
    mutationFn: () =>
      apiFetch<{ student: { email: string; status: "moved" | "created" } }>("/api/admin/students", {
        method: "POST",
        body: JSON.stringify({
          email: studentEmail,
          ...(studentFirstName.trim() ? { firstName: studentFirstName.trim() } : {}),
          ...(studentPassword.trim() ? { password: studentPassword.trim() } : {})
        })
      }),
    onSuccess: (res) => {
      setAddStudentMsg(
        res.student.status === "moved"
          ? `Moved ${res.student.email} into this workspace (ask them to sign out & sign back in).`
          : `Created student account ${res.student.email} in this workspace.`
      );
      setStudentEmail("");
      setStudentFirstName("");
      setStudentPassword("");
      void qc.invalidateQueries({ queryKey: ["admin", "students"] });
    }
  });

  const { data: qData } = useQuery({
    queryKey: ["admin", "teacher-questions"],
    queryFn: () =>
      apiFetch<{
        questions: Array<{
          id: string;
          question: string;
          abstentionReason: string;
          status: string;
          responses: Array<{ id: string; answer: string }>;
        }>;
      }>("/api/admin/teacher-questions")
  });

  const respondMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/admin/teacher-questions/${id}/respond`, {
        method: "POST",
        body: JSON.stringify({ answer: answers[id], promoteToKnowledge: Boolean(promote[id]) })
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "teacher-questions"] })
  });

  return (
    <AdminShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-extrabold text-slate-900">Students &amp; Teacher Questions</h1>

        <div className="fw-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Workspace Organization ID &amp; Student Access</h2>
              <p className="text-xs text-slate-500">
                Students see published topics only when they belong to your organization. Share this ID on{" "}
                <code>/register</code> or add them below.
              </p>
            </div>
            {studentsData?.organizationId ? (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(studentsData.organizationId);
                  setCopiedOrg(true);
                  setTimeout(() => setCopiedOrg(false), 2000);
                }}
                className="fw-btn-secondary px-3 py-1.5 font-mono text-xs"
              >
                {copiedOrg ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                {studentsData.organizationId}
              </button>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAddStudentMsg(null);
              addStudentMut.mutate();
            }}
            className="grid gap-2.5 sm:grid-cols-5"
          >
            <input
              type="email"
              required
              value={studentEmail}
              onChange={(e) => setStudentEmail(e.target.value)}
              placeholder="Student email"
              className="fw-input sm:col-span-2"
            />
            <input
              value={studentFirstName}
              onChange={(e) => setStudentFirstName(e.target.value)}
              placeholder="First name (new)"
              className="fw-input"
            />
            <input
              type="password"
              value={studentPassword}
              onChange={(e) => setStudentPassword(e.target.value)}
              placeholder="Password (if new)"
              className="fw-input"
            />
            <button type="submit" disabled={addStudentMut.isPending} className="fw-btn-primary text-xs">
              <UserPlus size={14} /> Add / Move Student
            </button>
          </form>
          {addStudentMut.error ? (
            <div className="text-xs text-red-600">{addStudentMut.error.message}</div>
          ) : null}
          {addStudentMsg ? (
            <div className="text-xs font-medium text-emerald-700">{addStudentMsg}</div>
          ) : null}
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="fw-card p-5">
            <h2 className="mb-3 text-sm font-bold text-slate-900">Student Activity</h2>
            {!studentsData?.students.length ? (
              <p className="text-sm text-slate-500">No enrolled students yet.</p>
            ) : (
              <div className="space-y-2.5 text-sm">
                {studentsData.students.map((m) => (
                  <div key={m.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {m.user.firstName} {m.user.lastName}
                      </div>
                      <div className="text-xs text-slate-500">{m.user.email}</div>
                    </div>
                    <span className="text-xs font-bold text-blue-600">
                      {m.user.progress.length} lesson(s) tracked
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="fw-card p-5">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Unsupported Student Escalations ({qData?.questions.length ?? 0})
            </h2>
            <div className="space-y-4">
              {(qData?.questions ?? []).map((q) => (
                <div key={q.id} className="rounded-xl border border-slate-200 p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{q.question}</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                      {q.status}
                    </span>
                  </div>
                  <div className="mt-1 text-slate-500">Reason: {q.abstentionReason}</div>
                  {q.responses.map((r) => (
                    <div key={r.id} className="mt-2 rounded-lg bg-emerald-50 p-2 text-emerald-900">
                      Instructor: {r.answer}
                    </div>
                  ))}
                  {q.status === "open" ? (
                    <div className="mt-3 space-y-2">
                      <textarea
                        rows={2}
                        value={answers[q.id] ?? ""}
                        onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                        placeholder="Write verified answer..."
                        className="fw-input"
                      />
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={Boolean(promote[q.id])}
                            onChange={(e) => setPromote({ ...promote, [q.id]: e.target.checked })}
                          />
                          Promote to approved knowledge base
                        </label>
                        <button
                          type="button"
                          onClick={() => respondMut.mutate(q.id)}
                          disabled={!answers[q.id]?.trim()}
                          className="fw-btn-primary px-3 py-1 text-xs"
                        >
                          Send Answer
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
