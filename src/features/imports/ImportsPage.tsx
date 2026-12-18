import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, ApiError, downloadFile, errorMessage, type Paged } from "@/api/client";
import { StorageBanner } from "@/app/StorageDot";
import { can, useEditionId, useMe } from "@/auth/session";
import { DataTable, type Col } from "@/components/DataTable";
import { toast } from "@/components/overlays";
import { Button, Card, EmptyState, Field, PageHeader, Pagination, Select, StatusBadge } from "@/components/ui";
import { useRounds } from "@/features/shared/hooks";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { FileDrop } from "./FileDrop";
import type { Batch, MappingProfile, SessionLite } from "./types";

export function uploadErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "DOCUMENT_STORAGE_UNAVAILABLE":
        return "Document storage unavailable — use grid entry until it recovers; Excel import needs storage (decision D14 pending).";
      case "ROUND_LOCKED":
        return "This round is locked. Results cannot be imported until a Super Admin reopens it.";
      case "ROUND_NOT_OPEN":
        return "This round is not open for entry yet (still in DRAFT). Ask the coordinator to open it.";
      case "FILE_TOO_LARGE":
        return "The file is larger than the 5 MB limit.";
      case "UNSUPPORTED_FILE_TYPE":
        return "Only .xlsx Excel files are accepted.";
      case "FILE_CONTENT_INVALID":
        return `The workbook could not be read: ${e.message}`;
      case "OUT_OF_SCOPE":
        return "This session is outside your assigned scope.";
    }
  }
  return errorMessage(e);
}

function UploadError({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {text}
    </p>
  );
}

function ParticipantUpload({ editionId }: { editionId: number }) {
  const nav = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("edition_id", String(editionId));
      form.append("file", file);
      const b = await api.upload<Batch>("/imports/participants", form);
      toast.success("File validated — review the preview before committing");
      nav(`/imports/${b.id}`);
    } catch (e) {
      setError(uploadErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Participant list">
      <p className="mb-3 text-sm text-slate-600">
        Register participants in bulk. Columns needed: name, gender and college (registration number, date of birth, phone and email are optional). Colleges are matched by name or alias.
      </p>
      <div className="space-y-3">
        <FileDrop
          file={file}
          onFile={(f, err) => {
            setFile(f);
            setError(err);
          }}
          disabled={busy}
        />
        <UploadError text={error} />
        <Button onClick={submit} disabled={!file} loading={busy}>
          Upload and validate
        </Button>
      </div>
    </Card>
  );
}

function ResultUpload({ editionId }: { editionId: number }) {
  const nav = useNavigate();
  const rounds = useRounds(editionId);
  const [roundId, setRoundId] = useState<number | "">("");
  const [sessionId, setSessionId] = useState<number | "">("");
  const [profileId, setProfileId] = useState<number | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sessions = useQuery({
    queryKey: ["sessions", roundId],
    queryFn: () => api.get<SessionLite[]>(`/rounds/${roundId}/sessions`),
    enabled: !!roundId,
  });
  const profiles = useQuery({
    queryKey: ["import-profiles", editionId],
    queryFn: () => api.get<MappingProfile[]>("/imports/mapping-profiles", { edition_id: editionId }),
  });
  const resultProfiles = (profiles.data ?? []).filter((p) => p.kind === "RESULTS");
  const roundList = (rounds.data ?? []).filter((r) => r.status !== "DRAFT");

  const submit = async () => {
    if (!file || !sessionId) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      if (profileId) form.append("mapping_profile_id", String(profileId));
      const b = await api.upload<Batch>(`/sessions/${sessionId}/imports`, form);
      toast.success("Sheet validated — review the preview before committing");
      nav(`/imports/${b.id}`);
    } catch (e) {
      setError(uploadErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Session result sheet">
      <p className="mb-3 text-sm text-slate-600">
        Upload a filled sheet for one session. Our template imports without mapping; older sheets need a one-time column mapping.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Round">
          <Select
            value={roundId}
            onChange={(e) => {
              setRoundId(e.target.value ? Number(e.target.value) : "");
              setSessionId("");
            }}
          >
            <option value="">Choose a round…</option>
            {roundList.map((r) => (
              <option key={r.id} value={r.id}>
                {r.seq}. {r.name} ({r.status.toLowerCase().replace(/_/g, " ")})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Session">
          <Select value={sessionId} onChange={(e) => setSessionId(e.target.value ? Number(e.target.value) : "")} disabled={!roundId}>
            <option value="">{sessions.isLoading ? "Loading…" : "Choose a session…"}</option>
            {(sessions.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.venue_name ?? "Venue"} · {fmtDate(s.session_date)} · {s.slot_label}
              </option>
            ))}
          </Select>
        </Field>
        {resultProfiles.length > 0 && (
          <Field label="Saved column mapping (optional)" className="sm:col-span-2">
            <Select value={profileId} onChange={(e) => setProfileId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Detect automatically</option>
              {resultProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      {sessionId !== "" && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <Button size="sm" variant="secondary" onClick={() => downloadFile(`/sessions/${sessionId}/sheet.xlsx`, undefined, "sheet.xlsx").catch((e) => toast.error(errorMessage(e)))}>
            Download blank template (.xlsx)
          </Button>
          <Button size="sm" variant="secondary" onClick={() => downloadFile(`/sessions/${sessionId}/sheet.pdf`, undefined, "sheet.pdf").catch((e) => toast.error(errorMessage(e)))}>
            Printable sheet (.pdf)
          </Button>
        </div>
      )}
      <div className="mt-3 space-y-3">
        <FileDrop
          file={file}
          onFile={(f, err) => {
            setFile(f);
            setError(err);
          }}
          disabled={busy}
        />
        <UploadError text={error} />
        <Button onClick={submit} disabled={!file || !sessionId} loading={busy}>
          Upload and validate
        </Button>
      </div>
    </Card>
  );
}

function History({ editionId }: { editionId: number }) {
  const nav = useNavigate();
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ["imports", editionId, kind, status, page],
    queryFn: () => api.get<Paged<Batch>>("/imports", { edition_id: editionId, kind, status, page, page_size: 25 }),
  });
  const columns: Col<Batch>[] = [
    { id: "id", header: "#", accessorKey: "id", cell: (c) => <Link className="font-medium text-brand-700 hover:underline" to={`/imports/${c.row.original.id}`}>#{c.row.original.id}</Link> },
    { id: "kind", header: "Kind", accessorKey: "kind", cell: (c) => (c.row.original.kind === "RESULTS" ? "Results" : "Participants") },
    { id: "file", header: "File", accessorFn: (b) => b.file_name ?? "", cell: (c) => <span className="break-all">{c.row.original.file_name ?? "—"}</span> },
    { id: "status", header: "Status", accessorKey: "status", cell: (c) => <StatusBadge status={c.row.original.status} /> },
    {
      id: "counts",
      header: "Rows",
      enableSorting: false,
      cell: (c) => {
        const n = c.row.original.counts ?? {};
        return (
          <span className="tabular text-xs text-slate-600">
            {n.total ?? 0} rows · <span className="text-emerald-700">{n.ok ?? 0} ok</span> · <span className="text-amber-700">{n.warning ?? 0} warn</span> · <span className="text-red-700">{n.error ?? 0} err</span>
          </span>
        );
      },
    },
    { id: "by", header: "Uploaded by", accessorFn: (b) => b.created_by_name ?? "" },
    { id: "at", header: "Uploaded", accessorKey: "created_at", cell: (c) => fmtDateTime(c.row.original.created_at) },
  ];
  return (
    <Card
      title="Import history"
      actions={
        <>
          <Select aria-label="Kind" className="h-8 w-40" value={kind} onChange={(e) => (setKind(e.target.value), setPage(1))}>
            <option value="">All kinds</option>
            <option value="PARTICIPANTS">Participants</option>
            <option value="RESULTS">Results</option>
          </Select>
          <Select aria-label="Status" className="h-8 w-40" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
            <option value="">All statuses</option>
            {["VALIDATED", "COMMITTED", "PARTIAL", "REVERTED", "FAILED"].map((s) => (
              <option key={s} value={s}>
                {s.toLowerCase()}
              </option>
            ))}
          </Select>
        </>
      }
      bodyClassName="p-0"
    >
      <DataTable
        data={q.data?.items}
        columns={columns}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        empty="No imports yet"
        onRowClick={(b) => nav(`/imports/${b.id}`)}
        getRowId={(b) => String(b.id)}
        footer={q.data && <Pagination page={page} pageSize={25} total={q.data.total} onPage={setPage} />}
      />
    </Card>
  );
}

export default function ImportsPage() {
  const { data: me } = useMe();
  const editionId = useEditionId();
  if (!editionId) return <EmptyState title="No edition selected">Create or choose an edition first.</EmptyState>;
  const canParticipants = can(me, "participants.manage");
  const canResults = can(me, "results.import");
  return (
    <div className="space-y-4">
      <PageHeader title="Excel imports" subtitle="Upload, validate, preview and commit. Nothing is saved until you commit; committed result imports can be reverted." />
      <StorageBanner />
      <div className="grid gap-4 lg:grid-cols-2">
        {canResults && <ResultUpload editionId={editionId} />}
        {canParticipants && <ParticipantUpload editionId={editionId} />}
      </div>
      <History editionId={editionId} />
    </div>
  );
}
