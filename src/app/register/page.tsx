"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { Sparkles } from "lucide-react";
import { apiFetch, SessionUser } from "@/lib/apiClient";

export default function RegisterPage() {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"admin" | "instructor" | "student">("admin");
  const [organizationName, setOrganizationName] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ user: SessionUser }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          firstName,
          lastName,
          email,
          password,
          role,
          ...(organizationName.trim() ? { organizationName } : {}),
          ...(organizationId.trim() ? { organizationId } : {})
        })
      });
      router.replace(res.user.role === "student" ? "/learn" : "/admin/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="fw-card w-full max-w-md p-8">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Sparkles size={18} />
          </div>
          <div>
            <div className="text-lg font-extrabold text-slate-900">TRI Tutor</div>
            <div className="text-xs text-slate-500">Create your AI tutoring workspace</div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">First name</label>
              <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} className="fw-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Last name</label>
              <input required value={lastName} onChange={(e) => setLastName(e.target.value)} className="fw-input" />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="fw-input" />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Password (8+ chars)</label>
            <input type="password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} className="fw-input" />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as "admin" | "instructor" | "student")}
              className="fw-input"
            >
              <option value="admin">Admin / Instructor Owner</option>
              <option value="instructor">Instructor</option>
              <option value="student">Student</option>
            </select>
          </div>

          {role === "student" ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Organization ID (or leave blank for new personal sandbox)
              </label>
              <input
                value={organizationId}
                onChange={(e) => setOrganizationId(e.target.value)}
                className="fw-input"
                placeholder="Optional organization UUID"
              />
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Organization Name</label>
              <input
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                className="fw-input"
                placeholder="e.g. Studio Craft Academy"
              />
            </div>
          )}

          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          ) : null}

          <button type="submit" disabled={busy} className="fw-btn-primary w-full py-2.5">
            {busy ? "Creating account..." : "Create Account"}
          </button>
        </form>

        <div className="mt-5 text-center text-xs text-slate-600">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-blue-600 hover:underline">
            Sign in →
          </Link>
        </div>
      </div>
    </div>
  );
}
