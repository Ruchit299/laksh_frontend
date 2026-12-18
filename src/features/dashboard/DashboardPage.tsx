import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/api/client";
import { StorageBanner } from "@/app/StorageDot";
import { can, useEditionId, useMe, type Me } from "@/auth/session";
import { Badge, Card, EmptyState, ErrorPanel, Loading, PageHeader, Select, Stat, StatusBadge, cx } from "@/components/ui";
import { fmtDate, fmtDateTime, pct, titleCase } from "@/lib/format";

export interface SummaryRound {
  id: number;
  seq: number;
  code: string;
  name: string;
  status: string;
  participants: number;
  ranking_tasks: number;
  cells_entered: number;
  cells_expected: number;
  progress: number;
  proposed_penalties: number;
  calc_stale: boolean;
  calc_generation: number;
  data_generation: number;
}

export interface Summary {
  edition: { id: number; name: string; season_no: number; status: string } | null;
  participants_total: number;
  participants_by_category: Array<{ category_id: number; code: string; name: string; count: number }>;
  enrollments_by_status: Record<string, number>;
  rounds: SummaryRound[];
  proposed_penalties: number;
  imports_pending: number;
  storage: { ratio: number; warning_level: number | null; uploads_blocked: boolean } | null;
  generated_at: string;
}

interface Progress {
  round: { id: number; code: string; name: string; status: string };
  ranking_tasks: number;
  sessions: Array<{ session_id: number; venue: string; date: string; slot: string; status: string; assigned: number; started: number; complete: number; percent: number }>;
}

interface Activity {
  id: number;
  action: string;
  entity: string;
  entity_id: string | null;
  actor_name: string | null;
  created_at: string;
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(1, value || 0));
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-full min-w-20 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label={label}>
        <div className={cx("h-full rounded-full", v >= 1 ? "bg-emerald-500" : "bg-brand-600")} style={{ width: `${v * 100}%` }} />
      </div>
      <span className="w-12 text-right text-xs tabular text-slate-600">{Math.round(v * 100)}%</span>
    </div>
  );
}

function RoundLinks({ me, r }: { me: Me | null | undefined; r: SummaryRound }) {
  const links: Array<[string, string, boolean]> = [
    [`/rounds/${r.id}/setup`, "Setup", can(me, "rounds.manage")],
    [`/rounds/${r.id}/sessions`, "Sessions", can(me, "sessions.manage") || can(me, "sessions.read")],
    ["/entry", "Entry", can(me, "results.enter") && r.status !== "DRAFT"],
    [`/rounds/${r.id}/review`, "Review", can(me, "penalties.review")],
    [`/rounds/${r.id}/rankings`, "Rankings", can(me, "rankings.read")],
  ];
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {links
        .filter(([, , ok]) => ok)
        .map(([to, label]) => (
          <Link key={label} to={to} className="text-brand-700 hover:underline">
            {label}
          </Link>
        ))}
    </div>
  );
}

function RoundProgress({ rounds }: { rounds: SummaryRound[] }) {
  const candidates = rounds.filter((r) => r.status !== "DRAFT");
  const [roundId, setRoundId] = useState<number | null>(null);
  useEffect(() => {
    if (roundId === null && candidates.length) setRoundId((candidates.find((r) => r.status === "OPEN") ?? candidates[candidates.length - 1]).id);
  }, [candidates, roundId]);
  const q = useQuery({
    queryKey: ["dashboard", "progress", roundId],
    queryFn: () => api.get<Progress>("/dashboard/progress", { round_id: roundId! }),
    enabled: !!roundId,
    refetchInterval: 30_000,
  });
  return (
    <Card
      title="Session progress"
      actions={
        candidates.length > 0 && (
          <Select aria-label="Round" className="h-8 w-56" value={roundId ?? ""} onChange={(e) => setRoundId(Number(e.target.value))}>
            {candidates.map((r) => (
              <option key={r.id} value={r.id}>
                {r.seq}. {r.name}
              </option>
            ))}
          </Select>
        )
      }
    >
      {!candidates.length ? (
        <p className="text-sm text-slate-500">No round is open yet.</p>
      ) : q.error ? (
        <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <Loading />
      ) : !q.data.sessions.length ? (
        <p className="text-sm text-slate-500">No sessions planned for this round.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {q.data.sessions.map((s) => (
            <li key={s.session_id} className="grid gap-1 py-2 sm:grid-cols-[1fr_14rem] sm:items-center">
              <div>
                <p className="text-sm font-medium">
                  {s.venue} · {fmtDate(s.date)} · {s.slot} <StatusBadge status={s.status} />
                </p>
                <p className="text-xs text-slate-500">
                  {s.complete} of {s.assigned} participants complete · {s.started} started
                </p>
              </div>
              <ProgressBar value={s.percent > 1 ? s.percent / 100 : s.percent} label={`${s.venue} ${s.slot} progress`} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ActivityList({ editionId }: { editionId: number }) {
  const q = useQuery({
    queryKey: ["dashboard", "activity", editionId],
    queryFn: () => api.get<Activity[]>("/dashboard/activity", { edition_id: editionId, limit: 20 }),
    refetchInterval: 60_000,
  });
  return (
    <Card title="Recent activity">
      {q.error ? (
        <ErrorPanel error={q.error} />
      ) : !q.data ? (
        <Loading />
      ) : !q.data.length ? (
        <p className="text-sm text-slate-500">Nothing yet.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {q.data.map((a) => (
            <li key={a.id} className="flex flex-wrap justify-between gap-x-3">
              <span>
                <span className="font-medium">{a.actor_name ?? "System"}</span> {titleCase(a.action).toLowerCase()} {a.entity.replace(/_/g, " ")}
                {a.entity_id ? ` #${a.entity_id.slice(0, 8)}` : ""}
              </span>
              <span className="text-xs text-slate-500">{fmtDateTime(a.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function DashboardPage() {
  const { data: me } = useMe();
  const editionId = useEditionId();
  const q = useQuery({
    queryKey: ["dashboard", "summary", editionId],
    queryFn: () => api.get<Summary>("/dashboard/summary", { edition_id: editionId ?? undefined }),
    enabled: !!editionId,
    refetchInterval: 30_000,
  });

  if (!editionId)
    return (
      <EmptyState
        title="No edition yet"
        action={
          can(me, "edition.manage") && (
            <Link to="/editions" className="text-sm font-medium text-brand-700 hover:underline">
              Create an edition →
            </Link>
          )
        }
      >
        An edition (e.g. Laksh Season-6) holds the categories, rounds and participants.
      </EmptyState>
    );
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Loading />;
  const s = q.data;
  const storageTone = s.storage?.uploads_blocked ? "red" : s.storage?.warning_level ? "amber" : undefined;

  return (
    <div className="space-y-4">
      <PageHeader
        title={s.edition?.name ?? "Dashboard"}
        subtitle={s.edition ? `Season ${s.edition.season_no} · ${s.edition.status.toLowerCase()} · updated ${fmtDateTime(s.generated_at)}` : undefined}
      />
      <StorageBanner />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Participants" value={s.participants_total} hint={Object.entries(s.enrollments_by_status).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(" · ")} />
        <Stat
          label="Penalties to review"
          value={s.proposed_penalties}
          tone={s.proposed_penalties ? "amber" : undefined}
          hint={can(me, "penalties.review") && s.proposed_penalties ? <Link className="text-brand-700 hover:underline" to="/review">Open review queue</Link> : undefined}
        />
        <Stat label="Imports awaiting commit" value={s.imports_pending} hint={s.imports_pending ? <Link className="text-brand-700 hover:underline" to="/imports">Open imports</Link> : undefined} />
        <Stat
          label="Document storage"
          value={s.storage ? pct(s.storage.ratio) : "—"}
          tone={storageTone}
          hint={s.storage?.uploads_blocked ? "Photo uploads paused (95% full)" : s.storage?.warning_level ? `Above ${Math.round(s.storage.warning_level * 100)}% warning level` : "of the 1 GB free quota"}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {s.participants_by_category.map((c) => (
          <Stat key={c.category_id} label={c.name} value={c.count} />
        ))}
      </div>

      <Card title="Rounds" bodyClassName="p-0">
        {!s.rounds.length ? (
          <div className="p-4">
            <EmptyState title="No rounds configured">
              {can(me, "rounds.manage") && (
                <Link to="/rounds" className="text-brand-700 hover:underline">
                  Configure rounds
                </Link>
              )}
            </EmptyState>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-3 py-2">Round</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Participants</th>
                  <th className="px-3 py-2 min-w-48">Results entered</th>
                  <th className="px-3 py-2">To review</th>
                  <th className="px-3 py-2">Calculation</th>
                  <th className="px-3 py-2">Go to</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {s.rounds.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-medium">
                      {r.seq}. {r.name}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-3 py-2 tabular">{r.participants}</td>
                    <td className="px-3 py-2">
                      <ProgressBar value={r.cells_expected ? r.cells_entered / r.cells_expected : r.progress} label={`${r.name} progress`} />
                      <span className="text-xs text-slate-500 tabular">
                        {r.cells_entered} / {r.cells_expected} ranking values
                      </span>
                    </td>
                    <td className="px-3 py-2 tabular">{r.proposed_penalties || "—"}</td>
                    <td className="px-3 py-2">
                      {r.calc_stale ? <Badge tone="amber" title="Data changed after the last calculation">stale</Badge> : r.calc_generation >= 0 ? <Badge tone="green">up to date</Badge> : <Badge>not run</Badge>}
                    </td>
                    <td className="px-3 py-2">
                      <RoundLinks me={me} r={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <RoundProgress rounds={s.rounds} />
        <Card title="Participants by category">
          {s.participants_by_category.length ? (
            <>
              <div className="h-56" aria-hidden>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={s.participants_by_category} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Participants" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <table className="sr-only">
                <caption>Participants by category</caption>
                <tbody>
                  {s.participants_by_category.map((c) => (
                    <tr key={c.category_id}>
                      <th>{c.name}</th>
                      <td>{c.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="text-sm text-slate-500">No categories.</p>
          )}
        </Card>
      </div>
      <ActivityList editionId={editionId} />
    </div>
  );
}
