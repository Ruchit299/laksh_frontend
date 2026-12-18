import { create } from "zustand";
import { ApiError, request } from "@/api/client";
import { getDb, type OpOutcome, type QueuedOp } from "./db";

/**
 * Idempotent sync queue (blueprint §3, §6 "Operation batch contract", W2).
 *  - Each change = one op with a stable op_id (crypto.randomUUID) persisted in IndexedDB before sending.
 *  - Retries never change op_id or payload; the server ledger replays stored outcomes.
 *  - Ops are sent in creation order, ≤200 per request, grouped by endpoint+scope.
 *  - Chained edits of one target: only the head of a chain is sent; the next op is re-based on the
 *    version the head created. If the head CONFLICTs or is REJECTED, dependants are HELD for the operator.
 *  - Ops are deleted only after the server reports APPLIED, CONFLICT or REJECTED.
 */

export const MAX_BATCH = 200;

export interface ServerOpResult {
  op_id: string;
  outcome: "APPLIED" | "CONFLICT" | "REJECTED";
  replayed?: boolean;
  code?: string;
  message?: string;
  version_no?: number;
  revision_no?: number;
  cell_id?: number;
  penalty_event_id?: number;
  remark_id?: number;
  current?: unknown;
  [k: string]: unknown;
}

export function targetKey(op: Pick<QueuedOp, "kind" | "target" | "op_id">): string {
  const t = op.target;
  if (op.kind.startsWith("RESULT")) return `r:${t.task_id}:${t.enrollment_id}:${t.attempt_no ?? 1}`;
  if (op.kind.startsWith("PENALTY")) return t.penalty_event_id ? `p:${t.penalty_event_id}` : `pn:${op.op_id}`;
  return t.remark_id ? `m:${t.remark_id}` : `mn:${op.op_id}`;
}

type Listener = (o: OpOutcome, op: QueuedOp, res: ServerOpResult) => void;
const listeners = new Set<Listener>();
export function onOutcome(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

interface SyncState {
  pending: number;
  held: number;
  syncing: boolean;
  online: boolean;
  lastSyncAt: number | null;
  lastError: string | null;
  refresh: () => Promise<void>;
}

export const useSyncStore = create<SyncState>((set) => ({
  pending: 0,
  held: 0,
  syncing: false,
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  lastSyncAt: null,
  lastError: null,
  refresh: async () => {
    const all = await (await getDb()).getAll("ops");
    set({ pending: all.filter((o) => o.state !== "held").length, held: all.filter((o) => o.state === "held").length });
  },
}));

let seqCounter = 0;
function nextSeq() {
  seqCounter = (seqCounter + 1) % 1000;
  return Date.now() * 1000 + seqCounter;
}

export function newOpId(): string {
  return crypto.randomUUID();
}

/** Persist an op (before any network call) and schedule a flush. */
export async function enqueue(op: Omit<QueuedOp, "seq" | "state" | "attempts" | "created_at" | "depends_on"> & { depends_on?: string | null }): Promise<QueuedOp> {
  const db = await getDb();
  const tk = targetKey(op);
  // chain onto the latest unsettled op for the same target
  const sameScope = await db.getAllFromIndex("ops", "by_scope", op.scope_id);
  const prev = sameScope.filter((o) => targetKey(o) === tk).sort((a, b) => b.seq - a.seq)[0];
  const full: QueuedOp = {
    ...op,
    depends_on: op.depends_on ?? prev?.op_id ?? null,
    seq: nextSeq(),
    state: prev?.state === "held" ? "held" : "queued",
    attempts: 0,
    created_at: Date.now(),
  };
  await db.put("ops", full);
  await useSyncStore.getState().refresh();
  scheduleFlush(400);
  return full;
}

export async function listOps(scopeId?: number): Promise<QueuedOp[]> {
  const db = await getDb();
  const all = scopeId === undefined ? await db.getAll("ops") : await db.getAllFromIndex("ops", "by_scope", scopeId);
  return all.sort((a, b) => a.seq - b.seq);
}

export async function discardOp(opId: string) {
  const db = await getDb();
  const all = await db.getAll("ops");
  // discarding a head also discards its dependants (they were based on it)
  const doomed = new Set([opId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const o of all) if (o.depends_on && doomed.has(o.depends_on) && !doomed.has(o.op_id)) (doomed.add(o.op_id), (grew = true));
  }
  for (const id of doomed) await db.delete("ops", id);
  await useSyncStore.getState().refresh();
}

/** Re-base a held op on a server version (operator chose to keep their value after a conflict). */
export async function rebaseHeld(opId: string, expected: { version_no?: number; revision_no?: number }) {
  const db = await getDb();
  const op = await db.get("ops", opId);
  if (!op) return;
  // A re-based op is a NEW user decision -> new op_id (the old id's ledger outcome must stay valid).
  await db.delete("ops", opId);
  const fresh: QueuedOp = {
    ...op,
    op_id: newOpId(),
    depends_on: null,
    state: "queued",
    attempts: 0,
    expected_version_no: expected.version_no ?? op.expected_version_no,
    expected_revision_no: expected.revision_no ?? op.expected_revision_no,
    seq: nextSeq(),
  };
  await db.put("ops", fresh);
  await useSyncStore.getState().refresh();
  scheduleFlush(100);
}

let timer: ReturnType<typeof setTimeout> | null = null;
let flushing: Promise<void> | null = null;
let backoffMs = 0;

export function scheduleFlush(delay = 0) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, Math.max(delay, backoffMs));
}

function wireOp(op: QueuedOp) {
  return {
    op_id: op.op_id,
    kind: op.kind,
    target: op.target,
    expected_version_no: op.expected_version_no ?? null,
    expected_revision_no: op.expected_revision_no ?? null,
    value: op.value ?? null,
    penalty: op.penalty ?? null,
    remark: op.remark ?? null,
    source_text: op.source_text ?? null,
    reason: op.reason ?? null,
    source: op.source ?? "GRID",
  };
}

export async function flush(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    const store = useSyncStore.getState();
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      useSyncStore.setState({ online: false });
      return;
    }
    useSyncStore.setState({ syncing: true });
    try {
      for (let guard = 0; guard < 50; guard++) {
        const db = await getDb();
        const all = (await db.getAll("ops")).sort((a, b) => a.seq - b.seq);
        const live = new Set(all.map((o) => o.op_id));
        // heads: queued ops whose dependency has settled (no longer in the store)
        const ready = all.filter((o) => o.state === "queued" && (!o.depends_on || !live.has(o.depends_on)));
        if (!ready.length) break;
        const first = ready[0];
        const batch = ready.filter((o) => o.endpoint === first.endpoint && o.scope_id === first.scope_id).slice(0, MAX_BATCH);
        const path = first.endpoint === "session" ? `/sessions/${first.scope_id}/ops` : `/rounds/${first.scope_id}/review/ops`;
        let resp: { batch_id: string; results: ServerOpResult[] };
        try {
          resp = await request("POST", path, { body: { batch_id: newOpId(), ops: batch.map(wireOp) } });
        } catch (e) {
          if (e instanceof ApiError && e.status > 0 && e.status < 500 && e.status !== 429 && e.status !== 401) {
            // request-level rejection (ROUND_LOCKED, FORBIDDEN, VALIDATION...): nothing was recorded; hold for the operator
            for (const o of batch) await db.put("ops", { ...o, state: "held", last_error: `${e.code}: ${e.message}` });
            useSyncStore.setState({ lastError: e.message });
            continue;
          }
          // network / 5xx / 429 / 401: keep queued, retry later with backoff (same op_ids)
          for (const o of batch) await db.put("ops", { ...o, attempts: o.attempts + 1, last_error: (e as Error).message });
          backoffMs = Math.min(backoffMs ? backoffMs * 2 : 2000, 60_000);
          useSyncStore.setState({ lastError: (e as Error).message, online: !(e instanceof ApiError && e.isNetwork) });
          scheduleFlush(backoffMs);
          return;
        }
        backoffMs = 0;
        const byId = new Map(batch.map((o) => [o.op_id, o]));
        for (const r of resp.results) {
          const op = byId.get(r.op_id);
          if (!op) continue;
          const outcome: OpOutcome = {
            op_id: r.op_id,
            outcome: r.outcome,
            code: r.code ?? null,
            scope_id: op.scope_id,
            target_key: targetKey(op),
            detail: r,
            at: Date.now(),
          };
          await db.put("outcomes", outcome);
          await db.delete("ops", op.op_id);
          // re-base or hold dependants
          const deps = (await db.getAll("ops")).filter((o) => o.depends_on === op.op_id);
          for (const d of deps) {
            if (r.outcome === "APPLIED") {
              await db.put("ops", {
                ...d,
                depends_on: null,
                expected_version_no: r.version_no ?? d.expected_version_no,
                expected_revision_no: r.revision_no ?? d.expected_revision_no,
                target: { ...d.target, ...(r.penalty_event_id ? { penalty_event_id: r.penalty_event_id } : {}), ...(r.remark_id ? { remark_id: r.remark_id } : {}) },
              });
            } else {
              await db.put("ops", { ...d, depends_on: null, state: "held", last_error: `Earlier change ${r.outcome}: ${r.code ?? ""}` });
            }
          }
          listeners.forEach((fn) => fn(outcome, op, r));
        }
        useSyncStore.setState({ lastSyncAt: Date.now(), lastError: null, online: true });
      }
      // keep the outcomes store small
      const db = await getDb();
      const outs = await db.getAll("outcomes");
      const cutoff = Date.now() - 24 * 3600 * 1000;
      for (const o of outs) if (o.at < cutoff) await db.delete("outcomes", o.op_id);
    } finally {
      useSyncStore.setState({ syncing: false });
      await store.refresh();
      flushing = null;
    }
  })();
  return flushing;
}

/** Test helper: cancel pending timers and backoff. */
export function _resetQueueForTests() {
  if (timer) clearTimeout(timer);
  timer = null;
  backoffMs = 0;
  flushing = null;
}

let started = false;
export function startSync() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("online", () => {
    useSyncStore.setState({ online: true });
    scheduleFlush(0);
  });
  window.addEventListener("offline", () => useSyncStore.setState({ online: false }));
  setInterval(() => scheduleFlush(0), 15_000);
  void useSyncStore.getState().refresh();
  scheduleFlush(1000);
}
