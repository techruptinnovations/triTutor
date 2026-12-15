const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");
const AUTH_TOKEN_KEY = "tritutor_auth_token";

export function apiUrl(path: string): string {
  if (!API_BASE_URL || /^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function getStoredToken(): string | null {
  if (!API_BASE_URL || typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function setStoredToken(token: string | null) {
  if (!API_BASE_URL || typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    else window.localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init?.headers ?? {});
  if (!(init?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(apiUrl(url), {
    ...init,
    headers,
    credentials: "include"
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    data?: T & { token?: string };
    error?: { message?: string };
  };
  if (url.includes("/api/auth/logout") || res.status === 401) {
    setStoredToken(null);
  }
  if (!res.ok || json.ok === false) {
    throw new Error(json.error?.message || `Request failed (${res.status})`);
  }
  if (json.data && typeof json.data === "object" && typeof json.data.token === "string") {
    setStoredToken(json.data.token);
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
