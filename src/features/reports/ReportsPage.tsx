import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, ApiError, downloadFile, errorMessage, type Paged } from "@/api/client";
import { can, useCategories, useEditionId, useMe } from "@/auth/session";
import { toast } from "@/components/overlays";
import { Button, Card, EmptyState, Field, Input, PageHeader, Select } from "@/components/ui";
import { useRounds } from "@/features/shared/hooks";

type Filter = "round" | "category" | "college" | "enrollment" | "batch";

export interface ReportDef {
  type: string;
  title: string;
  description: string;
  required: Filter[];
  optional: Filter[];
}

export const REPORTS: ReportDef[] = [
  { type: "participants", title: "Category participant list", description: "Registered participants per category with college and registration number.", required: [], optional: ["category", "college"] },
  { type: "round-results", title: "Round results", description: "Every participant's task values, penalties per unit and final result for a round.", required: ["round"], optional: ["category"] },
  { type: "penalties", title: "Penalty report", description: "All penalties with their revision history, who proposed and who decided.", required: ["round"], optional: ["category"] },
  { type: "qualified", title: "Qualified list", description: "Participants qualified for the next round, per category.", required: ["round"], optional: ["category"] },
  { type: "merit", title: "Merit list", description: "Final ranked merit list per category.", required: ["round"], optional: ["category"] },
  { type: "participant-history", title: "Participant history", description: "One participant's results, penalties and ranks across all rounds.", required: ["enrollment"], optional: [] },
  { type: "college-summary", title: "College summary", description: "Participation and qualification counts grouped by college.", required: [], optional: ["round", "college"] },
  { type: "task-stats", title: "Task statistics", description: "Mean, median, best and spread per task and category.", required: ["round"], optional: ["category"] },
  { type: "import-errors", title: "Import error report", description: "Rows with errors or warnings from one Excel import.", required: ["batch"], optional: [] },
];

interface CollegeLite {
  id: number;
  name: string;
}
interface EnrollmentLite {
  id: number;
  full_name: string;
  registration_no: string;
  college_name: string | null;
}
interface BatchLite {
  id: number;
  kind: string;
  file_name?: string | null;
  status: string;
}

export function reportErrorText(e: unknown): string {
  if (e instanceof ApiError && e.code === "CALC_STALE")
    return "Results changed since the last calculation. Recalculate the round on the Rankings page (or ask a coordinator/coach), then download again.";
  if (e instanceof ApiError && e.code === "VALIDATION_FAILED") return `Missing filter: ${e.message}`;
  return errorMessage(e);
}

function EnrollmentPicker({ editionId, value, onChange }: { editionId: number; value: EnrollmentLite | null; onChange: (e: EnrollmentLite | null) => void }) {
  const [q, setQ] = useState("");
  const res = useQuery({
    queryKey: ["participants", "report-pick", editionId, q],
    queryFn: () => api.get<Paged<EnrollmentLite>>("/participants", { edition_id: editionId, q, page_size: 10 }),
    enabled: q.trim().length >= 2,
  });
  if (value)
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
        <span>
          {value.full_name} · {value.registration_no}
        </span>
        <button className="text-xs text-brand-700 hover:underline" onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    );
  return (
    <div className="relative">
      <Input placeholder="Type name or registration no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search participant" />
      {q.trim().length >= 2 && (
        <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg">
          {res.isLoading && <li className="px-3 py-2 text-sm text-slate-500">Searching…</li>}
          {res.data?.items.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No match</li>}
          {res.data?.items.map((p) => (
            <li key={p.id}>
              <button className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => onChange(p)}>
                {p.full_name} <span className="text-slate-500">· {p.registration_no} · {p.college_name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReportCard({ def, editionId }: { def: ReportDef; editionId: number }) {
  const rounds = useRounds(editionId);
  const categories = useCategories(editionId);
  const filters = [...def.required, ...def.optional];
  const colleges = useQuery({
    queryKey: ["colleges", "all"],
    queryFn: () => api.get<Paged<CollegeLite>>("/colleges", { page_size: 500 }),
    enabled: filters.includes("college"),
  });
  const batches = useQuery({
    queryKey: ["imports", editionId, "report-pick"],
    queryFn: () => api.get<Paged<BatchLite>>("/imports", { edition_id: editionId, page_size: 100 }),
    enabled: filters.includes("batch"),
  });
  const [roundId, setRoundId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [enrollment, setEnrollment] = useState<EnrollmentLite | null>(null);
  const [busy, setBusy] = useState<"" | "xlsx" | "pdf">("");
  const [error, setError] = useState<string | null>(null);

  const values: Record<Filter, string> = { round: roundId, category: categoryId, college: collegeId, batch: batchId, enrollment: enrollment ? String(enrollment.id) : "" };
  const missing = def.required.filter((f) => !values[f]);

  const download = async (fmt: "xlsx" | "pdf") => {
    setBusy(fmt);
    setError(null);
    try {
      await downloadFile(
        `/reports/${def.type}.${fmt}`,
        {
          edition_id: editionId,
          round_id: roundId || undefined,
          category_id: categoryId || undefined,
          college_id: collegeId || undefined,
          enrollment_id: enrollment?.id,
          batch_id: batchId || undefined,
        },
        `${def.type}.${fmt}`,
      );
    } catch (e) {
      setError(reportErrorText(e));
    } finally {
      setBusy("");
    }
  };

  const label = (f: Filter) => `${{ round: "Round", category: "Category", college: "College", enrollment: "Participant", batch: "Import batch" }[f]}${def.required.includes(f) ? "" : " (optional)"}`;

  return (
    <Card title={def.title}>
      <p className="text-sm text-slate-600">{def.description}</p>
      <p className="mt-1 text-xs text-slate-500">Values are shown with their units; penalties are listed per unit (seconds, points, %), never mixed.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {filters.includes("round") && (
          <Field label={label("round")} required={def.required.includes("round")}>
            <Select value={roundId} onChange={(e) => setRoundId(e.target.value)}>
              <option value="">{def.required.includes("round") ? "Choose a round…" : "All rounds"}</option>
              {(rounds.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.seq}. {r.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {filters.includes("category") && (
          <Field label={label("category")}>
            <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {filters.includes("college") && (
          <Field label={label("college")}>
            <Select value={collegeId} onChange={(e) => setCollegeId(e.target.value)}>
              <option value="">All colleges</option>
              {(colleges.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {filters.includes("batch") && (
          <Field label={label("batch")} required>
            <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
              <option value="">Choose an import…</option>
              {(batches.data?.items ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  #{b.id} · {b.kind.toLowerCase()} · {b.file_name ?? ""} ({b.status.toLowerCase()})
                </option>
              ))}
            </Select>
          </Field>
        )}
        {filters.includes("enrollment") && (
          <div className="sm:col-span-2">
            <span className="mb-1 block text-sm font-medium text-slate-700">
              {label("enrollment")} <span className="text-red-600">*</span>
            </span>
            <EnrollmentPicker editionId={editionId} value={enrollment} onChange={setEnrollment} />
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => download("xlsx")} loading={busy === "xlsx"} disabled={!!missing.length || !!busy} aria-label={`${def.title} Excel`}>
          Excel (.xlsx)
        </Button>
        <Button size="sm" variant="secondary" onClick={() => download("pdf")} loading={busy === "pdf"} disabled={!!missing.length || !!busy} aria-label={`${def.title} PDF`}>
          PDF
        </Button>
        {missing.length > 0 && <span className="text-xs text-slate-500">Choose: {missing.join(", ")}</span>}
      </div>
    </Card>
  );
}

function BackupCard({ editionId }: { editionId: number }) {
  const [busy, setBusy] = useState(false);
  return (
    <Card title="Full edition export">
      <p className="text-sm text-slate-600">
        Every table of this edition, including all history (versions, revisions, audit), one sheet per table. It contains personal data — store it securely. Download it before releases and after every round lock.
      </p>
      <Button
        className="mt-3"
        size="sm"
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await downloadFile(`/editions/${editionId}/export.xlsx`, undefined, `edition-${editionId}-export.xlsx`);
          } catch (e) {
            toast.error(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Download full export (.xlsx)
      </Button>
    </Card>
  );
}

/** Import-error reports need access to import batches; the API refuses them for everyone else. */
export function visibleReports(me: Parameters<typeof can>[0]): ReportDef[] {
  const canImports = can(me, "participants.manage") || can(me, "results.import");
  return REPORTS.filter((d) => d.type !== "import-errors" || canImports);
}

export default function ReportsPage() {
  const { data: me } = useMe();
  const editionId = useEditionId();
  if (!editionId) return <EmptyState title="No edition selected" />;
  return (
    <div className="space-y-4">
      <PageHeader title="Reports" subtitle="Excel and PDF in the event's existing layouts. Rounds with changed data are recalculated before export; until a round is approved, reports are marked PROVISIONAL." />
      <div className="grid gap-4 lg:grid-cols-2">
        {visibleReports(me).map((d) => (
          <ReportCard key={d.type} def={d} editionId={editionId} />
        ))}
        {can(me, "admin.backup") && <BackupCard editionId={editionId} />}
      </div>
    </div>
  );
}
