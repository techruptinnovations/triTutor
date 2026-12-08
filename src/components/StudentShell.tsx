"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React from "react";
import {
  BarChart3,
  BookOpen,
  Compass,
  History,
  Home,
  LogOut,
  Settings,
  Sparkles
} from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { RoleGate } from "./RoleGate";

const STUDENT_NAV = [
  { href: "/learn", label: "Home", icon: Home },
  { href: "/learn/topics", label: "Explore Topics", icon: Compass },
  { href: "/learn/preferences", label: "My Learning Setup", icon: BookOpen },
  { href: "/learn/progress", label: "Progress", icon: BarChart3 },
  { href: "/learn/history", label: "History", icon: History },
  { href: "/learn/settings", label: "Settings", icon: Settings }
];

export function StudentShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
  };

  return (
    <RoleGate allowedRoles={["student", "admin", "instructor", "platform_admin"]}>
      {(user) => (
        <div className="flex min-h-screen bg-slate-50">
          <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-slate-200 bg-white px-4 py-5 md:flex">
            <div className="space-y-6">
              <Link href="/learn" className="flex items-center gap-2.5 px-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                  <Sparkles size={18} />
                </div>
                <div>
                  <div className="text-base font-extrabold tracking-tight text-slate-900">
                    TRI Tutor
                  </div>
                  <div className="text-[11px] font-medium text-slate-500">AI Voice Tutor</div>
                </div>
              </Link>

              <nav className="space-y-1">
                {STUDENT_NAV.map((item) => {
                  const active =
                    item.href === "/learn"
                      ? pathname === "/learn"
                      : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                        active
                          ? "bg-blue-50 text-blue-700"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      <Icon size={17} />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="px-2">
                <div className="text-xs font-semibold text-slate-900">
                  {user.firstName} {user.lastName}
                </div>
                <div className="truncate text-[11px] text-slate-500">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <LogOut size={15} />
                Sign out
              </button>
            </div>
          </aside>

          <main className="min-w-0 flex-1 p-5 lg:p-8">{children}</main>
        </div>
      )}
    </RoleGate>
  );
}
