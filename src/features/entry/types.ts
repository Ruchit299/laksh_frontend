/** Shapes of GET /api/sessions/{id}/grid (backend app/domains/entry/router.py). */
export interface GridTask {
  id: number;
  code: string;
  name: string;
  measure: "TIME" | "COUNT" | "DISTANCE" | "GRADE" | "POINTS";
  unit: string;
  better: "LOWER" | "HIGHER";
  max_attempts: number;
  attempt_policy: string;
  decimals: number;
  min_valid: string | null;
  max_valid: string | null;
  counts_toward_rank: boolean;
  sort_order: number;
  grades: Array<{ grade: string; ordinal: number }>;
}

export interface GridCell {
  task_id: number;
  attempt_no: number;
  cell_id: number | null;
  version_no: number;
  value: string | null;
  grade: string | null;
  status: string | null;
}

export interface GridPenalty {
  id: number;
  enrollment_id: number;
  task_id: number | null;
  revision_no: number;
  status: string;
  penalty_type_id: number;
  count: number;
  value_override: string | null;
  source: string;
  source_text: string | null;
  reason: string | null;
  updated_at: string | null;
}

export interface GridRemark {
  id: number;
  task_id: number | null;
  revision_no: number;
  status: string;
  kind: string;
  body: string;
}

export interface GridRow {
  enrollment_id: number;
  sr_no: number;
  registration_no: string;
  full_name: string;
  gender: string;
  college_name: string;
  category_id: number;
  category_code: string;
  category_name: string;
  enrollment_status: string;
  round_status: string;
  cells: GridCell[];
  penalties: GridPenalty[];
  remarks: GridRemark[];
}

export interface PenaltyTypeLite {
  id: number;
  code: string;
  label: string;
  effect: string;
  value_unit: string;
}

export interface Grid {
  session: { id: number; round_id: number; venue_id: number; venue_name: string | null; session_date: string; slot_label: string; status: string };
  round: { id: number; edition_id: number; code: string; name: string; status: string; rule_version: number; data_generation: number; calc_generation: number };
  tasks: GridTask[];
  penalty_types: PenaltyTypeLite[];
  rows: GridRow[];
  permissions: { can_enter: boolean; can_correct: boolean; can_remark: boolean };
}

export interface Column {
  key: string;
  task: GridTask;
  attempt: number;
}

export const REMARK_KINDS = ["GENERAL", "TECHNICAL", "RULE_VIOLATION", "PERFORMANCE", "DQ_FLAG"] as const;

export function cellKey(taskId: number, enrollmentId: number, attempt: number) {
  return `r:${taskId}:${enrollmentId}:${attempt}`;
}

export function findCell(row: GridRow, taskId: number, attempt: number): GridCell | undefined {
  return row.cells.find((c) => c.task_id === taskId && c.attempt_no === attempt);
}

export function displayCell(c: { value: string | null; grade: string | null; status: string | null } | undefined | null): string {
  if (!c || !c.status || c.status === "CLEARED") return "";
  if (c.status !== "OK") return c.status;
  return c.grade ?? c.value ?? "";
}

export function columnsOf(tasks: GridTask[]): Column[] {
  return [...tasks]
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
    .flatMap((t) => Array.from({ length: Math.max(1, t.max_attempts) }, (_, i) => ({ key: `${t.id}:${i + 1}`, task: t, attempt: i + 1 })));
}
