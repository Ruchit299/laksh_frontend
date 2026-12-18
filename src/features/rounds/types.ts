export type Measure = "TIME" | "COUNT" | "DISTANCE" | "GRADE" | "POINTS";

export const MEASURE_UNIT: Record<Measure, string> = {
  TIME: "SECONDS",
  COUNT: "REPS",
  DISTANCE: "METRES",
  GRADE: "GRADE",
  POINTS: "POINTS",
};

export const DEFAULT_BETTER: Record<Measure, "LOWER" | "HIGHER"> = {
  TIME: "LOWER",
  COUNT: "HIGHER",
  DISTANCE: "HIGHER",
  GRADE: "HIGHER",
  POINTS: "HIGHER",
};

export interface Issue {
  code: string;
  message: string;
  [k: string]: unknown;
}

export interface Grade {
  grade: string;
  ordinal: number;
  points: string | null;
}

export interface CategoryRule {
  category_id: number;
  min_valid: string | null;
  max_valid: string | null;
  min_standard: string | null;
  max_standard: string | null;
}

export type TaskT = {
  id: number;
  round_id: number;
  code: string;
  name: string;
  measure: Measure;
  unit: string;
  better: "LOWER" | "HIGHER";
  max_attempts: number;
  attempt_policy: "BEST" | "LAST" | "AVERAGE";
  min_valid: string | null;
  max_valid: string | null;
  decimals: number;
  counts_toward_rank: boolean;
  sort_order: number;
  row_version: number;
  has_results: boolean;
  grades: Grade[];
  category_rules: CategoryRule[];
};

export type RoundSummary = {
  id: number;
  edition_id: number;
  seq: number;
  code: string;
  name: string;
  kind: string;
  status: string;
  rule_version: number;
  data_generation: number;
  calc_generation: number;
  calc_stale: boolean;
  locked_at: string | null;
  row_version: number;
};

export type CategoryConfig = {
  category_id: number;
  category_code: string;
  category_name: string;
  qualify_count: number | null;
  cutoff_tie_policy: "MANUAL" | "INCLUDE_ALL" | "STRICT_N" | null;
  row_version: number;
};

export type RoundDetail = RoundSummary & {
  has_results: boolean;
  tasks: TaskT[];
  category_configs: CategoryConfig[];
  scoring_profile_version: number | null;
  participant_count: number;
  readiness: Issue[];
};

export type Conversion =
  | { type: "grade_points"; weight?: string }
  | { type: "table"; rows: Array<[string, string, string]>; weight?: string }
  | { type: "linear"; a: string; b: string; weight?: string }
  | { type: "identity"; weight?: string };

export type TieBreakKey = { type: "task"; task_id: number } | { type: "raw_total" };

export type Profile = {
  id: number;
  round_id: number;
  version: number;
  result_unit: "SECONDS" | "POINTS";
  result_better: "LOWER" | "HIGHER";
  aggregate: "SUM" | "WEIGHTED_POINTS" | "EXPRESSION";
  expression: string | null;
  conversions: Record<string, Conversion> | null;
  ranking_task_ids: number[];
  tiebreak: TieBreakKey[] | null;
  incomplete_policy: string;
  fixed_value: string | null;
  percent_base: "RAW" | "AFTER_ABSOLUTE" | null;
  percent_combine: "ADDITIVE" | "COMPOUND" | null;
  points_floor_zero: boolean | null;
  rounding: { mode: string; places: number } | null;
  created_by: number | null;
  created_at: string;
};

export type PenaltyType = {
  id: number;
  edition_id: number;
  code: string;
  label: string;
  effect: "ADD_TIME" | "SUBTRACT_POINTS" | "PERCENT_REDUCTION" | "DISQUALIFY";
  value_unit: "SECONDS" | "POINTS" | "PERCENT" | "NONE";
  in_use: boolean;
};

export type PenaltyRule = {
  id?: number;
  rule_version?: number;
  penalty_type_id: number;
  penalty_code?: string;
  penalty_label?: string;
  effect?: string;
  value_unit?: string;
  target: "TASK" | "ROUND_TOTAL";
  task_id: number | null;
  task_code?: string | null;
  value: string | null;
  max_count: number | null;
  dq_scope: "TASK" | "ROUND" | null;
  created_at?: string;
};

export type RulesResponse = {
  rule_version: number;
  rules: PenaltyRule[];
  issues: Issue[];
  versions: Array<{ rule_version: number; rules: PenaltyRule[]; created_at: string | null }>;
};
