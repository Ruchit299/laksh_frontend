import { ApiError, qs } from "@/api/client";

/**
 * GET with If-None-Match. Returns {status: 304} when unchanged so callers keep the data they already show.
 * ETags are kept per URL in memory only.
 */
const etags = new Map<string, string>();

export type EtagResult<T> = { status: 200; data: T } | { status: 304 };

export async function fetchWithEtag<T>(path: string, query?: Record<string, string | number | undefined | null>): Promise<EtagResult<T>> {
  const url = `/api${path}${qs(query)}`;
  const headers: Record<string, string> = { Accept: "application/json" };
  const tag = etags.get(url);
  if (tag) headers["If-None-Match"] = tag;
  let res: Response;
  try {
    res = await fetch(url, { headers, credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Retrying…");
  }
  if (res.status === 304) return { status: 304 };
  if (!res.ok) {
    let body: { code?: string; message?: string; details?: unknown; request_id?: string } = {};
    try {
      body = await res.json();
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(res.status, body.code ?? "ERROR", body.message ?? res.statusText, body.details, body.request_id);
  }
  const et = res.headers.get("etag");
  if (et) etags.set(url, et);
  return { status: 200, data: (await res.json()) as T };
}

export function _clearEtags() {
  etags.clear();
}
