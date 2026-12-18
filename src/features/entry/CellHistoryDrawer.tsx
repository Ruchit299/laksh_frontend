import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { Drawer } from "@/components/overlays";
import { Badge, ErrorPanel, Loading, StatusBadge } from "@/components/ui";
import { fmtDateTime, fmtValue } from "@/lib/format";

interface Versions {
  cell: { id: number; task_id: number; enrollment_id: number; attempt_no: number; current_version_no: number };
  versions: Array<{
    id: number;
    version_no: number;
    value: string | null;
    grade: string | null;
    unit: string;
    status: string;
    change_kind: string;
    reason: string | null;
    source: string;
    import_batch_id: number | null;
    actor_name: string;
    created_at: string;
  }>;
}

export function CellHistoryDrawer({ cellId, title, onClose }: { cellId: number | null; title: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["cell-versions", cellId],
    queryFn: () => api.get<Versions>(`/result-cells/${cellId}/versions`),
    enabled: !!cellId,
  });
  return (
    <Drawer open={!!cellId} onOpenChange={(o) => !o && onClose()} title={`History · ${title}`}>
      {q.isLoading && <Loading />}
      {q.error && <ErrorPanel error={q.error} onRetry={() => q.refetch()} />}
      {q.data && (
        <ol className="space-y-2">
          {[...q.data.versions].reverse().map((v) => (
            <li key={v.id} className="rounded-md border border-slate-200 p-2 text-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold">v{v.version_no}</span>
                {v.version_no === q.data!.cell.current_version_no && <Badge tone="green">current</Badge>}
                <Badge>{v.change_kind.replace(/_/g, " ")}</Badge>
                <StatusBadge status={v.status} />
                <span className="ml-auto text-xs text-slate-500">{fmtDateTime(v.created_at)}</span>
              </div>
              <p className="mt-1 tabular-nums">{v.status === "OK" ? (v.grade ?? fmtValue(v.value, v.unit)) : v.status}</p>
              <p className="text-xs text-slate-500">
                by {v.actor_name} · via {v.source.toLowerCase()}
                {v.import_batch_id ? ` · import #${v.import_batch_id}` : ""}
              </p>
              {v.reason && <p className="text-xs text-slate-600">Reason: {v.reason}</p>}
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}
