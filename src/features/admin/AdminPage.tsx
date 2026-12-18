import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { api, downloadFile, errorMessage } from "@/api/client";
import { can, useEditionId, useMe } from "@/auth/session";
import { Tabs, toast } from "@/components/overlays";
import { Badge, Button, Card, cx, ErrorPanel, Field, Input, Loading, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { useApiMutation } from "@/features/shared/hooks";
import { fmtBytes, fmtDateTime, pct, titleCase } from "@/lib/format";

/* ------------------------------------------------------------------ types */
type SchemaEntry = { type: "int" | "str"; min?: number; max?: number; max_len?: number; default: unknown };
interface SettingsResp {
  values: Record<string, unknown>;
  schema: Record<string, SchemaEntry>;
}
interface Usage {
  used_bytes: number;
  quota_bytes: number;
  ratio: number;
  warning_level: number | null;
  soft_deleted_bytes: number;
  by_kind: Array<{ kind: string; count: number; bytes: number }>;
  uploads_blocked: boolean;
}
interface StorageHealth {
  status: string;
  breaker: string;
  provider: string;
  bucket: string;
  last_error: string | null;
}
interface Reconcile {
  objects: number;
  physical_bytes: number;
  tracked_bytes: number;
  orphans: string[];
  orphan_count: number;
  missing: Array<{ file_id: string; storage_key: string }>;
  missing_count: number;
  checked_at: string;
}

/* ------------------------------------------------------------------ settings */
export function validateSetting(key: string, spec: SchemaEntry, raw: string): { value?: unknown; error?: string } {
  if (spec.type === "int") {
    if (!/^-?\d+$/.test(raw.trim())) return { error: `${titleCase(key)} must be a whole number` };
    const n = Number(raw);
    if ((spec.min !== undefined && n < spec.min) || (spec.max !== undefined && n > spec.max))
      return { error: `${titleCase(key)} must be between ${spec.min} and ${spec.max}` };
    return { value: n };
  }
  if (spec.max_len !== undefined && raw.length > spec.max_len) return { error: `${titleCase(key)} must be at most ${spec.max_len} characters` };
  return { value: raw };
}

function SettingsTab() {
  const q = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api.get<SettingsResp>("/admin/settings") });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (q.data) setDraft(Object.fromEntries(Object.entries(q.data.values).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)])));
  }, [q.data]);
  const save = useApiMutation((values: Record<string, unknown>) => api.put<SettingsResp>("/admin/settings", { values }), {
    invalidate: [["admin", "settings"]],
    success: "Settings saved",
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => q.refetch()} />;
  const schema = q.data!.schema;
  const submit = () => {
    const values: Record<string, unknown> = {};
    const errs: Record<string, string> = {};
    for (const [k, spec] of Object.entries(schema)) {
      const r = validateSetting(k, spec, draft[k] ?? "");
      if (r.error) errs[k] = r.error;
      else if (r.value !== q.data!.values[k]) values[k] = r.value;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (!Object.keys(values).length) {
      toast.info("Nothing changed");
      return;
    }
    save.mutate(values);
  };
  return (
    <Card title="Application settings">
      <form
        className="grid max-w-2xl gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        noValidate
      >
        {Object.entries(schema).map(([k, spec]) => (
          <Field
            key={k}
            label={titleCase(k)}
            error={errors[k]}
            hint={spec.type === "int" ? `Whole number ${spec.min}–${spec.max}` : `Text, up to ${spec.max_len} characters`}
          >
            <Input
              type={spec.type === "int" ? "number" : "text"}
              inputMode={spec.type === "int" ? "numeric" : undefined}
              value={draft[k] ?? ""}
              invalid={!!errors[k]}
              onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
            />
          </Field>
        ))}
        <div>
          <Button type="submit" loading={save.isPending}>
            Save settings
          </Button>
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ storage */
function UsageBar({ ratio }: { ratio: number }) {
  const w = Math.min(100, ratio * 100);
  const tone = ratio >= 0.95 ? "bg-red-600" : ratio >= 0.85 ? "bg-orange-500" : ratio >= 0.7 ? "bg-amber-400" : "bg-emerald-500";
  return (
    <div className="relative h-4 w-full overflow-hidden rounded bg-slate-200" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(w)} aria-label="Storage used">
      <div className={cx("h-full", tone)} style={{ width: `${w}%` }} />
      {[70, 85, 95].map((t) => (
        <span key={t} className="absolute top-0 h-full w-px bg-slate-700/50" style={{ left: `${t}%` }} title={`${t}% threshold`} />
      ))}
    </div>
  );
}

const RECOVERY_STEPS = [
  "The admin banner shows \"Document storage unavailable\". Entry, review, ranking and approval keep working.",
  "A Super Admin opens the Supabase dashboard and restores the paused project.",
  "Wait until Storage health below shows OK (use \"Check now\").",
  "Run reconciliation and review orphans and missing objects.",
  "Ask operators to retry photos still waiting on their devices.",
];

function StorageTab() {
  const usage = useQuery({ queryKey: ["admin", "storage", "usage"], queryFn: () => api.get<Usage>("/admin/storage/usage") });
  const health = useQuery({ queryKey: ["admin", "storage", "health"], queryFn: () => api.get<StorageHealth>("/admin/storage/health") });
  const [rec, setRec] = useState<Reconcile | null>(null);
  const reconcile = useApiMutation(() => api.post<Reconcile>("/admin/storage/reconcile"), {
    onSuccess: (r) => setRec(r),
    success: "Reconciliation finished",
  });
  const [done, setDone] = useState<boolean[]>(RECOVERY_STEPS.map(() => false));
  return (
    <div className="space-y-4">
      <Card title="Usage">
        {usage.isLoading ? (
          <Loading />
        ) : usage.error ? (
          <ErrorPanel error={usage.error} onRetry={() => usage.refetch()} />
        ) : (
          usage.data && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Used (incl. soft-deleted)" value={fmtBytes(usage.data.used_bytes)} hint={`of ${fmtBytes(usage.data.quota_bytes)}`} />
                <Stat label="Used %" value={pct(usage.data.ratio)} tone={usage.data.ratio >= 0.85 ? "red" : usage.data.ratio >= 0.7 ? "amber" : undefined} />
                <Stat label="Soft-deleted, not purged" value={fmtBytes(usage.data.soft_deleted_bytes)} />
                <Stat label="Photo uploads" value={usage.data.uploads_blocked ? "Paused" : "Allowed"} tone={usage.data.uploads_blocked ? "red" : undefined} />
              </div>
              <UsageBar ratio={usage.data.ratio} />
              {usage.data.warning_level && (
                <p className="text-sm text-amber-800">
                  Usage passed the {Math.round(usage.data.warning_level * 100)}% warning level.
                  {usage.data.uploads_blocked ? " Photo and attachment uploads are paused at 95%; result entry is unaffected." : " Purge files that are no longer needed."}
                </p>
              )}
              <Table>
                <thead>
                  <tr>
                    <Th>Kind</Th>
                    <Th>Files</Th>
                    <Th>Size</Th>
                  </tr>
                </thead>
                <tbody>
                  {usage.data.by_kind.map((k) => (
                    <tr key={k.kind}>
                      <Td>{titleCase(k.kind)}</Td>
                      <Td className="tabular">{k.count}</Td>
                      <Td className="tabular">{fmtBytes(k.bytes)}</Td>
                    </tr>
                  ))}
                  {usage.data.by_kind.length === 0 && (
                    <tr>
                      <Td colSpan={3} className="text-slate-500">
                        No files stored yet
                      </Td>
                    </tr>
                  )}
                </tbody>
              </Table>
            </div>
          )
        )}
      </Card>
      <Card
        title="Storage health"
        actions={
          <Button size="sm" variant="secondary" loading={health.isFetching} onClick={() => health.refetch()}>
            Check now
          </Button>
        }
      >
        {health.error ? (
          <ErrorPanel error={health.error} />
        ) : health.data ? (
          <dl className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <div>
              <dt className="text-slate-500">Status</dt>
              <dd>
                <Badge tone={health.data.status === "ok" ? "green" : "red"}>{health.data.status}</Badge>
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Circuit breaker</dt>
              <dd>{health.data.breaker}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Provider / bucket</dt>
              <dd>
                {health.data.provider} / {health.data.bucket}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Last error</dt>
              <dd>{health.data.last_error ?? "—"}</dd>
            </div>
          </dl>
        ) : (
          <Loading />
        )}
      </Card>
      <Card
        title="Reconciliation"
        actions={
          <Button size="sm" loading={reconcile.isPending} onClick={() => reconcile.mutate(undefined)}>
            Run reconciliation
          </Button>
        }
      >
        <p className="mb-3 text-sm text-slate-600">Walks the bucket and compares it with the file records: finds orphan objects (in storage, no record) and missing objects (record, no object). The result is recorded in the audit history.</p>
        {rec && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Objects" value={rec.objects} />
              <Stat label="Physical size" value={fmtBytes(rec.physical_bytes)} hint={`tracked ${fmtBytes(rec.tracked_bytes)}`} />
              <Stat label="Orphans" value={rec.orphan_count} tone={rec.orphan_count ? "amber" : undefined} />
              <Stat label="Missing" value={rec.missing_count} tone={rec.missing_count ? "red" : undefined} />
            </div>
            <p className="text-xs text-slate-500">Checked {fmtDateTime(rec.checked_at)}</p>
            {rec.orphans.length > 0 && (
              <details>
                <summary className="cursor-pointer font-medium">Orphan objects ({rec.orphan_count})</summary>
                <ul className="mt-1 max-h-48 overflow-y-auto font-mono text-xs">
                  {rec.orphans.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
              </details>
            )}
            {rec.missing.length > 0 && (
              <details open>
                <summary className="cursor-pointer font-medium text-red-700">Missing objects ({rec.missing_count})</summary>
                <ul className="mt-1 max-h-48 overflow-y-auto font-mono text-xs">
                  {rec.missing.map((m) => (
                    <li key={m.file_id}>
                      {m.file_id} — {m.storage_key}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </Card>
      <Card title="Recovery if the Supabase project pauses">
        <ol className="space-y-2 text-sm">
          {RECOVERY_STEPS.map((s, i) => (
            <li key={i} className="flex items-start gap-2">
              <input
                type="checkbox"
                aria-label={`Step ${i + 1} done`}
                className="mt-0.5 h-4 w-4"
                checked={done[i]}
                onChange={(e) => setDone((d) => d.map((x, j) => (j === i ? e.target.checked : x)))}
              />
              <span className={done[i] ? "text-slate-400 line-through" : ""}>
                {i + 1}. {s}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-slate-500">Rehearse this drill once before the event.</p>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ backup */
function BackupTab() {
  const editionId = useEditionId();
  const { data: me } = useMe();
  const [busy, setBusy] = useState(false);
  const edition = me?.editions.find((e) => e.id === editionId);
  return (
    <Card title="Full edition export">
      <div className="space-y-3 text-sm">
        <p>Downloads every table of the selected edition, including all result versions, penalty and remark revisions and the audit history, as one Excel workbook (one sheet per table).</p>
        <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-900">
          The export contains personal data (names, contact details). Store it securely and delete copies you no longer need.
        </p>
        <p>Recommended: before every release and after every round lock.</p>
        <Button
          disabled={!editionId}
          loading={busy}
          onClick={async () => {
            if (!editionId) return;
            setBusy(true);
            try {
              await downloadFile(`/editions/${editionId}/export.xlsx`, undefined, `laksh-edition-${editionId}-export.xlsx`);
              toast.success("Export downloaded");
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Download export {edition ? `for ${edition.name}` : ""}
        </Button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ health */
function HealthTab() {
  const q = useQuery({
    queryKey: ["health", "ready", "admin"],
    queryFn: () => api.get<{ status: string; database: string; storage: string }>("/health/ready"),
    refetchInterval: 30_000,
  });
  const live = useQuery({ queryKey: ["health", "live"], queryFn: () => api.get<{ status: string }>("/health") });
  return (
    <Card
      title="System health"
      actions={
        <Button size="sm" variant="secondary" loading={q.isFetching} onClick={() => q.refetch()}>
          Refresh
        </Button>
      }
    >
      {q.error ? (
        <ErrorPanel error={q.error} />
      ) : !q.data ? (
        <Loading />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="API" value={live.data?.status === "ok" ? "OK" : "…"} />
          <Stat label="Database (TiDB)" value={q.data.database === "ok" ? "OK" : "Unavailable"} tone={q.data.database === "ok" ? undefined : "red"} />
          <Stat label="Document storage" value={q.data.storage === "ok" ? "OK" : "Unavailable"} tone={q.data.storage === "ok" ? undefined : "red"} hint="Scoring never depends on storage" />
        </div>
      )}
    </Card>
  );
}

export default function AdminPage() {
  const { data: me } = useMe();
  const tabs = useMemo(
    () =>
      [
        can(me, "admin.settings") && { value: "settings", label: "Settings" },
        can(me, "admin.storage") && { value: "storage", label: "Storage" },
        can(me, "admin.backup") && { value: "backup", label: "Backup" },
        { value: "health", label: "Health" },
      ].filter(Boolean) as Array<{ value: string; label: string }>,
    [me],
  );
  const [tab, setTab] = useState(tabs[0]?.value ?? "health");
  return (
    <div>
      <PageHeader title="Administration" subtitle="Settings, document storage, backups and system health" />
      <Tabs value={tab} onValueChange={setTab} tabs={tabs} />
      {tab === "settings" && <SettingsTab />}
      {tab === "storage" && <StorageTab />}
      {tab === "backup" && <BackupTab />}
      {tab === "health" && <HealthTab />}
    </div>
  );
}
