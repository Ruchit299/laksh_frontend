import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api } from "@/api/client";
import { can, useMe } from "@/auth/session";
import { DataTable, type Col } from "@/components/DataTable";
import { ConfirmDialog, Dialog, toast } from "@/components/overlays";
import { Badge, Button, Card, Checkbox, ErrorPanel, Field, Input, PageHeader, Select } from "@/components/ui";
import { useApiMutation } from "@/features/shared/hooks";
import { useColleges, useUniversities, type CollegeRow, type University } from "./api";

const INVALIDATE = [["universities"], ["colleges"]];

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/* ---------------------------------------------------------------- universities */
const uniSchema = z.object({
  name: z.string().trim().min(2, "At least 2 characters").max(190),
  short_code: z.string().trim().max(32).optional(),
  is_ksv: z.boolean(),
});
type UniForm = z.infer<typeof uniSchema>;

function UniversityDialog({ open, onOpenChange, uni }: { open: boolean; onOpenChange: (o: boolean) => void; uni?: University }) {
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState, watch } = useForm<UniForm>({
    resolver: zodResolver(uniSchema),
    values: { name: uni?.name ?? "", short_code: uni?.short_code ?? "", is_ksv: uni?.is_ksv ?? false },
  });
  const save = useApiMutation(
    (v: UniForm) => {
      const body = { ...v, short_code: v.short_code || null };
      return uni
        ? api.patch<University & { warning?: string | null }>(`/universities/${uni.id}`, { ...body, row_version: uni.row_version })
        : api.post<University & { warning?: string | null }>("/universities", body);
    },
    {
      invalidate: INVALIDATE,
      silentError: true,
      success: (r) => r.warning ?? "University saved",
      onSuccess: () => onOpenChange(false),
    },
  );
  const onSubmit = handleSubmit((v) => {
    setError(null);
    save.mutate(v, { onError: setError });
  });
  const ksvChanged = !!uni && watch("is_ksv") !== uni.is_ksv;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={uni ? "Edit university" : "New university"}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-3" noValidate>
        <Field label="Name" required error={formState.errors.name?.message}>
          <Input {...register("name")} />
        </Field>
        <Field label="Short code" error={formState.errors.short_code?.message}>
          <Input {...register("short_code")} />
        </Field>
        <Checkbox label="KSV university (its students go to the KSV categories)" {...register("is_ksv")} />
        {ksvChanged && (
          <p role="note" className="rounded-md bg-amber-50 p-2 text-sm text-amber-900">
            Changing this does not move anyone. Existing participants keep their category until you run “Recategorise” on each college.
          </p>
        )}
        {!!error && <ErrorPanel error={error} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- colleges */
const collegeSchema = z.object({
  university_id: z.coerce.number().int().min(1, "Choose a university"),
  name: z.string().trim().min(2, "At least 2 characters").max(190),
  short_code: z.string().trim().max(32).optional(),
});
type CollegeIn = z.input<typeof collegeSchema>;
type CollegeOut = z.output<typeof collegeSchema>;

function CollegeDialog({ open, onOpenChange, college, universities }: { open: boolean; onOpenChange: (o: boolean) => void; college?: CollegeRow; universities: University[] }) {
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useForm<CollegeIn, unknown, CollegeOut>({
    resolver: zodResolver(collegeSchema),
    values: { university_id: college?.university_id ?? 0, name: college?.name ?? "", short_code: college?.short_code ?? "" },
  });
  const save = useApiMutation(
    (v: CollegeOut) => {
      const body = { ...v, short_code: v.short_code || null };
      return college
        ? api.patch<CollegeRow & { warning?: string | null }>(`/colleges/${college.id}`, { ...body, row_version: college.row_version })
        : api.post<CollegeRow & { warning?: string | null }>("/colleges", body);
    },
    { invalidate: INVALIDATE, silentError: true, success: (r) => r.warning ?? "College saved", onSuccess: () => onOpenChange(false) },
  );
  const onSubmit = handleSubmit((v) => {
    setError(null);
    save.mutate(v, { onError: setError });
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={college ? "Edit college" : "New college"}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-3" noValidate>
        <Field label="University" required error={formState.errors.university_id?.message}>
          <Select {...register("university_id")}>
            <option value={0}>Choose…</option>
            {universities.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} {u.is_ksv ? "(KSV)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="College name" required error={formState.errors.name?.message}>
          <Input {...register("name")} />
        </Field>
        <Field label="Short code" error={formState.errors.short_code?.message}>
          <Input {...register("short_code")} />
        </Field>
        {!!error && <ErrorPanel error={error} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function AliasEditor({ college, canManage }: { college: CollegeRow; canManage: boolean }) {
  const [text, setText] = useState("");
  const add = useApiMutation((alias: string) => api.post(`/colleges/${college.id}/aliases`, { alias }), {
    invalidate: [["colleges"]],
    success: "Alias added",
    onSuccess: () => setText(""),
  });
  const del = useApiMutation((id: number) => api.del(`/college-aliases/${id}`), { invalidate: [["colleges"]], success: "Alias removed" });
  return (
    <div className="flex flex-wrap items-center gap-1">
      {college.aliases.map((a) => (
        <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
          {a.alias}
          {canManage && (
            <button aria-label={`Remove alias ${a.alias}`} className="text-slate-500 hover:text-red-700" onClick={() => del.mutate(a.id)}>
              ✕
            </button>
          )}
        </span>
      ))}
      {canManage && (
        <form
          className="inline-flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) add.mutate(text.trim());
          }}
        >
          <input
            aria-label={`New alias for ${college.name}`}
            className="h-7 w-32 rounded border border-slate-300 px-2 text-xs"
            placeholder="Add alias"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </form>
      )}
    </div>
  );
}

type RecatResult = { moved: number; changes: unknown[]; locked_rounds_not_changed: unknown[] };

export default function CollegesPage() {
  const { data: me } = useMe();
  const canManage = can(me, "masterdata.manage");
  const canRecat = canManage && can(me, "rounds.reopen");
  const unis = useUniversities();
  const [q, setQ] = useState("");
  const [uniFilter, setUniFilter] = useState<number | null>(null);
  const dq = useDebounced(q);
  const colleges = useColleges(dq || undefined, uniFilter);
  const [uniDialog, setUniDialog] = useState<University | null | undefined>(undefined);
  const [collegeDialog, setCollegeDialog] = useState<CollegeRow | null | undefined>(undefined);
  const [recat, setRecat] = useState<CollegeRow | null>(null);
  const [recatResult, setRecatResult] = useState<(RecatResult & { college: string }) | null>(null);
  const doRecat = useApiMutation(
    (v: { college: CollegeRow; reason: string }) => api.post<RecatResult>(`/colleges/${v.college.id}/recategorise`, { reason: v.reason }),
    {
      invalidate: [["participants"], ["colleges"]],
      onSuccess: (r, v) => {
        setRecat(null);
        setRecatResult({ ...r, college: v.college.name });
        toast.success(`${r.moved} participant(s) moved`);
      },
    },
  );

  const uniCols: Col<University>[] = [
    { accessorKey: "name", header: "University" },
    { accessorKey: "short_code", header: "Code", cell: (c) => c.getValue() || "—" },
    { accessorKey: "is_ksv", header: "Affiliation", cell: (c) => (c.getValue() ? <Badge tone="blue">KSV</Badge> : <Badge>Non-KSV</Badge>) },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) =>
        canManage && (
          <div className="text-right">
            <Button size="sm" variant="ghost" onClick={() => setUniDialog(row.original)}>
              Edit
            </Button>
          </div>
        ),
    },
  ];

  const collegeCols: Col<CollegeRow>[] = [
    { accessorKey: "name", header: "College", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    {
      accessorKey: "university_name",
      header: "University",
      cell: ({ row }) => (
        <span>
          {row.original.university_name} {row.original.is_ksv && <Badge tone="blue">KSV</Badge>}
        </span>
      ),
    },
    { id: "aliases", header: "Aliases (names seen in sheets)", enableSorting: false, cell: ({ row }) => <AliasEditor college={row.original} canManage={canManage} /> },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          {canManage && (
            <Button size="sm" variant="ghost" onClick={() => setCollegeDialog(row.original)}>
              Edit
            </Button>
          )}
          {canRecat && (
            <Button size="sm" variant="ghost" onClick={() => setRecat(row.original)}>
              Recategorise
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Universities & colleges" subtitle="A participant's category comes from their gender and their college's university (KSV or not)." />
      <Card
        title="Universities"
        actions={
          canManage && (
            <Button size="sm" onClick={() => setUniDialog(null)}>
              Add university
            </Button>
          )
        }
      >
        <DataTable data={unis.data} columns={uniCols} loading={unis.isLoading} error={unis.error} onRetry={() => unis.refetch()} empty="No universities yet" />
      </Card>
      <Card
        title="Colleges"
        actions={
          canManage && (
            <Button size="sm" onClick={() => setCollegeDialog(null)} disabled={!unis.data?.length}>
              Add college
            </Button>
          )
        }
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_16rem]">
          <Input aria-label="Search colleges" placeholder="Search name or alias…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select aria-label="Filter by university" value={uniFilter ?? ""} onChange={(e) => setUniFilter(e.target.value ? Number(e.target.value) : null)}>
            <option value="">All universities</option>
            {unis.data?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          data={colleges.data?.items}
          columns={collegeCols}
          loading={colleges.isLoading}
          error={colleges.error}
          onRetry={() => colleges.refetch()}
          empty={dq ? "No college matches" : "No colleges yet"}
        />
        {colleges.data && colleges.data.total > colleges.data.items.length && (
          <p className="mt-2 text-xs text-slate-500">Showing {colleges.data.items.length} of {colleges.data.total}. Refine the search to narrow down.</p>
        )}
      </Card>

      {recatResult && (
        <Card title={`Recategorise result: ${recatResult.college}`} actions={<Button size="sm" variant="ghost" onClick={() => setRecatResult(null)}>Dismiss</Button>}>
          <p className="text-sm">
            {recatResult.moved} participant(s) moved to their new category.
            {recatResult.locked_rounds_not_changed.length > 0 && (
              <span className="text-amber-800">
                {" "}
                {recatResult.locked_rounds_not_changed.length} locked round(s) were not changed; a Super Admin must reopen them first.
              </span>
            )}
          </p>
        </Card>
      )}

      <UniversityDialog open={uniDialog !== undefined} onOpenChange={(o) => !o && setUniDialog(undefined)} uni={uniDialog ?? undefined} />
      <CollegeDialog
        open={collegeDialog !== undefined}
        onOpenChange={(o) => !o && setCollegeDialog(undefined)}
        college={collegeDialog ?? undefined}
        universities={unis.data ?? []}
      />
      <ConfirmDialog
        open={!!recat}
        onOpenChange={(o) => !o && setRecat(null)}
        title={`Recategorise ${recat?.name ?? ""}?`}
        message="Every participant of this college is moved to the category derived from gender and the university's current KSV flag. Affected rounds lose their approvals and must be recalculated. Locked rounds are not changed."
        requireReason
        confirmLabel="Recategorise"
        busy={doRecat.isPending}
        onConfirm={(reason) => recat && doRecat.mutate({ college: recat, reason })}
      />
    </div>
  );
}
