import Link from "next/link";
import { ArrowRight, BookOpen, Brain, Mic, ShieldCheck, UploadCloud } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-white via-slate-50 to-blue-50/40 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <BrandLogo />
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Link href="/login" className="fw-btn-secondary">
            Sign in
          </Link>
          <Link href="/register" className="fw-btn-primary">
            Get Started <ArrowRight size={15} />
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pb-20 pt-12">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-semibold text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300">
            Voice-First, Evidence-Grounded AI Tutoring
          </span>
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-5xl">
            Turn instructor videos into a live AI teacher that listens, draws &amp; guides.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300">
            Upload private educational videos once. Lighthouse Tutor extracts transcripts, frames,
            procedures, and exact settings for review—then teaches students interactively through
            real-time voice and a structured whiteboard without ever exposing raw recordings.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/register" className="fw-btn-primary px-6 py-3">
              Launch Instructor Studio <ArrowRight size={16} />
            </Link>
            <Link href="/learn" className="fw-btn-secondary px-6 py-3">
              Open Student Portal
            </Link>
          </div>
        </div>

        <div className="mt-16 grid gap-6 md:grid-cols-4">
          {[
            {
              icon: UploadCloud,
              title: "Private Video Ingestion",
              desc: "FFmpeg scene detection, Whisper timestamps, and Vision AI OCR extract teachable detail privately."
            },
            {
              icon: Brain,
              title: "Approved Knowledge Base",
              desc: "Admins review, edit, merge, and approve concepts before students or the tutor can access them."
            },
            {
              icon: Mic,
              title: "Real-Time Voice + Barge-In",
              desc: "Natural WebRTC voice tutoring where students can interrupt anytime and ask questions."
            },
            {
              icon: BookOpen,
              title: "Live Teaching Whiteboard",
              desc: "Structured diagrams, steps, software parameter panels, and assessments synced to speech."
            }
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.title} className="fw-card p-5">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
                  <Icon size={20} />
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{card.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{card.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="fw-card mt-10 flex flex-wrap items-center justify-between gap-4 border-emerald-200 bg-emerald-50/50 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <div className="flex items-center gap-3">
            <ShieldCheck className="text-emerald-600 dark:text-emerald-400" size={22} />
            <div className="text-sm text-slate-700 dark:text-slate-300">
              <strong className="text-slate-900 dark:text-white">Zero Unverified Answers:</strong> If a student
              asks something absent from approved course knowledge, Lighthouse Tutor abstains and escalates
              directly to the instructor.
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
