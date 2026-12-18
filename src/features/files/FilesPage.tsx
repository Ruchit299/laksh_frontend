import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api, ApiError, errorMessage, type Paged } from "@/api/client";
import { can, useEditionId, useMe } from "@/auth/session";
import { DataTable, type Col } from "@/components/DataTable";
import { ConfirmDialog, toast } from "@/components/overlays";
import { Badge, Button, Card, Checkbox, cx, Field, PageHeader, Pagination, Select, StatusBadge } from "@/components/ui";
import { useApiMutation, useRounds } from "@/features/shared/hooks";
import { fmtBytes, fmtDateTime, titleCase } from "@/lib/format";
import { compressForUpload, MAX_IMAGE_BYTES, precheckImage } from "./upload";

export interface FileRow {
  id: string;
  edition_id: number;
  round_id: number | null;
  session_id: number | null;
  kind: "EXCEL" | "PAPER_SCAN" | "ATTACHMENT";
  original_name: string;
  mime_type: string;
  file_size: number;
  sha256: string;
  uploaded_by: number;
  created_at: string;
  deleted_at: string | null;
  purged_at: string | null;
}

interface SessionLite {
  id: number;
  venue_name: string | null;
  session_date: string;
  slot_label: string;
}

type ItemState = "checking" | "compressing" | "uploading" | "done" | "rejected" | "failed" | "waiting";
interface UploadItem {
  key: string;
  name: string;
  state: ItemState;
  message?: string;
  warnings?: string[];
  file?: File; // compressed file kept in memory only, for retry; never persisted
}

const PAGE_SIZE = 50;

function useSessions(roundId: number | null) {
  return useQuery({
    queryKey: ["sessions", "byRound", roundId],
    queryFn: () => api.get<SessionLite[]>(`/rounds/${roundId}/sessions`),
    enabled: !!roundId,
  });
}

function UploadPanel({ editionId }: { editionId: number }) {
  const qc = useQueryClient();
  const rounds = useRounds(editionId);
  const [kind, setKind] = useState<"PAPER_SCAN" | "ATTACHMENT">("PAPER_SCAN");
  const [roundId, setRoundId] = useState<number | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const sessions = useSessions(roundId);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [storageDown, setStorageDown] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const patch = (key: string, p: Partial<UploadItem>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const send = async (key: string, file: File) => {
    patch(key, { state: "uploading", message: undefined, file });
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("edition_id", String(editionId));
    if (roundId) fd.append("round_id", String(roundId));
    if (sessionId) fd.append("session_id", String(sessionId));
    fd.append("file", file, file.name);
    try {
      const res = await api.upload<FileRow & { warnings: Array<{ code: string; message: string }> }>("/files", fd);
      patch(key, { state: "done", file: undefined, warnings: res.warnings?.map((w) => w.message) });
      setStorageDown(false);
      qc.invalidateQueries({ queryKey: ["files"] });
    } catch (e) {
      if (e instanceof ApiError && (e.isNetwork || e.code === "DOCUMENT_STORAGE_UNAVAILABLE" || e.status >= 500 || e.code === "RATE_LIMITED")) {
        if (e.code === "DOCUMENT_STORAGE_UNAVAILABLE") setStorageDown(true);
        patch(key, { state: "waiting", message: e.isNetwork ? "Offline — kept on this screen; retry when connected" : e.message });
      } else if (e instanceof ApiError && e.code === "DUPLICATE_PAPER_SCAN") {
        patch(key, { state: "rejected", file: undefined, message: "Duplicate: this sheet photo was already uploaded." });
      } else {
        patch(key, { state: "failed", file: undefined, message: errorMessage(e) });
      }
    }
  };

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    for (const f of Array.from(list)) {
      const key = `${f.name}-${f.size}-${Math.random().toString(36).slice(2, 8)}`;
      setItems((xs) => [...xs, { key, name: f.name, state: "checking" }]);
      const err = precheckImage(f);
      if (err) {
        patch(key, { state: "rejected", message: err });
        continue;
      }
      patch(key, { state: "compressing" });
      let out: File;
      try {
        out = await compressForUpload(f);
      } catch {
        patch(key, { state: "failed", message: "Could not read this image. Try a JPG photo." });
        continue;
      }
      if (out.size > MAX_IMAGE_BYTES) {
        patch(key, { state: "rejected", message: "Image is larger than 20 MB even after compression." });
        continue;
      }
      await send(key, out);
    }
    if (inputRef.current) inputRef.current.value = "";
  };

  const waiting = items.filter((i) => i.state === "waiting");
  return (
    <Card title="Upload sheet photos and attachments">
      {storageDown && (
        <div role="status" className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Document storage is unavailable. Result entry and scoring continue; photos stay listed below — retry after recovery.
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Type">
          <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="PAPER_SCAN">Paper sheet photo</option>
            <option value="ATTACHMENT">Attachment</option>
          </Select>
        </Field>
        <Field label="Round (optional)">
          <Select
            value={roundId ?? ""}
            onChange={(e) => {
              setRoundId(e.target.value ? Number(e.target.value) : null);
              setSessionId(null);
            }}
          >
            <option value="">Edition level</option>
            {(rounds.data ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.seq}. {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Session (optional)">
          <Select value={sessionId ?? ""} disabled={!roundId} onChange={(e) => setSessionId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Round level</option>
            {(sessions.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.venue_name} · {s.session_date} · {s.slot_label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="mt-3 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 p-4 text-center">
        <label className="cursor-pointer text-sm text-slate-700">
          <span className="font-medium text-brand-700 underline">Choose photos</span> or take one with the camera
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.jfif,.png,.webp"
            multiple
            className="sr-only"
            aria-label="Choose photos"
            onChange={(e) => void addFiles(e.target.files)}
          />
        </label>
        <p className="mt-1 text-xs text-slate-500">JPG, PNG or WebP. Photos are compressed on this device before upload. HEIC is not supported.</p>
      </div>
      {items.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-md border border-slate-200 text-sm" aria-label="Upload queue">
          {items.map((i) => (
            <li key={i.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate font-medium">{i.name}</p>
                {i.message && <p className={cx("text-xs", i.state === "waiting" ? "text-amber-700" : "text-red-700")}>{i.message}</p>}
                {i.warnings?.map((w) => (
                  <p key={w} className="text-xs text-amber-700">
                    Warning: {w}
                  </p>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={i.state === "done" ? "green" : i.state === "rejected" || i.state === "failed" ? "red" : i.state === "waiting" ? "amber" : "blue"}>
                  {titleCase(i.state)}
                </Badge>
                {i.state === "waiting" && i.file && (
                  <Button size="sm" variant="secondary" onClick={() => void send(i.key, i.file!)}>
                    Retry
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {waiting.length > 1 && (
          <Button size="sm" variant="secondary" onClick={() => waiting.forEach((i) => i.file && void send(i.key, i.file))}>
            Retry all ({waiting.length})
          </Button>
        )}
        {items.some((i) => ["done", "rejected", "failed"].includes(i.state)) && (
          <Button size="sm" variant="ghost" onClick={() => setItems((xs) => xs.filter((x) => !["done", "rejected", "failed"].includes(x.state)))}>
            Clear finished
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function FilesPage() {
  const { data: me } = useMe();
  const editionId = useEditionId();
  const rounds = useRounds(editionId);
  const [roundId, setRoundId] = useState<number | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [kind, setKind] = useState("");
  const [withDeleted, setWithDeleted] = useState(false);
  const [page, setPage] = useState(1);
  const [toDelete, setToDelete] = useState<FileRow | null>(null);
  const [toPurge, setToPurge] = useState<FileRow | null>(null);
  const sessions = useSessions(roundId);
  const q = useQuery({
    queryKey: ["files", editionId, roundId, sessionId, kind, withDeleted, page],
    queryFn: () =>
      api.get<Paged<FileRow>>("/files", {
        edition_id: editionId!,
        round_id: roundId,
        session_id: sessionId,
        kind,
        include_deleted: withDeleted,
        page,
        page_size: PAGE_SIZE,
      }),
    enabled: !!editionId,
    placeholderData: (p) => p,
  });
  const del = useApiMutation((f: FileRow) => api.del(`/files/${f.id}`), { invalidate: [["files"]], success: "File deleted (can be purged later)" });
  const purge = useApiMutation((v: { f: FileRow; reason: string }) => api.post(`/admin/files/${v.f.id}/purge`, { reason: v.reason }), {
    invalidate: [["files"]],
    success: "File purged from storage",
  });
  const download = async (f: FileRow) => {
    // open a blank tab synchronously (popup blockers), then point it at the short-lived signed URL
    const w = window.open("", "_blank");
    try {
      const { url } = await api.get<{ url: string; expires_in: number }>(`/files/${f.id}/download`);
      if (w) {
        w.opener = null;
        w.location.href = url;
      } else window.open(url, "_blank", "noopener");
    } catch (e) {
      w?.close();
      toast.error(errorMessage(e));
    }
  };
  const roundName = (id: number | null) => (id ? rounds.data?.find((r) => r.id === id)?.name ?? `#${id}` : "Edition");
  const columns: Col<FileRow>[] = [
    { accessorKey: "original_name", header: "Name", cell: (c) => <span className="break-all font-medium">{c.row.original.original_name}</span> },
    { accessorKey: "kind", header: "Type", cell: (c) => titleCase(c.row.original.kind) },
    { id: "where", header: "Linked to", accessorFn: (f) => `${roundName(f.round_id)}${f.session_id ? ` · session ${f.session_id}` : ""}` },
    { accessorKey: "file_size", header: "Size", cell: (c) => fmtBytes(c.row.original.file_size) },
    { accessorKey: "created_at", header: "Uploaded", cell: (c) => fmtDateTime(c.row.original.created_at) },
    {
      id: "state",
      header: "State",
      cell: (c) => (c.row.original.deleted_at ? <StatusBadge status="DELETED" /> : <StatusBadge status="ACTIVE" />),
    },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: (c) => {
        const f = c.row.original;
        return (
          <div className="flex justify-end gap-1">
            {!f.deleted_at && (
              <Button size="sm" variant="secondary" onClick={() => void download(f)}>
                Download
              </Button>
            )}
            {!f.deleted_at && can(me, "files.delete") && (
              <Button size="sm" variant="ghost" onClick={() => setToDelete(f)}>
                Delete
              </Button>
            )}
            {can(me, "files.purge") && (
              <Button size="sm" variant="danger" onClick={() => setToPurge(f)}>
                Purge
              </Button>
            )}
          </div>
        );
      },
    },
  ];
  if (!editionId) return <PageHeader title="Files" subtitle="Create an edition first" />;
  return (
    <div className="space-y-4">
      <PageHeader title="Files" subtitle="Sheet photos, original Excel files and attachments (private storage, 5-minute download links)" />
      {can(me, "files.upload") && <UploadPanel editionId={editionId} />}
      <Card title="Stored files" bodyClassName="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <Field label="Round">
            <Select
              value={roundId ?? ""}
              onChange={(e) => {
                setRoundId(e.target.value ? Number(e.target.value) : null);
                setSessionId(null);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {(rounds.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.seq}. {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Session">
            <Select value={sessionId ?? ""} disabled={!roundId} onChange={(e) => (setSessionId(e.target.value ? Number(e.target.value) : null), setPage(1))}>
              <option value="">All</option>
              {(sessions.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.venue_name} · {s.session_date} · {s.slot_label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type">
            <Select value={kind} onChange={(e) => (setKind(e.target.value), setPage(1))}>
              <option value="">All</option>
              <option value="PAPER_SCAN">Paper sheet photo</option>
              <option value="EXCEL">Excel</option>
              <option value="ATTACHMENT">Attachment</option>
            </Select>
          </Field>
          <div className="flex items-end">
            <Checkbox label="Include deleted" checked={withDeleted} onChange={(e) => (setWithDeleted(e.target.checked), setPage(1))} />
          </div>
        </div>
        <DataTable data={q.data?.items} columns={columns} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} getRowId={(f) => f.id} empty="No files" />
        {q.data && <Pagination page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={setPage} />}
      </Card>
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this file?"
        message="The file is hidden and counts toward storage until a Super Admin purges it. A deleted sheet photo can be uploaded again."
        confirmLabel="Delete"
        danger
        busy={del.isPending}
        onConfirm={() => toDelete && del.mutate(toDelete, { onSettled: () => setToDelete(null) })}
      />
      <ConfirmDialog
        open={!!toPurge}
        onOpenChange={(o) => !o && setToPurge(null)}
        title="Purge permanently?"
        message={`"${toPurge?.original_name}" will be removed from storage. This cannot be undone and is recorded in the audit history.`}
        confirmLabel="Purge"
        danger
        requireReason
        busy={purge.isPending}
        onConfirm={(reason) => toPurge && purge.mutate({ f: toPurge, reason }, { onSettled: () => setToPurge(null) })}
      />
    </div>
  );
}
