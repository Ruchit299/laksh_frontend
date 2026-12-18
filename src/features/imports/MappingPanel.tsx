import { useEffect, useState } from "react";
import { api, errorMessage } from "@/api/client";
import { toast } from "@/components/overlays";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { UNIT_LABEL } from "@/lib/format";
import { columnsList, type Batch } from "./types";

export interface RoundTask {
  id: number;
  code: string;
  name: string;
  unit: string;
  measure: string;
  counts_toward_rank?: boolean;
}

const SPECIAL_TARGETS: Array<[string, string]> = [
  ["name", "Participant name"],
  ["reg_no", "Registration no."],
  ["college", "College"],
  ["sr_no", "SR No."],
  ["enrollment_id", "Hidden enrollment id"],
  ["category", "Category"],
  ["gender", "Gender"],
  ["total", "Printed total"],
  ["remarks", "Remarks"],
  ["ignore", "Ignore this column"],
];

function initialValue(target: string | null, taskId: number | null): string {
  if (target === "task" && taskId) return `task:${taskId}`;
  return target ?? "";
}

/** Column → task/field mapping for legacy result sheets (POST /imports/{id}/mapping). */
export function MappingPanel({ batch, tasks, onSaved }: { batch: Batch; tasks: RoundTask[]; onSaved: (b: Batch) => void }) {
  const cols = columnsList(batch.counts);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saveAs, setSaveAs] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setValues(Object.fromEntries(cols.map((c) => [c.header, initialValue(c.target, c.task_id)])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch.id, JSON.stringify(cols)]);

  const unmapped = cols.filter((c) => !values[c.header]).length;
  const submit = async () => {
    const mapping: Record<string, number | string> = {};
    for (const c of cols) {
      const v = values[c.header];
      if (!v) continue;
      mapping[c.header] = v.startsWith("task:") ? Number(v.slice(5)) : v;
    }
    setBusy(true);
    try {
      const b = await api.post<Batch>(`/imports/${batch.id}/mapping`, { mapping, save_as: saveAs.trim() || null });
      toast.success("Mapping applied — the sheet was re-checked");
      onSaved(b);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Map columns" actions={<span className="text-xs text-slate-500">{unmapped ? `${unmapped} column(s) not mapped` : "All columns mapped"}</span>}>
      <p className="mb-3 text-sm text-slate-600">Tell the system what each column of this sheet contains. Values are only read from columns mapped to a task.</p>
      <div className="relative overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500">
              <th className="py-1 pr-3">Sheet column</th>
              <th className="py-1 pr-3">Contains</th>
              <th className="py-1">Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {cols.map((c) => (
              <tr key={`${c.col}-${c.header}`}>
                <td className="py-1.5 pr-3 font-medium">{c.header || `(column ${c.col})`}</td>
                <td className="py-1.5 pr-3">
                  <Select
                    aria-label={`Target for ${c.header}`}
                    className="h-8 min-w-48"
                    value={values[c.header] ?? ""}
                    invalid={!values[c.header]}
                    onChange={(e) => setValues((v) => ({ ...v, [c.header]: e.target.value }))}
                  >
                    <option value="">— choose —</option>
                    <optgroup label="Tasks">
                      {tasks.map((t) => (
                        <option key={t.id} value={`task:${t.id}`}>
                          {t.name} ({t.code}{UNIT_LABEL[t.unit] ? `, ${UNIT_LABEL[t.unit]}` : ""})
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Other">
                      {SPECIAL_TARGETS.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </optgroup>
                  </Select>
                </td>
                <td className="py-1.5 text-xs text-slate-500">{c.auto ? "detected automatically" : c.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Field label="Save as mapping profile (optional)" className="w-64">
          <Input value={saveAs} onChange={(e) => setSaveAs(e.target.value)} placeholder="e.g. 2023 Battery sheet" maxLength={120} />
        </Field>
        <Button onClick={submit} loading={busy} disabled={unmapped > 0}>
          Apply mapping
        </Button>
      </div>
    </Card>
  );
}
