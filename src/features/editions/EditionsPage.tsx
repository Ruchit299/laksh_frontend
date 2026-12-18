import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";
import { api } from "@/api/client";
import { can, useMe } from "@/auth/session";
import { DataTable, type Col } from "@/components/DataTable";
import { ConfirmDialog, Dialog } from "@/components/overlays";
import { Button, Card, ErrorPanel, Field, Input, PageHeader, StatusBadge } from "@/components/ui";
import { useApiMutation } from "@/features/shared/hooks";
import { fmtDate } from "@/lib/format";
import { editionKeys, useEditions, useVenueRows, type Edition, type VenueRow } from "./api";

const editionSchema = z
  .object({
    season_no: z.coerce.number().int().min(1, "1–999").max(999, "1–999"),
    name: z.string().trim().min(2, "At least 2 characters").max(120),
    year: z.coerce.number().int().min(2000, "2000–2100").max(2100, "2000–2100"),
    starts_on: z.string().optional(),
    ends_on: z.string().optional(),
    timezone: z.string().trim().min(1).max(64),
    reg_prefix: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/, "1–8 letters or digits"),
  })
  .refine((v) => !v.starts_on || !v.ends_on || v.ends_on >= v.starts_on, { path: ["ends_on"], message: "End is before start" });
type EditionForm = z.input<typeof editionSchema>;
type EditionValues = z.output<typeof editionSchema>;

function EditionDialog({ open, onOpenChange, edition }: { open: boolean; onOpenChange: (o: boolean) => void; edition?: Edition }) {
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState, reset } = useForm<EditionForm, unknown, EditionValues>({
    resolver: zodResolver(editionSchema),
    values: edition
      ? {
          season_no: edition.season_no,
          name: edition.name,
          year: edition.year,
          starts_on: edition.starts_on ?? "",
          ends_on: edition.ends_on ?? "",
          timezone: edition.timezone,
          reg_prefix: edition.reg_prefix,
        }
      : { season_no: 6, name: "Laksh Season-6", year: new Date().getFullYear(), starts_on: "", ends_on: "", timezone: "Asia/Kolkata", reg_prefix: "L6" },
  });
  const save = useApiMutation(
    (v: EditionValues) => {
      const body = { ...v, starts_on: v.starts_on || null, ends_on: v.ends_on || null };
      if (edition) {
        const { season_no: _s, ...patch } = body;
        void _s;
        return api.patch<Edition>(`/editions/${edition.id}`, { ...patch, row_version: edition.row_version });
      }
      return api.post<Edition>("/editions", body);
    },
    {
      invalidate: [editionKeys.all, ["auth", "me"]],
      success: edition ? "Edition saved" : "Edition created with 4 categories",
      silentError: true,
      onSuccess: () => {
        reset();
        onOpenChange(false);
      },
    },
  );
  const onSubmit = handleSubmit((v) => {
    setError(null);
    save.mutate(v, { onError: setError });
  });
  const err = formState.errors;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={edition ? `Edit ${edition.name}` : "New edition"}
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
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
        <Field label="Season number" required error={err.season_no?.message}>
          <Input type="number" disabled={!!edition} {...register("season_no")} />
        </Field>
        <Field label="Year" required error={err.year?.message}>
          <Input type="number" {...register("year")} />
        </Field>
        <Field label="Name" required className="sm:col-span-2" error={err.name?.message}>
          <Input {...register("name")} />
        </Field>
        <Field label="Starts on" error={err.starts_on?.message}>
          <Input type="date" {...register("starts_on")} />
        </Field>
        <Field label="Ends on" error={err.ends_on?.message}>
          <Input type="date" {...register("ends_on")} />
        </Field>
        <Field label="Registration prefix" hint="Numbers look like L6-0001" error={err.reg_prefix?.message}>
          <Input {...register("reg_prefix")} />
        </Field>
        <Field label="Time zone" error={err.timezone?.message}>
          <Input {...register("timezone")} />
        </Field>
        {!!error && (
          <div className="sm:col-span-2">
            <ErrorPanel error={error} />
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

const ACTIONS: Record<string, Array<{ action: "activate" | "complete" | "archive"; label: string; danger?: boolean; message: string }>> = {
  DRAFT: [
    { action: "activate", label: "Activate", message: "Only one edition can be active at a time." },
    { action: "archive", label: "Archive", danger: true, message: "An archived edition becomes read-only." },
  ],
  ACTIVE: [{ action: "complete", label: "Complete", message: "Mark the edition as completed. It stays editable until archived." }],
  COMPLETED: [
    { action: "activate", label: "Re-activate", message: "Only one edition can be active at a time." },
    { action: "archive", label: "Archive", danger: true, message: "An archived edition becomes read-only." },
  ],
  ARCHIVED: [],
};

function VenueDialog({ open, onOpenChange, venue }: { open: boolean; onOpenChange: (o: boolean) => void; venue?: VenueRow }) {
  const schema = z.object({ name: z.string().trim().min(2, "At least 2 characters").max(120), address: z.string().max(255).optional() });
  const { register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    values: { name: venue?.name ?? "", address: venue?.address ?? "" },
  });
  const save = useApiMutation(
    (v: z.infer<typeof schema>) =>
      venue
        ? api.patch(`/venues/${venue.id}`, { ...v, address: v.address || null, row_version: venue.row_version })
        : api.post("/venues", { ...v, address: v.address || null }),
    { invalidate: [editionKeys.venues, ["venues"]], success: "Venue saved", onSuccess: () => onOpenChange(false) },
  );
  const onSubmit = handleSubmit((v) => save.mutate(v));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={venue ? "Edit venue" : "New venue"}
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
        <Field label="Address" error={formState.errors.address?.message}>
          <Input {...register("address")} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function VenuesCard({ canManage }: { canManage: boolean }) {
  const venues = useVenueRows();
  const [editing, setEditing] = useState<VenueRow | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<VenueRow | null>(null);
  const del = useApiMutation((v: VenueRow) => api.del(`/venues/${v.id}`), {
    invalidate: [editionKeys.venues, ["venues"]],
    success: "Venue removed",
    onSuccess: () => setDeleting(null),
  });
  const cols: Col<VenueRow>[] = [
    { accessorKey: "name", header: "Venue" },
    { accessorKey: "address", header: "Address", cell: (c) => c.getValue() || "—" },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) =>
        canManage && (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(row.original)}>
              Edit
            </Button>
            <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setDeleting(row.original)}>
              Remove
            </Button>
          </div>
        ),
    },
  ];
  return (
    <Card
      title="Venues"
      actions={
        canManage && (
          <Button size="sm" onClick={() => setEditing(null)}>
            Add venue
          </Button>
        )
      }
    >
      <DataTable data={venues.data} columns={cols} loading={venues.isLoading} error={venues.error} onRetry={() => venues.refetch()} empty="No venues yet" />
      <VenueDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} venue={editing ?? undefined} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Remove ${deleting?.name ?? "venue"}?`}
        message="The venue is hidden from new sessions. Existing sessions keep it. Adding it again restores it."
        danger
        confirmLabel="Remove"
        busy={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting)}
      />
    </Card>
  );
}

export default function EditionsPage() {
  const { data: me } = useMe();
  const canManage = can(me, "edition.manage");
  const editions = useEditions();
  const [dialog, setDialog] = useState<Edition | null | undefined>(undefined);
  const [pending, setPending] = useState<{ edition: Edition; action: "activate" | "complete" | "archive"; message: string; danger?: boolean; label: string } | null>(null);
  const transition = useApiMutation(
    (v: { edition: Edition; action: string }) => api.post<Edition>(`/editions/${v.edition.id}/${v.action}`),
    { invalidate: [editionKeys.all, ["auth", "me"]], success: (e: Edition) => `${e.name} is now ${e.status.toLowerCase()}`, onSuccess: () => setPending(null) },
  );

  const cols: Col<Edition>[] = [
    { accessorKey: "season_no", header: "Season" },
    {
      accessorKey: "name",
      header: "Name",
      cell: ({ row }) => (
        <Link className="font-medium text-brand-700 hover:underline" to={`/editions/${row.original.id}/settings`}>
          {row.original.name}
        </Link>
      ),
    },
    { accessorKey: "year", header: "Year" },
    { accessorKey: "status", header: "Status", cell: (c) => <StatusBadge status={c.getValue() as string} /> },
    { id: "dates", header: "Dates", cell: ({ row }) => `${fmtDate(row.original.starts_on)} – ${fmtDate(row.original.ends_on)}` },
    { accessorKey: "enrollment_count", header: "Participants" },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) => {
        const e = row.original;
        return (
          <div className="flex flex-wrap justify-end gap-1">
            {canManage && e.status !== "ARCHIVED" && (
              <Button size="sm" variant="ghost" onClick={() => setDialog(e)}>
                Edit
              </Button>
            )}
            {canManage &&
              ACTIONS[e.status]?.map((a) => (
                <Button key={a.action} size="sm" variant={a.danger ? "ghost" : "secondary"} className={a.danger ? "text-red-700" : undefined} onClick={() => setPending({ edition: e, ...a })}>
                  {a.label}
                </Button>
              ))}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Editions & venues"
        subtitle="Each season is an edition with its own 4 categories, rounds and participants."
        actions={canManage && <Button onClick={() => setDialog(null)}>New edition</Button>}
      />
      <DataTable data={editions.data} columns={cols} loading={editions.isLoading} error={editions.error} onRetry={() => editions.refetch()} empty="No editions yet. Create Laksh Season-6 to start." />
      <VenuesCard canManage={canManage} />
      <EditionDialog open={dialog !== undefined} onOpenChange={(o) => !o && setDialog(undefined)} edition={dialog ?? undefined} />
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending ? `${pending.label} ${pending.edition.name}?` : ""}
        message={pending?.message}
        danger={pending?.danger}
        confirmLabel={pending?.label}
        busy={transition.isPending}
        onConfirm={() => pending && transition.mutate({ edition: pending.edition, action: pending.action })}
      />
    </div>
  );
}
