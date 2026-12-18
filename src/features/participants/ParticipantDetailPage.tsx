import { useState } from "react";
import { Link, useParams } from "react-router";
import { api, downloadFile, errorMessage } from "@/api/client";
import { can, useMe } from "@/auth/session";
import { ConfirmDialog, toast } from "@/components/overlays";
import { Badge, Button, Card, EmptyState, ErrorPanel, Loading, PageHeader, StatusBadge } from "@/components/ui";
import { useApiMutation } from "@/features/shared/hooks";
import { fmtDate, fmtDateTime, fmtValue, titleCase } from "@/lib/format";
import { useHistory, useParticipant, type Enrollment, type HistoryRound, type Version } from "./api";
import { ParticipantDialog } from "./ParticipantForm";

type StatusAction = "withdraw" | "disqualify" | "reinstate";

const ACTION_TEXT: Record<StatusAction, { title: string; message: string; label: string; danger: boolean }> = {
  withdraw: {
    title: "Withdraw participant",
    message: "The participant is marked WITHDRAWN in current and future rounds. Existing results stay and are shown as not eligible. Approvals of affected rounds are invalidated.",
    label: "Withdraw",
    danger: true,
  },
  disqualify: {
    title: "Disqualify participant",
    message: "The participant is marked DISQUALIFIED in current and future rounds. Existing results stay. Approvals of affected rounds are invalidated.",
    label: "Disqualify",
    danger: true,
  },
  reinstate: {
    title: "Reinstate participant",
    message: "The participant becomes eligible again in rounds that are not locked. Approvals of affected rounds are invalidated.",
    label: "Reinstate",
    danger: false,
  },
};

function versionValue(v: Version | null | undefined) {
  if (!v) return "—";
  if (v.status !== "OK") return v.status;
  return v.value_grade ?? fmtValue(v.value_num, v.unit);
}

function VersionList({ versions }: { versions: Version[] }) {
  return (
    <ol className="mt-1 space-y-1 border-l-2 border-slate-200 pl-3 text-xs text-slate-600">
      {versions.map((v) => (
        <li key={v.id}>
          <span className="font-medium text-slate-800">v{v.version_no}</span> {versionValue(v)} · {titleCase(v.change_kind)} via {titleCase(v.source)} · {fmtDateTime(v.created_at)} · user #
          {v.actor_id}
          {v.reason && <span className="italic"> — “{v.reason}”</span>}
        </li>
      ))}
    </ol>
  );
}

function RoundBlock({ r }: { r: HistoryRound }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const unit = r.calc?.result_unit;
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {r.round_name} <StatusBadge status={r.round_status} />
        </span>
      }
      actions={<StatusBadge status={r.participant_status} />}
    >
      <div className="grid gap-4 md:grid-cols-3">
        <div className="text-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">Session</p>
          {r.session ? (
            <p>
              {r.session.venue} · {fmtDate(r.session.date)} · {r.session.slot} · SR {r.session.sr_no}
            </p>
          ) : (
            <p className="text-slate-500">Not assigned</p>
          )}
          <p className="mt-2 text-xs text-slate-500">Entered round by {titleCase(r.source)}</p>
        </div>
        <div className="text-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">Calculated result</p>
          {r.calc ? (
            <dl className="grid grid-cols-2 gap-x-2">
              <dt className="text-slate-500">Raw total</dt>
              <dd className="tabular">{fmtValue(r.calc.raw_total, unit)}</dd>
              {r.calc.time_penalty_seconds && (
                <>
                  <dt className="text-slate-500">Time penalties</dt>
                  <dd className="tabular">+{fmtValue(r.calc.time_penalty_seconds, "SECONDS")}</dd>
                </>
              )}
              {r.calc.points_deduction && (
                <>
                  <dt className="text-slate-500">Points deducted</dt>
                  <dd className="tabular">−{fmtValue(r.calc.points_deduction, "POINTS")}</dd>
                </>
              )}
              {r.calc.percent_reduction && (
                <>
                  <dt className="text-slate-500">Reduction</dt>
                  <dd className="tabular">{fmtValue(r.calc.percent_reduction, "PERCENT")}</dd>
                </>
              )}
              <dt className="font-medium">Final</dt>
              <dd className="font-semibold tabular">{fmtValue(r.calc.final_value, unit)}</dd>
              <dt className="text-slate-500">Outcome</dt>
              <dd>
                <StatusBadge status={r.calc.outcome} />
              </dd>
            </dl>
          ) : (
            <p className="text-slate-500">Not calculated yet</p>
          )}
        </div>
        <div className="text-sm">
          <p className="text-xs font-semibold uppercase text-slate-500">Rank & decisions</p>
          {r.rank ? (
            <p>
              Rank <span className="font-semibold">{r.rank.rank}</span> {r.rank.tie_group != null && <Badge tone="amber">tie group {r.rank.tie_group}</Badge>}{" "}
              <StatusBadge status={r.rank.provisional} />
            </p>
          ) : (
            <p className="text-slate-500">Not ranked</p>
          )}
          <ul className="mt-1 space-y-1">
            {r.decisions.map((d) => (
              <li key={d.id} className={d.superseded_by ? "text-slate-400 line-through" : ""}>
                <StatusBadge status={d.decision} /> {titleCase(d.basis)} · {fmtDateTime(d.decided_at)}
                {d.reason && <span className="italic"> — {d.reason}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {r.results && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Task results</p>
          {r.results.length === 0 ? (
            <p className="text-sm text-slate-500">No values entered.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
              {r.results.map((c) => (
                <li key={c.cell_id} className="px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {c.task_name}
                      {c.attempt_no > 1 && <span className="text-slate-500"> (attempt {c.attempt_no})</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-medium tabular">{versionValue(c.current)}</span>
                      {c.versions.length > 1 && (
                        <button className="text-xs text-brand-700 hover:underline" aria-expanded={!!open[`c${c.cell_id}`]} onClick={() => toggle(`c${c.cell_id}`)}>
                          {open[`c${c.cell_id}`] ? "Hide" : `${c.versions.length} versions`}
                        </button>
                      )}
                    </span>
                  </div>
                  {(open[`c${c.cell_id}`] || c.versions.length === 1) && <VersionList versions={c.versions} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {r.penalties && r.penalties.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Penalties</p>
          <ul className="space-y-2">
            {r.penalties.map((p) => {
              const cur = p.revisions[p.revisions.length - 1];
              return (
                <li key={p.id} className="rounded-md border border-slate-200 px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {cur?.penalty_type_label} × {cur?.count}
                      {cur?.value_override && <span className="text-slate-500"> (override {cur.value_override})</span>}
                    </span>
                    <StatusBadge status={p.current_status} />
                  </div>
                  <ol className="mt-1 space-y-0.5 border-l-2 border-slate-200 pl-3 text-xs text-slate-600">
                    {p.revisions.map((rv) => (
                      <li key={rv.revision_no}>
                        r{rv.revision_no} {titleCase(rv.action)} → {rv.status_after} · {titleCase(rv.source)} · {fmtDateTime(rv.created_at)} · user #{rv.actor_id}
                        {rv.source_text && <span> · “{rv.source_text}”</span>}
                        {rv.reason && <span className="italic"> — {rv.reason}</span>}
                      </li>
                    ))}
                  </ol>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {r.remarks && r.remarks.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Remarks</p>
          <ul className="space-y-2">
            {r.remarks.map((m) => {
              const cur = m.revisions[m.revisions.length - 1];
              return (
                <li key={m.id} className="rounded-md border border-slate-200 px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={m.current_status === "WITHDRAWN" ? "text-slate-400 line-through" : ""}>{cur?.body}</span>
                    <Badge>{titleCase(cur?.kind)}</Badge>
                  </div>
                  {m.revisions.length > 1 && (
                    <ol className="mt-1 space-y-0.5 border-l-2 border-slate-200 pl-3 text-xs text-slate-600">
                      {m.revisions.map((rv) => (
                        <li key={rv.revision_no}>
                          r{rv.revision_no} {titleCase(rv.action)}: “{rv.body}” · {fmtDateTime(rv.created_at)} · user #{rv.actor_id}
                          {rv.reason && <span className="italic"> — {rv.reason}</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}

function Profile({ e, canManage, showContact }: { e: Enrollment; canManage: boolean; showContact: boolean }) {
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<StatusAction | null>(null);
  const [printing, setPrinting] = useState(false);
  const change = useApiMutation(
    (v: { action: StatusAction; reason: string }) => api.post<Enrollment>(`/enrollments/${e.id}/${v.action}`, { reason: v.reason }),
    {
      invalidate: [["participant", e.id], ["participants"]],
      success: (r) =>
        `Status is now ${r.status.toLowerCase()}` +
        (r.locked_rounds_unchanged?.length ? ` (${r.locked_rounds_unchanged.length} locked round(s) unchanged)` : ""),
      onSuccess: () => setAction(null),
    },
  );
  const actions: StatusAction[] = e.status === "WITHDRAWN" || e.status === "DISQUALIFIED" ? ["reinstate"] : ["withdraw", "disqualify"];
  const printCard = async () => {
    setPrinting(true);
    try {
      await downloadFile(`/editions/${e.edition_id}/id-cards.pdf`, { college: e.college_id, category: e.category_id }, "id-cards.pdf");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPrinting(false);
    }
  };
  return (
    <Card
      title="Profile"
      actions={
        canManage && (
          <>
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
              Edit
            </Button>
            {actions.map((a) => (
              <Button key={a} size="sm" variant={ACTION_TEXT[a].danger ? "danger" : "success"} onClick={() => setAction(a)}>
                {ACTION_TEXT[a].label}
              </Button>
            ))}
          </>
        )
      }
    >
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <dt className="text-slate-500">Registration no</dt>
          <dd className="font-mono">{e.registration_no}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Gender</dt>
          <dd>{e.gender === "M" ? "Male" : "Female"}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Date of birth</dt>
          <dd>{fmtDate(e.dob)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">College</dt>
          <dd>{e.college_name}</dd>
        </div>
        <div>
          <dt className="text-slate-500">University</dt>
          <dd>
            {e.university_name} {e.is_ksv && <Badge tone="blue">KSV</Badge>}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Category</dt>
          <dd>{e.category_name}</dd>
        </div>
        {showContact && (
          <>
            <div>
              <dt className="text-slate-500">Phone</dt>
              <dd>{e.phone || "—"}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Email</dt>
              <dd>{e.email || "—"}</dd>
            </div>
          </>
        )}
        <div>
          <dt className="text-slate-500">Status</dt>
          <dd>
            <StatusBadge status={e.status} />
            {e.status_reason && <span className="ml-1 text-xs italic text-slate-500">{e.status_reason}</span>}
          </dd>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <dt className="text-slate-500">QR lookup link</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-slate-100 px-1.5 py-0.5 text-xs">{`${window.location.origin}/q/${e.qr_token}`}</code>
            {canManage && (
              <Button size="sm" variant="secondary" loading={printing} onClick={printCard} title="Downloads ID cards for this participant's college and category">
                Print ID card
              </Button>
            )}
          </dd>
        </div>
      </dl>
      {canManage && <ParticipantDialog open={editing} onOpenChange={setEditing} editionId={e.edition_id} existing={e} showContact={showContact} />}
      <ConfirmDialog
        open={!!action}
        onOpenChange={(o) => !o && setAction(null)}
        title={action ? ACTION_TEXT[action].title : ""}
        message={action ? ACTION_TEXT[action].message : undefined}
        confirmLabel={action ? ACTION_TEXT[action].label : "Confirm"}
        danger={action ? ACTION_TEXT[action].danger : false}
        requireReason
        busy={change.isPending}
        onConfirm={(reason) => action && change.mutate({ action, reason })}
      />
    </Card>
  );
}

export default function ParticipantDetailPage() {
  const id = Number(useParams().id);
  const { data: me } = useMe();
  const participant = useParticipant(id);
  const history = useHistory(id);
  if (participant.isLoading) return <Loading />;
  if (participant.error || !participant.data) return <ErrorPanel error={participant.error ?? new Error("Participant not found")} onRetry={() => participant.refetch()} />;
  const e = participant.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title={e.full_name}
        subtitle={`${e.registration_no} · ${e.category_name ?? ""}`}
        actions={
          <Link to="/participants" className="text-sm text-brand-700 hover:underline">
            ← All participants
          </Link>
        }
      />
      <Profile e={e} canManage={can(me, "participants.manage")} showContact={can(me, "participants.contact")} />
      <h2 className="pt-2 text-lg font-semibold">Performance history</h2>
      {history.isLoading ? (
        <Loading />
      ) : history.error ? (
        <ErrorPanel error={history.error} onRetry={() => history.refetch()} />
      ) : !history.data?.rounds.length ? (
        <EmptyState title="Not in any round yet">The participant is added to the first round when it is open or seeded.</EmptyState>
      ) : (
        <>
          {!history.data.detail && <p className="text-sm text-slate-500">Detailed values and revisions need the results permission.</p>}
          {history.data.rounds.map((r) => (
            <RoundBlock key={r.round_id} r={r} />
          ))}
        </>
      )}
    </div>
  );
}
