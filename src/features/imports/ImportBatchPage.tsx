import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api, ApiError, downloadFile, errorMessage } from "@/api/client";
import { can, useMe } from "@/auth/session";
import { ConfirmDialog, Dialog, toast } from "@/components/overlays";
import { Badge, Button, Card, cx, ErrorPanel, Loading, PageHeader, StatusBadge } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { MappingPanel, type RoundTask } from "./MappingPanel";
import { RowsPreview } from "./RowsPreview";
import { messageOf, type Batch, type BatchMessage, type RevertResult, type SkippedCell } from "./types";

interface RoundDetail {
  id: number;
  name: string;
  code: string;
  status: string;
  tasks: RoundTask[];
}

function Steps({ batch, mapping }: { batch: Batch; mapping: boolean }) {
  const committed = batch.status === "COMMITTED" || batch.status === "PARTIAL" || batch.status === "REVERTED";
  const steps = [
    { label: "Upload", done: true },
    { label: "Map columns", done: !mapping, active: mapping, skip: batch.kind !== "RESULTS" },
    { label: "Preview", done: committed, active: !mapping && !committed },
    { label: "Commit", done: committed, active: false },
  ];
  return (
    <ol className="mb-4 flex flex-wrap items-center gap-2 text-sm" aria-label="Import steps">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-center gap-2">
          <span
            className={cx(
              "flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
              s.done ? "bg-emerald-600 text-white" : s.active ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-600",
            )}
            aria-hidden
          >
            {s.done ? "✓" : i + 1}
          </span>
          <span className={cx(s.active ? "font-semibold text-slate-900" : "text-slate-600", s.skip && "line-through opacity-60")}>{s.label}</span>
          {i < steps.length - 1 && <span className="text-slate-300">→</span>}
        </li>
      ))}
    </ol>
  );
}

function Warnings({ batch }: { batch: Batch }) {
  const list = (batch.counts?.warnings ?? []) as Array<BatchMessage | string>;
  const dupId = batch.duplicate_of_batch_id;
  if (!list.length && !dupId) return null;
  return (
    <div role="status" className="space-y-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {dupId && (
        <p>
          This exact file was imported before in{" "}
          <Link className="font-medium underline" to={`/imports/${dupId}`}>
            batch #{dupId}
          </Link>
          . Committing it again needs confirmation.
        </p>
      )}
      {list
        .filter((m) => typeof m === "string" || m.code !== "DUPLICATE_FILE_WARNING")
        .map((m, i) => (
          <p key={i}>{messageOf(m)}</p>
        ))}
    </div>
  );
}

function Summary({ batch }: { batch: Batch }) {
  const c = batch.counts ?? {};
  const items: Array<[string, unknown]> = [
    ["Rows", c.total],
    ["OK", c.ok],
    ["Warnings", c.warning],
    ["Errors", c.error],
  ];
  if (batch.kind === "RESULTS") items.push(["Values", c.values], ["Unchanged values", c.unchanged_values], ["Penalties parsed", c.penalties], ["Unknown remarks", c.unknown_remarks]);
  else items.push(["Possible duplicates", c.duplicates]);
  const commit = c.commit;
  const revert = c.revert;
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map(([k, v]) => (
          <div key={k} className="rounded-md bg-slate-50 px-3 py-2">
            <dt className="text-xs text-slate-500">{k}</dt>
            <dd className="text-lg font-semibold tabular">{(v as number | undefined) ?? 0}</dd>
          </div>
        ))}
      </dl>
      {commit && (
        <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Committed {commit.committed ?? 0} row(s), skipped {commit.skipped ?? 0}
          {c.values_written !== undefined && ` · ${c.values_written} value(s) written`}
          {c.penalties_proposed !== undefined && ` · ${c.penalties_proposed} penalty proposal(s) sent to review`}
          {batch.committed_at && ` · ${fmtDateTime(batch.committed_at)}`}
        </p>
      )}
      {revert && (
        <p className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-800">
          Reverted {revert.reverted_cells ?? 0} cell(s), skipped {revert.skipped ?? 0}, withdrew {revert.penalties_withdrawn ?? 0} penalty proposal(s)
          {batch.revert_reason && ` · Reason: ${batch.revert_reason}`}
        </p>
      )}
    </div>
  );
}

export default function ImportBatchPage() {
  const { batchId } = useParams();
  const id = Number(batchId);
  const { data: me } = useMe();
  const qc = useQueryClient();
  const batchQ = useQuery({ queryKey: ["import", id], queryFn: () => api.get<Batch>(`/imports/${id}`), enabled: !!id });
  const batch = batchQ.data;
  const roundQ = useQuery({
    queryKey: ["round", batch?.round_id],
    queryFn: () => api.get<RoundDetail>(`/rounds/${batch!.round_id}`),
    enabled: !!batch?.round_id,
  });
  const [forceMapping, setForceMapping] = useState(false);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [confirmRows, setConfirmRows] = useState<Set<number>>(new Set());
  const [committing, setCommitting] = useState(false);
  const [dupDialog, setDupDialog] = useState<number | null>(null);
  const [reasonDialog, setReasonDialog] = useState(false);
  const [commitError, setCommitError] = useState<unknown>(null);
  const [revertOpen, setRevertOpen] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [skipped, setSkipped] = useState<SkippedCell[] | null>(null);
  const [lastReason, setLastReason] = useState("");
  const [pickCells, setPickCells] = useState<Set<number>>(new Set());

  if (batchQ.isLoading) return <Loading />;
  if (batchQ.error || !batch) return <ErrorPanel error={batchQ.error ?? new Error("Batch not found")} onRetry={() => batchQ.refetch()} />;

  const setBatch = (b: Batch) => {
    qc.setQueryData(["import", id], b);
    qc.invalidateQueries({ queryKey: ["import-rows", id] });
    qc.invalidateQueries({ queryKey: ["imports"] });
  };
  const tasks = roundQ.data?.tasks ?? [];
  const isResults = batch.kind === "RESULTS";
  const needsMapping = isResults && batch.status === "VALIDATED" && ((batch.counts?.unmapped_columns?.length ?? 0) > 0 || forceMapping);
  const roundOpen = !roundQ.data || roundQ.data.status === "OPEN";
  const isCorrection = isResults && !roundOpen;
  const canCommitKind = isResults ? can(me, "results.import") : can(me, "participants.manage");
  const canCommit = batch.status === "VALIDATED" && canCommitKind && !needsMapping && (!isCorrection || can(me, "results.correct"));
  const canRevert = isResults && can(me, "rounds.manage") && (batch.status === "COMMITTED" || batch.status === "PARTIAL" || (batch.status === "REVERTED" && !!skipped?.length));

  const commit = async (opts: { confirm_duplicate?: boolean; reason?: string } = {}) => {
    setCommitting(true);
    setCommitError(null);
    try {
      const b = await api.post<Batch>(`/imports/${id}/commit`, {
        confirm_duplicate: !!opts.confirm_duplicate,
        skip_rows: [...skip],
        confirm_rows: [...confirmRows],
        reason: opts.reason || null,
      });
      setBatch(b);
      setDupDialog(null);
      setReasonDialog(false);
      toast.success(b.status === "PARTIAL" ? "Committed (some rows were not imported)" : "Import committed");
    } catch (e) {
      if (e instanceof ApiError && e.code === "DUPLICATE") {
        const d = e.details as { duplicate_of_batch_id?: number } | null;
        setDupDialog(d?.duplicate_of_batch_id ?? batch.duplicate_of_batch_id ?? 0);
      } else {
        setCommitError(e);
        setDupDialog(null);
      }
    } finally {
      setCommitting(false);
    }
  };

  const startCommit = () => {
    if (isCorrection) setReasonDialog(true);
    else void commit();
  };

  const revert = async (reason: string, confirmCells: number[] = []) => {
    setReverting(true);
    try {
      const r = await api.post<RevertResult>(`/imports/${id}/revert`, { reason, confirm_cells: confirmCells });
      const { result, ...b } = r;
      setBatch(b as Batch);
      setLastReason(reason);
      setSkipped(result?.skipped_cells?.length ? result.skipped_cells : null);
      setPickCells(new Set());
      setRevertOpen(false);
      toast.success(`Reverted ${result?.reverted_cells ?? 0} cell(s)`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setReverting(false);
    }
  };

  const taskName = (tid: number) => tasks.find((t) => t.id === tid)?.code ?? `task ${tid}`;

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            Import #{batch.id} <StatusBadge status={batch.status} />
            <Badge tone="blue">{isResults ? "Results" : "Participants"}</Badge>
          </span>
        }
        subtitle={
          <>
            {batch.file_name ?? "uploaded file"} · uploaded {fmtDateTime(batch.created_at)}
            {batch.created_by_name ? ` by ${batch.created_by_name}` : ""}
            {roundQ.data ? ` · ${roundQ.data.name} (${roundQ.data.status.toLowerCase().replace(/_/g, " ")})` : ""}
          </>
        }
        actions={
          <>
            <Link to="/imports" className="text-sm text-brand-700 hover:underline">
              ← All imports
            </Link>
            <Button variant="secondary" size="sm" onClick={() => downloadFile(`/imports/${id}/errors.xlsx`, undefined, `import-${id}-errors.xlsx`).catch((e) => toast.error(errorMessage(e)))}>
              Error report (.xlsx)
            </Button>
            {isResults && batch.status === "VALIDATED" && !needsMapping && (
              <Button variant="secondary" size="sm" onClick={() => setForceMapping(true)}>
                Adjust column mapping
              </Button>
            )}
          </>
        }
      />
      <Steps batch={batch} mapping={needsMapping} />
      <Warnings batch={batch} />
      <Card title="Summary">
        <Summary batch={batch} />
        {batch.counts?.header_lines?.length ? (
          <details className="mt-3 text-sm text-slate-600">
            <summary className="cursor-pointer">Sheet header</summary>
            <ul className="mt-1 list-disc pl-5">
              {batch.counts.header_lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </Card>

      {needsMapping && (
        <MappingPanel
          batch={batch}
          tasks={tasks}
          onSaved={(b) => {
            setForceMapping(false);
            setBatch(b);
          }}
        />
      )}

      {!needsMapping && (
        <Card
          title="Preview"
          actions={
            batch.status === "VALIDATED" && (
              <span className="text-xs text-slate-500">
                {skip.size ? `${skip.size} row(s) will be skipped · ` : ""}Rows with errors are never imported
              </span>
            )
          }
        >
          <RowsPreview
            batch={batch}
            tasks={tasks}
            selectable={batch.status === "VALIDATED" && canCommitKind}
            skip={skip}
            confirm={confirmRows}
            onToggleSkip={(n) => setSkip((s) => toggle(s, n))}
            onToggleConfirm={(n) => setConfirmRows((s) => toggle(s, n))}
          />
        </Card>
      )}

      {batch.status === "VALIDATED" && (
        <Card title="Commit">
          {!canCommitKind ? (
            <p className="text-sm text-slate-600">You can review this import but not commit it.</p>
          ) : isCorrection && !can(me, "results.correct") ? (
            <p className="text-sm text-amber-800">The round is no longer open for entry. Only users who can make corrections may commit this sheet.</p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                {isResults
                  ? "Committing writes only changed values as new versions (history is kept) and sends parsed penalties to the review queue as proposals."
                  : "Committing registers the participants; registration numbers are generated where missing."}
                {isCorrection && " The round is past entry, so this will be recorded as a correction with your reason."}
              </p>
              {!!commitError && <ErrorPanel error={commitError} />}
              <Button onClick={startCommit} loading={committing} disabled={!canCommit}>
                Commit import
              </Button>
            </div>
          )}
        </Card>
      )}

      {canRevert && (
        <Card title="Revert">
          <p className="mb-3 text-sm text-slate-600">Reverting restores the previous value of every cell this import changed. Cells edited since the import are skipped unless you confirm them. Nothing is deleted.</p>
          {skipped?.length ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-amber-900">{skipped.length} cell(s) were changed after the import and were not reverted:</p>
              <div className="relative overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-1 pr-2">Revert</th>
                      <th className="py-1 pr-2">Cell</th>
                      <th className="py-1 pr-2">Task</th>
                      <th className="py-1 pr-2">Participant</th>
                      <th className="py-1 pr-2">Attempt</th>
                      <th className="py-1">Version (import → now)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {skipped.map((c) => (
                      <tr key={c.cell_id}>
                        <td className="py-1 pr-2">
                          <input type="checkbox" aria-label={`Revert cell ${c.cell_id}`} checked={pickCells.has(c.cell_id)} onChange={() => setPickCells((s) => toggle(s, c.cell_id))} />
                        </td>
                        <td className="py-1 pr-2 tabular">#{c.cell_id}</td>
                        <td className="py-1 pr-2">{taskName(c.task_id)}</td>
                        <td className="py-1 pr-2">
                          <Link className="text-brand-700 hover:underline" to={`/participants/${c.enrollment_id}`}>
                            #{c.enrollment_id}
                          </Link>
                        </td>
                        <td className="py-1 pr-2">{c.attempt_no}</td>
                        <td className="py-1 tabular">
                          v{c.import_version_no} → v{c.current_version_no}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button variant="danger" disabled={!pickCells.size} loading={reverting} onClick={() => revert(lastReason, [...pickCells])}>
                Revert these too ({pickCells.size})
              </Button>
            </div>
          ) : (
            <Button variant="danger" onClick={() => setRevertOpen(true)} disabled={batch.status === "REVERTED"}>
              Revert import…
            </Button>
          )}
        </Card>
      )}

      <Dialog
        open={dupDialog !== null}
        onOpenChange={(o) => !o && setDupDialog(null)}
        title="File already imported"
        description={`This exact file was already committed in batch #${dupDialog || batch.duplicate_of_batch_id || "?"} — commit anyway?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDupDialog(null)}>
              Cancel
            </Button>
            <Button loading={committing} onClick={() => commit({ confirm_duplicate: true, reason: lastReason || undefined })}>
              Commit anyway
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">Unchanged values are not written again, so committing twice does not create duplicate history.</p>
      </Dialog>

      <ConfirmDialog
        open={reasonDialog}
        onOpenChange={setReasonDialog}
        title="Commit as correction"
        message="The round is no longer open for entry. A reason is required and stored with every changed value."
        confirmLabel="Commit import"
        requireReason
        busy={committing}
        onConfirm={(reason) => {
          setLastReason(reason);
          void commit({ reason });
        }}
      />

      <ConfirmDialog
        open={revertOpen}
        onOpenChange={setRevertOpen}
        title="Revert this import"
        message="Every cell still at the imported value returns to its previous value; penalty proposals from this file are withdrawn."
        confirmLabel="Revert"
        danger
        requireReason
        busy={reverting}
        onConfirm={(reason) => void revert(reason)}
      />
    </div>
  );
}

function toggle(s: Set<number>, n: number): Set<number> {
  const out = new Set(s);
  if (out.has(n)) out.delete(n);
  else out.add(n);
  return out;
}
