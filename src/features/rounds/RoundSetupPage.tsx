import { useState } from "react";
import { Link, useParams } from "react-router";
import { can, useMe } from "@/auth/session";
import { Tabs } from "@/components/overlays";
import { Badge, ErrorPanel, Loading, PageHeader, StatusBadge } from "@/components/ui";
import { useRound } from "./api";
import { GradesTab, StandardsTab } from "./GradesStandardsTabs";
import { ProfileTab } from "./ProfileTab";
import { RulesTab } from "./RulesTab";
import { IssueList } from "./shared";
import { TasksTab } from "./TasksTab";

export default function RoundSetupPage() {
  const id = Number(useParams().id);
  const { data: me } = useMe();
  const { data: round, isLoading, error, refetch } = useRound(id);
  const [tab, setTab] = useState("tasks");
  if (isLoading) return <Loading />;
  if (error || !round) return <ErrorPanel error={error ?? new Error("Round not found")} onRetry={() => refetch()} />;
  const readOnly = round.status === "LOCKED" || !can(me, "rounds.manage");
  return (
    <div>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">{round.name} <StatusBadge status={round.status} />{round.calc_stale && <Badge tone="amber">calculation stale</Badge>}</span>}
        subtitle={<>Round setup · rule version {round.rule_version} · <Link className="text-brand-700 underline" to="/rounds">all rounds</Link> · <Link className="text-brand-700 underline" to={`/rounds/${round.id}/sessions`}>sessions</Link></>}
      />
      {round.status === "LOCKED" && <p className="mb-3 rounded-md bg-violet-50 p-3 text-sm text-violet-900">This round is locked; configuration is read-only. A Super Admin can reopen it with a reason.</p>}
      <div className="mb-4"><IssueList issues={round.readiness} title="Before this round can open" okText="Configuration is ready — the round can be opened." /></div>
      <Tabs value={tab} onValueChange={setTab} tabs={[{ value: "tasks", label: "Tasks" }, { value: "grades", label: "Grades" }, { value: "standards", label: "Category standards" }, { value: "profile", label: "Scoring profile" }, { value: "rules", label: "Penalty rules" }]}>
        {tab === "tasks" && <TasksTab round={round} readOnly={readOnly} />}
        {tab === "grades" && <GradesTab round={round} readOnly={readOnly} />}
        {tab === "standards" && <StandardsTab round={round} readOnly={readOnly} />}
        {tab === "profile" && <ProfileTab round={round} readOnly={readOnly} />}
        {tab === "rules" && <RulesTab round={round} readOnly={readOnly} />}
      </Tabs>
    </div>
  );
}
