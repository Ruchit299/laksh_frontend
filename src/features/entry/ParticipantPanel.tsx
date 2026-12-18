import { useState } from "react";
import { Drawer, toast } from "@/components/overlays";
import { Badge, Button, Field, Input, Select, StatusBadge, Textarea } from "@/components/ui";
import { errorMessage } from "@/api/client";
import type { QueuedOp } from "@/offline/db";
import { REMARK_KINDS, type Grid, type GridRow } from "./types";
import { enqueuePenalty, enqueueRemark, type EntrySource } from "./useEntry";

/** Penalty chips + remarks for one participant (all changes are queued ops). */
export function ParticipantPanel({
  open,
  onOpenChange,
  grid,
  row,
  sessionId,
  ops,
  readOnly,
  needReason,
  source,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  grid: Grid;
  row: GridRow | null;
  sessionId: number;
  ops: QueuedOp[];
  readOnly: boolean;
  needReason: (cb: (reason: string | null) => void) => void;
  source: EntrySource;
}) {
  const [typeId, setTypeId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [count, setCount] = useState("1");
  const [text, setText] = useState("");
  const [rKind, setRKind] = useState<string>("GENERAL");
  const [rBody, setRBody] = useState("");
  const [editId, setEditId] = useState<number | null>(null);
  const [editBody, setEditBody] = useState("");
  if (!row) return null;
  const types = grid.penalty_types;
  const typeById = new Map(grid.penalty_types.map((t) => [t.id, t]));
  const taskById = new Map(grid.tasks.map((t) => [t.id, t]));
  const mine = ops.filter(
    (o) => !o.kind.startsWith("RESULT") && (o.target.enrollment_id === row.enrollment_id || row.penalties.some((p) => p.id === o.target.penalty_event_id) || row.remarks.some((m) => m.id === o.target.remark_id)),
  );
  const canRemark = grid.permissions.can_remark && grid.round.status !== "LOCKED";

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const propose = () => {
    const c = Number(count);
    if (!typeId || !Number.isInteger(c) || c < 1) return toast.error("Choose a penalty type and a count of at least 1");
    needReason((reason) =>
      void run(
        () =>
          enqueuePenalty({
            sessionId,
            kind: "PENALTY_PROPOSE",
            enrollmentId: row.enrollment_id,
            taskId: taskId ? Number(taskId) : null,
            penalty: { penalty_type_id: Number(typeId), count: c },
            sourceText: text.trim() || null,
            reason,
            source,
          }).then(() => {
            setText("");
            setCount("1");
          }),
        "Penalty proposed (the coach confirms it in review)",
      ),
    );
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={`${row.full_name} · ${row.registration_no}`}>
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-800">Penalties</h3>
        {row.penalties.length === 0 && <p className="text-sm text-slate-500">No penalties recorded.</p>}
        <ul className="space-y-2">
          {row.penalties.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-2 rounded-md border border-slate-200 p-2 text-sm">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{typeById.get(p.penalty_type_id)?.label ?? `Type ${p.penalty_type_id}`}</span>
                  <span>× {p.count}</span>
                  {p.task_id && <Badge>{taskById.get(p.task_id)?.code ?? p.task_id}</Badge>}
                  <StatusBadge status={p.status} />
                  <span className="text-xs text-slate-400">rev {p.revision_no}</span>
                </div>
                {p.source_text && <p className="text-xs text-slate-500">“{p.source_text}”</p>}
                {p.reason && <p className="text-xs text-slate-500">Reason: {p.reason}</p>}
              </div>
              {!readOnly && p.status === "PROPOSED" && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    needReason((reason) =>
                      void run(
                        () =>
                          enqueuePenalty({ sessionId, kind: "PENALTY_WITHDRAW", enrollmentId: row.enrollment_id, penaltyEventId: p.id, expectedRevision: p.revision_no, reason, source }),
                        "Withdrawal queued",
                      ),
                    )
                  }
                >
                  Withdraw
                </Button>
              )}
            </li>
          ))}
        </ul>
        {!readOnly && (
          <div className="rounded-md bg-slate-50 p-3">
            <p className="mb-2 text-xs text-slate-600">Propose a penalty. Values are never entered here; the coach confirms in review.</p>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Type">
                <Select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                  <option value="">Choose…</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.code})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Task">
                <Select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                  <option value="">Round total</option>
                  {grid.tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} · {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Count">
                <Input type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} />
              </Field>
              <Field label="Remark text (optional)">
                <Input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="e.g. 1 MISS TOUCH SR" />
              </Field>
            </div>
            {types.length === 0 && <p className="mt-2 text-xs text-amber-700">No penalty types exist for this edition yet.</p>}
            <Button size="sm" className="mt-2" onClick={propose} disabled={!types.length}>
              Propose penalty
            </Button>
          </div>
        )}
      </section>

      <section className="mt-6 space-y-3">
        <h3 className="text-sm font-semibold text-slate-800">Remarks</h3>
        {row.remarks.length === 0 && <p className="text-sm text-slate-500">No remarks.</p>}
        <ul className="space-y-2">
          {row.remarks.map((m) => (
            <li key={m.id} className="rounded-md border border-slate-200 p-2 text-sm">
              <div className="mb-1 flex items-center gap-1.5">
                <Badge>{m.kind.replace(/_/g, " ")}</Badge>
                {m.task_id && <Badge tone="blue">{taskById.get(m.task_id)?.code}</Badge>}
                <span className="text-xs text-slate-400">rev {m.revision_no}</span>
              </div>
              {editId === m.id ? (
                <div className="space-y-2">
                  <Textarea rows={3} maxLength={1000} value={editBody} onChange={(e) => setEditBody(e.target.value)} aria-label="Edit remark" />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() =>
                        needReason((reason) =>
                          void run(
                            () =>
                              enqueueRemark({ sessionId, kind: "REMARK_EDIT", enrollmentId: row.enrollment_id, remarkId: m.id, expectedRevision: m.revision_no, remark: { kind: m.kind, body: editBody.trim() }, reason, source }).then(() => setEditId(null)),
                            "Remark edit queued",
                          ),
                        )
                      }
                      disabled={!editBody.trim()}
                    >
                      Save
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setEditId(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="whitespace-pre-wrap">{m.body}</p>
                  {canRemark && (
                    <div className="mt-1 flex gap-2">
                      <Button size="sm" variant="ghost" onClick={() => (setEditId(m.id), setEditBody(m.body))}>
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          needReason((reason) =>
                            void run(
                              () => enqueueRemark({ sessionId, kind: "REMARK_WITHDRAW", enrollmentId: row.enrollment_id, remarkId: m.id, expectedRevision: m.revision_no, reason, source }),
                              "Remark withdrawal queued",
                            ),
                          )
                        }
                      >
                        Withdraw
                      </Button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
        {canRemark && (
          <div className="space-y-2 rounded-md bg-slate-50 p-3">
            <Field label="Kind">
              <Select value={rKind} onChange={(e) => setRKind(e.target.value)}>
                {REMARK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k.replace(/_/g, " ").toLowerCase()}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Remark" hint={`${rBody.length}/1000`}>
              <Textarea rows={3} maxLength={1000} value={rBody} onChange={(e) => setRBody(e.target.value)} />
            </Field>
            <Button
              size="sm"
              disabled={!rBody.trim()}
              onClick={() =>
                needReason((reason) =>
                  void run(
                    () => enqueueRemark({ sessionId, kind: "REMARK_ADD", enrollmentId: row.enrollment_id, remark: { kind: rKind, body: rBody.trim() }, reason, source }).then(() => setRBody("")),
                    "Remark queued",
                  ),
                )
              }
            >
              Add remark
            </Button>
          </div>
        )}
      </section>

      {mine.length > 0 && (
        <section className="mt-6">
          <h3 className="mb-2 text-sm font-semibold text-slate-800">Waiting to sync</h3>
          <ul className="space-y-1 text-xs">
            {mine.map((o) => (
              <li key={o.op_id} className="flex justify-between rounded bg-blue-50 px-2 py-1 text-blue-900">
                <span>{o.kind.replace(/_/g, " ").toLowerCase()}</span>
                <span>{o.state === "held" ? `held: ${o.last_error ?? ""}` : "queued"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Drawer>
  );
}
