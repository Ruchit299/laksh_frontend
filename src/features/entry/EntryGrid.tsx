import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "@/components/ui";
import { UNIT_LABEL } from "@/lib/format";
import type { QueuedOp } from "@/offline/db";
import { cellKey, displayCell, findCell, type Column, type Grid, type GridRow, type PenaltyTypeLite } from "./types";
import type { Mark } from "./useEntry";

export type CellState = "empty" | "saved" | "queued" | "held" | "conflict" | "rejected";

export interface CellView {
  text: string;
  state: CellState;
  serverText: string;
  mark?: Mark;
  op?: QueuedOp;
}

export function opText(op: QueuedOp | undefined): string {
  if (!op) return "";
  if (op.kind === "RESULT_CLEAR" || !op.value) return "";
  if (op.value.status && op.value.status !== "OK") return op.value.status;
  return op.value.grade ?? op.value.num ?? "";
}

export function cellView(row: GridRow, col: Column, ops: Map<string, QueuedOp>, marks: Record<string, Mark>): CellView {
  const key = cellKey(col.task.id, row.enrollment_id, col.attempt);
  const server = findCell(row, col.task.id, col.attempt);
  const serverText = displayCell(server);
  const op = ops.get(key);
  const mark = marks[key];
  if (op) return { text: opText(op), state: op.state === "held" ? "held" : "queued", serverText, op, mark };
  if (mark?.state === "conflict") return { text: opText(mark.op), state: "conflict", serverText: displayCell(mark.current as never) || serverText, mark };
  if (mark?.state === "rejected") return { text: opText(mark.op), state: "rejected", serverText, mark };
  return { text: serverText, state: serverText ? "saved" : "empty", serverText, mark };
}

/** Provisional sum of SECONDS ranking tasks (best OK attempt per task); null when any is missing. */
export function provisionalTotal(row: GridRow, cols: Column[], ops: Map<string, QueuedOp>, marks: Record<string, Mark>): string | null {
  const tasks = new Map<number, Column[]>();
  for (const c of cols) if (c.task.counts_toward_rank && c.task.unit === "SECONDS") tasks.set(c.task.id, [...(tasks.get(c.task.id) ?? []), c]);
  if (!tasks.size) return null;
  let total = 0n; // thousandths, exact
  for (const tc of tasks.values()) {
    let best: bigint | null = null;
    for (const c of tc) {
      const v = cellView(row, c, ops, marks).text;
      if (!/^\d+(\.\d{1,3})?$/.test(v)) continue;
      const [i, f = ""] = v.split(".");
      const n = BigInt(i) * 1000n + BigInt((f + "000").slice(0, 3));
      if (best === null || n < best) best = n;
    }
    if (best === null) return null;
    total += best;
  }
  const s = total.toString().padStart(4, "0");
  return `${s.slice(0, -3)}.${s.slice(-3, -1)}`;
}

const STATUS_KEYS: Record<string, string> = { f: "FOUL", s: "DNS", n: "DNF", q: "DQ" };

export interface GridHandlers {
  onCommit: (row: GridRow, col: Column, text: string) => string | null; // returns validation error or null
  onClear: (row: GridRow, col: Column) => void;
  onStatus: (row: GridRow, col: Column, status: string) => void;
  onResolve: (row: GridRow, col: Column, view: CellView) => void;
  onOpenParticipant: (row: GridRow) => void;
  onActive: (row: GridRow | null, col: Column | null) => void;
  onDirty: (dirty: boolean) => void;
}

export function EntryGrid({
  rows,
  cols,
  ops,
  marks,
  readOnly,
  enterDown,
  penaltyTypes,
  handlers,
}: {
  grid?: Grid;
  rows: GridRow[];
  cols: Column[];
  ops: Map<string, QueuedOp>;
  marks: Record<string, Mark>;
  readOnly: boolean;
  enterDown: boolean;
  penaltyTypes: PenaltyTypeLite[];
  handlers: GridHandlers;
}) {
  const [active, setActive] = useState({ r: 0, c: 0 });
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const skipBlur = useRef(false);
  const typeahead = useRef<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const hasTotal = cols.some((c) => c.task.counts_toward_rank && c.task.unit === "SECONDS");
  const template = `3.5rem 14rem repeat(${cols.length}, 6.5rem)${hasTotal ? " 6.5rem" : ""} 11rem`;
  const typeById = useMemo(() => new Map(penaltyTypes.map((t) => [t.id, t])), [penaltyTypes]);

  const virt = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 40,
    overscan: 12,
    initialRect: { width: 1200, height: 700 },
  });

  const row = rows[active.r];
  const col = cols[active.c];
  useEffect(() => {
    handlers.onActive(row ?? null, col ?? null);
  }, [row, col]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    handlers.onDirty(editing !== null);
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (active.r >= rows.length && rows.length) setActive((a) => ({ ...a, r: rows.length - 1 }));
  }, [rows.length, active.r]);

  const move = useCallback(
    (dr: number, dc: number) => {
      setActive((a) => {
        let r = a.r + dr;
        let c = a.c + dc;
        if (c >= cols.length) {
          c = 0;
          r += 1;
        } else if (c < 0) {
          c = cols.length - 1;
          r -= 1;
        }
        r = Math.max(0, Math.min(rows.length - 1, r));
        virt.scrollToIndex(r, { align: "auto" });
        requestAnimationFrame(() => {
          const el = scrollRef.current?.querySelector(`[data-cell="${r}:${c}"]`) as HTMLElement | null | undefined;
          if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest", inline: "nearest" });
        });
        return { r, c };
      });
    },
    [cols.length, rows.length, virt],
  );

  const stopEditing = () => {
    typeahead.current = null;
    skipBlur.current = true;
    setEditing(null);
    setError(null);
    requestAnimationFrame(() => gridRef.current?.focus());
  };

  const commit = (dr: number, dc: number) => {
    if (!row || !col || editing === null) return;
    const view = cellView(row, col, ops, marks);
    if (editing.trim() === view.text) {
      stopEditing();
      move(dr, dc);
      return;
    }
    const err = handlers.onCommit(row, col, editing);
    if (err) {
      setError(err);
      return;
    }
    stopEditing();
    move(dr, dc);
  };

  const statusKey = (e: KeyboardEvent) => {
    if (!e.altKey || !row || !col) return false;
    const st = STATUS_KEYS[e.key.toLowerCase()];
    if (!st) return false;
    e.preventDefault();
    if (!readOnly) {
      handlers.onStatus(row, col, st);
      stopEditing();
      move(0, 1);
    }
    return true;
  };

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing !== null || !row || !col) return;
    if (statusKey(e)) return;
    switch (e.key) {
      case "ArrowUp":
        e.preventDefault();
        return move(-1, 0);
      case "ArrowDown":
        e.preventDefault();
        return move(1, 0);
      case "ArrowLeft":
        e.preventDefault();
        return move(0, -1);
      case "ArrowRight":
        e.preventDefault();
        return move(0, 1);
      case "Tab":
        e.preventDefault();
        return move(0, e.shiftKey ? -1 : 1);
      case "Home":
        e.preventDefault();
        return setActive((a) => ({ ...a, c: 0 }));
      case "End":
        e.preventDefault();
        return setActive((a) => ({ ...a, c: cols.length - 1 }));
      case "Enter":
      case "F2": {
        e.preventDefault();
        const v = cellView(row, col, ops, marks);
        if (v.state === "conflict") return handlers.onResolve(row, col, v);
        if (!readOnly) setEditing(v.text);
        return;
      }
      case "Delete":
      case "Backspace":
        e.preventDefault();
        if (!readOnly && cellView(row, col, ops, marks).text) handlers.onClear(row, col);
        return;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !readOnly) {
          e.preventDefault();
          // Keystrokes can arrive before React re-renders the cell input; accumulate them in a ref so a fast
          // typist or scanner does not overwrite the first character with the second.
          typeahead.current = (typeahead.current ?? "") + e.key;
          setEditing(typeahead.current);
          setError(null);
        }
    }
  };

  const onInputKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (statusKey(e)) return;
    switch (e.key) {
      case "Enter":
        e.preventDefault();
        return commit(enterDown ? 1 : 0, enterDown ? 0 : 1);
      case "Tab":
        e.preventDefault();
        return commit(0, e.shiftKey ? -1 : 1);
      case "ArrowUp":
        e.preventDefault();
        return commit(-1, 0);
      case "ArrowDown":
        e.preventDefault();
        return commit(1, 0);
      case "Escape":
        e.preventDefault();
        return stopEditing();
    }
  };

  const vItems = virt.getVirtualItems();
  const items = vItems.length ? vItems : rows.slice(0, 60).map((_, i) => ({ index: i, start: i * 40, size: 40, key: i }));

  return (
    <div
      ref={scrollRef}
      className="relative max-h-[calc(100vh-15rem)] min-h-[16rem] overflow-auto rounded-lg border border-slate-200 bg-white"
    >
      <div
        ref={gridRef}
        role="grid"
        aria-label="Score entry grid"
        aria-rowcount={rows.length + 1}
        aria-colcount={cols.length + 2}
        tabIndex={0}
        onKeyDown={onGridKey}
        className="relative w-max min-w-full focus:outline-none"
      >
        <div role="row" className="sticky top-0 z-20 grid border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600" style={{ gridTemplateColumns: template }}>
          <div role="columnheader" className="sticky left-0 z-10 bg-slate-50 px-2 py-2">SR</div>
          <div role="columnheader" className="sticky left-14 z-10 bg-slate-50 px-2 py-2">Participant</div>
          {cols.map((c) => (
            <div role="columnheader" key={c.key} className="px-2 py-1.5 text-right" title={`${c.task.name}${c.task.counts_toward_rank ? " (ranking task)" : " (recorded only)"}`}>
              <div className="truncate">
                {c.task.counts_toward_rank && <span className="mr-0.5 text-brand-700" aria-label="ranking task">★</span>}
                {c.task.code}
                {c.task.max_attempts > 1 ? ` #${c.attempt}` : ""}
              </div>
              <div className="font-normal text-slate-400">{c.task.unit === "GRADE" ? c.task.grades.map((g) => g.grade).join("/") : UNIT_LABEL[c.task.unit] || c.task.unit.toLowerCase()}</div>
            </div>
          ))}
          {hasTotal && (
            <div role="columnheader" className="px-2 py-1.5 text-right" title="Provisional sum of ranking times; official totals come from the calculation">
              Total<div className="font-normal text-slate-400">provisional</div>
            </div>
          )}
          <div role="columnheader" className="px-2 py-2">Penalties · remarks</div>
        </div>
        <div style={{ height: Math.max(virt.getTotalSize(), rows.length * 40), position: "relative" }}>
          {items.map((vi) => {
            const r = rows[vi.index];
            if (!r) return null;
            const inactive = r.enrollment_status === "WITHDRAWN" || r.enrollment_status === "DISQUALIFIED" || !["ELIGIBLE", "HELD"].includes(r.round_status);
            const total = hasTotal ? provisionalTotal(r, cols, ops, marks) : null;
            const pens = r.penalties.filter((p) => p.status !== "WITHDRAWN" && p.status !== "REJECTED");
            const pendingOther = [...ops.values()].filter(
              (o) => !o.kind.startsWith("RESULT") && (o.target.enrollment_id === r.enrollment_id || r.penalties.some((p) => p.id === o.target.penalty_event_id) || r.remarks.some((m) => m.id === o.target.remark_id)),
            ).length;
            return (
              <div
                key={r.enrollment_id}
                role="row"
                aria-rowindex={vi.index + 2}
                className={cx("absolute left-0 grid w-full border-b border-slate-100", inactive && "bg-slate-50 text-slate-400", vi.index === active.r && "bg-brand-50/40")}
                style={{ gridTemplateColumns: template, transform: `translateY(${vi.start}px)`, height: 40 }}
              >
                <div role="rowheader" className="sticky left-0 z-10 flex items-center bg-inherit px-2 text-sm tabular-nums text-slate-500" style={{ background: "inherit" }}>
                  {r.sr_no}
                </div>
                <div className="sticky left-14 z-10 flex min-w-0 flex-col justify-center bg-white px-2 leading-tight" title={`${r.full_name} · ${r.registration_no} · ${r.college_name} · ${r.category_name}`}>
                  <span className="truncate text-sm font-medium">{r.full_name}</span>
                  <span className="truncate text-[11px] text-slate-500">
                    {r.registration_no} · {r.category_code}
                    {inactive ? ` · ${r.enrollment_status !== "ACTIVE" && r.enrollment_status !== "REGISTERED" ? r.enrollment_status : r.round_status}` : ""}
                  </span>
                </div>
                {cols.map((c, ci) => {
                  const v = cellView(r, c, ops, marks);
                  const isActive = vi.index === active.r && ci === active.c;
                  const isEditing = isActive && editing !== null;
                  return (
                    <div
                      key={c.key}
                      role="gridcell"
                      data-cell={`${vi.index}:${ci}`}
                      aria-selected={isActive}
                      aria-invalid={v.state === "rejected" || (isEditing && !!error) || undefined}
                      title={cellTitle(v)}
                      onClick={() => {
                        setActive({ r: vi.index, c: ci });
                        if (v.state === "conflict") handlers.onResolve(r, c, v);
                        gridRef.current?.focus();
                      }}
                      onDoubleClick={() => !readOnly && setEditing(v.text)}
                      className={cx(
                        "relative flex items-center justify-end border-l border-slate-100 px-2 text-sm tabular-nums",
                        v.state === "queued" && "bg-blue-50 text-blue-900",
                        v.state === "held" && "bg-amber-100 text-amber-900",
                        v.state === "conflict" && "cursor-pointer bg-amber-100 text-amber-900",
                        v.state === "rejected" && "bg-red-50 text-red-800",
                        isActive && "ring-2 ring-inset ring-brand-600",
                        isEditing && error && "ring-red-600",
                      )}
                    >
                      {isEditing ? (
                        <input
                          autoFocus
                          onFocus={() => {
                            skipBlur.current = false;
                            typeahead.current = null;
                          }}
                          aria-label={`${c.task.name} for ${r.full_name}`}
                          value={editing ?? ""}
                          onChange={(e) => {
                            setEditing(e.target.value);
                            setError(null);
                          }}
                          onKeyDown={onInputKey}
                          onBlur={() => editing !== null && commitOnBlur()}
                          className="cell-input"
                          inputMode={c.task.measure === "GRADE" ? "text" : "decimal"}
                        />
                      ) : (
                        <>
                          <span className={cx(v.state === "conflict" && "line-through decoration-amber-600/60")}>{v.text}</span>
                          <StateIcon state={v.state} />
                          {v.state === "saved" && v.mark?.state === "saved" && (
                            <span className="ml-1 text-[10px] text-emerald-600" aria-label="saved">
                              ✓
                            </span>
                          )}
                          {v.state === "conflict" && <span className="absolute bottom-0 left-1 text-[10px] text-amber-800">srv {v.serverText || "∅"}</span>}
                        </>
                      )}
                      {isEditing && error && (
                        <span role="alert" className="absolute left-0 top-full z-30 mt-0.5 w-56 rounded bg-red-700 px-2 py-1 text-left text-xs text-white shadow">
                          {error}
                        </span>
                      )}
                    </div>
                  );
                })}
                {hasTotal && <div className="flex items-center justify-end border-l border-slate-100 px-2 text-sm tabular-nums text-slate-600">{total ?? "—"}</div>}
                <div className="flex items-center gap-1 overflow-hidden border-l border-slate-100 px-2">
                  <button
                    type="button"
                    className="flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-xs hover:bg-slate-100"
                    onClick={() => handlers.onOpenParticipant(r)}
                    aria-label={`Penalties and remarks for ${r.full_name}`}
                  >
                    {pens.length === 0 && r.remarks.length === 0 && !pendingOther ? (
                      <span className="text-slate-400">＋ add</span>
                    ) : (
                      <>
                        {pens.slice(0, 3).map((p) => (
                          <span key={p.id} className={cx("rounded px-1", p.status === "CONFIRMED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>
                            {typeById.get(p.penalty_type_id)?.code ?? "PEN"}
                            {p.count > 1 ? `×${p.count}` : ""}
                          </span>
                        ))}
                        {pens.length > 3 && <span>+{pens.length - 3}</span>}
                        {r.remarks.length > 0 && <span className="rounded bg-slate-100 px-1 text-slate-700">✎{r.remarks.length}</span>}
                        {pendingOther > 0 && <span className="rounded bg-blue-100 px-1 text-blue-800">⏱{pendingOther}</span>}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {row && col ? `${row.full_name}, ${col.task.name}${col.task.max_attempts > 1 ? ` attempt ${col.attempt}` : ""}: ${cellView(row, col, ops, marks).text || "empty"}` : ""}
      </p>
    </div>
  );

  function commitOnBlur() {
    // Leaving the cell with the mouse commits valid input; invalid input is discarded with a visible error toast-free revert.
    if (skipBlur.current || !row || !col || editing === null) return;
    const view = cellView(row, col, ops, marks);
    if (editing.trim() === view.text) return stopEditing();
    const err = handlers.onCommit(row, col, editing);
    if (err) {
      setError(err);
      return;
    }
    setEditing(null);
    setError(null);
  }
}

function cellTitle(v: CellView): string {
  switch (v.state) {
    case "queued":
      return "Saved on this device, waiting to sync";
    case "held":
      return `Needs attention: ${v.op?.last_error ?? "held"}`;
    case "conflict":
      return `Changed by someone else. Server: ${v.serverText || "empty"} · Yours: ${v.text || "empty"}. Click to resolve.`;
    case "rejected":
      return `Rejected: ${v.mark?.message ?? v.mark?.code ?? ""}`;
    case "saved":
      return "Saved on the server";
    default:
      return "";
  }
}

function StateIcon({ state }: { state: CellState }) {
  if (state === "queued") return <span className="ml-1 text-[10px] text-blue-600" aria-label="waiting to sync">⏱</span>;
  if (state === "held") return <span className="ml-1 text-[10px]" aria-label="needs attention">⚠</span>;
  if (state === "conflict") return <span className="ml-1 text-[10px]" aria-label="conflict">⚠</span>;
  if (state === "rejected") return <span className="ml-1 text-[10px]" aria-label="rejected">✕</span>;
  return null;
}
