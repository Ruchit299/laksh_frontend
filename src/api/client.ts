/**
 * Same-origin JSON API client.
 * - Cookies are first-party (session cookie is HttpOnly; the CSRF cookie is readable and echoed in X-CSRF-Token).
 * - Errors are thrown as ApiError with the backend's {code, message, details, request_id}.
 * - No secrets or signed URLs are ever persisted by this module.
 */

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;
  requestId: string | null;
  constructor(status: number, code: string, message: string, details?: unknown, requestId?: string | null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId ?? null;
  }
  get isNetwork() {
    return this.status === 0;
  }
}

const CSRF_COOKIES = ["__Host-laksh_csrf", "laksh_csrf"];

export function readCsrf(): string | null {
  const parts = document.cookie ? document.cookie.split("; ") : [];
  for (const name of CSRF_COOKIES) {
    const hit = parts.find((p) => p.startsWith(name + "="));
    if (hit) return decodeURIComponent(hit.slice(name.length + 1));
  }
  return null;
}

type Query = Record<string, string | number | boolean | null | undefined | Array<string | number>>;

export function qs(query?: Query): string {
  if (!query) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, String(x)));
    else sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  raw?: boolean;
}

let onUnauthenticated: (() => void) | null = null;
export function setUnauthenticatedHandler(fn: () => void) {
  onUnauthenticated = fn;
}

export async function request<T = unknown>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers ?? {}) };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  if (!["GET", "HEAD"].includes(method)) {
    const csrf = readCsrf();
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}${qs(opts.query)}`, {
      method,
      headers,
      body,
      credentials: "same-origin",
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check the connection.");
  }
  if (opts.raw) {
    if (!res.ok) throw await toError(res);
    return res as unknown as T;
  }
  if (res.status === 304) return undefined as T;
  if (!res.ok) {
    const err = await toError(res);
    if ((err.code === "NOT_AUTHENTICATED" || err.code === "SESSION_EXPIRED") && onUnauthenticated) onUnauthenticated();
    throw err;
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  return (ct.includes("application/json") ? await res.json() : await res.text()) as T;
}

async function toError(res: Response): Promise<ApiError> {
  try {
    const j = await res.json();
    return new ApiError(res.status, j.code ?? "ERROR", j.message ?? res.statusText, j.details, j.request_id);
  } catch {
    const code = res.status === 502 || res.status === 503 ? "SERVICE_UNAVAILABLE" : "ERROR";
    return new ApiError(res.status, code, res.status >= 500 ? "Server is starting or unavailable. Retry in a minute." : res.statusText);
  }
}

export const api = {
  get: <T = unknown>(path: string, query?: Query, signal?: AbortSignal) => request<T>("GET", path, { query, signal }),
  post: <T = unknown>(path: string, body?: unknown, query?: Query) => request<T>("POST", path, { body, query }),
  put: <T = unknown>(path: string, body?: unknown) => request<T>("PUT", path, { body }),
  patch: <T = unknown>(path: string, body?: unknown) => request<T>("PATCH", path, { body }),
  del: <T = unknown>(path: string, body?: unknown) => request<T>("DELETE", path, { body }),
  upload: <T = unknown>(path: string, form: FormData) => request<T>("POST", path, { form }),
};

/** Download a server-generated report/export (xlsx/pdf) without storing anything client-side. */
export async function downloadFile(path: string, query?: Query, fallbackName = "download") {
  const res = await request<Response>("GET", path, { query, raw: true });
  const blob = await res.blob();
  const cd = res.headers.get("content-disposition") ?? "";
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
