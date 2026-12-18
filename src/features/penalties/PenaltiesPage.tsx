import { zodResolver } from "@hookform/resolvers/zod";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api } from "@/api/client";
import { useEditionId } from "@/auth/session";
import { DataTable, type Col } from "@/components/DataTable";
import { ConfirmDialog, Dialog } from "@/components/overlays";
import { Badge, Button, Card, ErrorPanel, Field, Input, PageHeader, Select } from "@/components/ui";
import { useApiMutation, useRounds } from "@/features/shared/hooks";

export interface PenaltyType {
  id: number;
  edition_id: number;
  code: string;
  label: string;
  effect: Effect;
  value_unit: string;
  row_version: number;
  in_use: boolean;
}
export interface PenaltyAlias {
  id: number;
  edition_id: number;
  penalty_type_id: number;
  alias: string;
  alias_norm: string;
  task_hint_id: number | null;
  penalty_type_code: string | null;
}
type Effect = "ADD_TIME" | "SUBTRACT_POINTS" | "PERCENT_REDUCTION" | "DISQUALIFY";

export const EFFECTS: Array<{ value: Effect; label: string; unit: string; help: string }> = [
  { value: "ADD_TIME", label: "Add time", unit: "SECONDS", help: "Adds seconds to a lower-is-better time task or seconds total" },
  { value: "SUBTRACT_POINTS", label: "Subtract points", unit: "POINTS", help: "Deducts points from a higher-is-better points measure" },
  { value: "PERCENT_REDUCTION", label: "Percent reduction", unit: "PERCENT", help: "Unavailable for scoring until its base, combination and rounding are decided (D10)" },
  { value: "DISQUALIFY", label: "Disqualify", unit: "NONE", help: "No number; participant is held for the coach's decision (D11)" },
];
const unitOf = (e: string) => EFFECTS.find((x) => x.value === e)?.unit ?? "";

interface TaskLite {
  id: number;
  code: string;
  name: string;
  round_name: string;
}

function useEditionTasks(editionId: number | null) {
  const rounds = useRounds(editionId);
  const details = useQueries({
    queries: (rounds.data ?? []).map((r) => ({
      queryKey: ["round", r.id],
      queryFn: () => api.get<{ id: number; name: string; tasks: Array<{ id: number; code: string; name: string }> }>(`/rounds/${r.id}`),
    })),
  });
  return useMemo<TaskLite[]>(
    () => details.flatMap((d) => (d.data ? d.data.tasks.map((t) => ({ id: t.id, code: t.code, name: t.name, round_name: d.data!.name })) : [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [details.map((d) => d.dataUpdatedAt).join(",")],
  );
}

const typeSchema = z.object({
  code: z.string().trim().min(1, "Required").max(32).regex(/^[A-Za-z0-9_-]+$/, "Letters, digits, _ or - only"),
  label: z.string().trim().min(2, "At least 2 characters").max(120),
  effect: z.enum(["ADD_TIME", "SUBTRACT_POINTS", "PERCENT_REDUCTION", "DISQUALIFY"]),
});
type TypeForm = z.infer<typeof typeSchema>;

function TypeDialog({ editionId, editing, onClose }: { editionId: number; editing: PenaltyType | null; onClose: () => void }) {
  const [error, setError] = useState<unknown>(null);
  const form = useForm<TypeForm>({
    resolver: zodResolver(typeSchema),
    defaultValues: editing ? { code: editing.code, label: editing.label, effect: editing.effect } : { code: "", label: "", effect: "ADD_TIME" },
  });
  const save = useApiMutation(
    (v: TypeForm) =>
      editing
        ? api.patch<PenaltyType>(`/penalty-types/${editing.id}`, { ...v, effect: editing.in_use ? undefined : v.effect, row_version: editing.row_version })
        : api.post<PenaltyType>("/penalty-types", { ...v, edition_id: editionId }),
    { invalidate: [["penalty-types"]], success: editing ? "Penalty type updated" : "Penalty type created", silentError: true },
  );
  const effect = form.watch("effect");
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      await save.mutateAsync(v);
      onClose();
    } catch (e) {
      setError(e);
    }
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={editing ? `Edit ${editing.code}` : "New penalty type"}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Field label="Code" required error={form.formState.errors.code?.message} hint="Short id, e.g. MISS_TOUCH">
          <Input {...form.register("code")} />
        </Field>
        <Field label="Label" required error={form.formState.errors.label?.message}>
          <Input {...form.register("label")} />
        </Field>
        <Field label="Effect" required hint={editing?.in_use ? "Locked: this type is already used by rules or penalties" : EFFECTS.find((x) => x.value === effect)?.help}>
          <Select {...form.register("effect")} disabled={!!editing?.in_use}>
            {EFFECTS.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label} ({x.unit.toLowerCase()})
              </option>
            ))}
          </Select>
        </Field>
        <p className="text-sm text-slate-600">
          Value unit: <strong>{unitOf(effect)}</strong> (fixed by the effect).
        </p>
        {!!error && <ErrorPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AliasForm({ editionId, types, tasks }: { editionId: number; types: PenaltyType[]; tasks: TaskLite[] }) {
  const [alias, setAlias] = useState("");
  const [typeId, setTypeId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [error, setError] = useState<unknown>(null);
  const add = useApiMutation(
    () => api.post<PenaltyAlias>("/penalty-aliases", { edition_id: editionId, penalty_type_id: Number(typeId), alias: alias.trim(), task_hint_id: taskId ? Number(taskId) : null }),
    { invalidate: [["penalty-aliases"]], success: "Alias added", silentError: true },
  );
  return (
    <form
      className="grid grid-cols-1 gap-2 sm:grid-cols-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        try {
          await add.mutateAsync(undefined);
          setAlias("");
          setTaskId("");
        } catch (err) {
          setError(err);
        }
      }}
    >
      <Field label="Remark text">
        <Input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="e.g. MISS TOUCH" />
      </Field>
      <Field label="Penalty type">
        <Select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          <option value="">Choose…</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.code} — {t.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Task hint (optional)">
        <Select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
          <option value="">None</option>
          {tasks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.round_name}: {t.code} {t.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex items-end">
        <Button type="submit" disabled={!alias.trim() || !typeId} loading={add.isPending}>
          Add alias
        </Button>
      </div>
      {!!error && (
        <div className="sm:col-span-4">
          <ErrorPanel error={error} />
        </div>
      )}
    </form>
  );
}

export default function PenaltiesPage() {
  const editionId = useEditionId();
  const types = useQuery({
    queryKey: ["penalty-types", editionId],
    queryFn: () => api.get<PenaltyType[]>("/penalty-types", { edition_id: editionId! }),
    enabled: !!editionId,
  });
  const aliases = useQuery({
    queryKey: ["penalty-aliases", editionId],
    queryFn: () => api.get<PenaltyAlias[]>("/penalty-aliases", { edition_id: editionId! }),
    enabled: !!editionId,
  });
  const tasks = useEditionTasks(editionId);
  const [editing, setEditing] = useState<PenaltyType | null | "new">(null);
  const [delAlias, setDelAlias] = useState<PenaltyAlias | null>(null);
  const remove = useApiMutation((a: PenaltyAlias) => api.del(`/penalty-aliases/${a.id}`), { invalidate: [["penalty-aliases"]], success: "Alias removed" });

  const typeCols: Col<PenaltyType>[] = [
    { accessorKey: "code", header: "Code", cell: (c) => <span className="font-mono font-medium">{c.row.original.code}</span> },
    { accessorKey: "label", header: "Label" },
    { accessorKey: "effect", header: "Effect", cell: (c) => EFFECTS.find((x) => x.value === c.row.original.effect)?.label ?? c.row.original.effect },
    { accessorKey: "value_unit", header: "Value unit", cell: (c) => <Badge>{c.row.original.value_unit}</Badge> },
    { id: "use", header: "In use", accessorFn: (t) => (t.in_use ? "Yes" : "No") },
    {
      id: "a",
      header: "",
      enableSorting: false,
      cell: (c) => (
        <Button size="sm" variant="secondary" onClick={() => setEditing(c.row.original)}>
          Edit
        </Button>
      ),
    },
  ];
  const taskName = (id: number | null) => (id ? (tasks.find((t) => t.id === id)?.code ?? `#${id}`) : "—");
  const aliasCols: Col<PenaltyAlias>[] = [
    { accessorKey: "alias", header: "Remark text" },
    { id: "type", header: "Penalty type", accessorFn: (a) => a.penalty_type_code ?? `#${a.penalty_type_id}` },
    { id: "task", header: "Task hint", accessorFn: (a) => taskName(a.task_hint_id) },
    {
      id: "a",
      header: "",
      enableSorting: false,
      cell: (c) => (
        <Button size="sm" variant="ghost" onClick={() => setDelAlias(c.row.original)}>
          Remove
        </Button>
      ),
    },
  ];
  if (!editionId) return <PageHeader title="Penalty catalogue" subtitle="Create an edition first" />;
  return (
    <div className="space-y-4">
      <PageHeader title="Penalty catalogue" subtitle="Penalty types and the remark texts that map to them" actions={<Button onClick={() => setEditing("new")}>New penalty type</Button>} />
      <div role="note" className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
        Penalty VALUES are configured per round in Round setup → Penalty rules; nothing is pre-filled.
      </div>
      <Card title="Penalty types">
        <DataTable data={types.data} columns={typeCols} loading={types.isLoading} error={types.error} onRetry={() => types.refetch()} getRowId={(t) => String(t.id)} empty="No penalty types yet" />
      </Card>
      <Card title="Remark aliases" bodyClassName="space-y-3">
        <p className="text-sm text-slate-600">Free-text remarks on sheets (e.g. "1 MISS TOUCH SR") are matched to penalty types through these aliases and become PROPOSED penalties for the coach to review.</p>
        <AliasForm editionId={editionId} types={types.data ?? []} tasks={tasks} />
        <DataTable data={aliases.data} columns={aliasCols} loading={aliases.isLoading} error={aliases.error} onRetry={() => aliases.refetch()} getRowId={(a) => String(a.id)} empty="No aliases yet" />
      </Card>
      {editing && <TypeDialog editionId={editionId} editing={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!delAlias}
        onOpenChange={(o) => !o && setDelAlias(null)}
        title="Remove alias?"
        message={`"${delAlias?.alias}" will no longer be recognised in imported remarks.`}
        confirmLabel="Remove"
        danger
        busy={remove.isPending}
        onConfirm={() => delAlias && remove.mutate(delAlias, { onSettled: () => setDelAlias(null) })}
      />
    </div>
  );
}
