import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router";
import { z } from "zod";
import { api } from "@/api/client";
import { can, useEditionStore, useMe } from "@/auth/session";
import { Button, Card, ErrorPanel, Field, Input, Loading, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { useApiMutation } from "@/features/shared/hooks";
import { editionKeys, useEdition, useEditionCategories, type Category, type Edition } from "./api";

const schema = z
  .object({
    name: z.string().trim().min(2, "At least 2 characters").max(120),
    year: z.coerce.number().int().min(2000).max(2100),
    starts_on: z.string().optional(),
    ends_on: z.string().optional(),
    timezone: z.string().trim().min(1).max(64),
    reg_prefix: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/, "1–8 letters or digits"),
  })
  .refine((v) => !v.starts_on || !v.ends_on || v.ends_on >= v.starts_on, { path: ["ends_on"], message: "End is before start" });
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

function DetailsForm({ edition, readOnly }: { edition: Edition; readOnly: boolean }) {
  const [error, setError] = useState<unknown>(null);
  const { register, handleSubmit, formState } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    values: {
      name: edition.name,
      year: edition.year,
      starts_on: edition.starts_on ?? "",
      ends_on: edition.ends_on ?? "",
      timezone: edition.timezone,
      reg_prefix: edition.reg_prefix,
    },
  });
  const save = useApiMutation(
    (v: FormOut) => api.patch<Edition>(`/editions/${edition.id}`, { ...v, starts_on: v.starts_on || null, ends_on: v.ends_on || null, row_version: edition.row_version }),
    { invalidate: [editionKeys.all, editionKeys.one(edition.id), ["auth", "me"]], success: "Edition saved", silentError: true },
  );
  const onSubmit = handleSubmit((v) => {
    setError(null);
    save.mutate(v, { onError: setError });
  });
  const e = formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
      <fieldset disabled={readOnly} className="contents">
        <Field label="Name" required className="sm:col-span-2" error={e.name?.message}>
          <Input {...register("name")} />
        </Field>
        <Field label="Year" error={e.year?.message}>
          <Input type="number" {...register("year")} />
        </Field>
        <Field label="Registration prefix" hint={`Next numbers look like ${edition.reg_prefix}-0001`} error={e.reg_prefix?.message}>
          <Input {...register("reg_prefix")} />
        </Field>
        <Field label="Starts on" error={e.starts_on?.message}>
          <Input type="date" {...register("starts_on")} />
        </Field>
        <Field label="Ends on" error={e.ends_on?.message}>
          <Input type="date" {...register("ends_on")} />
        </Field>
        <Field label="Time zone" error={e.timezone?.message}>
          <Input {...register("timezone")} />
        </Field>
      </fieldset>
      {!!error && (
        <div className="sm:col-span-2">
          <ErrorPanel error={error} />
        </div>
      )}
      {!readOnly && (
        <div className="sm:col-span-2">
          <Button type="submit" loading={save.isPending}>
            Save details
          </Button>
        </div>
      )}
    </form>
  );
}

function CategoriesEditor({ edition, readOnly }: { edition: Edition; readOnly: boolean }) {
  const cats = useEditionCategories(edition.id);
  const [rows, setRows] = useState<Category[]>([]);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (cats.data) setRows(cats.data);
  }, [cats.data]);
  const save = useApiMutation(
    (list: Category[]) => api.put<Category[]>(`/editions/${edition.id}/categories`, { categories: list.map((c) => ({ id: c.id, name: c.name, sort_order: c.sort_order })) }),
    { invalidate: [editionKeys.categories(edition.id), ["auth", "me"]], success: "Categories saved", silentError: true },
  );
  if (cats.isLoading) return <Loading />;
  if (cats.error) return <ErrorPanel error={cats.error} onRetry={() => cats.refetch()} />;
  const frozen = edition.enrollment_count > 0;
  const invalid = rows.some((r) => r.name.trim().length < 2);
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Every participant is placed in one of these 4 categories from their gender and their college's university. Categories are ranked
        independently.{" "}
        {frozen && <strong>Gender and affiliation are fixed because participants are registered.</strong>}
      </p>
      <Table>
        <thead>
          <tr>
            <Th>Code</Th>
            <Th>Name</Th>
            <Th>Gender</Th>
            <Th>Affiliation</Th>
            <Th>Order</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((c, i) => (
            <tr key={c.id}>
              <Td className="font-mono text-xs">{c.code}</Td>
              <Td>
                <Input
                  aria-label={`Name of ${c.code}`}
                  value={c.name}
                  disabled={readOnly}
                  invalid={c.name.trim().length < 2}
                  onChange={(e) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                />
              </Td>
              <Td>{c.gender === "M" ? "Male" : "Female"}</Td>
              <Td>{c.affiliation === "KSV" ? "KSV" : "Non-KSV"}</Td>
              <Td className="w-24">
                <Input
                  aria-label={`Order of ${c.code}`}
                  type="number"
                  value={c.sort_order}
                  disabled={readOnly}
                  onChange={(e) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, sort_order: Number(e.target.value) } : r)))}
                />
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {!!error && <ErrorPanel error={error} />}
      {!readOnly && (
        <Button
          disabled={invalid}
          loading={save.isPending}
          onClick={() => {
            setError(null);
            save.mutate(rows, { onError: setError });
          }}
        >
          Save categories
        </Button>
      )}
    </div>
  );
}

export default function EditionSettingsPage() {
  const id = Number(useParams().id);
  const { data: me } = useMe();
  const setEdition = useEditionStore((s) => s.setEdition);
  const ed = useEdition(id);
  if (ed.isLoading) return <Loading />;
  if (ed.error || !ed.data) return <ErrorPanel error={ed.error ?? new Error("Edition not found")} onRetry={() => ed.refetch()} />;
  const edition = ed.data;
  const readOnly = !can(me, "edition.manage") || edition.status === "ARCHIVED";
  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {edition.name} <StatusBadge status={edition.status} />
          </span>
        }
        subtitle={`Season ${edition.season_no} · ${edition.enrollment_count} participants`}
        actions={
          <>
            <Link to="/editions" className="text-sm text-brand-700 hover:underline">
              ← All editions
            </Link>
            <Button variant="secondary" size="sm" onClick={() => setEdition(edition.id)}>
              Work in this edition
            </Button>
          </>
        }
      />
      {edition.status === "ARCHIVED" && <p className="rounded-md bg-violet-50 p-3 text-sm text-violet-900">This edition is archived and read-only.</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Details">
          <DetailsForm edition={edition} readOnly={readOnly} />
        </Card>
        <Card title="Quick links">
          <ul className="space-y-2 text-sm">
            <li>
              <Link className="text-brand-700 hover:underline" to="/rounds" onClick={() => setEdition(edition.id)}>
                Rounds, tasks and scoring setup
              </Link>
            </li>
            <li>
              <Link className="text-brand-700 hover:underline" to="/participants" onClick={() => setEdition(edition.id)}>
                Participants and ID cards
              </Link>
            </li>
            <li>
              <Link className="text-brand-700 hover:underline" to="/colleges">
                Universities and colleges
              </Link>
            </li>
            <li>
              <Link className="text-brand-700 hover:underline" to="/penalties" onClick={() => setEdition(edition.id)}>
                Penalty catalogue
              </Link>
            </li>
          </ul>
        </Card>
      </div>
      <Card title="Categories">
        <CategoriesEditor edition={edition} readOnly={readOnly} />
      </Card>
    </div>
  );
}
