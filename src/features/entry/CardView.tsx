import { useEffect, useMemo, useState } from "react";
import { Badge, Button, cx, Input } from "@/components/ui";
import { UNIT_LABEL } from "@/lib/format";
import type { QueuedOp } from "@/offline/db";
import { cellView, provisionalTotal } from "./EntryGrid";
import type { Column, GridRow } from "./types";
import type { Mark } from "./useEntry";

/** Phone view: one participant per card, large inputs, next/prev and search. */
export function CardView({
  rows,
  cols,
  ops,
  marks,
  readOnly,
  onCommit,
  onStatus,
  onOpenParticipant,
}: {
  rows: GridRow[];
  cols: Column[];
  ops: Map<string, QueuedOp>;
  marks: Record<string, Mark>;
  readOnly: boolean;
  onCommit: (row: GridRow, col: Column, text: string) => string | null;
  onStatus: (row: GridRow, col: Column, status: string) => void;
  onOpenParticipant: (row: GridRow) => void;
}) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) => r.full_name.toLowerCase().includes(s) || r.registration_no.toLowerCase().includes(s) || String(r.sr_no) === s);
  }, [rows, q]);
  useEffect(() => setIdx(0), [q]);
  const row = filtered[Math.min(idx, filtered.length - 1)];

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <Input
        type="search"
        placeholder="Search name, reg no or SR No"
        aria-label="Find participant"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="h-12 text-base"
      />
      {!row ? (
        <p className="py-8 text-center text-slate-500">No participant matches.</p>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">
                SR {row.sr_no} · {row.registration_no}
              </p>
              <h2 className="text-lg font-semibold">{row.full_name}</h2>
              <p className="text-sm text-slate-500">
                {row.college_name} · {row.category_name}
              </p>
            </div>
            {row.round_status !== "ELIGIBLE" && <Badge tone="amber">{row.round_status}</Badge>}
          </div>
          <div className="space-y-3">
            {cols.map((c) => (
              <CardField key={`${row.enrollment_id}:${c.key}`} row={row} col={c} ops={ops} marks={marks} readOnly={readOnly} onCommit={onCommit} onStatus={onStatus} />
            ))}
          </div>
          {(() => {
            const t = provisionalTotal(row, cols, ops, marks);
            return t ? <p className="mt-3 text-right text-sm text-slate-600">Provisional total {t} s</p> : null;
          })()}
          <Button variant="secondary" className="mt-4 w-full" onClick={() => onOpenParticipant(row)}>
            Penalties &amp; remarks ({row.penalties.filter((p) => p.status !== "WITHDRAWN").length + row.remarks.length})
          </Button>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <Button variant="secondary" className="h-12 flex-1" disabled={idx <= 0} onClick={() => setIdx((i) => i - 1)}>
          ← Previous
        </Button>
        <span className="text-sm text-slate-500">
          {filtered.length ? Math.min(idx, filtered.length - 1) + 1 : 0} / {filtered.length}
        </span>
        <Button className="h-12 flex-1" disabled={idx >= filtered.length - 1} onClick={() => setIdx((i) => i + 1)}>
          Next →
        </Button>
      </div>
    </div>
  );
}

function CardField({
  row,
  col,
  ops,
  marks,
  readOnly,
  onCommit,
  onStatus,
}: {
  row: GridRow;
  col: Column;
  ops: Map<string, QueuedOp>;
  marks: Record<string, Mark>;
  readOnly: boolean;
  onCommit: (row: GridRow, col: Column, text: string) => string | null;
  onStatus: (row: GridRow, col: Column, status: string) => void;
}) {
  const view = cellView(row, col, ops, marks);
  const [text, setText] = useState(view.text);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setText(view.text), [view.text]);
  const save = () => {
    if (text.trim() === view.text) return;
    const e = onCommit(row, col, text);
    setErr(e);
  };
  const id = `card-${row.enrollment_id}-${col.key}`;
  return (
    <div>
      <label htmlFor={id} className="mb-1 flex items-center justify-between text-sm font-medium text-slate-700">
        <span>
          {col.task.counts_toward_rank && <span className="text-brand-700">★ </span>}
          {col.task.name}
          {col.task.max_attempts > 1 ? ` · attempt ${col.attempt}` : ""}
        </span>
        <span className="text-xs text-slate-500">
          {view.state === "queued" ? "⏱ waiting to sync" : view.state === "conflict" ? "⚠ conflict" : view.state === "rejected" ? "✕ rejected" : view.state === "held" ? "⚠ held" : view.state === "saved" ? "saved" : ""}
        </span>
      </label>
      <div className="flex gap-2">
        {col.task.measure === "GRADE" ? (
          <div className="flex flex-1 gap-2" role="group" aria-label={col.task.name}>
            {col.task.grades.map((g) => (
              <button
                key={g.grade}
                type="button"
                disabled={readOnly}
                onClick={() => {
                  setText(g.grade);
                  setErr(onCommit(row, col, g.grade));
                }}
                className={cx("h-12 flex-1 rounded-md border text-base font-semibold", view.text === g.grade ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white")}
              >
                {g.grade}
              </button>
            ))}
          </div>
        ) : (
          <Input
            id={id}
            value={text}
            disabled={readOnly}
            inputMode={col.task.measure === "COUNT" ? "numeric" : "decimal"}
            placeholder={col.task.measure === "TIME" ? "7.37 or 0:07:37" : UNIT_LABEL[col.task.unit]}
            onChange={(e) => {
              setText(e.target.value);
              setErr(null);
            }}
            onBlur={save}
            onKeyDown={(e) => e.key === "Enter" && save()}
            invalid={!!err || view.state === "rejected"}
            className={cx("h-12 flex-1 text-right text-lg tabular-nums", view.state === "queued" && "bg-blue-50", view.state === "conflict" && "bg-amber-50")}
          />
        )}
        {!readOnly && (
          <select
            aria-label={`Status for ${col.task.name}`}
            className="h-12 rounded-md border border-slate-300 bg-white px-1 text-sm"
            value=""
            onChange={(e) => e.target.value && onStatus(row, col, e.target.value)}
          >
            <option value="">Status…</option>
            <option value="FOUL">Foul</option>
            <option value="DNS">DNS</option>
            <option value="DNF">DNF</option>
            <option value="DQ">DQ</option>
          </select>
        )}
      </div>
      {err && <p role="alert" className="mt-1 text-xs text-red-600">{err}</p>}
      {view.state === "conflict" && <p className="mt-1 text-xs text-amber-800">Server has {view.serverText || "no value"}; open the grid view to resolve.</p>}
      {view.state === "rejected" && <p className="mt-1 text-xs text-red-700">{view.mark?.message ?? view.mark?.code}</p>}
    </div>
  );
}
