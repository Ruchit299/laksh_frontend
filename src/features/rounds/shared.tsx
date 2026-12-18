import { useRef, useState, type ReactNode } from "react";
import { ApiError, errorMessage } from "@/api/client";
import { ConfirmDialog, toast } from "@/components/overlays";
import { Badge } from "@/components/ui";
import type { Issue } from "./types";

/** Readiness / blocker checklist rendered from server issue lists ({code, message}). */
export function IssueList({ issues, title, okText }: { issues: Issue[] | undefined; title?: string; okText?: string }) {
  if (!issues || issues.length === 0)
    return okText ? (
      <p className="flex items-center gap-2 text-sm text-emerald-700">
        <span aria-hidden>✓</span> {okText}
      </p>
    ) : null;
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
      {title && <p className="mb-1 font-medium">{title}</p>}
      <ul className="space-y-1">
        {issues.map((i, n) => (
          <li key={n} className="flex items-start gap-2">
            <span aria-hidden className="mt-0.5">○</span>
            <span>
              {i.message} <Badge tone="amber" className="ml-1">{i.code}</Badge>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function issuesOf(e: unknown): Issue[] | null {
  if (e instanceof ApiError && Array.isArray(e.details)) {
    const d = e.details as Array<Partial<Issue>>;
    if (d.every((x) => x && typeof x === "object" && "message" in x)) return d as Issue[];
  }
  return null;
}

export function isReasonRequired(e: unknown): boolean {
  return e instanceof ApiError && e.code === "VALIDATION_FAILED" && /reason/i.test(e.message);
}

/**
 * Runs a write; if the server says a reason is required (round already has results), asks for one and retries.
 * The reason is stored in the audit history server-side.
 */
export function useReasonRetry() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ fn: (reason?: string) => Promise<unknown>; resolve: (v: unknown) => void; reject: (e: unknown) => void } | null>(null);

  function run<T>(fn: (reason?: string) => Promise<T>, presetReason?: string): Promise<T> {
    return fn(presetReason).catch((e) => {
      if (!isReasonRequired(e)) throw e;
      return new Promise<T>((resolve, reject) => {
        pending.current = { fn, resolve: resolve as (v: unknown) => void, reject };
        setOpen(true);
      });
    });
  }

  const dialog: ReactNode = (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => {
        if (!o && pending.current) {
          pending.current.reject(new ApiError(400, "CANCELLED", "Change cancelled"));
          pending.current = null;
        }
        setOpen(o);
      }}
      title="Reason required"
      message="Results already exist for this round, so configuration changes are recorded with a reason."
      requireReason
      busy={busy}
      confirmLabel="Save change"
      onConfirm={async (reason) => {
        const p = pending.current;
        if (!p) return;
        setBusy(true);
        try {
          const r = await p.fn(reason);
          pending.current = null;
          setOpen(false);
          p.resolve(r);
        } catch (e) {
          toast.error(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    />
  );
  return { run, dialog };
}

export function isCancelled(e: unknown) {
  return e instanceof ApiError && e.code === "CANCELLED";
}

/** Blank string -> null for optional decimal inputs (never invent a value). */
export function decOrNull(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  return s === "" ? null : s;
}

export function isDecimal(v: string): boolean {
  return /^-?\d+(\.\d{1,3})?$/.test(v.trim());
}
