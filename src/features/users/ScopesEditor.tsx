import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/api/client";
import { useMe } from "@/auth/session";
import { Button, EmptyState, Field, Select } from "@/components/ui";
import { useRounds } from "@/features/shared/hooks";
import type { ScopeRow } from "./types";

interface SessionLite {
  id: number;
  venue_name: string | null;
  session_date: string;
  slot_label: string;
}

const toNum = (v: string) => (v ? Number(v) : null);

function ScopeRowEditor({ row, onChange, onRemove, index }: { row: ScopeRow; onChange: (r: ScopeRow) => void; onRemove: () => void; index: number }) {
  const { data: me } = useMe();
  const rounds = useRounds(row.edition_id || null);
  const sessions = useQuery({
    queryKey: ["sessions", "byRound", row.round_id],
    queryFn: () => api.get<SessionLite[]>(`/rounds/${row.round_id}/sessions`),
    enabled: !!row.round_id,
  });
  const cats = (me?.categories ?? []).filter((c) => c.edition_id === row.edition_id);
  return (
    <fieldset className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-5" aria-label={`Scope ${index + 1}`}>
      <Field label="Edition">
        <Select
          aria-label={`Scope ${index + 1} edition`}
          value={row.edition_id || ""}
          onChange={(e) => onChange({ edition_id: Number(e.target.value), round_id: null, category_id: null, session_id: null })}
        >
          <option value="">Choose…</option>
          {(me?.editions ?? []).map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Round (optional)">
        <Select
          aria-label={`Scope ${index + 1} round`}
          value={row.round_id ?? ""}
          disabled={!row.edition_id}
          onChange={(e) => onChange({ ...row, round_id: toNum(e.target.value), session_id: null })}
        >
          <option value="">All rounds</option>
          {(rounds.data ?? []).map((r) => (
            <option key={r.id} value={r.id}>
              {r.seq}. {r.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Category (optional)">
        <Select aria-label={`Scope ${index + 1} category`} value={row.category_id ?? ""} disabled={!row.edition_id} onChange={(e) => onChange({ ...row, category_id: toNum(e.target.value) })}>
          <option value="">All categories</option>
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Session (optional)">
        <Select aria-label={`Scope ${index + 1} session`} value={row.session_id ?? ""} disabled={!row.round_id} onChange={(e) => onChange({ ...row, session_id: toNum(e.target.value) })}>
          <option value="">All sessions</option>
          {(sessions.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.venue_name} · {s.session_date} · {s.slot_label}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex items-end">
        <Button variant="ghost" onClick={onRemove} aria-label={`Remove scope ${index + 1}`}>
          Remove
        </Button>
      </div>
    </fieldset>
  );
}

/** Editable list of data scopes. Scoped permissions (marked "S" in the role table) apply only inside these. */
export function ScopesEditor({ initial, onSave, saving }: { initial: ScopeRow[]; onSave: (rows: ScopeRow[]) => void; saving?: boolean }) {
  const [rows, setRows] = useState<ScopeRow[]>(() =>
    initial.map(({ edition_id, round_id, category_id, session_id }) => ({ edition_id, round_id, category_id, session_id })),
  );
  const invalid = rows.some((r) => !r.edition_id);
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Scopes limit where scoped permissions (entry, imports, penalty review, cut-offs for coaches and operators) apply. An empty optional field means "all".
      </p>
      {rows.length === 0 && <EmptyState title="No scopes">Users with scoped roles can do nothing until a scope is added.</EmptyState>}
      {rows.map((r, i) => (
        <ScopeRowEditor
          key={i}
          index={i}
          row={r}
          onChange={(nr) => setRows((rs) => rs.map((x, j) => (j === i ? nr : x)))}
          onRemove={() => setRows((rs) => rs.filter((_, j) => j !== i))}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setRows((rs) => [...rs, { edition_id: 0, round_id: null, category_id: null, session_id: null }])}>
          Add scope
        </Button>
        <Button disabled={invalid} loading={saving} onClick={() => onSave(rows)}>
          Save scopes
        </Button>
      </div>
      {invalid && <p className="text-xs text-red-600">Every scope needs an edition.</p>}
    </div>
  );
}
