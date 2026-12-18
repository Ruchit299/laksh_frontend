import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { useMe } from "@/auth/session";
import { toast } from "@/components/overlays";
import { Button, Card, EmptyState, ErrorPanel, Input } from "@/components/ui";
import { roundKeys } from "./api";
import { decOrNull, isCancelled, isDecimal, useReasonRetry } from "./shared";
import type { RoundDetail, TaskT } from "./types";

/* ---------------------------------------------------------------- Grades */
function GradeEditor({ task, round, readOnly }: { task: TaskT; round: RoundDetail; readOnly: boolean }) {
  const qc = useQueryClient();
  const reason = useReasonRetry();
  const [rows, setRows] = useState(task.grades.map((g) => ({ grade: g.grade, ordinal: String(g.ordinal), points: g.points ?? "" })));
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setRows(task.grades.map((g) => ({ grade: g.grade, ordinal: String(g.ordinal), points: g.points ?? "" }))), [task.grades]);

  async function save() {
    setError(null);
    const grades = rows.map((r) => ({ grade: r.grade.trim().toUpperCase(), ordinal: Number(r.ordinal), points: decOrNull(r.points) }));
    if (grades.some((g) => !g.grade || !Number.isInteger(g.ordinal) || g.ordinal < 1)) return setError(new Error("Each grade needs a name and a whole-number order ≥ 1"));
    if (new Set(grades.map((g) => g.grade)).size !== grades.length) return setError(new Error("Grade names must be unique"));
    if (new Set(grades.map((g) => g.ordinal)).size !== grades.length) return setError(new Error("Grade orders must be unique"));
    if (rows.some((r) => r.points && !isDecimal(r.points))) return setError(new Error("Points must be numbers (or blank)"));
    setBusy(true);
    try {
      await reason.run((r) => api.put(`/tasks/${task.id}/grades`, { grades, reason: r }));
      toast.success("Grades saved");
      qc.invalidateQueries({ queryKey: roundKeys.detail(round.id) });
    } catch (e) {
      if (!isCancelled(e)) setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={`${task.code} — ${task.name}`} actions={!readOnly && <Button size="sm" variant="secondary" onClick={() => setRows((r) => [...r, { grade: "", ordinal: String(r.length + 1), points: "" }])}>Add grade</Button>}>
      <p className="mb-3 text-xs text-slate-500">
        Grades are stored as an ordered scale (higher order = better). Points are optional and are never pre-filled — what S, G and E mean
        is decision D9.
      </p>
      <div className="space-y-2">
        {rows.length === 0 && <p className="text-sm text-slate-500">No grades defined.</p>}
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
            <Input aria-label="Grade" placeholder="Grade" value={r.grade} disabled={readOnly} onChange={(e) => setRows((a) => a.map((x, j) => (j === i ? { ...x, grade: e.target.value } : x)))} />
            <Input aria-label="Order" placeholder="Order" inputMode="numeric" value={r.ordinal} disabled={readOnly} onChange={(e) => setRows((a) => a.map((x, j) => (j === i ? { ...x, ordinal: e.target.value } : x)))} />
            <Input aria-label="Points (optional)" placeholder="Points (optional)" inputMode="decimal" value={r.points} disabled={readOnly} onChange={(e) => setRows((a) => a.map((x, j) => (j === i ? { ...x, points: e.target.value } : x)))} />
            {!readOnly && <Button size="sm" variant="ghost" aria-label="Remove grade" onClick={() => setRows((a) => a.filter((_, j) => j !== i))}>✕</Button>}
          </div>
        ))}
      </div>
      {!!error && <div className="mt-3"><ErrorPanel error={error} /></div>}
      {!readOnly && <div className="mt-3"><Button loading={busy} onClick={save}>Save grades</Button></div>}
      {reason.dialog}
    </Card>
  );
}

export function GradesTab({ round, readOnly }: { round: RoundDetail; readOnly: boolean }) {
  const tasks = round.tasks.filter((t) => t.measure === "GRADE");
  if (!tasks.length) return <EmptyState title="No grade tasks">Add a task with measure “Grade” (for example the Coordination Test) to define its grade scale.</EmptyState>;
  return <div className="grid gap-4 lg:grid-cols-2">{tasks.map((t) => <GradeEditor key={t.id} task={t} round={round} readOnly={readOnly} />)}</div>;
}

/* ---------------------------------------------------------------- Category standards */
type RuleRow = { min_valid: string; max_valid: string; min_standard: string; max_standard: string };

function StandardsEditor({ task, round, readOnly }: { task: TaskT; round: RoundDetail; readOnly: boolean }) {
  const qc = useQueryClient();
  const reason = useReasonRetry();
  const { data: me } = useMe();
  const cats = (me?.categories ?? []).filter((c) => c.edition_id === round.edition_id);
  const init = () => {
    const m: Record<number, RuleRow> = {};
    for (const c of cats) {
      const r = task.category_rules.find((x) => x.category_id === c.id);
      m[c.id] = { min_valid: r?.min_valid ?? "", max_valid: r?.max_valid ?? "", min_standard: r?.min_standard ?? "", max_standard: r?.max_standard ?? "" };
    }
    return m;
  };
  const [rows, setRows] = useState<Record<number, RuleRow>>(init);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setRows(init()), [task.category_rules, cats.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setError(null);
    for (const r of Object.values(rows))
      for (const v of Object.values(r)) if (v && !isDecimal(v)) return setError(new Error("All limits must be numbers (or blank)"));
    const rules = Object.entries(rows)
      .filter(([, r]) => Object.values(r).some((v) => v !== ""))
      .map(([cid, r]) => ({ category_id: Number(cid), min_valid: decOrNull(r.min_valid), max_valid: decOrNull(r.max_valid), min_standard: decOrNull(r.min_standard), max_standard: decOrNull(r.max_standard) }));
    setBusy(true);
    try {
      await reason.run((rs) => api.put(`/tasks/${task.id}/category-rules`, { rules, reason: rs }));
      toast.success("Category standards saved");
      qc.invalidateQueries({ queryKey: roundKeys.detail(round.id) });
    } catch (e) {
      if (!isCancelled(e)) setError(e);
    } finally {
      setBusy(false);
    }
  }
  const upd = (cid: number, k: keyof RuleRow, v: string) => setRows((a) => ({ ...a, [cid]: { ...a[cid], [k]: v } }));

  return (
    <Card title={`${task.code} — ${task.name} (${task.unit.toLowerCase()})`}>
      <div className="relative overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500"><th className="py-1 pr-3">Category</th><th className="px-1">Valid min</th><th className="px-1">Valid max</th><th className="px-1">Standard min</th><th className="px-1">Standard max</th></tr>
          </thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c.id}>
                <td className="whitespace-nowrap py-1 pr-3">{c.name}</td>
                {(["min_valid", "max_valid", "min_standard", "max_standard"] as const).map((k) => (
                  <td key={k} className="px-1 py-1"><Input aria-label={`${c.name} ${k}`} inputMode="decimal" className="h-9 w-24" value={rows[c.id]?.[k] ?? ""} disabled={readOnly} onChange={(e) => upd(c.id, k, e.target.value)} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">Valid limits are hard (entry is rejected outside them); standards only raise an “outside standard” warning. Blank = not set (nothing is assumed, including women’s standards).</p>
      {!!error && <div className="mt-3"><ErrorPanel error={error} /></div>}
      {!readOnly && <div className="mt-3"><Button loading={busy} onClick={save}>Save standards</Button></div>}
      {reason.dialog}
    </Card>
  );
}

export function StandardsTab({ round, readOnly }: { round: RoundDetail; readOnly: boolean }) {
  const tasks = round.tasks.filter((t) => t.measure !== "GRADE");
  if (!tasks.length) return <EmptyState title="No numeric tasks">Add tasks first.</EmptyState>;
  return <div className="space-y-4">{tasks.map((t) => <StandardsEditor key={t.id} task={t} round={round} readOnly={readOnly} />)}</div>;
}
