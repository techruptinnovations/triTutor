export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {})
    },
    credentials: "include"
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    data?: T;
    error?: { message?: string };
  };
  if (!res.ok || json.ok === false) {
    throw new Error(json.error?.message || `Request failed (${res.status})`);
  }
  return (json.data ?? json) as T;
}

export interface SessionUser {
  userId: string;
  organizationId: string;
  role: "platform_admin" | "admin" | "instructor" | "student";
  email: string;
  firstName: string;
  lastName: string;
}
