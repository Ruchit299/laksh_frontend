import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";
import { api, ApiError, errorMessage } from "@/api/client";
import { can, useEditionId, useMe } from "@/auth/session";
import { Dialog, toast } from "@/components/overlays";
import { Badge, Button, Card, EmptyState, ErrorPanel, Field, Input, Loading, PageHeader, Select, StatusBadge } from "@/components/ui";
import { roundKeys, useRoundList } from "./api";
import { IssueList, issuesOf } from "./shared";
import type { Issue, RoundSummary } from "./types";

const roundSchema = z.object({
  seq: z.coerce.number().int().min(1, "1 or more").max(50),
  code: z.string().trim().min(1, "Required").max(32).regex(/^[A-Za-z0-9_-]+$/, "Letters, digits, - or _"),
  name: z.string().trim().min(2, "At least 2 characters").max(120),
  kind: z.enum(["BATTERY", "ELIMINATION", "FINAL", "CUSTOM"]),
});
type RoundForm = z.input<typeof roundSchema>;

function CreateRoundDialog({ editionId, nextSeq, open, onOpenChange }: { editionId: number; nextSeq: number; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState, reset } = useForm<RoundForm>({
    resolver: zodResolver(roundSchema),
    values: { seq: nextSeq, code: "", name: "", kind: nextSeq === 1 ? "BATTERY" : "ELIMINATION" },
  });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post(`/editions/${editionId}/rounds`, roundSchema.parse(v));
      toast.success("Round created");
      qc.invalidateQueries({ queryKey: roundKeys.list(editionId) });
      reset();
      onOpenChange(false);
    } catch (e) {
      setError(e);
    }
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create round"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} loading={formState.isSubmitting}>Create</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
        <Field label="Sequence" error={formState.errors.seq?.message} required>
          <Input type="number" min={1} {...register("seq")} />
        </Field>
        <Field label="Code" error={formState.errors.code?.message} hint="e.g. BT, R1" required>
          <Input {...register("code")} />
        </Field>
        <Field label="Name" className="col-span-2" error={formState.errors.name?.message} required>
          <Input {...register("name")} placeholder="Battery Test" />
        </Field>
        <Field label="Kind" className="col-span-2">
          <Select {...register("kind")}>
            <option value="BATTERY">Battery test</option>
            <option value="ELIMINATION">Elimination</option>
            <option value="FINAL">Final</option>
            <option value="CUSTOM">Custom</option>
          </Select>
        </Field>
        {!!error && <div className="col-span-2"><ErrorPanel error={error} /></div>}
      </form>
    </Dialog>
  );
}

const LIFECYCLE: Record<string, { action: string; label: string; variant?: "primary" | "secondary" }[]> = {
  DRAFT: [{ action: "open", label: "Open round" }],
  OPEN: [{ action: "close-entry", label: "Close entry", variant: "secondary" }],
  ENTRY_CLOSED: [
    { action: "reopen-entry", label: "Reopen entry", variant: "secondary" },
    { action: "submit-review", label: "Submit for review" },
  ],
};

function RoundCard({ r }: { r: RoundSummary }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function act(action: string) {
    setBusy(action);
    setIssues(null);
    setErr(null);
    try {
      await api.post(`/rounds/${r.id}/${action}`, {});
      toast.success("Round updated");
      qc.invalidateQueries({ queryKey: ["rounds"] });
      qc.invalidateQueries({ queryKey: roundKeys.detail(r.id) });
    } catch (e) {
      const list = issuesOf(e);
      if (e instanceof ApiError && e.code === "CONFIG_INCOMPLETE" && list) setIssues(list);
      else if (e instanceof ApiError && e.details && typeof e.details === "object" && "proposed" in (e.details as object))
        setErr(`${(e.details as { proposed: number }).proposed} proposed penalties still need review before submitting.`);
      else setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function seed() {
    setBusy("seed");
    try {
      const res = await api.post<{ added: number }>(`/rounds/${r.id}/seed-participants`);
      toast.success(`${res.added} participants added to the round`);
      qc.invalidateQueries({ queryKey: ["rounds"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const manage = can(me, "rounds.manage");
  const links = [
    { to: `/rounds/${r.id}/setup`, label: "Setup", show: manage },
    { to: `/rounds/${r.id}/sessions`, label: "Sessions", show: can(me, "sessions.manage") || can(me, "sessions.read") },
    { to: `/entry`, label: "Entry", show: can(me, "results.enter") },
    { to: `/rounds/${r.id}/review`, label: "Review", show: can(me, "penalties.review") },
    { to: `/rounds/${r.id}/rankings`, label: "Rankings", show: can(me, "rankings.read") },
    { to: `/rounds/${r.id}/cutoffs`, label: "Cut-offs", show: can(me, "qualification.decide") },
  ].filter((l) => l.show);

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400">#{r.seq}</span> {r.name}
          <Badge>{r.code}</Badge>
          <StatusBadge status={r.status} />
          {r.calc_stale && r.calc_generation >= 0 && <Badge tone="amber">Calculation stale</Badge>}
        </span>
      }
      actions={
        manage && (
          <>
            {(LIFECYCLE[r.status] ?? []).map((l) => (
              <Button key={l.action} size="sm" variant={l.variant ?? "primary"} loading={busy === l.action} onClick={() => act(l.action)}>
                {l.label}
              </Button>
            ))}
            {r.seq === 1 && ["DRAFT", "OPEN"].includes(r.status) && (
              <Button size="sm" variant="secondary" loading={busy === "seed"} onClick={seed}>
                Seed participants
              </Button>
            )}
          </>
        )
      }
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <dt className="text-slate-500">Kind</dt>
        <dd>{r.kind.toLowerCase()}</dd>
        <dt className="text-slate-500">Rule version</dt>
        <dd className="tabular">{r.rule_version}</dd>
        <dt className="text-slate-500">Data generation</dt>
        <dd className="tabular">{r.data_generation}</dd>
        <dt className="text-slate-500">Calculated</dt>
        <dd className="tabular">{r.calc_generation < 0 ? "never" : `gen ${r.calc_generation}`}</dd>
      </dl>
      {links.length > 0 && (
        <nav className="mt-3 flex flex-wrap gap-2" aria-label={`${r.name} pages`}>
          {links.map((l) => (
            <Link key={l.to + l.label} to={l.to} className="rounded-md border border-slate-300 px-2.5 py-1 text-sm text-brand-800 hover:bg-brand-50">
              {l.label}
            </Link>
          ))}
        </nav>
      )}
      {issues && (
        <div className="mt-3">
          <IssueList issues={issues} title="The round cannot open yet. Complete the configuration:" />
        </div>
      )}
      {err && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
    </Card>
  );
}

export default function RoundsPage() {
  const { data: me } = useMe();
  const editionId = useEditionId();
  const rounds = useRoundList(editionId);
  const [creating, setCreating] = useState(false);
  if (!editionId) return <EmptyState title="No edition selected">Create or select an edition first.</EmptyState>;
  const list = rounds.data ?? [];
  return (
    <div>
      <PageHeader
        title="Rounds"
        subtitle="Battery Test and Rounds 1–3: configuration, lifecycle and selection"
        actions={can(me, "rounds.manage") && <Button onClick={() => setCreating(true)}>New round</Button>}
      />
      {rounds.isLoading ? (
        <Loading />
      ) : rounds.error ? (
        <ErrorPanel error={rounds.error} onRetry={() => rounds.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title="No rounds yet">Create the Battery Test as round 1.</EmptyState>
      ) : (
        <div className="space-y-3">
          {list.map((r) => (
            <RoundCard key={r.id} r={r} />
          ))}
        </div>
      )}
      <CreateRoundDialog editionId={editionId} nextSeq={(list.at(-1)?.seq ?? 0) + 1} open={creating} onOpenChange={setCreating} />
    </div>
  );
}
