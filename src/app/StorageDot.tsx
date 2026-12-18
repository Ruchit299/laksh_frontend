import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { cx } from "@/components/ui";

/** Document-storage status dot; uses the public readiness endpoint (no secrets, cached 60 s server-side). */
export function StorageDot() {
  const { data } = useQuery({
    queryKey: ["health", "ready"],
    queryFn: () => api.get<{ status: string; database: string; storage: string }>("/health/ready").catch(() => ({ status: "degraded", database: "unavailable", storage: "unknown" })),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const ok = data?.storage === "ok";
  const label = !data ? "Checking storage" : ok ? "Document storage available" : "Document storage unavailable — entry and scoring continue";
  return (
    <span className="flex items-center gap-1.5 text-xs text-slate-600" title={label}>
      <span className={cx("inline-block h-2.5 w-2.5 rounded-full", !data ? "bg-slate-300" : ok ? "bg-emerald-500" : "bg-red-500")} aria-hidden />
      <span className="hidden lg:inline">{ok ? "Storage" : data ? "Storage down" : ""}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function StorageBanner() {
  const { data } = useQuery({
    queryKey: ["health", "ready"],
    queryFn: () => api.get<{ storage: string }>("/health/ready"),
    staleTime: 30_000,
  });
  if (!data || data.storage === "ok") return null;
  return (
    <div role="status" className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      Document storage is unavailable. Result entry, review, ranking and approval continue normally; photo and Excel uploads will work again after recovery.
    </div>
  );
}
