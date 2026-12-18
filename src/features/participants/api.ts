import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, type Paged } from "@/api/client";

export type Enrollment = {
  id: number;
  enrollment_id: number;
  participant_id: number;
  edition_id: number;
  full_name: string;
  gender: "M" | "F";
  dob: string | null;
  college_id: number;
  college_name: string | null;
  university_name: string | null;
  is_ksv: boolean;
  category_id: number;
  category_code: string | null;
  category_name: string | null;
  registration_no: string;
  qr_token: string;
  status: "REGISTERED" | "ACTIVE" | "WITHDRAWN" | "DISQUALIFIED";
  status_reason: string | null;
  row_version: number;
  participant_row_version: number;
  created_at: string;
  phone?: string | null;
  email?: string | null;
  affected_rounds?: number[];
  locked_rounds_unchanged?: number[];
};

export type Version = {
  id: number;
  version_no: number;
  value_num: string | null;
  value_grade: string | null;
  unit: string;
  status: string;
  change_kind: string;
  reason: string | null;
  source: string;
  import_batch_id: number | null;
  actor_id: number;
  created_at: string;
};

export type HistoryRound = {
  round_id: number;
  round_code: string;
  round_name: string;
  round_seq: number;
  round_status: string;
  participant_status: string;
  source: string;
  session: { id: number; venue: string; date: string; slot: string; sr_no: number } | null;
  calc: {
    outcome: string;
    result_unit: string;
    raw_total: string | null;
    time_penalty_seconds: string | null;
    points_deduction: string | null;
    percent_reduction: string | null;
    final_value: string | null;
    calc_generation: number;
  } | null;
  rank: { rank: number; tie_group: number | null; provisional: string } | null;
  decisions: Array<{ id: number; decision: string; basis: string; reason: string | null; decided_at: string; superseded_by: number | null }>;
  results?: Array<{
    cell_id: number;
    task_id: number;
    task_code: string;
    task_name: string;
    unit: string;
    attempt_no: number;
    current_version_no: number;
    current: Version | null;
    versions: Version[];
  }>;
  penalties?: Array<{
    id: number;
    task_id: number | null;
    current_status: string;
    current_revision_no: number;
    revisions: Array<{
      revision_no: number;
      action: string;
      penalty_type_code: string;
      penalty_type_label: string;
      effect: string;
      count: number;
      value_override: string | null;
      status_after: string;
      source: string;
      source_text: string | null;
      reason: string | null;
      actor_id: number;
      created_at: string;
    }>;
  }>;
  remarks?: Array<{
    id: number;
    task_id: number | null;
    current_status: string;
    revisions: Array<{ revision_no: number; action: string; kind: string; body: string; status_after: string; reason: string | null; actor_id: number; created_at: string }>;
  }>;
};

export type History = { participant: Enrollment; detail: boolean; rounds: HistoryRound[] };

export type ParticipantFilters = { q?: string; category?: number; college?: number; status?: string; page: number; page_size: number };

export function useParticipants(editionId: number | null, f: ParticipantFilters) {
  return useQuery({
    queryKey: ["participants", editionId, f],
    queryFn: () => api.get<Paged<Enrollment>>("/participants", { edition_id: editionId!, ...f }),
    enabled: !!editionId,
    placeholderData: keepPreviousData,
  });
}

export function useParticipant(id: number) {
  return useQuery({ queryKey: ["participant", id], queryFn: () => api.get<Enrollment>(`/participants/${id}`), enabled: !!id });
}

export function useHistory(id: number) {
  return useQuery({ queryKey: ["participant", id, "history"], queryFn: () => api.get<History>(`/participants/${id}/history`), enabled: !!id });
}

/** Extract a QR token from a scanned value: a URL ending in /q/<token> or the raw token. */
export function tokenFromScan(text: string): string | null {
  const s = text.trim();
  const m = /\/q\/([A-Za-z0-9_-]{8,40})\/?(?:[?#].*)?$/.exec(s);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{16,40}$/.test(s)) return s;
  return null;
}
