import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Paged } from "@/api/client";
import { can, useEditionId, useMe } from "@/auth/session";
import { DataTable, type Col } from "@/components/DataTable";
import { Drawer } from "@/components/overlays";
import { Badge, Button, Card, Checkbox, cx, Field, Input, PageHeader, Pagination, Select } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";

export interface AuditRow {
  id: number;
  edition_id: number | null;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  request_id: string | null;
  ip: string | null;
  created_at: string;
}

const PAGE_SIZE = 50;
const ENTITIES = [
  "user", "edition", "category", "venue", "university", "college", "college_alias", "participant", "enrollment", "round", "task",
  "scoring_profile", "penalty_rule", "penalty_type", "penalty_alias", "test_session", "result_cell", "penalty_event", "remark",
  "import_batch", "file", "storage", "app_settings", "round_participant", "qualification",
];

type Diff = { key: string; before: unknown; after: unknown; changed: boolean };

/** Flat key-level diff of two audit snapshots (objects); non-objects are compared as a single value. */
export function diffSnapshots(before: unknown, after: unknown): Diff[] {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  if (!isObj(before) && !isObj(after)) {
    return [{ key: "(value)", before, after, changed: JSON.stringify(before) !== JSON.stringify(after) }];
  }
  const b = isObj(before) ? before : {};
  const a = isObj(after) ? after : {};
  const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)])).sort();
  return keys.map((k) => ({ key: k, before: b[k], after: a[k], changed: JSON.stringify(b[k]) !== JSON.stringify(a[k]) }));
}

const show = (v: unknown) => (v === undefined ? "—" : v === null ? "null" : typeof v === "object" ? JSON.stringify(v) : String(v));

function AuditDetail({ row, onClose }: { row: AuditRow; onClose: () => void }) {
  const [onlyChanged, setOnlyChanged] = useState(true);
  const diffs = diffSnapshots(row.before, row.after);
  const shown = onlyChanged && row.before != null && row.after != null ? diffs.filter((d) => d.changed) : diffs;
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} title={`${row.action} · ${row.entity}${row.entity_id ? ` #${row.entity_id}` : ""}`}>
      <dl className="mb-4 grid grid-cols-2 gap-2 text-sm">
        <dt className="text-slate-500">When</dt>
        <dd>{fmtDateTime(row.created_at)}</dd>
        <dt className="text-slate-500">Who</dt>
        <dd>{row.actor_name ?? (row.actor_id ? `User #${row.actor_id}` : "System")}</dd>
        <dt className="text-slate-500">Reason</dt>
        <dd>{row.reason ?? "—"}</dd>
        <dt className="text-slate-500">Request</dt>
        <dd className="font-mono text-xs">{row.request_id ?? "—"}</dd>
        <dt className="text-slate-500">IP</dt>
        <dd>{row.ip ?? "—"}</dd>
      </dl>
      {row.before == null && row.after == null ? (
        <p className="text-sm text-slate-500">No snapshot recorded (history tables hold the details for results, penalties and remarks).</p>
      ) : (
        <>
          {row.before != null && row.after != null && (
            <Checkbox label="Only changed fields" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
          )}
          <table className="mt-2 w-full table-fixed text-xs" aria-label="Changes">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="w-1/4 py-1">Field</th>
                <th className="w-3/8 py-1">Before</th>
                <th className="w-3/8 py-1">After</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.key} data-changed={d.changed || undefined} className={cx("border-t border-slate-100 align-top", d.changed && "bg-amber-50")}>
                  <td className="py-1 pr-2 font-medium">{d.key}</td>
                  <td className={cx("break-all py-1 pr-2 font-mono", d.changed && "text-red-700")}>{show(d.before)}</td>
                  <td className={cx("break-all py-1 font-mono", d.changed && "text-emerald-700")}>{show(d.after)}</td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-2 text-slate-500">
                    No field changed.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}
    </Drawer>
  );
}

interface Filters {
  entity: string;
  entity_id: string;
  actor: string;
  action: string;
  from: string;
  to: string;
  thisEdition: boolean;
}

const EMPTY: Filters = { entity: "", entity_id: "", actor: "", action: "", from: "", to: "", thisEdition: true };

export default function AuditPage() {
  const { data: me } = useMe();
  const editionId = useEditionId();
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [f, setF] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<AuditRow | null>(null);
  const canUsers = can(me, "users.manage");
  const users = useQuery({
    queryKey: ["users", "picker"],
    queryFn: () => api.get<Paged<{ id: number; full_name: string; email: string }>>("/users", { page_size: 500 }),
    enabled: canUsers,
    staleTime: 300_000,
  });
  const q = useQuery({
    queryKey: ["audit", f, editionId, page],
    queryFn: () =>
      api.get<Paged<AuditRow>>("/audit", {
        entity: f.entity,
        entity_id: f.entity_id,
        actor: f.actor,
        action: f.action.toUpperCase(),
        from: f.from ? new Date(f.from).toISOString().slice(0, 19) : undefined,
        to: f.to ? new Date(f.to).toISOString().slice(0, 19) : undefined,
        edition_id: f.thisEdition ? editionId : undefined,
        page,
        page_size: PAGE_SIZE,
      }),
    placeholderData: (p) => p,
  });
  const set = (k: keyof Filters, v: string | boolean) => setDraft((d) => ({ ...d, [k]: v }));
  const columns: Col<AuditRow>[] = [
    { accessorKey: "created_at", header: "Time", cell: (c) => <span className="whitespace-nowrap">{fmtDateTime(c.row.original.created_at)}</span> },
    { id: "actor", header: "Actor", accessorFn: (r) => r.actor_name ?? (r.actor_id ? `#${r.actor_id}` : "System") },
    { accessorKey: "action", header: "Action", cell: (c) => <Badge tone="blue">{c.row.original.action}</Badge> },
    { id: "entity", header: "Entity", accessorFn: (r) => `${r.entity}${r.entity_id ? ` #${r.entity_id}` : ""}` },
    { accessorKey: "reason", header: "Reason", cell: (c) => <span className="line-clamp-2 max-w-xs">{c.row.original.reason ?? ""}</span> },
  ];
  return (
    <div>
      <PageHeader title="Audit history" subtitle="Every important change: who, when, what and why" />
      <Card bodyClassName="space-y-3">
        <form
          className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            setF(draft);
            setPage(1);
          }}
        >
          <Field label="Entity">
            <Select value={draft.entity} onChange={(e) => set("entity", e.target.value)}>
              <option value="">Any</option>
              {ENTITIES.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Entity id">
            <Input value={draft.entity_id} onChange={(e) => set("entity_id", e.target.value)} />
          </Field>
          <Field label="Actor">
            {canUsers ? (
              <Select value={draft.actor} onChange={(e) => set("actor", e.target.value)}>
                <option value="">Anyone</option>
                {(users.data?.items ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </Select>
            ) : (
              <Input inputMode="numeric" placeholder="User id" value={draft.actor} onChange={(e) => set("actor", e.target.value.replace(/\D/g, ""))} />
            )}
          </Field>
          <Field label="Action">
            <Input placeholder="e.g. UPDATE, LOGIN, PURGE" value={draft.action} onChange={(e) => set("action", e.target.value)} />
          </Field>
          <Field label="From">
            <Input type="datetime-local" value={draft.from} onChange={(e) => set("from", e.target.value)} />
          </Field>
          <Field label="To">
            <Input type="datetime-local" value={draft.to} onChange={(e) => set("to", e.target.value)} />
          </Field>
          <div className="flex items-end">
            <Checkbox label="Current edition only" checked={draft.thisEdition} onChange={(e) => set("thisEdition", e.target.checked)} />
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit">Apply</Button>
            <Button
              variant="ghost"
              onClick={() => {
                setDraft(EMPTY);
                setF(EMPTY);
                setPage(1);
              }}
            >
              Clear
            </Button>
          </div>
        </form>
        <DataTable data={q.data?.items} columns={columns} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} onRowClick={setOpen} getRowId={(r) => String(r.id)} empty="No audit entries match" />
        {q.data && <Pagination page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={setPage} />}
      </Card>
      {open && <AuditDetail row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
