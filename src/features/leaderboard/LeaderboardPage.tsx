import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api, ApiError } from "@/api/client";
import { can, useEditionId, useMe } from "@/auth/session";
import { Badge, Button, cx, EmptyState, ErrorPanel, Loading, PageHeader, Select } from "@/components/ui";
import { useRounds } from "@/features/shared/hooks";
import { fmtDateTime, fmtValue } from "@/lib/format";
import { fetchWithEtag } from "./etagFetch";

export interface LbRow {
  rank: number;
  tie: boolean;
  tie_group: number | null;
  enrollment_id: number;
  registration_no: string;
  name: string;
  college: string;
  final_value: string | null;
  unit: string;
  outcome: string;
  cut_status: "IN" | "OUT" | "TIE_AT_CUT" | null;
}

export interface Leaderboard {
  edition_id: number;
  round: { id: number; code: string; name: string; status: string; seq: number } | null;
  calc_generation: number;
  stale: boolean;
  provisional: boolean;
  unit: string | null;
  better: string | null;
  refresh_seconds: number;
  categories: Array<{ category_id: number; code: string; name: string; rows: LbRow[] }>;
  generated_at: string;
}

const CUT_ROW: Record<string, string> = {
  IN: "bg-emerald-50/70",
  TIE_AT_CUT: "bg-amber-50",
  OUT: "",
};

function CategoryTable({ cat, unit, kiosk }: { cat: Leaderboard["categories"][number]; unit: string | null; kiosk: boolean }) {
  return (
    <section aria-label={cat.name} className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <h2 className={cx("border-b border-slate-100 bg-slate-50 px-4 py-2 font-semibold", kiosk ? "text-3xl" : "text-base")}>{cat.name}</h2>
      {!cat.rows.length ? (
        <p className={cx("px-4 py-6 text-slate-500", kiosk && "text-2xl")}>No ranked participants yet.</p>
      ) : (
        <table className={cx("min-w-full", kiosk ? "text-2xl" : "text-sm")}>
          <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2 w-16">Rank</th>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2 hidden sm:table-cell">College</th>
              <th className="px-3 py-2 text-right">Result</th>
              {!kiosk && <th className="px-3 py-2">Cut</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {cat.rows.map((r) => (
              <tr key={r.enrollment_id} className={CUT_ROW[r.cut_status ?? "OUT"]}>
                <td className="px-3 py-1.5 font-semibold tabular">
                  {r.rank}
                  {r.tie && <span title="Tied" className="ml-0.5 text-amber-700">=</span>}
                </td>
                <td className="px-3 py-1.5">
                  <span className="font-medium">{r.name}</span>
                  <span className="ml-2 text-xs text-slate-500">{r.registration_no}</span>
                </td>
                <td className="px-3 py-1.5 hidden sm:table-cell text-slate-600">{r.college}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular">{fmtValue(r.final_value, r.unit ?? unit)}</td>
                {!kiosk && (
                  <td className="px-3 py-1.5">
                    {r.cut_status === "IN" ? <Badge tone="green">in</Badge> : r.cut_status === "TIE_AT_CUT" ? <Badge tone="amber">tie at cut</Badge> : r.cut_status === "OUT" ? <Badge>out</Badge> : null}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function useLeaderboard(editionId: number | null, roundId: number | null, categoryId: number | null) {
  const qc = useQueryClient();
  const key = ["leaderboard", editionId, roundId, categoryId];
  const [interval, setIntervalMs] = useState(15_000);
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const res = await fetchWithEtag<Leaderboard>(`/editions/${editionId}/leaderboard`, {
        round_id: roundId ?? undefined,
        category_id: categoryId ?? undefined,
      });
      if (res.status === 304) {
        const prev = qc.getQueryData<Leaderboard>(key);
        if (prev) return prev;
        // no cached copy (e.g. after reload): refetch without the validator by re-requesting
        const again = await fetchWithEtag<Leaderboard>(`/editions/${editionId}/leaderboard`, { round_id: roundId ?? undefined, category_id: categoryId ?? undefined, _: Date.now() });
        if (again.status === 200) return again.data;
        throw new ApiError(0, "NO_DATA", "Leaderboard not available");
      }
      return res.data;
    },
    enabled: !!editionId,
    refetchInterval: interval,
    refetchIntervalInBackground: true,
    staleTime: 0,
  });
  useEffect(() => {
    const s = q.data?.refresh_seconds;
    if (s && s * 1000 !== interval) setIntervalMs(Math.max(5, s) * 1000);
  }, [q.data?.refresh_seconds, interval]);
  return q;
}

function KioskShell({ editionId }: { editionId: number | null }) {
  const { data: me, isLoading } = useMe();
  const [params] = useSearchParams();
  const roundParam = params.get("round");
  const lb = useLeaderboard(editionId, roundParam ? Number(roundParam) : null, null);
  const settings = useQuery({
    queryKey: ["public-settings"],
    queryFn: () => api.get<{ kiosk_rotate_seconds?: number }>("/admin/public-settings"),
    enabled: !!me && can(me, "dashboard.read"),
    retry: false,
  });
  const rotate = (settings.data?.kiosk_rotate_seconds ?? 20) * 1000;
  const [idx, setIdx] = useState(0);
  const cats = lb.data?.categories ?? [];
  useEffect(() => {
    if (cats.length < 2) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % cats.length), rotate);
    return () => clearInterval(t);
  }, [cats.length, rotate]);

  if (isLoading) return <Loading label="Starting…" />;
  if (!me)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xl font-semibold">Sign in to show the leaderboard</p>
        <Link className="text-lg text-brand-700 underline" to="/login" state={{ from: "/leaderboard/kiosk" + window.location.search }}>
          Sign in
        </Link>
      </div>
    );
  if (!editionId) return <p className="p-6 text-2xl">No active edition.</p>;
  const cat = cats[idx % Math.max(cats.length, 1)];
  return (
    <div className="min-h-screen bg-slate-900 p-4 text-slate-900 md:p-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-white">
        <div>
          <h1 className="text-3xl font-bold md:text-4xl">{lb.data?.round ? lb.data.round.name : "Leaderboard"}</h1>
          {lb.data?.provisional && <p className="mt-1 inline-block rounded bg-amber-400 px-2 py-0.5 text-lg font-semibold text-amber-950">PROVISIONAL</p>}
        </div>
        <div className="flex items-center gap-2">
          {cats.length > 1 && (
            <span className="text-lg text-slate-300">
              {(idx % cats.length) + 1} / {cats.length}
            </span>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void document.documentElement.requestFullscreen?.();
            }}
          >
            Fullscreen
          </Button>
        </div>
      </div>
      {lb.error ? <ErrorPanel error={lb.error} /> : !lb.data ? <Loading /> : cat ? <CategoryTable cat={cat} unit={lb.data.unit} kiosk /> : <p className="text-2xl text-white">No results yet.</p>}
      {lb.data && <p className="mt-3 text-right text-sm text-slate-400">Updated {fmtDateTime(lb.data.generated_at)}</p>}
    </div>
  );
}

function KioskEditionResolver() {
  const [params] = useSearchParams();
  const { data: me } = useMe();
  const fromParam = params.get("edition");
  const active = me?.editions.find((e) => e.status === "ACTIVE")?.id ?? me?.editions[0]?.id ?? null;
  return <KioskShell editionId={fromParam ? Number(fromParam) : active} />;
}

export default function LeaderboardPage({ kiosk }: { kiosk?: boolean }) {
  const [params] = useSearchParams();
  if (kiosk || params.get("kiosk") === "1") return <KioskEditionResolver />;
  return <LeaderboardView />;
}

function LeaderboardView() {
  const editionId = useEditionId();
  const rounds = useRounds(editionId);
  const [roundId, setRoundId] = useState<number | null>(null);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const lb = useLeaderboard(editionId, roundId, categoryId);
  const roundOptions = useMemo(() => (rounds.data ?? []).filter((r) => r.status !== "DRAFT"), [rounds.data]);

  if (!editionId) return <EmptyState title="No edition selected" />;
  const data = lb.data;
  const kioskHref = `/leaderboard/kiosk?edition=${editionId}${roundId ? `&round=${roundId}` : ""}`;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Leaderboard"
        subtitle={data?.round ? `${data.round.name} · refreshes every ${data.refresh_seconds} s` : "Live standings per category"}
        actions={
          <>
            <Select aria-label="Round" className="h-9 w-52" value={roundId ?? ""} onChange={(e) => setRoundId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Latest round</option>
              {roundOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.seq}. {r.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Category" className="h-9 w-48" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">All categories</option>
              {(data?.categories ?? []).map((c) => (
                <option key={c.category_id} value={c.category_id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Link to={kioskHref} className="inline-flex h-9 items-center rounded-md border border-slate-300 bg-white px-3 text-sm hover:bg-slate-50">
              Kiosk view
            </Link>
          </>
        }
      />
      {lb.error && !data ? (
        <ErrorPanel error={lb.error} onRetry={() => lb.refetch()} />
      ) : !data ? (
        <Loading />
      ) : !data.round ? (
        <EmptyState title="No results calculated yet">Standings appear after the first calculation of an open round.</EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {data.provisional && (
              <div role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
                PROVISIONAL — standings may change until the round is approved.
              </div>
            )}
            {data.stale && <Badge tone="amber">Calculation out of date — new results not yet included</Badge>}
            <span className="self-center text-xs text-slate-500">Updated {fmtDateTime(data.generated_at)}</span>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            {data.categories.map((c) => (
              <CategoryTable key={c.category_id} cat={c} unit={data.unit} kiosk={false} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
