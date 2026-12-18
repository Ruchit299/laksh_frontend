import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useParams } from "react-router";
import { api, ApiError, errorMessage, type Paged } from "@/api/client";
import { useCategories, useEditionId } from "@/auth/session";
import { ConfirmDialog, Dialog, Tabs, toast } from "@/components/overlays";
import { Badge, Button, EmptyState, ErrorPanel, Field, Input, Loading, PageHeader, Pagination, Select, StatusBadge, Table, Td, Textarea, Th } from "@/components/ui";
import { useRounds } from "@/features/shared/hooks";
import { fmtValue } from "@/lib/format";
import { newOpId } from "@/offline/opQueue";
import { RevisionDrawer } from "./RevisionDrawer";

export interface ReviewEvent {
  id: number;
  enrollment_id: number;
  task_id: number | null;
  revision_no: number;
  status: string;
  penalty_type_id: number;
  count: number;
  value_override: string | null;
  source: string;
  source_text: string | null;
  reason: string | null;
  registration_no: string;
  full_name: string;
  category_id: number;
  category_code: string;
  category_name: string;
  task_code: string | null;
  task_name: string | null;
  task_unit: string | null;
  penalty_code: string;
  penalty_label: string;
  effect: string;
  value_unit: string;
  task_values: Array<{ attempt_no: number; value: string | null; grade: string | null; status: string | null }>;
}

type ReviewKind = "PENALTY_CONFIRM" | "PENALTY_REJECT" | "PENALTY_OVERRIDE" | "PENALTY_REOPEN" | "PENALTY_WITHDRAW";

interface OpResult {
  op_id: string;
  outcome: "APPLIED" | "CONFLICT" | "REJECTED";
  replayed?: boolean;
  code?: string;
  message?: string;
}

export const CONFIG_INCOMPLETE_HELP =
  "No penalty value is configured for this type/task in the current rule version — configure it in Round setup → Penalty rules.";

function explain(r: OpResult): string {
  if (r.code === "CONFIG_INCOMPLETE") return CONFIG_INCOMPLETE_HELP;
  if (r.code === "REVISION_CONFLICT") return "Someone else changed this penalty; the list was refreshed.";
  return r.message ?? r.code ?? r.outcome;
}

const STATUSES = ["PROPOSED", "CONFIRMED", "REJECTED", "WITHDRAWN", ""];

export default function ReviewPage() {
  const params = useParams();
  const editionId = useEditionId();
  const rounds = useRounds(editionId);
  const categories = useCategories(editionId);
  const qc = useQueryClient();
  const [pickedRound, setPickedRound] = useState<number | null>(null);
  const roundId = Number(params.id) || pickedRound || rounds.data?.find((r) => ["ENTRY_CLOSED", "UNDER_REVIEW", "OPEN"].includes(r.status))?.id || rounds.data?.[0]?.id || null;
  const [status, setStatus] = useState("PROPOSED");
  const [cat, setCat] = useState("all");
  const [taskId, setTaskId] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<Array<{ ev: ReviewEvent; text: string }>>([]);
  const [reasonAction, setReasonAction] = useState<{ kind: ReviewKind; events: ReviewEvent[] } | null>(null);
  const [override, setOverride] = useState<ReviewEvent | null>(null);
  const [ovCount, setOvCount] = useState("1");
  const [ovValue, setOvValue] = useState("");
  const [ovReason, setOvReason] = useState("");
  const [drawer, setDrawer] = useState<ReviewEvent | null>(null);

  const roundQ = useQuery({
    queryKey: ["round", roundId],
    queryFn: () => api.get<{ id: number; name: string; status: string; tasks?: Array<{ id: number; code: string; name: string }> }>(`/rounds/${roundId}`),
    enabled: !!roundId,
  });
  const queryKey = ["penalty-events", roundId, status, cat, taskId, page];
  const events = useQuery({
    queryKey,
    queryFn: () =>
      api.get<Paged<ReviewEvent>>(`/rounds/${roundId}/penalty-events`, {
        status: status || undefined,
        category_id: cat === "all" ? undefined : Number(cat),
        task_id: taskId ? Number(taskId) : undefined,
        page,
        page_size: 100,
      }),
    enabled: !!roundId,
  });
  const items = useMemo(() => events.data?.items ?? [], [events.data]);
  const locked = roundQ.data?.status === "LOCKED";

  async function runOps(kind: ReviewKind, evs: ReviewEvent[], extra: { reason?: string; penalty?: { penalty_type_id: number; count: number; value_override: string | null } } = {}) {
    if (!roundId || !evs.length) return;
    setBusy(true);
    setProblems([]);
    try {
      const ops = evs.map((ev) => ({
        op_id: newOpId(),
        kind,
        target: { penalty_event_id: ev.id },
        expected_revision_no: ev.revision_no,
        penalty: extra.penalty ?? null,
        reason: extra.reason ?? null,
        source: "GRID",
      }));
      const res = await api.post<{ batch_id: string; results: OpResult[] }>(`/rounds/${roundId}/review/ops`, { batch_id: newOpId(), ops });
      const byOp = new Map(ops.map((o, i) => [o.op_id, evs[i]]));
      const failed = res.results.filter((r) => r.outcome !== "APPLIED").map((r) => ({ ev: byOp.get(r.op_id)!, text: explain(r) }));
      const ok = res.results.length - failed.length;
      if (ok) toast.success(`${ok} penalt${ok === 1 ? "y" : "ies"} updated`);
      if (failed.length) toast.error(`${failed.length} not applied — see details above the table`);
      setProblems(failed);
      setSelected(new Set());
    } catch (e) {
      toast.error(e instanceof ApiError && e.isNetwork ? "Review needs a connection. Nothing was changed." : errorMessage(e));
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["penalty-events", roundId] });
    }
  }

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const selectedEvents = items.filter((e) => selected.has(e.id));
  const allChecked = items.length > 0 && items.every((e) => selected.has(e.id));

  if (!editionId) return <EmptyState title="No edition selected" />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Penalty review"
        subtitle={roundQ.data ? `${roundQ.data.name} · only confirmed penalties count in the calculation` : undefined}
        actions={
          !params.id && (
            <Select aria-label="Round" value={roundId ?? ""} onChange={(e) => (setPickedRound(Number(e.target.value)), setPage(1), setSelected(new Set()))} className="w-56">
              {(rounds.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.status.replace(/_/g, " ").toLowerCase()})
                </option>
              ))}
            </Select>
          )
        }
      />
      <Tabs
        value={cat}
        onValueChange={(v) => (setCat(v), setPage(1), setSelected(new Set()))}
        tabs={[{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))]}
      />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Status" className="w-44">
          <Select value={status} onChange={(e) => (setStatus(e.target.value), setPage(1), setSelected(new Set()))}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s ? s.toLowerCase() : "all"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Task" className="w-52">
          <Select value={taskId} onChange={(e) => (setTaskId(e.target.value), setPage(1))}>
            <option value="">All tasks</option>
            {(roundQ.data?.tasks ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.code} · {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap gap-2 pb-0.5">
          <Button disabled={!selectedEvents.length || busy || locked} loading={busy} variant="success" onClick={() => runOps("PENALTY_CONFIRM", selectedEvents)}>
            Confirm selected ({selectedEvents.length})
          </Button>
          <Button disabled={!selectedEvents.length || busy || locked} variant="danger" onClick={() => setReasonAction({ kind: "PENALTY_REJECT", events: selectedEvents })}>
            Reject selected
          </Button>
        </div>
      </div>

      {locked && <p className="text-sm text-slate-600">This round is locked; penalties are read-only.</p>}
      {problems.length > 0 && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p className="font-medium">Some changes were not applied:</p>
          <ul className="mt-1 list-disc pl-5">
            {problems.map((p, i) => (
              <li key={i}>
                {p.ev?.full_name} · {p.ev?.penalty_label}: {p.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {events.isLoading ? (
        <Loading />
      ) : events.error ? (
        <ErrorPanel error={events.error} onRetry={() => events.refetch()} />
      ) : !items.length ? (
        <EmptyState title={status === "PROPOSED" ? "Nothing waiting for review" : "No penalties match"} />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th className="w-8">
                  <input type="checkbox" aria-label="Select all" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(items.map((e) => e.id)))} />
                </Th>
                <Th>Participant</Th>
                <Th>Category</Th>
                <Th>Task · value</Th>
                <Th>Penalty</Th>
                <Th className="text-right">Count</Th>
                <Th>Remark text</Th>
                <Th>Status</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((ev) => (
                <tr key={ev.id} className={selected.has(ev.id) ? "bg-brand-50/50" : undefined}>
                  <Td>
                    <input type="checkbox" aria-label={`Select ${ev.full_name} ${ev.penalty_label}`} checked={selected.has(ev.id)} onChange={() => toggle(ev.id)} />
                  </Td>
                  <Td>
                    <div className="font-medium">{ev.full_name}</div>
                    <div className="text-xs text-slate-500">{ev.registration_no}</div>
                  </Td>
                  <Td className="text-xs">{ev.category_name}</Td>
                  <Td>
                    {ev.task_code ? (
                      <>
                        <span className="font-medium">{ev.task_code}</span>{" "}
                        <span className="tabular-nums text-slate-600">
                          {ev.task_values.map((v) => (v.status && v.status !== "OK" ? v.status : v.grade ?? fmtValue(v.value, ev.task_unit))).join(" / ") || "—"}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-500">Round total</span>
                    )}
                  </Td>
                  <Td>
                    <div>{ev.penalty_label}</div>
                    <div className="text-xs text-slate-500">
                      {ev.effect.replace(/_/g, " ").toLowerCase()}
                      {ev.value_unit !== "NONE" ? ` · ${ev.value_unit.toLowerCase()}` : ""}
                      {ev.value_override ? ` · override ${fmtValue(ev.value_override, ev.value_unit)}` : ""}
                    </div>
                  </Td>
                  <Td className="text-right tabular-nums">{ev.count}</Td>
                  <Td className="max-w-[14rem] truncate text-xs text-slate-600" title={ev.source_text ?? ""}>
                    {ev.source_text ?? "—"}
                    {ev.source === "EXCEL_PARSED" && <Badge className="ml-1">excel</Badge>}
                  </Td>
                  <Td>
                    <StatusBadge status={ev.status} /> <span className="text-xs text-slate-400">r{ev.revision_no}</span>
                  </Td>
                  <Td className="whitespace-nowrap text-right">
                    {!locked && ev.status === "PROPOSED" && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => runOps("PENALTY_CONFIRM", [ev])}>
                          Confirm
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setReasonAction({ kind: "PENALTY_REJECT", events: [ev] })}>
                          Reject
                        </Button>
                      </>
                    )}
                    {!locked && (ev.status === "PROPOSED" || ev.status === "CONFIRMED") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setOverride(ev);
                          setOvCount(String(ev.count));
                          setOvValue(ev.value_override ?? "");
                          setOvReason("");
                        }}
                      >
                        Override
                      </Button>
                    )}
                    {!locked && ["REJECTED", "CONFIRMED", "WITHDRAWN"].includes(ev.status) && (
                      <Button size="sm" variant="ghost" onClick={() => setReasonAction({ kind: "PENALTY_REOPEN", events: [ev] })}>
                        Reopen
                      </Button>
                    )}
                    {!locked && ev.status !== "WITHDRAWN" && (
                      <Button size="sm" variant="ghost" onClick={() => setReasonAction({ kind: "PENALTY_WITHDRAW", events: [ev] })}>
                        Withdraw
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setDrawer(ev)}>
                      History
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={events.data?.page_size ?? 100} total={events.data?.total ?? 0} onPage={setPage} />
        </>
      )}

      <ConfirmDialog
        open={!!reasonAction}
        onOpenChange={(o) => !o && setReasonAction(null)}
        title={reasonAction ? `${reasonAction.kind.replace("PENALTY_", "").toLowerCase().replace(/^./, (c) => c.toUpperCase())} ${reasonAction.events.length} penalt${reasonAction.events.length === 1 ? "y" : "ies"}` : ""}
        message="Each change becomes a new revision with your name, the time and this reason."
        confirmLabel="Apply"
        danger={reasonAction?.kind !== "PENALTY_REOPEN"}
        requireReason
        busy={busy}
        onConfirm={(reason) => {
          const a = reasonAction!;
          setReasonAction(null);
          void runOps(a.kind, a.events, { reason });
        }}
      />

      <Dialog
        open={!!override}
        onOpenChange={(o) => !o && setOverride(null)}
        title="Override penalty"
        description={override ? `${override.full_name} · ${override.penalty_label} (${override.value_unit.toLowerCase()})` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOverride(null)}>
              Cancel
            </Button>
            <Button
              loading={busy}
              disabled={!override || !/^[1-9]\d*$/.test(ovCount) || ovReason.trim().length < 3 || (!!ovValue && !(/^\d+(\.\d{1,3})?$/.test(ovValue) && Number(ovValue) > 0))}
              onClick={() => {
                const ev = override!;
                setOverride(null);
                void runOps("PENALTY_OVERRIDE", [ev], {
                  reason: ovReason.trim(),
                  penalty: { penalty_type_id: ev.penalty_type_id, count: Number(ovCount), value_override: ovValue.trim() || null },
                });
              }}
            >
              Override
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Count" required>
            <Input type="number" min={1} value={ovCount} onChange={(e) => setOvCount(e.target.value)} />
          </Field>
          {override?.value_unit !== "NONE" && (
            <Field label={`Value override (${override?.value_unit.toLowerCase()}, optional)`} hint="Leave empty to use the configured rule value">
              <Input inputMode="decimal" value={ovValue} onChange={(e) => setOvValue(e.target.value)} />
            </Field>
          )}
          <Field label="Reason" required>
            <Textarea rows={3} value={ovReason} onChange={(e) => setOvReason(e.target.value)} />
          </Field>
        </div>
      </Dialog>

      <RevisionDrawer event={drawer} roundId={roundId} onClose={() => setDrawer(null)} />
    </div>
  );
}
