"use client";

import Link from "next/link";
import React, { useState } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { apiFetch } from "@/lib/apiClient";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState<"request" | "reset" | "done">("request");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const res = await apiFetch<{ sent: boolean; devResetToken?: string }>(
        "/api/auth/forgot-password",
        { method: "POST", body: JSON.stringify({ email }) }
      );
      if (res.devResetToken) setToken(res.devResetToken);
      setMsg("If your email exists, a reset token has been generated.");
      setStep("reset");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Request failed");
    }
  };

  const submitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, newPassword })
      });
      setStep("done");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Reset failed");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="fw-card w-full max-w-md p-8">
        <BrandLogo className="mb-5" />
        <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">Reset Lighthouse Tutor Password</h1>
        {msg ? <p className="mt-2 text-xs text-emerald-700">{msg}</p> : null}
        {err ? <p className="mt-2 text-xs text-red-600">{err}</p> : null}

        {step === "request" ? (
          <form onSubmit={requestReset} className="mt-5 space-y-4">
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="fw-input" placeholder="Account email" />
            <button type="submit" className="fw-btn-primary w-full">Request Reset Token</button>
          </form>
        ) : step === "reset" ? (
          <form onSubmit={submitReset} className="mt-5 space-y-4">
            <input required value={token} onChange={(e) => setToken(e.target.value)} className="fw-input" placeholder="Reset token" />
            <input type="password" minLength={8} required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="fw-input" placeholder="New password (8+ chars)" />
            <button type="submit" className="fw-btn-primary w-full">Update Password</button>
          </form>
        ) : (
          <div className="mt-5 space-y-3 text-sm text-slate-700">
            <p>Password updated cleanly.</p>
            <Link href="/login" className="fw-btn-primary w-full">Return to Sign in</Link>
          </div>
        )}
      </div>
    </div>
  );
}
