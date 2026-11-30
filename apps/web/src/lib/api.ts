export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "";

const TOKEN_KEY = "fcpc_jwt_token";

export class ApiError extends Error {
  status: number;
  isOffline: boolean;

  constructor(message: string, status: number, isOffline = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isOffline = isOffline;
  }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      "Không kết nối được tới máy chủ API. Hãy kiểm tra Backend Worker đang chạy ở cổng 8000.",
      0,
      true
    );
  }

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    let isBackendJson = false;
    try {
      const data = await res.json();
      if (data && (typeof data.detail === "string" || typeof data.message === "string")) {
        msg = data.detail || data.message;
        isBackendJson = true;
      }
    } catch {
      // ignore non-json error (e.g., Next.js proxy 500 when worker port 8000 is down)
    }
    const isOffline =
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504 ||
      (res.status === 500 && !isBackendJson);
    if (isOffline) {
      msg = `Backend Worker đang tắt hoặc chưa sẵn sàng (HTTP ${res.status}).`;
    }
    throw new ApiError(msg, res.status, isOffline);
  }
  return res.json() as Promise<T>;
}

export function getDmojRankColor(rating: number | null | undefined): string {
  if (!rating || rating <= 0) return "var(--rating-none)";
  if (rating < 1200) return "var(--rating-newbie)";
  if (rating < 1400) return "var(--rating-amateur)";
  if (rating < 1600) return "var(--rating-expert)";
  if (rating < 1900) return "var(--rating-cm)";
  if (rating < 2200) return "var(--rating-master)";
  if (rating < 2600) return "var(--rating-gm)";
  return "var(--rating-target)";
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
