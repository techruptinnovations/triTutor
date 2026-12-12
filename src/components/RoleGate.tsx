"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, SessionUser } from "@/lib/apiClient";

export function useCurrentUser() {
  return useQuery({
    queryKey: ["auth", "me"],
    queryFn: async () => {
      const res = await apiFetch<{ user: SessionUser }>("/api/auth/me");
      return res.user;
    },
    retry: false
  });
}

export function RoleGate({
  allowedRoles,
  children
}: {
  allowedRoles: Array<SessionUser["role"]>;
  children: (user: SessionUser) => React.ReactNode;
}) {
  const router = useRouter();
  const { data: user, isLoading, isError } = useCurrentUser();

  useEffect(() => {
    if (!isLoading && (isError || !user)) {
      router.replace("/login");
    } else if (user && !allowedRoles.includes(user.role)) {
      router.replace(user.role === "student" ? "/learn" : "/admin/dashboard");
    }
  }, [isLoading, isError, user, allowedRoles, router]);

  if (isLoading || !user || !allowedRoles.includes(user.role)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">
        Verifying Lighthouse Tutor workspace access...
      </div>
    );
  }

  return <>{children(user)}</>;
}
