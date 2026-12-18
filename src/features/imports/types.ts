/** Import batch contracts (backend app/domains/imports). */
export interface BatchMessage {
  level: "ERROR" | "WARNING" | "INFO";
  code: string;
  message: string;
  duplicate_of_batch_id?: number;
  [k: string]: unknown;
}

export interface ColumnMap {
  col: number;
  header: string;
  target: string | null;
  task_id: number | null;
  auto: boolean;
  note?: string | null;
}

export interface BatchCounts {
  total?: number;
  ok?: number;
  warning?: number;
  error?: number;
  values?: number;
  unchanged_values?: number;
  penalties?: number;
  unknown_remarks?: number;
  header_row?: number;
  header_lines?: string[];
  columns?: ColumnMap[] | Record<string, string>;
  unmapped_columns?: string[];
  warnings?: Array<BatchMessage | string>;
  duplicates?: number;
  missing_in_file?: number[];
  commit?: { committed?: number; skipped?: number; values_written?: number; penalties_proposed?: number };
  values_written?: number;
  penalties_proposed?: number;
  revert?: { reverted_cells?: number; skipped?: number; penalties_withdrawn?: number };
  [k: string]: unknown;
}

export interface Batch {
  id: number;
  edition_id: number;
  round_id: number | null;
  session_id: number | null;
  kind: "PARTICIPANTS" | "RESULTS" | "COLLEGES";
  file_id: string;
  file_name?: string | null;
  file_sha256?: string | null;
  status: "VALIDATED" | "COMMITTED" | "PARTIAL" | "REVERTED" | "FAILED";
  counts: BatchCounts | null;
  duplicate_of_batch_id: number | null;
  template_version?: string | null;
  mapping_profile_id?: number | null;
  created_by?: number;
  created_by_name?: string | null;
  created_at: string;
  committed_by?: number | null;
  committed_at?: string | null;
  reverted_by?: number | null;
  reverted_at?: string | null;
  revert_reason?: string | null;
}

export interface SkippedCell {
  cell_id: number;
  task_id: number;
  enrollment_id: number;
  attempt_no: number;
  current_version_no: number;
  import_version_no: number;
}

export interface RevertResult extends Batch {
  result?: { reverted_cells: number; skipped_cells: SkippedCell[]; penalties_withdrawn: number };
}

export interface ValueCell {
  raw?: unknown;
  value?: string | null;
  grade?: string | null;
  status?: string | null;
  unit?: string | null;
  old_value?: string | null;
  old_grade?: string | null;
  old_status?: string | null;
  old_version_no?: number | null;
  unchanged?: boolean;
}

export interface ImportRow {
  id: number;
  row_no: number;
  status: "OK" | "WARNING" | "ERROR" | "SKIPPED" | "COMMITTED";
  payload: Record<string, any>;
  messages: BatchMessage[] | null;
  matched_enrollment_id: number | null;
}

export interface MappingProfile {
  id: number;
  name: string;
  kind: string;
  mapping: Record<string, unknown>;
  created_at: string;
}

export interface SessionLite {
  id: number;
  round_id: number;
  venue_name: string | null;
  session_date: string;
  slot_label: string;
  status: string;
  entry_count?: number;
}

export const MAX_XLSX_BYTES = 5 * 1024 * 1024;

/** Client-side pre-check (server re-validates signature, macros, zip-bomb limits). */
export function checkXlsx(file: File): string | null {
  if (!/\.xlsx$/i.test(file.name)) return "Only .xlsx Excel files are accepted (save .xls/.csv as .xlsx first).";
  if (file.size > MAX_XLSX_BYTES) return "Excel files are limited to 5 MB.";
  if (file.size === 0) return "The file is empty.";
  return null;
}

export function messageOf(m: BatchMessage | string): string {
  return typeof m === "string" ? m : m.message;
}

export function columnsList(c: BatchCounts | null | undefined): ColumnMap[] {
  const cols = c?.columns;
  return Array.isArray(cols) ? cols : [];
}
