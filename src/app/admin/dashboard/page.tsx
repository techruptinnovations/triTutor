"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Activity, BookOpen, Brain, CheckCircle2, Film, MessageSquareWarning, UploadCloud, Users } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/apiClient";

interface DashboardMetrics {
  totalVideos: number;
  processingVideos: number;
  completedVideos: number;
  failedJobs: number;
  totalKnowledge: number;
  pendingKnowledge: number;
  approvedKnowledge: number;
  publishedTopics: number;
  activeStudents: number;
  totalSessions: number;
  openQuestions: number;
  aiUsage: { totalCostUsd: number; totalTokens: number; totalAudioSeconds: number };
  recentJobs: Array<{
    id: string;
    status: string;
    progressPercent: number;
    createdAt: string;
    sourceVideo: { title: string };
  }>;
}

export default function AdminDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "dashboard"],
    queryFn: () => apiFetch<DashboardMetrics>("/api/admin/dashboard")
  });

  const stats = [
    { label: "Uploaded Videos", value: data?.totalVideos ?? 0, sub: `${data?.processingVideos ?? 0} processing`, icon: Film },
    { label: "Approved Knowledge", value: data?.approvedKnowledge ?? 0, sub: `${data?.pendingKnowledge ?? 0} pending review`, icon: Brain },
    { label: "Published Topics", value: data?.publishedTopics ?? 0, sub: "Available to students", icon: BookOpen },
    { label: "Tutoring Sessions", value: data?.totalSessions ?? 0, sub: `${data?.activeStudents ?? 0} active students`, icon: Users },
    { label: "Open Escalations", value: data?.openQuestions ?? 0, sub: "Needs instructor answer", icon: MessageSquareWarning },
    { label: "AI Cost", value: `$${(data?.aiUsage.totalCostUsd ?? 0).toFixed(3)}`, sub: `${data?.aiUsage.totalTokens ?? 0} tokens`, icon: Activity }
  ];

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Instructor Studio Overview</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Live knowledge extraction metrics, topic publishing readiness, and tutoring activity.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link href="/admin/videos/upload" className="fw-btn-primary">
              <UploadCloud size={16} /> Upload Video
            </Link>
            <Link href="/admin/knowledge" className="fw-btn-secondary">
              <CheckCircle2 size={16} /> Review Knowledge
            </Link>
            <Link href="/admin/topics/create" className="fw-btn-secondary">
              Create Topic
            </Link>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.label} className="fw-card p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {s.label}
                  </span>
                  <Icon size={17} className="text-blue-600 dark:text-blue-400" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
                  {isLoading ? "..." : s.value}
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{s.sub}</div>
              </div>
            );
          })}
        </div>

        <div className="fw-card p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Video Processing Jobs</h2>
            <Link href="/admin/processing" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
              View all jobs →
            </Link>
          </div>
          {!data?.recentJobs.length ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">No video processing jobs yet. Upload a video to begin.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentJobs.map((job) => (
                <div key={job.id} className="flex items-center justify-between py-3 text-sm">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{job.sourceVideo.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{new Date(job.createdAt).toLocaleString()}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {job.status} · {job.progressPercent}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
