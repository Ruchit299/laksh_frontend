import { zodResolver } from "@hookform/resolvers/zod";
import { useQueries } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";
import { api, ApiError } from "@/api/client";
import { Dialog } from "@/components/overlays";
import { Button, ErrorPanel, Field, Input, Select } from "@/components/ui";
import { useApiMutation } from "@/features/shared/hooks";
import { useColleges } from "@/features/colleges/api";
import type { Enrollment } from "./api";

/** Searchable college picker (server-side search over names and aliases). */
export function CollegePicker({ value, onChange, invalid, id }: { value: number | null; onChange: (id: number | null) => void; invalid?: boolean; id?: string }) {
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDq(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const list = useColleges(dq || undefined, null, 100);
  const items = list.data?.items ?? [];
  return (
    <div className="space-y-1">
      <Input id={id ? `${id}-search` : undefined} aria-label="Search college" placeholder="Type to search colleges…" value={q} onChange={(e) => setQ(e.target.value)} />
      <Select id={id} aria-label="College" invalid={invalid} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">{list.isLoading ? "Loading…" : items.length ? "Choose college…" : "No college matches"}</option>
        {items.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} — {c.university_name}
            {c.is_ksv ? " (KSV)" : ""}
          </option>
        ))}
      </Select>
    </div>
  );
}

const schema = z.object({
  full_name: z.string().trim().min(2, "At least 2 characters").max(120),
  gender: z.enum(["M", "F"], { message: "Choose gender" }),
  college_id: z.number({ message: "Choose a college" }).int().min(1, "Choose a college"),
  dob: z.string().optional(),
  phone: z
    .string()
    .trim()
    .max(32)
    .regex(/^[0-9+\-\s]*$/, "Digits, +, - and spaces only")
    .optional(),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email")]).optional(),
  registration_no: z.string().trim().max(32).optional(),
});
export type ParticipantFormValues = z.infer<typeof schema>;

function DuplicateCandidates({ ids }: { ids: number[] }) {
  const qs = useQueries({ queries: ids.slice(0, 5).map((id) => ({ queryKey: ["participant", id], queryFn: () => api.get<Enrollment>(`/participants/${id}`) })) });
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {qs.map((q, i) => (
        <li key={ids[i]}>
          {q.data ? (
            <Link className="text-brand-700 hover:underline" to={`/participants/${q.data.id}`} target="_blank">
              {q.data.registration_no} · {q.data.full_name} · {q.data.college_name} · {q.data.status}
            </Link>
          ) : (
            `Participant #${ids[i]}`
          )}
        </li>
      ))}
    </ul>
  );
}

export function ParticipantDialog({
  open,
  onOpenChange,
  editionId,
  existing,
  showContact,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editionId: number;
  existing?: Enrollment;
  showContact: boolean;
  onSaved?: (e: Enrollment) => void;
}) {
  const [error, setError] = useState<unknown>(null);
  const [dups, setDups] = useState<number[] | null>(null);
  const { register, handleSubmit, formState, control, reset } = useForm<ParticipantFormValues>({
    resolver: zodResolver(schema),
    values: existing
      ? {
          full_name: existing.full_name,
          gender: existing.gender,
          college_id: existing.college_id,
          dob: existing.dob ?? "",
          phone: existing.phone ?? "",
          email: existing.email ?? "",
          registration_no: existing.registration_no,
        }
      : { full_name: "", gender: undefined as unknown as "M", college_id: 0, dob: "", phone: "", email: "", registration_no: "" },
  });
  const save = useApiMutation(
    (v: ParticipantFormValues & { confirm_duplicate?: boolean }) => {
      const contact = showContact ? { phone: v.phone || null, email: v.email || null } : {};
      if (existing) {
        return api.patch<Enrollment>(`/participants/${existing.id}`, {
          full_name: v.full_name,
          gender: v.gender,
          college_id: v.college_id,
          dob: v.dob || null,
          ...contact,
          row_version: existing.row_version,
        });
      }
      return api.post<Enrollment>("/participants", {
        edition_id: editionId,
        full_name: v.full_name,
        gender: v.gender,
        college_id: v.college_id,
        dob: v.dob || null,
        ...contact,
        registration_no: v.registration_no || null,
        confirm_duplicate: !!v.confirm_duplicate,
      });
    },
    {
      invalidate: [["participants"], ["participant"]],
      silentError: true,
      success: (r) => (existing ? "Participant saved" : `Registered ${r.registration_no}`),
      onSuccess: (r) => {
        setDups(null);
        setError(null);
        if (!existing) reset();
        onOpenChange(false);
        onSaved?.(r);
      },
    },
  );
  const submit = (confirm: boolean) =>
    handleSubmit((v) => {
      setError(null);
      save.mutate(
        { ...v, confirm_duplicate: confirm },
        {
          onError: (e) => {
            const ids = e instanceof ApiError && e.code === "DUPLICATE_PARTICIPANT" ? (e.details as { existing_enrollment_ids?: number[] } | null)?.existing_enrollment_ids : undefined;
            if (ids?.length && !existing) setDups(ids);
            else setError(e);
          },
        },
      );
    });
  const err = formState.errors;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setDups(null);
          setError(null);
        }
        onOpenChange(o);
      }}
      title={existing ? `Edit ${existing.full_name}` : "Register participant"}
      wide
      footer={
        dups ? (
          <>
            <Button variant="secondary" onClick={() => setDups(null)}>
              Go back
            </Button>
            <Button variant="danger" onClick={submit(true)} loading={save.isPending}>
              Register as a different person
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={submit(false)} loading={save.isPending}>
              {existing ? "Save" : "Register"}
            </Button>
          </>
        )
      }
    >
      {dups ? (
        <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">A participant with the same name, college and gender is already registered.</p>
          <p>Check the existing record before registering again. Only continue if this is a different person.</p>
          <DuplicateCandidates ids={dups} />
        </div>
      ) : (
        <form onSubmit={submit(false)} className="grid gap-3 sm:grid-cols-2" noValidate>
          <Field label="Full name" required className="sm:col-span-2" error={err.full_name?.message}>
            <Input autoFocus {...register("full_name")} invalid={!!err.full_name} />
          </Field>
          <Field label="Gender" required error={err.gender?.message}>
            <Select {...register("gender")} invalid={!!err.gender}>
              <option value="">Choose…</option>
              <option value="M">Male</option>
              <option value="F">Female</option>
            </Select>
          </Field>
          <Field label="Date of birth" error={err.dob?.message}>
            <Input type="date" {...register("dob")} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="College" required error={err.college_id?.message} hint="Category is derived from gender and the college's university.">
              <Controller control={control} name="college_id" render={({ field }) => <CollegePicker value={field.value || null} onChange={(v) => field.onChange(v ?? 0)} invalid={!!err.college_id} />} />
            </Field>
          </div>
          {showContact && (
            <>
              <Field label="Phone" error={err.phone?.message}>
                <Input type="tel" {...register("phone")} />
              </Field>
              <Field label="Email" error={err.email?.message}>
                <Input type="email" {...register("email")} />
              </Field>
            </>
          )}
          {!existing && (
            <Field label="Registration number" hint="Leave empty to generate the next number (e.g. L6-0001)" error={err.registration_no?.message}>
              <Input {...register("registration_no")} />
            </Field>
          )}
          {!!error && (
            <div className="sm:col-span-2">
              <ErrorPanel error={error} />
            </div>
          )}
          <button type="submit" hidden />
        </form>
      )}
    </Dialog>
  );
}
