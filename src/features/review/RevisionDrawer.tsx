import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { Drawer } from "@/components/overlays";
import { Badge, ErrorPanel, Loading, StatusBadge } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import type { ReviewEvent } from "./ReviewPage";

interface Revisions {
  event: { id: number; current_revision_no: number; current_status: string };
  revisions: Array<{
    id: number;
    revision_no: number;
    action: string;
    penalty_label: string;
    count: number;
    value_override: string | null;
    status_after: string;
    source: string;
    source_text: string | null;
    reason: string | null;
    actor_name: string;
    created_at: string;
  }>;
}

interface RemarkRow {
  id: number;
  kind: string;
  body: string;
  updated_by: string;
  updated_at: string;
  task_id: number | null;
}

export function RevisionDrawer({ event, roundId, onClose }: { event: ReviewEvent | null; roundId: number | null; onClose: () => void }) {
  const revs = useQuery({
    queryKey: ["penalty-revisions", event?.id],
    queryFn: () => api.get<Revisions>(`/penalty-events/${event!.id}/revisions`),
    enabled: !!event,
  });
  const remarks = useQuery({
    queryKey: ["remarks", roundId, event?.enrollment_id],
    queryFn: () => api.get<RemarkRow[]>(`/rounds/${roundId}/remarks`, { enrollment_id: event!.enrollment_id }),
    enabled: !!event && !!roundId,
  });
  return (
    <Drawer open={!!event} onOpenChange={(o) => !o && onClose()} title={event ? `${event.full_name} · ${event.penalty_label}` : ""}>
      <h3 className="mb-2 text-sm font-semibold">Revision history</h3>
      {revs.isLoading && <Loading />}
      {revs.error && <ErrorPanel error={revs.error} />}
      <ol className="space-y-2">
        {revs.data?.revisions.map((r) => (
          <li key={r.id} className="rounded-md border border-slate-200 p-2 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold">r{r.revision_no}</span>
              <Badge tone="blue">{r.action}</Badge>
              <StatusBadge status={r.status_after} />
              <span className="ml-auto text-xs text-slate-500">{fmtDateTime(r.created_at)}</span>
            </div>
            <p className="mt-1">
              {r.penalty_label} × {r.count}
              {r.value_override ? ` · override ${r.value_override}` : ""}
            </p>
            <p className="text-xs text-slate-500">
              by {r.actor_name} · {r.source.toLowerCase().replace(/_/g, " ")}
            </p>
            {r.source_text && <p className="text-xs text-slate-600">“{r.source_text}”</p>}
            {r.reason && <p className="text-xs text-slate-700">Reason: {r.reason}</p>}
          </li>
        ))}
      </ol>
      <h3 className="mb-2 mt-6 text-sm font-semibold">Remarks for this participant</h3>
      {remarks.isLoading && <Loading />}
      {remarks.data && remarks.data.length === 0 && <p className="text-sm text-slate-500">No remarks.</p>}
      <ul className="space-y-2">
        {remarks.data?.map((m) => (
          <li key={m.id} className="rounded-md bg-slate-50 p-2 text-sm">
            <Badge>{m.kind.replace(/_/g, " ")}</Badge> <span className="whitespace-pre-wrap">{m.body}</span>
            <p className="text-xs text-slate-500">
              {m.updated_by} · {fmtDateTime(m.updated_at)}
            </p>
          </li>
        ))}
      </ul>
    </Drawer>
  );
}
