import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/api/client";
import { toast } from "@/components/overlays";
import { Badge, Button, Card, ErrorPanel, Field, Input, Loading, Select } from "@/components/ui";
import { roundKeys, usePenaltyRules, usePenaltyTypes } from "./api";
import { IssueList, decOrNull, isCancelled, isDecimal, useReasonRetry } from "./shared";
import type { PenaltyRule, RoundDetail } from "./types";

interface Row {
  penalty_type_id: string;
  target: "TASK" | "ROUND_TOTAL";
  task_id: string;
  value: string;
  max_count: string;
  dq_scope: "" | "TASK" | "ROUND";
}

const fromRule = (r: PenaltyRule): Row => ({
  penalty_type_id: String(r.penalty_type_id), target: r.target, task_id: r.task_id ? String(r.task_id) : "",
  value: r.value ?? "", max_count: r.max_count ? String(r.max_count) : "", dq_scope: r.dq_scope ?? "",
});

export function RulesTab({ round, readOnly }: { round: RoundDetail; readOnly: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = usePenaltyRules(round.id);
  const { data: types } = usePenaltyTypes(round.edition_id);
  const reason = useReasonRetry();
  const [rows, setRows] = useState<Row[]>([]);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setRows(data.rules.map(fromRule)); }, [data]);
  if (isLoading || !types) return <Loading />;

  const typeOf = (id: string) => types.find((t) => String(t.id) === id);
  const set = (i: number, patch: Partial<Row>) => setRows((a) => a.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  function localErrors(): Record<number, string> {
    const e: Record<number, string> = {};
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      const t = typeOf(r.penalty_type_id);
      if (!t) return void (e[i] = "Choose a penalty type");
      if (r.target === "TASK" && !r.task_id) return void (e[i] = "Choose the task this applies to");
      const key = `${r.penalty_type_id}:${r.target === "TASK" ? r.task_id : 0}`;
      if (seen.has(key)) return void (e[i] = "Duplicate rule for this type and target");
      seen.add(key);
      if (t.effect === "DISQUALIFY") { if (!r.dq_scope) e[i] = "Choose the disqualification scope"; return; }
      if (r.value && (!isDecimal(r.value) || Number(r.value) <= 0)) return void (e[i] = "Value must be a positive number");
      if (t.effect === "PERCENT_REDUCTION" && r.value && Number(r.value) > 100) e[i] = "Percent must be ≤ 100";
      if (r.max_count && !/^[1-9]\d*$/.test(r.max_count)) e[i] = "Max count must be a whole number ≥ 1";
    });
    return e;
  }

  async function save() {
    const le = localErrors();
    setRowErrors(le); setError(null);
    if (Object.keys(le).length) return;
    const body = rows.map((r) => {
      const t = typeOf(r.penalty_type_id)!;
      return {
        penalty_type_id: t.id, target: r.target, task_id: r.target === "TASK" ? Number(r.task_id) : null,
        value: t.effect === "DISQUALIFY" ? null : decOrNull(r.value), max_count: r.max_count ? Number(r.max_count) : null,
        dq_scope: t.effect === "DISQUALIFY" ? r.dq_scope : null,
      };
    });
    setBusy(true);
    try {
      const res = await reason.run((rs) => api.post<{ rule_version: number }>(`/rounds/${round.id}/penalty-rules`, { rules: body, reason: rs }));
      toast.success(`Penalty rules saved as version ${res.rule_version}`);
      qc.invalidateQueries({ queryKey: roundKeys.rules(round.id) });
      qc.invalidateQueries({ queryKey: roundKeys.detail(round.id) });
    } catch (e) {
      if (isCancelled(e)) return;
      if (e instanceof ApiError && e.code === "INCOMPATIBLE_PENALTY_UNIT") {
        const m: Record<number, string> = {};
        const det = Array.isArray(e.details) ? (e.details as Array<{ index?: number; message?: string }>) : [];
        det.forEach((d, k) => (m[d.index ?? k] = d.message ?? e.message));
        setRowErrors(Object.keys(m).length ? m : { 0: e.message });
      }
      setError(e);
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
        No penalty values are assumed. A value stays blank until you enter it, and a round cannot open until every rule it uses has a value.
        The unit of each value is fixed by the penalty type; incompatible task/type pairs are rejected.
      </div>
      <IssueList issues={data?.issues} title="Current rule set is not ready" okText={rows.length ? "Current rule set has no open issues." : undefined} />
      <Card title={`Rules — version ${data?.rule_version ?? 0}`} actions={!readOnly && <Button size="sm" variant="secondary" onClick={() => setRows((a) => [...a, { penalty_type_id: "", target: "TASK", task_id: "", value: "", max_count: "", dq_scope: "" }])}>Add rule</Button>}>
        {types.length === 0 && <p className="text-sm text-amber-700">Create penalty types in the Penalty catalogue first.</p>}
        {rows.length === 0 && <p className="text-sm text-slate-500">No rules yet.</p>}
        <div className="space-y-3">
          {rows.map((r, i) => {
            const t = typeOf(r.penalty_type_id);
            const unit = t ? { SECONDS: "seconds", POINTS: "points", PERCENT: "%", NONE: "" }[t.value_unit] : "";
            return (
              <div key={i} className="rounded-md border border-slate-200 p-3">
                <div className="grid grid-cols-1 gap-2 md:grid-cols-6">
                  <Field label="Penalty type" className="md:col-span-2"><Select disabled={readOnly} value={r.penalty_type_id} onChange={(e) => set(i, { penalty_type_id: e.target.value })}><option value="">— choose —</option>{types.map((x) => <option key={x.id} value={x.id}>{x.label} ({x.effect.replace(/_/g, " ").toLowerCase()})</option>)}</Select></Field>
                  <Field label="Applies to"><Select disabled={readOnly} value={r.target} onChange={(e) => set(i, { target: e.target.value as Row["target"], task_id: "" })}><option value="TASK">A task</option><option value="ROUND_TOTAL">Round total</option></Select></Field>
                  {r.target === "TASK" ? (
                    <Field label="Task"><Select disabled={readOnly} value={r.task_id} onChange={(e) => set(i, { task_id: e.target.value })}><option value="">— choose —</option>{round.tasks.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}</Select></Field>
                  ) : <div />}
                  {t?.effect === "DISQUALIFY" ? (
                    <Field label="Disqualify scope"><Select disabled={readOnly} value={r.dq_scope} onChange={(e) => set(i, { dq_scope: e.target.value as Row["dq_scope"] })}><option value="">— choose —</option><option value="TASK">That task only</option><option value="ROUND">Whole round</option></Select></Field>
                  ) : (
                    <Field label={`Value${unit ? ` (${unit})` : ""}`}><Input inputMode="decimal" disabled={readOnly || !t} value={r.value} onChange={(e) => set(i, { value: e.target.value })} placeholder="not set" /></Field>
                  )}
                  <Field label="Max count"><Input inputMode="numeric" disabled={readOnly} value={r.max_count} onChange={(e) => set(i, { max_count: e.target.value })} placeholder="no limit" /></Field>
                </div>
                {rowErrors[i] && <p role="alert" className="mt-2 text-xs text-red-600">{rowErrors[i]}</p>}
                {!readOnly && <div className="mt-1 text-right"><Button size="sm" variant="ghost" onClick={() => setRows((a) => a.filter((_, j) => j !== i))}>Remove</Button></div>}
              </div>
            );
          })}
        </div>
        {!!error && <div className="mt-3"><ErrorPanel error={error} /></div>}
        {!readOnly && <div className="mt-3"><Button loading={busy} onClick={save}>Save as new rule version</Button></div>}
      </Card>

      {data && data.versions.length > 0 && (
        <Card title="Rule version history">
          <ul className="divide-y divide-slate-100 text-sm">
            {data.versions.map((v) => (
              <li key={v.rule_version} className="py-2">
                <div className="flex items-center gap-2"><Badge tone={v.rule_version === data.rule_version ? "green" : "gray"}>v{v.rule_version}</Badge><span className="text-slate-500">{v.created_at?.slice(0, 16).replace("T", " ")}</span></div>
                <ul className="mt-1 text-slate-700">{v.rules.map((r, i) => <li key={i}>{r.penalty_label ?? r.penalty_type_id} → {r.target === "TASK" ? r.task_code : "round total"}: {r.value ?? (r.dq_scope ? `disqualify (${r.dq_scope.toLowerCase()})` : "not set")}</li>)}{v.rules.length === 0 && <li className="text-slate-500">(empty set)</li>}</ul>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {reason.dialog}
    </div>
  );
}
