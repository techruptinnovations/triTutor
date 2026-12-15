"use client";

import Link from "next/link";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Clock, Compass, Download, FileText, ListChecks, Presentation, Search, Sparkles } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch, apiUrl } from "@/lib/apiClient";

export interface PublishedTopic {
  id: string;
  title: string;
  description: string;
  subject: string;
  difficulty: string;
  estimatedDurationMin: number;
  supportedLanguages: string[];
  learningObjectives: string[];
  lessons: Array<{ id: string; title: string }>;
}

export default function StudentLearnHomePage() {
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [language, setLanguage] = useState("en");

  const { data, isLoading } = useQuery({
    queryKey: ["student", "topics", search, difficulty],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (difficulty) qs.set("difficulty", difficulty);
      return apiFetch<{ topics: PublishedTopic[] }>(`/api/student/topics?${qs.toString()}`);
    }
  });

  const { data: progressData } = useQuery({
    queryKey: ["student", "progress"],
    queryFn: () =>
      apiFetch<{
        progress: Array<{
          id: string;
          percentComplete: number;
          lastSessionId: string | null;
          lesson: { title: string; topic: { title: string; subject: string } };
        }>;
      }>("/api/student/progress")
  });

  const resumable = progressData?.progress.find((p) => p.lastSessionId && p.percentComplete < 100);

  return (
    <StudentShell>
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Evelyn-style Hero Prompt */}
        <section className="fw-card bg-gradient-to-br from-blue-600 to-indigo-700 p-8 text-white shadow-md">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
            <Sparkles size={13} /> Personal AI Voice Tutor
          </div>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
            What do you want to learn?
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-blue-100">
            Choose a topic and your AI tutor will guide you step by step with live voice explanations
            and an interactive whiteboard.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={16} className="absolute left-3.5 top-3 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search published topics, tools, or concepts..."
                className="w-full rounded-xl bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 outline-none"
              />
            </div>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="rounded-xl bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none"
            >
              <option value="">All Levels</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-xl bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none"
            >
              <option value="en">English</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="hi">Hindi</option>
            </select>
          </div>
        </section>

        {resumable ? (
          <section className="fw-card flex flex-wrap items-center justify-between gap-4 border-blue-200 bg-blue-50/50 p-5 dark:border-blue-900/60 dark:bg-blue-950/30">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Continue Learning
              </div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">
                {resumable.lesson.topic.title}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300">{resumable.percentComplete}% complete</div>
            </div>
            <Link href={`/learn/classroom/${resumable.lastSessionId}`} className="fw-btn-primary">
              Resume Session <ArrowRight size={15} />
            </Link>
          </section>
        ) : null}

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900 dark:text-white">
              <Compass size={19} className="text-blue-600 dark:text-blue-400" />
              Published Topics ({data?.topics.length ?? 0})
            </h2>
          </div>

          {isLoading ? (
            <div className="fw-card p-6 text-sm text-slate-500 dark:text-slate-400">Loading published topics...</div>
          ) : !data?.topics.length ? (
            <div className="fw-card p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No published topics match your filter yet. Check back once an instructor approves and
              publishes a topic.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {data.topics.map((t) => (
                <div key={t.id} className="fw-card flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">{t.subject}</span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold capitalize text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {t.difficulty}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-extrabold text-slate-900 dark:text-white">{t.title}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                      {t.description || "Interactive AI-guided lesson grounded in verified course material."}
                    </p>
                    {Array.isArray(t.learningObjectives) && t.learningObjectives.length > 0 ? (
                      <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                        {t.learningObjectives.slice(0, 3).map((o, idx) => (
                          <li key={idx}>• {o}</li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      <a
                        href={apiUrl(`/api/student/topics/${t.id}/materials?format=slides`)}
                        download
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Presentation size={12} /> Slides
                      </a>
                      <a
                        href={apiUrl(`/api/student/topics/${t.id}/materials?format=handout`)}
                        download
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <FileText size={12} /> Handout
                      </a>
                      <a
                        href={apiUrl(`/api/student/topics/${t.id}/materials?format=notes`)}
                        download
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Download size={12} /> Notes
                      </a>
                      <Link
                        href={`/learn/activities?topicId=${t.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                      >
                        <ListChecks size={12} /> Quiz &amp; Activities
                      </Link>
                    </div>
                  </div>
                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <Clock size={13} /> ~{t.estimatedDurationMin} min
                    </span>
                    <div className="flex items-center gap-2">
                      <Link href={`/learn/topics/${t.id}`} className="fw-btn-secondary px-3 py-1.5 text-xs">
                        Details
                      </Link>
                      <Link
                        href={`/learn/preferences?topicId=${t.id}&lang=${language}`}
                        className="fw-btn-primary px-3.5 py-1.5 text-xs"
                      >
                        Start Learning <ArrowRight size={13} />
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </StudentShell>
  );
}
