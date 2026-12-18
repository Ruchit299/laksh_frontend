import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, errorMessage } from "@/api/client";
import { ConfirmDialog, Dialog, toast } from "@/components/overlays";
import { Badge, Button, Checkbox, ErrorPanel, Field, Input, Select, Table, Td, Th } from "@/components/ui";
import { roundKeys } from "./api";
import { decOrNull, isCancelled, isDecimal, useReasonRetry } from "./shared";
import { DEFAULT_BETTER, MEASURE_UNIT, type Measure, type RoundDetail, type TaskT } from "./types";

interface TaskForm {
  code: string;
  name: string;
  measure: Measure;
  better: "LOWER" | "HIGHER";
  max_attempts: string;
  attempt_policy: "BEST" | "LAST" | "AVERAGE";
  min_valid: string;
  max_valid: string;
  decimals: string;
  counts_toward_rank: boolean;
  sort_order: string;
}

const blank = (n: number): TaskForm => ({
  code: "", name: "", measure: "TIME", better: "LOWER", max_attempts: "1", attempt_policy: "BEST",
  min_valid: "", max_valid: "", decimals: "2", counts_toward_rank: false, sort_order: String(n),
});

function toForm(t: TaskT): TaskForm {
  return {
    code: t.code, name: t.name, measure: t.measure, better: t.better, max_attempts: String(t.max_attempts),
    attempt_policy: t.attempt_policy, min_valid: t.min_valid ?? "", max_valid: t.max_valid ?? "",
    decimals: String(t.decimals), counts_toward_rank: t.counts_toward_rank, sort_order: String(t.sort_order),
  };
}

export function validateTask(f: TaskForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(f.code)) e.code = "Letters, digits, - or _ (max 32)";
  if (!f.name.trim()) e.name = "Required";
  const att = Number(f.max_attempts);
  if (!Number.isInteger(att) || att < 1 || att > 10) e.max_attempts = "1–10";
  const dec = Number(f.decimals);
  if (!Number.isInteger(dec) || dec < 0 || dec > 3) e.decimals = "0–3";
  if (f.min_valid && !isDecimal(f.min_valid)) e.min_valid = "Number";
  if (f.max_valid && !isDecimal(f.max_valid)) e.max_valid = "Number";
  if (f.min_valid && f.max_valid && isDecimal(f.min_valid) && isDecimal(f.max_valid) && Number(f.min_valid) > Number(f.max_valid))
    e.max_valid = "Must be ≥ minimum";
  return e;
}

export function TasksTab({ round, readOnly }: { round: RoundDetail; readOnly: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<TaskT | "new" | null>(null);
  const [form, setForm] = useState<TaskForm>(blank(0));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState<TaskT | null>(null);
  const reason = useReasonRetry();

  const frozen = editing && editing !== "new" ? editing.has_results : false;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: roundKeys.detail(round.id) });
    qc.invalidateQueries({ queryKey: roundKeys.list(round.edition_id) });
  };

  function open(t: TaskT | "new") {
    setEditing(t);
    setForm(t === "new" ? blank(round.tasks.length) : toForm(t));
    setErrors({});
    setSaveError(null);
  }

  async function save() {
    const e = validateTask(form);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    setSaveError(null);
    const body = {
      code: form.code.trim(), name: form.name.trim(), measure: form.measure, unit: MEASURE_UNIT[form.measure],
      better: form.better, max_attempts: Number(form.max_attempts), attempt_policy: form.attempt_policy,
      min_valid: decOrNull(form.min_valid), max_valid: decOrNull(form.max_valid), decimals: Number(form.decimals),
      counts_toward_rank: form.counts_toward_rank, sort_order: Number(form.sort_order) || 0,
    };
    try {
      await reason.run((r) =>
        editing === "new"
          ? api.post(`/rounds/${round.id}/tasks`, { ...body, reason: r })
          : api.patch(`/tasks/${(editing as TaskT).id}`, {
              ...body,
              clear_valid_range: !body.min_valid && !body.max_valid,
              row_version: (editing as TaskT).row_version,
              reason: r,
            }),
      );
      toast.success("Task saved");
      setEditing(null);
      refresh();
    } catch (err) {
      if (!isCancelled(err)) setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  async function remove(t: TaskT, why: string) {
    try {
      await api.del(`/tasks/${t.id}?reason=${encodeURIComponent(why)}`);
      toast.success(`Task ${t.code} deleted`);
      setDel(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const set = <K extends keyof TaskForm>(k: K, v: TaskForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          Each task has an explicit unit; values of different units are never added together. Situp, Pushup, SBJ and Coordination stay
          unticked for ranking until their business rules are configured.
        </p>
        {!readOnly && <Button onClick={() => open("new")}>Add task</Button>}
      </div>
      <Table>
        <thead>
          <tr>
            <Th>Order</Th><Th>Code</Th><Th>Name</Th><Th>Measure / unit</Th><Th>Better</Th><Th>Attempts</Th><Th>Valid range</Th><Th>Ranks?</Th><Th><span className="sr-only">Actions</span></Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {round.tasks.length === 0 && (
            <tr><Td colSpan={9} className="py-6 text-center text-slate-500">No tasks yet.</Td></tr>
          )}
          {round.tasks.map((t) => (
            <tr key={t.id}>
              <Td className="tabular-nums">{t.sort_order}</Td>
              <Td className="font-mono text-xs">{t.code}</Td>
              <Td>{t.name} {t.has_results && <Badge tone="blue" title="Measure, unit and direction are frozen once results exist">has results</Badge>}</Td>
              <Td>{t.measure} · {t.unit}</Td>
              <Td>{t.better === "LOWER" ? "Lower is better" : "Higher is better"}</Td>
              <Td>{t.max_attempts} · {t.attempt_policy}</Td>
              <Td className="tabular-nums">{t.min_valid ?? "—"} – {t.max_valid ?? "—"}</Td>
              <Td>{t.counts_toward_rank ? <Badge tone="green">Ranking</Badge> : <Badge>Recorded only</Badge>}</Td>
              <Td className="whitespace-nowrap text-right">
                {!readOnly && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => open(t)}>Edit</Button>
                    <Button size="sm" variant="ghost" disabled={t.has_results} title={t.has_results ? "Tasks with results cannot be deleted" : undefined} onClick={() => setDel(t)}>Delete</Button>
                  </>
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>

      <Dialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing === "new" ? "Add task" : `Edit task ${form.code}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button loading={saving} onClick={save}>Save task</Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Code" required error={errors.code}><Input value={form.code} onChange={(e) => set("code", e.target.value)} invalid={!!errors.code} /></Field>
          <Field label="Name" required error={errors.name}><Input value={form.name} onChange={(e) => set("name", e.target.value)} invalid={!!errors.name} /></Field>
          <Field label="Measure" hint={`Unit: ${MEASURE_UNIT[form.measure]}`}>
            <Select value={form.measure} disabled={frozen} onChange={(e) => { const m = e.target.value as Measure; setForm((f) => ({ ...f, measure: m, better: DEFAULT_BETTER[m] })); }}>
              <option value="TIME">Time</option><option value="COUNT">Count (repetitions)</option><option value="DISTANCE">Distance</option><option value="GRADE">Grade</option><option value="POINTS">Points</option>
            </Select>
          </Field>
          <Field label="Better direction">
            <Select value={form.better} disabled={frozen} onChange={(e) => set("better", e.target.value as "LOWER" | "HIGHER")}>
              <option value="LOWER">Lower is better</option><option value="HIGHER">Higher is better</option>
            </Select>
          </Field>
          <Field label="Max attempts" error={errors.max_attempts}><Input inputMode="numeric" value={form.max_attempts} onChange={(e) => set("max_attempts", e.target.value)} invalid={!!errors.max_attempts} /></Field>
          <Field label="Attempt policy" hint="Average needs a rounding decision (D10) and is unavailable until configured.">
            <Select value={form.attempt_policy} onChange={(e) => set("attempt_policy", e.target.value as TaskForm["attempt_policy"])}>
              <option value="BEST">Best attempt</option><option value="LAST">Last attempt</option><option value="AVERAGE" disabled>Average (needs D10)</option>
            </Select>
          </Field>
          <Field label="Valid minimum" error={errors.min_valid} hint="Hard limit; leave blank for none"><Input inputMode="decimal" value={form.min_valid} onChange={(e) => set("min_valid", e.target.value)} invalid={!!errors.min_valid} /></Field>
          <Field label="Valid maximum" error={errors.max_valid}><Input inputMode="decimal" value={form.max_valid} onChange={(e) => set("max_valid", e.target.value)} invalid={!!errors.max_valid} /></Field>
          <Field label="Decimals shown" error={errors.decimals}><Input inputMode="numeric" value={form.decimals} onChange={(e) => set("decimals", e.target.value)} invalid={!!errors.decimals} /></Field>
          <Field label="Display order"><Input inputMode="numeric" value={form.sort_order} onChange={(e) => set("sort_order", e.target.value)} /></Field>
        </div>
        <div className="mt-3"><Checkbox label="Counts toward ranking" checked={form.counts_toward_rank} onChange={(e) => set("counts_toward_rank", e.target.checked)} /></div>
        {frozen && <p className="mt-2 text-xs text-amber-700">Measure, unit and direction are frozen because results exist for this task.</p>}
        {!!saveError && <div className="mt-3"><ErrorPanel error={saveError} /></div>}
      </Dialog>

      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={`Delete task ${del?.code ?? ""}?`}
        message="Only possible while no results, penalty rules or profile references exist."
        danger
        requireReason
        confirmLabel="Delete task"
        onConfirm={(why) => del && remove(del, why)}
      />
      {reason.dialog}
    </div>
  );
}
