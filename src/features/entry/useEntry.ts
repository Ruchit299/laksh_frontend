import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { api } from "@/api/client";
import type { QueuedOp } from "@/offline/db";
import { enqueue, listOps, newOpId, onOutcome, targetKey, useSyncStore, type ServerOpResult } from "@/offline/opQueue";
import { cellKey, findCell, type Grid, type GridRow, type GridTask } from "./types";

/** Local, per-device marks for cells/penalties/remarks after the server answered (conflict / rejected / saved). */
export interface Mark {
  state: "conflict" | "rejected" | "saved";
  mine?: QueuedOp["value"];
  current?: { version_no?: number; value?: string | null; grade?: string | null; status?: string | null; cell_id?: number } | null;
  code?: string | null;
  message?: string | null;
  op?: QueuedOp;
  at: number;
}

interface MarkState {
  marks: Record<string, Mark>;
  set: (k: string, m: Mark | null) => void;
}

export const useMarks = create<MarkState>((set) => ({
  marks: {},
  set: (k, m) =>
    set((s) => {
      const next = { ...s.marks };
      if (m) next[k] = m;
      else delete next[k];
      return { marks: next };
    }),
}));

export const gridKey = (sessionId: number) => ["grid", sessionId] as const;

export function useGrid(sessionId: number) {
  return useQuery({
    queryKey: gridKey(sessionId),
    queryFn: () => api.get<Grid>(`/sessions/${sessionId}/grid`),
    enabled: Number.isFinite(sessionId),
    staleTime: 30_000,
  });
}

/** Ops of this session still waiting in IndexedDB (queued/sending/held). */
export function useSessionOps(sessionId: number) {
  const [ops, setOps] = useState<QueuedOp[]>([]);
  const pending = useSyncStore((s) => s.pending);
  const held = useSyncStore((s) => s.held);
  const refresh = useCallback(async () => setOps(await listOps(sessionId)), [sessionId]);
  useEffect(() => {
    void refresh();
  }, [refresh, pending, held]);
  useEffect(() => {
    const off = onOutcome(() => void refresh());
    const t = setInterval(() => void refresh(), 5000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [refresh]);
  const byTarget = useMemo(() => {
    const m = new Map<string, QueuedOp>();
    for (const o of ops) m.set(targetKey(o), o); // sorted by seq -> last wins
    return m;
  }, [ops]);
  return { ops, byTarget, refresh };
}

/** Applies server outcomes to the cached grid and the local marks. */
export function useOutcomeSync(sessionId: number) {
  const qc = useQueryClient();
  const setMark = useMarks((s) => s.set);
  useEffect(() => {
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
    const invalidateSoon = () => {
      if (invalidateTimer) clearTimeout(invalidateTimer);
      invalidateTimer = setTimeout(() => qc.invalidateQueries({ queryKey: gridKey(sessionId) }), 600);
    };
    const off = onOutcome((o, op, r: ServerOpResult) => {
      if (op.endpoint !== "session" || op.scope_id !== sessionId) return;
      const key = targetKey(op);
      if (op.kind === "RESULT_SET" || op.kind === "RESULT_CLEAR") {
        if (o.outcome === "APPLIED") {
          qc.setQueryData<Grid>(gridKey(sessionId), (g) => (g ? applyResult(g, op, r) : g));
          setMark(key, { state: "saved", at: Date.now() });
        } else if (o.outcome === "CONFLICT") {
          setMark(key, { state: "conflict", mine: op.value, current: (r.current as Mark["current"]) ?? null, code: r.code, message: r.message as string, op, at: Date.now() });
        } else {
          setMark(key, { state: "rejected", mine: op.value, code: r.code, message: (r.message as string) ?? r.code, op, at: Date.now() });
        }
      } else {
        if (o.outcome !== "APPLIED") {
          setMark(`${op.kind}:${op.op_id}`, { state: o.outcome === "CONFLICT" ? "conflict" : "rejected", code: r.code, message: (r.message as string) ?? r.code, op, at: Date.now() });
        }
        invalidateSoon();
      }
    });
    return () => {
      off();
      if (invalidateTimer) clearTimeout(invalidateTimer);
    };
  }, [qc, sessionId, setMark]);
}

export function applyResult(g: Grid, op: QueuedOp, r: ServerOpResult): Grid {
  const { task_id, enrollment_id, attempt_no } = op.target as { task_id: number; enrollment_id: number; attempt_no: number };
  return {
    ...g,
    rows: g.rows.map((row) => {
      if (row.enrollment_id !== enrollment_id) return row;
      const existing = findCell(row, task_id, attempt_no);
      const cleared = op.kind === "RESULT_CLEAR";
      const next = {
        task_id,
        attempt_no,
        cell_id: (r.cell_id as number) ?? existing?.cell_id ?? null,
        version_no: (r.version_no as number) ?? (existing?.version_no ?? 0) + 1,
        value: cleared ? null : op.value?.num ?? null,
        grade: cleared ? null : op.value?.grade ?? null,
        status: cleared ? "CLEARED" : ((r.status as string) ?? op.value?.status ?? "OK"),
      };
      return {
        ...row,
        cells: existing ? row.cells.map((c) => (c === existing ? next : c)) : [...row.cells, next],
      };
    }),
  };
}

export type EntrySource = "GRID" | "CARD";

function src(s: EntrySource): "GRID" | "CARD" | "OFFLINE" {
  return typeof navigator !== "undefined" && !navigator.onLine ? "OFFLINE" : s;
}

export interface ResultInput {
  num?: string | null;
  grade?: string | null;
  status: string;
}

/** One user change -> one op (persisted in IndexedDB before any network call). */
export async function enqueueResult(opts: {
  sessionId: number;
  row: GridRow;
  task: GridTask;
  attempt: number;
  input: ResultInput | null; // null = clear
  reason?: string | null;
  source: EntrySource;
  expectedVersion?: number;
}) {
  const cell = findCell(opts.row, opts.task.id, opts.attempt);
  useMarks.getState().set(cellKey(opts.task.id, opts.row.enrollment_id, opts.attempt), null);
  return enqueue({
    op_id: newOpId(),
    endpoint: "session",
    scope_id: opts.sessionId,
    kind: opts.input ? "RESULT_SET" : "RESULT_CLEAR",
    target: { task_id: opts.task.id, enrollment_id: opts.row.enrollment_id, attempt_no: opts.attempt },
    expected_version_no: opts.expectedVersion ?? cell?.version_no ?? 0,
    value: opts.input
      ? { num: opts.input.num ?? null, grade: opts.input.grade ?? null, status: opts.input.status, unit: opts.task.unit }
      : null,
    reason: opts.reason ?? null,
    source: src(opts.source),
  });
}

export async function enqueuePenalty(opts: {
  sessionId: number;
  kind: "PENALTY_PROPOSE" | "PENALTY_WITHDRAW";
  enrollmentId: number;
  taskId?: number | null;
  penaltyEventId?: number;
  expectedRevision?: number | null;
  penalty?: { penalty_type_id: number; count: number } | null;
  sourceText?: string | null;
  reason?: string | null;
  source: EntrySource;
}) {
  return enqueue({
    op_id: newOpId(),
    endpoint: "session",
    scope_id: opts.sessionId,
    kind: opts.kind,
    target:
      opts.kind === "PENALTY_PROPOSE"
        ? { enrollment_id: opts.enrollmentId, task_id: opts.taskId ?? null }
        : { penalty_event_id: opts.penaltyEventId ?? null },
    expected_revision_no: opts.expectedRevision ?? null,
    penalty: opts.penalty ?? null,
    source_text: opts.sourceText ?? null,
    reason: opts.reason ?? null,
    source: src(opts.source),
  });
}

export async function enqueueRemark(opts: {
  sessionId: number;
  kind: "REMARK_ADD" | "REMARK_EDIT" | "REMARK_WITHDRAW";
  enrollmentId: number;
  taskId?: number | null;
  remarkId?: number;
  expectedRevision?: number | null;
  remark?: { kind: string; body: string } | null;
  reason?: string | null;
  source: EntrySource;
}) {
  return enqueue({
    op_id: newOpId(),
    endpoint: "session",
    scope_id: opts.sessionId,
    kind: opts.kind,
    target: opts.kind === "REMARK_ADD" ? { enrollment_id: opts.enrollmentId, task_id: opts.taskId ?? null } : { remark_id: opts.remarkId ?? null },
    expected_revision_no: opts.expectedRevision ?? null,
    remark: opts.remark ?? null,
    reason: opts.reason ?? null,
    source: src(opts.source),
  });
}

/** Editing rules for the session view. */
export function entryMode(g: Grid | undefined) {
  if (!g) return { readOnly: true, correction: false, why: "" };
  const st = g.round.status;
  if (st === "LOCKED") return { readOnly: true, correction: false, why: "This round is locked. Results can no longer change." };
  if (st === "DRAFT") return { readOnly: true, correction: false, why: "This round is not open for entry yet." };
  if (!g.permissions.can_enter) return { readOnly: true, correction: false, why: "Your role can view this session but not enter results." };
  if (st !== "OPEN") {
    if (!g.permissions.can_correct) return { readOnly: true, correction: false, why: `Entry is closed (${st.replace(/_/g, " ").toLowerCase()}). Corrections need the correction permission.` };
    return { readOnly: false, correction: true, why: "" };
  }
  return { readOnly: false, correction: false, why: "" };
}
