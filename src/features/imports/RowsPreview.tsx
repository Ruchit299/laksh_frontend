import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Paged } from "@/api/client";
import { Tabs } from "@/components/overlays";
import { Badge, cx, EmptyState, ErrorPanel, Loading, Pagination, StatusBadge } from "@/components/ui";
import { fmtValue } from "@/lib/format";
import type { RoundTask } from "./MappingPanel";
import type { Batch, ImportRow, ValueCell } from "./types";

const PAGE = 100;

function ValueChange({ v }: { v: ValueCell }) {
  const newText = v.status && v.status !== "OK" ? v.status : v.grade ?? fmtValue(v.value, v.unit);
  const oldText = v.old_status && v.old_status !== "OK" ? v.old_status : v.old_grade ?? (v.old_value != null ? fmtValue(v.old_value, v.unit) : null);
  if (v.unchanged) return <span className="text-slate-400" title="Same as the saved value">{newText}</span>;
  return (
    <span className="whitespace-nowrap">
      {oldText && <span className="text-slate-400 line-through">{oldText}</span>}
      {oldText && <span className="text-slate-400"> → </span>}
      <span className="rounded bg-emerald-50 px-1 font-medium text-emerald-800">{newText}</span>
    </span>
  );
}

function Messages({ row }: { row: ImportRow }) {
  if (!row.messages?.length) return null;
  return (
    <ul className="space-y-0.5 text-xs">
      {row.messages.map((m, i) => (
        <li key={i} className={m.level === "ERROR" ? "text-red-700" : m.level === "WARNING" ? "text-amber-700" : "text-slate-500"}>
          {m.message}
        </li>
      ))}
    </ul>
  );
}

export function RowsPreview({
  batch,
  tasks,
  selectable,
  skip,
  confirm,
  onToggleSkip,
  onToggleConfirm,
}: {
  batch: Batch;
  tasks: RoundTask[];
  selectable: boolean;
  skip: Set<number>;
  confirm: Set<number>;
  onToggleSkip: (rowNo: number) => void;
  onToggleConfirm: (rowNo: number) => void;
}) {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ["import-rows", batch.id, batch.status, status, page, batch.counts?.total],
    queryFn: () => api.get<Paged<ImportRow>>(`/imports/${batch.id}/rows`, { status, page, page_size: PAGE }),
  });
  const c = batch.counts ?? {};
  const isResults = batch.kind === "RESULTS";
  const taskCols = tasks.filter((t) => (q.data?.items ?? []).some((r) => r.payload?.values?.[String(t.id)]));

  return (
    <div>
      <Tabs
        value={status}
        onValueChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        tabs={[
          { value: "", label: `All (${c.total ?? 0})` },
          { value: "OK", label: `OK (${c.ok ?? 0})` },
          { value: "WARNING", label: `Warnings (${c.warning ?? 0})` },
          { value: "ERROR", label: `Errors (${c.error ?? 0})` },
          ...(batch.status !== "VALIDATED" ? [{ value: "COMMITTED", label: "Committed" }, { value: "SKIPPED", label: "Skipped" }] : []),
        ]}
      />
      {q.error ? (
        <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <Loading />
      ) : !q.data?.items.length ? (
        <EmptyState title="No rows in this view" />
      ) : (
        <div className="relative overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-600">
              <tr>
                {selectable && <th className="px-2 py-2">Skip</th>}
                <th className="px-2 py-2">Row</th>
                <th className="px-2 py-2">Status</th>
                <th className="px-2 py-2">Participant</th>
                {isResults ? (
                  <>
                    {taskCols.map((t) => (
                      <th key={t.id} className="px-2 py-2" title={t.name}>
                        {t.code}
                      </th>
                    ))}
                    <th className="px-2 py-2">Total (sheet / computed)</th>
                    <th className="px-2 py-2">Penalties & remarks</th>
                  </>
                ) : (
                  <>
                    <th className="px-2 py-2">Gender</th>
                    <th className="px-2 py-2">College</th>
                    <th className="px-2 py-2">Category</th>
                    <th className="px-2 py-2">Reg. no</th>
                  </>
                )}
                <th className="px-2 py-2">Messages</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {q.data.items.map((r) => {
                const p = r.payload ?? {};
                const dup = !isResults && p.duplicate;
                return (
                  <tr key={r.id} className={cx(r.status === "ERROR" && "bg-red-50/60", r.status === "WARNING" && "bg-amber-50/50", skip.has(r.row_no) && "opacity-50")}>
                    {selectable && (
                      <td className="px-2 py-1.5">
                        {r.status !== "ERROR" && (
                          <input type="checkbox" aria-label={`Skip row ${r.row_no}`} checked={skip.has(r.row_no)} onChange={() => onToggleSkip(r.row_no)} />
                        )}
                      </td>
                    )}
                    <td className="px-2 py-1.5 tabular text-slate-500">{r.row_no}</td>
                    <td className="px-2 py-1.5">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="font-medium">{isResults ? p.name ?? p.identity?.name ?? "—" : p.full_name ?? "—"}</div>
                      <div className="text-xs text-slate-500">{isResults ? p.reg_no ?? p.identity?.reg_no ?? "" : p.college_text ?? ""}</div>
                    </td>
                    {isResults ? (
                      <>
                        {taskCols.map((t) => {
                          const v = p.values?.[String(t.id)] as ValueCell | undefined;
                          return (
                            <td key={t.id} className="px-2 py-1.5 tabular">
                              {v ? <ValueChange v={v} /> : <span className="text-slate-300">—</span>}
                            </td>
                          );
                        })}
                        <td className="px-2 py-1.5 tabular">
                          <span>{p.total_printed ?? "—"}</span> / <span>{p.total_computed ?? "—"}</span>
                          {p.total_mismatch && (
                            <Badge tone="amber" className="ml-1" title="The hand-written total differs from the raw sum of the ranking tasks">
                              mismatch
                            </Badge>
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex flex-wrap gap-1">
                            {(p.parsed_penalties ?? []).map((pp: { label: string; count: number; source_text?: string }, i: number) => (
                              <Badge key={i} tone="purple" title={pp.source_text}>
                                {pp.count}× {pp.label}
                              </Badge>
                            ))}
                            {(p.unknown_remarks ?? []).map((u: string, i: number) => (
                              <Badge key={`u${i}`} tone="gray" title="Not recognised — add an alias in the Penalty catalogue">
                                ? {u}
                              </Badge>
                            ))}
                          </div>
                          {p.remarks_text && <div className="mt-0.5 text-xs text-slate-500">“{p.remarks_text}”</div>}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-2 py-1.5">{p.gender ?? "—"}</td>
                        <td className="px-2 py-1.5">{p.college_name ?? <span className="text-red-700">{p.college_text ?? "—"} (unmatched)</span>}</td>
                        <td className="px-2 py-1.5">{p.category_id ? <span className="text-xs">#{p.category_id}</span> : "—"}</td>
                        <td className="px-2 py-1.5">{p.reg_no ?? <span className="text-xs text-slate-500">generated on commit</span>}</td>
                      </>
                    )}
                    <td className="px-2 py-1.5">
                      <Messages row={r} />
                      {dup && selectable && (
                        <label className="mt-1 flex items-center gap-1 text-xs text-amber-900">
                          <input type="checkbox" checked={confirm.has(r.row_no)} onChange={() => onToggleConfirm(r.row_no)} />
                          Different person — import anyway
                        </label>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="px-3">
            <Pagination page={page} pageSize={PAGE} total={q.data.total} onPage={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}
