import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, type Paged } from "@/api/client";

export type University = { id: number; name: string; short_code: string | null; is_ksv: boolean; row_version: number };
export type CollegeRow = {
  id: number;
  university_id: number;
  university_name: string | null;
  is_ksv: boolean;
  name: string;
  short_code: string | null;
  row_version: number;
  aliases: Array<{ id: number; alias: string }>;
};

export const collegeKeys = {
  universities: ["universities"] as const,
  colleges: (q?: string, uni?: number | null) => ["colleges", q ?? "", uni ?? null] as const,
};

export function useUniversities() {
  return useQuery({ queryKey: collegeKeys.universities, queryFn: () => api.get<Paged<University>>("/universities").then((r) => r.items) });
}

export function useColleges(q?: string, universityId?: number | null, pageSize = 500) {
  return useQuery({
    queryKey: [...collegeKeys.colleges(q, universityId), pageSize],
    queryFn: () => api.get<Paged<CollegeRow>>("/colleges", { q, university_id: universityId ?? undefined, page_size: pageSize }),
    placeholderData: keepPreviousData,
  });
}
