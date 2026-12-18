import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { toast } from "@/components/overlays";
import { Badge, Button, Card, Checkbox, ErrorPanel, Field, Input, Loading, Select, Textarea } from "@/components/ui";
import { roundKeys, useProfiles } from "./api";
import { IssueList, decOrNull, isCancelled, isDecimal, issuesOf, useReasonRetry } from "./shared";
import type { Conversion, Issue, Profile, RoundDetail, TieBreakKey } from "./types";

interface ConvForm { type: Conversion["type"] | ""; weight: string; a: string; b: string; rows: Array<[string, string, string]> }
interface ProfileForm {
  result_unit: "SECONDS" | "POINTS";
  result_better: "LOWER" | "HIGHER";
  aggregate: Profile["aggregate"];
  ranking_task_ids: number[];
  expression: string;
  conversions: Record<number, ConvForm>;
  tiebreak: TieBreakKey[];
  percent_base: string;
  percent_combine: string;
  points_floor_zero: "" | "true" | "false";
  rounding_mode: string;
  rounding_places: string;
}

const emptyConv = (): ConvForm => ({ type: "", weight: "", a: "", b: "", rows: [["", "", ""]] });

export function profileToForm(p: Profile | null): ProfileForm {
  const conv: Record<number, ConvForm> = {};
  for (const [tid, c] of Object.entries(p?.conversions ?? {})) {
    conv[Number(tid)] = { type: c.type, weight: c.weight ?? "", a: "a" in c ? c.a : "", b: "b" in c ? c.b : "", rows: "rows" in c ? c.rows : [["", "", ""]] };
  }
  return {
    result_unit: p?.result_unit ?? "SECONDS", result_better: p?.result_better ?? "LOWER", aggregate: p?.aggregate ?? "SUM",
    ranking_task_ids: p?.ranking_task_ids ?? [], expression: p?.expression ?? "", conversions: conv, tiebreak: p?.tiebreak ?? [],
    percent_base: p?.percent_base ?? "", percent_combine: p?.percent_combine ?? "",
    points_floor_zero: p?.points_floor_zero === null || p?.points_floor_zero === undefined ? "" : p.points_floor_zero ? "true" : "false",
    rounding_mode: p?.rounding?.mode ?? "", rounding_places: p?.rounding ? String(p.rounding.places) : "",
  };
}

export function formToPayload(f: ProfileForm) {
  const conversions: Record<string, Conversion> = {};
  if (f.aggregate === "WEIGHTED_POINTS") {
    for (const tid of f.ranking_task_ids) {
      const c = f.conversions[tid];
      if (!c || !c.type) continue;
      const weight = decOrNull(c.weight) ?? undefined;
      if (c.type === "table") conversions[tid] = { type: "table", rows: c.rows.filter((r) => r.some(Boolean)), weight };
      else if (c.type === "linear") conversions[tid] = { type: "linear", a: c.a, b: c.b, weight };
      else conversions[tid] = { type: c.type, weight } as Conversion;
    }
  }
  return {
    result_unit: f.result_unit, result_better: f.result_better, aggregate: f.aggregate, ranking_task_ids: f.ranking_task_ids,
    expression: f.aggregate === "EXPRESSION" ? f.expression.trim() : null,
    conversions: f.aggregate === "WEIGHTED_POINTS" ? conversions : null,
    tiebreak: f.tiebreak.length ? f.tiebreak : null,
    incomplete_policy: "HOLD",
    percent_base: f.percent_base || null, percent_combine: f.percent_combine || null,
    points_floor_zero: f.points_floor_zero === "" ? null : f.points_floor_zero === "true",
    rounding: f.rounding_mode ? { mode: f.rounding_mode, places: Number(f.rounding_places || 0) } : null,
  };
}

interface ValidateResp {
  valid: boolean;
  errors: Issue[];
  decision_issues: Issue[];
  rule_issues: Issue[];
  dry_run: Array<{ label?: string; ok: boolean; outcome?: string; final?: string; unit?: string; error?: string }>;
}

export function ProfileTab({ round, readOnly }: { round: RoundDetail; readOnly: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useProfiles(round.id);
  const reason = useReasonRetry();
  const [form, setForm] = useState<ProfileForm>(profileToForm(null));
  const [samples, setSamples] = useState<Array<Record<string, string>>>([]);
  const [validation, setValidation] = useState<ValidateResp | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<"" | "validate" | "save">("");

  useEffect(() => { if (data) setForm(profileToForm(data.current)); }, [data]);
  if (isLoading) return <Loading />;

  const rankable = round.tasks;
  const set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggleTask = (id: number) => set("ranking_task_ids", form.ranking_task_ids.includes(id) ? form.ranking_task_ids.filter((x) => x !== id) : [...form.ranking_task_ids, id]);
  const conv = (id: number) => form.conversions[id] ?? emptyConv();
  const setConv = (id: number, patch: Partial<ConvForm>) => setForm((f) => ({ ...f, conversions: { ...f.conversions, [id]: { ...conv(id), ...patch } } }));

  function sampleBody() {
    return samples
      .map((s, i) => ({ label: `Sample ${i + 1}`, values: Object.fromEntries(Object.entries(s).filter(([, v]) => v.trim() !== "")) }))
      .filter((s) => Object.keys(s.values).length);
  }

  async function validate() {
    setBusy("validate"); setError(null);
    try {
      setValidation(await api.post<ValidateResp>(`/rounds/${round.id}/scoring-profiles/validate`, { profile: formToPayload(form), samples: sampleBody() }));
    } catch (e) {
      const iss = issuesOf(e);
      if (iss) setValidation({ valid: false, errors: iss, decision_issues: [], rule_issues: [], dry_run: [] });
      else setError(e);
    } finally { setBusy(""); }
  }

  async function save() {
    for (const [, c] of Object.entries(form.conversions))
      if (c.type === "linear" && (!isDecimal(c.a) || !isDecimal(c.b))) return setError(new Error("Linear conversion needs numeric a and b"));
    setBusy("save"); setError(null);
    try {
      const res = await reason.run((r) => api.post<{ warnings: Issue[]; rule_version: number }>(`/rounds/${round.id}/scoring-profiles`, { ...formToPayload(form), reason: r }));
      toast.success(`Scoring profile saved (rule version ${res.rule_version})`);
      qc.invalidateQueries({ queryKey: roundKeys.profiles(round.id) });
      qc.invalidateQueries({ queryKey: roundKeys.detail(round.id) });
      setValidation(null);
    } catch (e) {
      if (!isCancelled(e)) { const iss = issuesOf(e); iss ? setValidation({ valid: false, errors: iss, decision_issues: [], rule_issues: [], dry_run: [] }) : setError(e); }
    } finally { setBusy(""); }
  }

  const cur = data?.current;
  return (
    <div className="space-y-4">
      <Card title="Scoring profile" actions={cur ? <Badge tone="blue">Current: version {cur.version}</Badge> : <Badge tone="amber">None yet</Badge>}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label="Result unit" hint="SUM needs all ranking tasks in this unit"><Select value={form.result_unit} disabled={readOnly} onChange={(e) => set("result_unit", e.target.value as ProfileForm["result_unit"])}><option value="SECONDS">Seconds</option><option value="POINTS">Points</option></Select></Field>
          <Field label="Better direction"><Select value={form.result_better} disabled={readOnly} onChange={(e) => set("result_better", e.target.value as ProfileForm["result_better"])}><option value="LOWER">Lower is better</option><option value="HIGHER">Higher is better</option></Select></Field>
          <Field label="Aggregate"><Select value={form.aggregate} disabled={readOnly} onChange={(e) => set("aggregate", e.target.value as Profile["aggregate"])}><option value="SUM">Sum (same unit)</option><option value="WEIGHTED_POINTS">Weighted points (conversions)</option><option value="EXPRESSION">Typed expression</option></Select></Field>
        </div>

        <fieldset className="mt-4">
          <legend className="text-sm font-medium text-slate-700">Ranking tasks</legend>
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            {rankable.map((t) => <Checkbox key={t.id} disabled={readOnly} checked={form.ranking_task_ids.includes(t.id)} onChange={() => toggleTask(t.id)} label={<>{t.code} <span className="text-slate-400">({t.unit.toLowerCase()})</span></>} />)}
          </div>
        </fieldset>

        {form.aggregate === "EXPRESSION" && (
          <div className="mt-4"><Field label="Expression" hint="Task codes, numbers, + − × ÷, min, max, abs, round(x, n). Units are type-checked; the result unit must equal the result unit above."><Textarea rows={2} disabled={readOnly} value={form.expression} onChange={(e) => set("expression", e.target.value)} placeholder="M60 + SR + VD" /></Field></div>
        )}

        {form.aggregate === "WEIGHTED_POINTS" && (
          <div className="mt-4 space-y-3">
            <p className="text-sm font-medium text-slate-700">Conversions to points (per ranking task)</p>
            {form.ranking_task_ids.length === 0 && <p className="text-sm text-slate-500">Select ranking tasks first.</p>}
            {form.ranking_task_ids.map((tid) => {
              const t = round.tasks.find((x) => x.id === tid)!; const c = conv(tid);
              return (
                <div key={tid} className="rounded-md border border-slate-200 p-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Field label={`${t.code} conversion`}><Select disabled={readOnly} value={c.type} onChange={(e) => setConv(tid, { type: e.target.value as ConvForm["type"] })}><option value="">— choose —</option><option value="identity">Already points</option><option value="grade_points">Grade → points (from grade scale)</option><option value="table">Range table</option><option value="linear">Linear a·x + b</option></Select></Field>
                    <Field label="Weight (optional)"><Input inputMode="decimal" disabled={readOnly} value={c.weight} onChange={(e) => setConv(tid, { weight: e.target.value })} /></Field>
                  </div>
                  {c.type === "linear" && <div className="mt-2 grid grid-cols-2 gap-2"><Field label="a"><Input inputMode="decimal" disabled={readOnly} value={c.a} onChange={(e) => setConv(tid, { a: e.target.value })} /></Field><Field label="b"><Input inputMode="decimal" disabled={readOnly} value={c.b} onChange={(e) => setConv(tid, { b: e.target.value })} /></Field></div>}
                  {c.type === "table" && (
                    <div className="mt-2 space-y-1">
                      {c.rows.map((r, i) => (
                        <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                          {[0, 1, 2].map((k) => <Input key={k} aria-label={["From", "To", "Points"][k]} placeholder={["From", "To", "Points"][k]} inputMode="decimal" disabled={readOnly} value={r[k]} onChange={(e) => setConv(tid, { rows: c.rows.map((x, j) => (j === i ? (x.map((v, m) => (m === k ? e.target.value : v)) as [string, string, string]) : x)) })} />)}
                          {!readOnly && <Button size="sm" variant="ghost" aria-label="Remove row" onClick={() => setConv(tid, { rows: c.rows.filter((_, j) => j !== i) })}>✕</Button>}
                        </div>
                      ))}
                      {!readOnly && <Button size="sm" variant="secondary" onClick={() => setConv(tid, { rows: [...c.rows, ["", "", ""]] })}>Add range</Button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-4">
          <p className="text-sm font-medium text-slate-700">Tie-break order</p>
          <p className="text-xs text-slate-500">Leave empty to have the coach resolve ties manually — no order is assumed.</p>
          <ol className="mt-2 space-y-1">
            {form.tiebreak.map((k, i) => (
              <li key={i} className="flex items-center gap-2 text-sm">
                <span className="w-5 text-slate-500">{i + 1}.</span>
                <Select className="max-w-xs" disabled={readOnly} value={k.type === "task" ? `t${k.task_id}` : "raw"} onChange={(e) => set("tiebreak", form.tiebreak.map((x, j) => (j === i ? (e.target.value === "raw" ? { type: "raw_total" } : { type: "task", task_id: Number(e.target.value.slice(1)) }) : x)))}>
                  <option value="raw">Raw total</option>
                  {rankable.map((t) => <option key={t.id} value={`t${t.id}`}>{t.code}</option>)}
                </Select>
                {!readOnly && <><Button size="sm" variant="ghost" disabled={i === 0} aria-label="Move up" onClick={() => set("tiebreak", form.tiebreak.map((_, j, a) => (j === i - 1 ? a[i] : j === i ? a[i - 1] : a[j])))}>↑</Button><Button size="sm" variant="ghost" aria-label="Remove" onClick={() => set("tiebreak", form.tiebreak.filter((_, j) => j !== i))}>✕</Button></>}
              </li>
            ))}
          </ol>
          {!readOnly && <Button size="sm" variant="secondary" className="mt-2" onClick={() => set("tiebreak", [...form.tiebreak, { type: "raw_total" }])}>Add tie-break key</Button>}
        </div>

        <div className="mt-4 rounded-md bg-slate-50 p-3">
          <p className="text-sm font-medium text-slate-700">Incomplete results</p>
          <p className="text-xs text-slate-600">Hold: a participant missing a ranking task (or with Foul/DNS/DNF) is listed as incomplete and not ranked until the coach decides. Other policies are unavailable until decision D5.</p>
        </div>

        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">Percentage / floor / rounding settings (only needed if percentage penalties or point deductions are used — D10)</summary>
          <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
            <Field label="Percent base"><Select disabled={readOnly} value={form.percent_base} onChange={(e) => set("percent_base", e.target.value)}><option value="">Not decided</option><option value="RAW">Raw value</option><option value="AFTER_ABSOLUTE">After absolute penalties</option></Select></Field>
            <Field label="Percent combination"><Select disabled={readOnly} value={form.percent_combine} onChange={(e) => set("percent_combine", e.target.value)}><option value="">Not decided</option><option value="ADDITIVE">Additive</option><option value="COMPOUND">Compounding</option></Select></Field>
            <Field label="Floor points at zero"><Select disabled={readOnly} value={form.points_floor_zero} onChange={(e) => set("points_floor_zero", e.target.value as ProfileForm["points_floor_zero"])}><option value="">Not decided</option><option value="true">Yes</option><option value="false">No</option></Select></Field>
            <Field label="Rounding mode"><Select disabled={readOnly} value={form.rounding_mode} onChange={(e) => set("rounding_mode", e.target.value)}><option value="">Not decided</option>{["HALF_UP", "HALF_EVEN", "DOWN", "UP", "FLOOR", "CEILING"].map((m) => <option key={m}>{m}</option>)}</Select></Field>
            <Field label="Decimal places"><Input inputMode="numeric" disabled={readOnly} value={form.rounding_places} onChange={(e) => set("rounding_places", e.target.value)} /></Field>
          </div>
        </details>
      </Card>

      <Card title="Dry run (optional)" actions={!readOnly && <Button size="sm" variant="secondary" onClick={() => setSamples((s) => [...s, {}])}>Add sample row</Button>}>
        <p className="mb-2 text-xs text-slate-500">Enter example values per task to see how this profile would score them. Use 7.37, a grade letter, or FOUL/DNS/DNF.</p>
        {samples.length === 0 && <p className="text-sm text-slate-500">No sample rows.</p>}
        {samples.map((s, i) => (
          <div key={i} className="mb-2 flex flex-wrap items-end gap-2">
            <span className="w-16 text-sm text-slate-500">#{i + 1}</span>
            {rankable.map((t) => <Input key={t.id} aria-label={`Sample ${i + 1} ${t.code}`} placeholder={t.code} className="w-24" value={s[t.code] ?? ""} onChange={(e) => setSamples((a) => a.map((x, j) => (j === i ? { ...x, [t.code]: e.target.value } : x)))} />)}
            <Button size="sm" variant="ghost" aria-label="Remove sample" onClick={() => setSamples((a) => a.filter((_, j) => j !== i))}>✕</Button>
          </div>
        ))}
      </Card>

      {!!error && <ErrorPanel error={error} />}
      {validation && (
        <div className="space-y-2">
          {validation.valid && validation.errors.length === 0 ? <p className="text-sm text-emerald-700">✓ Profile units check out.</p> : <IssueList issues={validation.errors} title="Profile problems" />}
          <IssueList issues={validation.decision_issues} title="Needs a business decision" />
          <IssueList issues={validation.rule_issues} title="Penalty rule issues" />
          {validation.dry_run.length > 0 && (
            <ul className="rounded-md border border-slate-200 bg-white p-3 text-sm">
              {validation.dry_run.map((d, i) => <li key={i}>{d.label ?? `Sample ${i + 1}`}: {d.ok ? <><b className="tabular-nums">{d.final ?? "—"}</b> {d.unit?.toLowerCase()} <Badge>{d.outcome}</Badge></> : <span className="text-red-700">{d.error}</span>}</li>)}
            </ul>
          )}
        </div>
      )}
      {!readOnly && <div className="flex gap-2"><Button variant="secondary" loading={busy === "validate"} onClick={validate}>Validate</Button><Button loading={busy === "save"} onClick={save}>Save as new version</Button></div>}

      {data && data.versions.length > 0 && (
        <Card title="Version history"><ul className="divide-y divide-slate-100 text-sm">{data.versions.map((v) => <li key={v.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span>Version {v.version} · {v.aggregate} · {v.result_unit.toLowerCase()} · {v.result_better === "LOWER" ? "lower" : "higher"} better · {v.ranking_task_ids.length} ranking task(s)</span><span className="text-slate-500">{v.created_at?.slice(0, 16).replace("T", " ")}</span></li>)}</ul></Card>
      )}
      {reason.dialog}
    </div>
  );
}
