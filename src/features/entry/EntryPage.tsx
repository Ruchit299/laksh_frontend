import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useParams } from "react-router";
import { errorMessage } from "@/api/client";
import { Dialog, toast } from "@/components/overlays";
import { Button, Checkbox, ErrorPanel, Field, Input, Loading, PageHeader, StatusBadge, Textarea } from "@/components/ui";
import { fmtDate, fmtValue } from "@/lib/format";
import { parseInput } from "@/lib/time";
import { CardView } from "./CardView";
import { CellHistoryDrawer } from "./CellHistoryDrawer";
import { cellView, EntryGrid, type CellView } from "./EntryGrid";
import { ParticipantPanel } from "./ParticipantPanel";
import { PendingPanel } from "./PendingPanel";
import { cellKey, columnsOf, findCell, type Column, type Grid, type GridRow } from "./types";
import { entryMode, enqueueResult, gridKey, useGrid, useMarks, useOutcomeSync, useSessionOps, type EntrySource, type ResultInput } from "./useEntry";

function readPref(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* ignore */
  }
}

export default function EntryPage() {
  const { sessionId: sid } = useParams();
  const sessionId = Number(sid);
  const qc = useQueryClient();
  const gridQ = useGrid(sessionId);
  const { ops, byTarget, refresh } = useSessionOps(sessionId);
  useOutcomeSync(sessionId);
  const marks = useMarks((s) => s.marks);
  const setMark = useMarks((s) => s.set);
  const grid = gridQ.data;
  const mode = entryMode(grid);

  const wide = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(min-width: 768px)").matches : true;
  const [view, setView] = useState<"grid" | "cards">(() => (readPref("laksh.entry.view", wide ? "grid" : "cards") as "grid" | "cards"));
  const [enterDown, setEnterDown] = useState(() => readPref("laksh.entry.enterDown", "0") === "1");
  const [filter, setFilter] = useState("");
  const [reason, setReason] = useState<string | null>(null);
  const [reasonAsk, setReasonAsk] = useState<null | ((r: string | null) => void)>(null);
  const [reasonText, setReasonText] = useState("");
  const [conflict, setConflict] = useState<{ row: GridRow; col: Column; view: CellView } | null>(null);
  const [panelRow, setPanelRow] = useState<number | null>(null);
  const [history, setHistory] = useState<{ cellId: number; title: string } | null>(null);
  const [active, setActive] = useState<{ row: GridRow | null; col: Column | null }>({ row: null, col: null });
  const dirty = useRef(false);
  const [dirtyState, setDirtyState] = useState(false);

  const cols = useMemo(() => (grid ? columnsOf(grid.tasks) : []), [grid]);
  const rows = useMemo(() => {
    if (!grid) return [];
    const s = filter.trim().toLowerCase();
    const sorted = [...grid.rows].sort((a, b) => a.sr_no - b.sr_no);
    return s ? sorted.filter((r) => r.full_name.toLowerCase().includes(s) || r.registration_no.toLowerCase().includes(s) || String(r.sr_no) === s) : sorted;
  }, [grid, filter]);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);
  const blocker = useBlocker(dirtyState);
  useEffect(() => {
    if (blocker.state === "blocked") {
      if (window.confirm("You are editing a value that is not saved yet. Leave anyway?")) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);

  /** Corrections (round not OPEN) need one reason, asked once and reused until changed. */
  const needReason = useCallback(
    (cb: (r: string | null) => void) => {
      if (!mode.correction) return cb(null);
      if (reason) return cb(reason);
      setReasonText("");
      setReasonAsk(() => cb);
    },
    [mode.correction, reason],
  );

  const source: EntrySource = view === "cards" ? "CARD" : "GRID";

  const submit = useCallback(
    (row: GridRow, col: Column, input: ResultInput | null, expectedVersion?: number) => {
      needReason((r) => {
        enqueueResult({ sessionId, row, task: col.task, attempt: col.attempt, input, reason: r, source, expectedVersion }).catch((e) =>
          toast.error(`Could not save on this device: ${errorMessage(e)}`),
        );
      });
    },
    [needReason, sessionId, source],
  );

  const eligibility = (row: GridRow): string | null => {
    if (row.enrollment_status === "WITHDRAWN" || row.enrollment_status === "DISQUALIFIED") return `Participant is ${row.enrollment_status.toLowerCase()}`;
    if (!["ELIGIBLE", "HELD"].includes(row.round_status)) return `Participant is ${row.round_status.toLowerCase()} in this round`;
    return null;
  };

  const onCommit = (row: GridRow, col: Column, text: string): string | null => {
    if (mode.readOnly) return mode.why || "Read-only";
    const notOk = eligibility(row);
    if (notOk) return notOk;
    const p = parseInput(text, col.task.measure, col.task.grades.map((g) => g.grade));
    if (!p.ok) return p.error ?? "Invalid value";
    if (p.status === "CLEARED") {
      if (cellView(row, col, byTarget, marks).text) submit(row, col, null);
      return null;
    }
    if (p.num !== undefined) {
      const n = Number(p.num);
      if (col.task.min_valid !== null && n < Number(col.task.min_valid)) return `Below the valid minimum ${fmtValue(col.task.min_valid, col.task.unit)}`;
      if (col.task.max_valid !== null && n > Number(col.task.max_valid)) return `Above the valid maximum ${fmtValue(col.task.max_valid, col.task.unit)}`;
    }
    submit(row, col, { num: p.num ?? null, grade: p.grade ?? null, status: p.status });
    return null;
  };

  const onStatus = (row: GridRow, col: Column, status: string) => {
    if (mode.readOnly) return;
    const notOk = eligibility(row);
    if (notOk) return toast.error(notOk);
    submit(row, col, { status });
  };

  const onClear = (row: GridRow, col: Column) => {
    if (mode.readOnly) return;
    submit(row, col, null);
  };

  const resolveKeepMine = () => {
    if (!conflict) return;
    const { row, col, view: v } = conflict;
    const mine = v.mark?.mine;
    const ver = v.mark?.current?.version_no ?? findCell(row, col.task.id, col.attempt)?.version_no ?? 0;
    submit(row, col, mine ? { num: mine.num ?? null, grade: mine.grade ?? null, status: mine.status } : null, ver);
    setConflict(null);
  };

  const resolveUseServer = () => {
    if (!conflict) return;
    const { row, col, view: v } = conflict;
    const cur = v.mark?.current;
    if (cur) {
      qc.setQueryData<Grid>(gridKey(sessionId), (g) =>
        g
          ? {
              ...g,
              rows: g.rows.map((r) => {
                if (r.enrollment_id !== row.enrollment_id) return r;
                const next = { task_id: col.task.id, attempt_no: col.attempt, cell_id: cur.cell_id ?? null, version_no: cur.version_no ?? 0, value: cur.value ?? null, grade: cur.grade ?? null, status: cur.status ?? null };
                const has = findCell(r, col.task.id, col.attempt);
                return { ...r, cells: has ? r.cells.map((c) => (c === has ? next : c)) : [...r.cells, next] };
              }),
            }
          : g,
      );
    } else void qc.invalidateQueries({ queryKey: gridKey(sessionId) });
    setMark(cellKey(col.task.id, row.enrollment_id, col.attempt), null);
    setConflict(null);
  };

  if (gridQ.isLoading) return <Loading label="Loading session…" />;
  if (gridQ.error || !grid) return <ErrorPanel error={gridQ.error ?? new Error("Session not found")} onRetry={() => gridQ.refetch()} />;

  const panel = panelRow !== null ? grid.rows.find((r) => r.enrollment_id === panelRow) ?? null : null;
  const activeCell = active.row && active.col ? findCell(active.row, active.col.task.id, active.col.attempt) : undefined;

  return (
    <div className="space-y-3">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {grid.round.name} · {grid.session.venue_name ?? "Venue"} · {grid.session.slot_label}
            <StatusBadge status={grid.round.status} />
          </span>
        }
        subtitle={`${fmtDate(grid.session.session_date)} · ${grid.rows.length} participants · ${grid.tasks.length} tasks`}
        actions={
          <>
            <Link to="/entry" className="text-sm text-brand-700 hover:underline">
              ← Sessions
            </Link>
            <div className="flex overflow-hidden rounded-md border border-slate-300" role="group" aria-label="View">
              {(["grid", "cards"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => (setView(v), writePref("laksh.entry.view", v))}
                  className={`px-3 py-1.5 text-sm ${view === v ? "bg-brand-700 text-white" : "bg-white text-slate-700"}`}
                >
                  {v === "grid" ? "Grid" : "Cards"}
                </button>
              ))}
            </div>
          </>
        }
      />

      {mode.readOnly && mode.why && (
        <div role="status" className="rounded-md border border-slate-300 bg-slate-100 px-3 py-2 text-sm text-slate-700">
          Read-only: {mode.why}
        </div>
      )}
      {mode.correction && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>Entry is closed: every change is a correction and needs a reason. {reason ? <>Current reason: “{reason}”.</> : "You will be asked once."}</span>
          {reason && (
            <Button size="sm" variant="secondary" onClick={() => setReason(null)}>
              Change reason
            </Button>
          )}
        </div>
      )}

      <PendingPanel grid={grid} ops={ops} onChanged={() => void refresh()} />

      {view === "grid" ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Input type="search" placeholder="Filter by name, reg no or SR" aria-label="Filter participants" value={filter} onChange={(e) => setFilter(e.target.value)} className="max-w-xs" />
            <Checkbox label="Enter moves down" checked={enterDown} onChange={(e) => (setEnterDown(e.target.checked), writePref("laksh.entry.enterDown", e.target.checked ? "1" : "0"))} />
            <span className="text-xs text-slate-500">
              Type to edit · Enter/Tab save · Esc cancel · Del clear · Alt+F Foul · Alt+S DNS · Alt+N DNF · Alt+Q DQ
            </span>
          </div>
          <div className="flex min-h-9 flex-wrap items-center gap-2 rounded-md bg-white px-3 py-1.5 text-sm shadow-sm ring-1 ring-slate-200">
            {active.row && active.col ? (
              <>
                <span className="font-medium">{active.row.full_name}</span>
                <span className="text-slate-500">
                  {active.col.task.name}
                  {active.col.task.max_attempts > 1 ? ` · attempt ${active.col.attempt}` : ""}
                </span>
                {activeCell && <span className="text-xs text-slate-400">v{activeCell.version_no}</span>}
                <span className="ml-auto flex gap-1">
                  <Button size="sm" variant="ghost" disabled={!activeCell?.cell_id} onClick={() => activeCell?.cell_id && setHistory({ cellId: activeCell.cell_id, title: `${active.row!.full_name} · ${active.col!.task.code}` })}>
                    History
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPanelRow(active.row!.enrollment_id)}>
                    Penalties &amp; remarks
                  </Button>
                </span>
              </>
            ) : (
              <span className="text-slate-500">Select a cell to start.</span>
            )}
          </div>
          {rows.length === 0 ? (
            <p className="py-8 text-center text-slate-500">{grid.rows.length ? "No participant matches the filter." : "No participants are assigned to this session yet."}</p>
          ) : (
            <EntryGrid
              grid={grid}
              rows={rows}
              cols={cols}
              ops={byTarget}
              marks={marks}
              readOnly={mode.readOnly}
              enterDown={enterDown}
              penaltyTypes={grid.penalty_types}
              handlers={{
                onCommit,
                onClear,
                onStatus,
                onResolve: (row, col, v) => setConflict({ row, col, view: v }),
                onOpenParticipant: (r) => setPanelRow(r.enrollment_id),
                onActive: (row, col) => setActive({ row, col }),
                onDirty: (d) => {
                  dirty.current = d;
                  setDirtyState(d);
                },
              }}
            />
          )}
        </>
      ) : (
        <CardView rows={rows} cols={cols} ops={byTarget} marks={marks} readOnly={mode.readOnly} onCommit={onCommit} onStatus={onStatus} onOpenParticipant={(r) => setPanelRow(r.enrollment_id)} />
      )}

      <ParticipantPanel
        open={!!panel}
        onOpenChange={(o) => !o && setPanelRow(null)}
        grid={grid}
        row={panel}
        sessionId={sessionId}
        ops={ops}
        readOnly={mode.readOnly}
        needReason={needReason}
        source={source}
      />

      <CellHistoryDrawer cellId={history?.cellId ?? null} title={history?.title ?? ""} onClose={() => setHistory(null)} />

      <Dialog
        open={!!conflict}
        onOpenChange={(o) => !o && setConflict(null)}
        title="Someone else changed this value"
        description={conflict ? `${conflict.row.full_name} · ${conflict.col.task.name}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={resolveUseServer}>
              Use server value
            </Button>
            <Button onClick={resolveKeepMine} disabled={mode.readOnly}>
              Keep mine
            </Button>
          </>
        }
      >
        {conflict && (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md bg-amber-50 p-3">
              <dt className="text-xs text-amber-800">Your value</dt>
              <dd className="text-lg font-semibold tabular-nums">{conflict.view.text || "empty"}</dd>
            </div>
            <div className="rounded-md bg-slate-50 p-3">
              <dt className="text-xs text-slate-600">On the server (v{conflict.view.mark?.current?.version_no ?? "?"})</dt>
              <dd className="text-lg font-semibold tabular-nums">{conflict.view.serverText || "empty"}</dd>
            </div>
          </dl>
        )}
      </Dialog>

      <Dialog
        open={!!reasonAsk}
        onOpenChange={(o) => !o && setReasonAsk(null)}
        title="Reason for correction"
        description="Entry is closed for this round. The reason is stored with every change you make here until you change it."
        footer={
          <>
            <Button variant="secondary" onClick={() => setReasonAsk(null)}>
              Cancel
            </Button>
            <Button
              disabled={reasonText.trim().length < 3}
              onClick={() => {
                const r = reasonText.trim();
                setReason(r);
                const cb = reasonAsk;
                setReasonAsk(null);
                cb?.(r);
              }}
            >
              Save change
            </Button>
          </>
        }
      >
        <Field label="Reason" required hint="At least 3 characters">
          <Textarea rows={3} maxLength={500} value={reasonText} onChange={(e) => setReasonText(e.target.value)} autoFocus />
        </Field>
      </Dialog>
    </div>
  );
}
