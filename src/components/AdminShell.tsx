"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React from "react";
import {
  Activity,
  BookOpen,
  Brain,
  Film,
  LayoutDashboard,
  LogOut,
  Settings,
  Users
} from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { BrandLogo } from "./BrandLogo";
import { RoleGate } from "./RoleGate";
import { ThemeToggle } from "./ThemeToggle";

const ADMIN_NAV = [
  { href: "/admin/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/videos", label: "Videos", icon: Film },
  { href: "/admin/processing", label: "Processing", icon: Activity },
  { href: "/admin/knowledge", label: "Knowledge", icon: Brain },
  { href: "/admin/topics", label: "Topics", icon: BookOpen },
  { href: "/admin/students", label: "Students & Q&A", icon: Users },
  { href: "/admin/settings", label: "Settings", icon: Settings }
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
  };

  return (
    <RoleGate allowedRoles={["platform_admin", "admin", "instructor"]}>
      {(user) => (
        <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
          <aside className="flex w-64 shrink-0 flex-col justify-between border-r border-slate-200 bg-white px-4 py-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="space-y-6">
              <Link href="/admin/dashboard" className="block px-2">
                <BrandLogo titleSize="base" subtitle="Instructor Studio" />
              </Link>

              <nav className="space-y-1">
                {ADMIN_NAV.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                        active
                          ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                      }`}
                    >
                      <Icon size={17} />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="px-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {user.firstName} {user.lastName}
                </div>
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <LogOut size={15} />
                Sign out
              </button>
            </div>
          </aside>

          <main className="min-w-0 flex-1 p-6 lg:p-8">
            <div className="mb-4 flex items-center justify-end">
              <ThemeToggle />
            </div>
            {children}
          </main>
        </div>
      )}
    </RoleGate>
  );
}
