import { openDB, type DBSchema, type IDBPDatabase } from "idb";

/**
 * IndexedDB stores for offline entry (blueprint §3 "State and offline rules").
 * - ops: every user change becomes one op with a stable op_id, written here BEFORE any network call.
 * - outcomes: last server outcome per op (kept briefly for the UI; ops are removed once settled).
 * No credentials, cookies or signed URLs are ever stored here.
 */
export type OpKind =
  | "RESULT_SET"
  | "RESULT_CLEAR"
  | "PENALTY_PROPOSE"
  | "PENALTY_EDIT"
  | "PENALTY_WITHDRAW"
  | "PENALTY_CONFIRM"
  | "PENALTY_REJECT"
  | "PENALTY_OVERRIDE"
  | "PENALTY_REOPEN"
  | "REMARK_ADD"
  | "REMARK_EDIT"
  | "REMARK_WITHDRAW";

export interface QueuedOp {
  op_id: string;
  endpoint: "session" | "review";
  scope_id: number; // session id or round id
  kind: OpKind;
  target: Record<string, number | null>;
  expected_version_no?: number | null;
  expected_revision_no?: number | null;
  value?: { num?: string | null; grade?: string | null; unit?: string; status: string } | null;
  penalty?: { penalty_type_id: number; count: number; value_override?: string | null } | null;
  remark?: { kind: string; body: string } | null;
  source_text?: string | null;
  reason?: string | null;
  source?: "GRID" | "CARD" | "OFFLINE";
  created_at: number;
  seq: number;
  /** op_id of an earlier queued op on the same target whose resulting version this op expects */
  depends_on?: string | null;
  state: "queued" | "sending" | "held";
  attempts: number;
  last_error?: string | null;
}

export interface OpOutcome {
  op_id: string;
  outcome: "APPLIED" | "CONFLICT" | "REJECTED";
  code?: string | null;
  scope_id: number;
  target_key: string;
  detail: unknown;
  at: number;
}

interface LakshDB extends DBSchema {
  ops: { key: string; value: QueuedOp; indexes: { by_seq: number; by_scope: number } };
  outcomes: { key: string; value: OpOutcome; indexes: { by_scope: number } };
}

let dbp: Promise<IDBPDatabase<LakshDB>> | null = null;

export function getDb() {
  if (!dbp) {
    dbp = openDB<LakshDB>("laksh-offline", 1, {
      upgrade(db) {
        const ops = db.createObjectStore("ops", { keyPath: "op_id" });
        ops.createIndex("by_seq", "seq");
        ops.createIndex("by_scope", "scope_id");
        const out = db.createObjectStore("outcomes", { keyPath: "op_id" });
        out.createIndex("by_scope", "scope_id");
      },
    });
  }
  return dbp;
}

/** Test helper. */
export function _resetDbForTests() {
  dbp = null;
}
