import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "@/api/client";
import { useEditionId } from "@/auth/session";
import { EmptyState, ErrorPanel, Field, Loading, PageHeader, Select, StatusBadge } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { useRounds } from "@/features/shared/hooks";
import { useSyncStore } from "@/offline/opQueue";

interface SessionLite {
  id: number;
  round_id: number;
  venue_name: string | null;
  session_date: string;
  slot_label: string;
  status: string;
  entry_count: number;
}

const ROUND_ORDER: Record<string, number> = { OPEN: 0, ENTRY_CLOSED: 1, UNDER_REVIEW: 2, APPROVED: 3, DRAFT: 4, LOCKED: 5 };

export default function EntryHomePage() {
  const editionId = useEditionId();
  const rounds = useRounds(editionId);
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const pending = useSyncStore((s) => s.pending);
  const sorted = useMemo(() => [...(rounds.data ?? [])].sort((a, b) => (ROUND_ORDER[a.status] ?? 9) - (ROUND_ORDER[b.status] ?? 9) || a.seq - b.seq), [rounds.data]);
  const roundId = Number(params.get("round")) || sorted[0]?.id || null;
  const [jump, setJump] = useState("");

  useEffect(() => {
    if (!params.get("round") && sorted[0]) setParams({ round: String(sorted[0].id) }, { replace: true });
  }, [sorted, params, setParams]);

  const sessions = useQuery({
    queryKey: ["sessions", roundId],
    queryFn: () => api.get<SessionLite[]>(`/rounds/${roundId}/sessions`),
    enabled: !!roundId,
  });
  const round = sorted.find((r) => r.id === roundId);
  const list = (sessions.data ?? []).filter((s) => {
    const q = jump.trim().toLowerCase();
    return !q || `${s.venue_name} ${s.slot_label} ${s.session_date}`.toLowerCase().includes(q);
  });

  if (!editionId) return <EmptyState title="No edition selected">Create or activate an edition first.</EmptyState>;

  return (
    <div className="space-y-4">
      <PageHeader title="Score entry" subtitle={pending ? `${pending} change(s) on this device are waiting to sync.` : "Choose the session you are recording."} />
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-3xl">
        <Field label="Round">
          <Select value={roundId ?? ""} onChange={(e) => setParams({ round: e.target.value })} className="h-12 text-base">
            {sorted.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {r.status.replace(/_/g, " ").toLowerCase()}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Find session" hint="Venue, slot or date">
          <input
            className="h-12 w-full rounded-md border border-slate-300 px-3 text-base"
            value={jump}
            onChange={(e) => setJump(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && list.length === 1 && nav(`/entry/${list[0].id}`)}
            placeholder="e.g. Kadi Slot 2"
          />
        </Field>
      </div>
      {round && round.status !== "OPEN" && (
        <p className="text-sm text-amber-800">
          This round is {round.status.replace(/_/g, " ").toLowerCase()}: {round.status === "LOCKED" ? "results are read-only." : "only corrections with a reason are possible."}
        </p>
      )}
      <p className="text-sm text-slate-500">
        Looking for one participant? Use <Link to="/scan" className="text-brand-700 underline">QR lookup</Link>, then open their session here.
      </p>
      {rounds.isLoading || sessions.isLoading ? (
        <Loading />
      ) : rounds.error || sessions.error ? (
        <ErrorPanel error={rounds.error ?? sessions.error} onRetry={() => (rounds.refetch(), sessions.refetch())} />
      ) : !sorted.length ? (
        <EmptyState title="No rounds yet">A coordinator sets up rounds first.</EmptyState>
      ) : !list.length ? (
        <EmptyState title="No sessions">{sessions.data?.length ? "No session matches your search." : "No sessions you can access in this round."}</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => (
            <li key={s.id}>
              <Link
                to={`/entry/${s.id}`}
                className="flex min-h-24 flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-500 hover:shadow focus-visible:border-brand-600"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-semibold text-slate-900">{s.venue_name ?? "Venue"}</p>
                    <p className="text-sm text-slate-600">
                      {fmtDate(s.session_date)} · {s.slot_label}
                    </p>
                  </div>
                  <StatusBadge status={s.status} />
                </div>
                <p className="mt-2 text-sm text-slate-500">{s.entry_count} participants</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
