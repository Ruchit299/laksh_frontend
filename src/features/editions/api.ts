import { useQuery } from "@tanstack/react-query";
import { api, type Paged } from "@/api/client";

export type Edition = {
  id: number;
  season_no: number;
  name: string;
  year: number;
  status: "DRAFT" | "ACTIVE" | "COMPLETED" | "ARCHIVED";
  starts_on: string | null;
  ends_on: string | null;
  timezone: string;
  reg_prefix: string;
  row_version: number;
  created_at: string;
  enrollment_count: number;
};

export type Category = {
  id: number;
  edition_id: number;
  code: string;
  name: string;
  gender: "M" | "F";
  affiliation: "KSV" | "NON_KSV";
  sort_order: number;
};

export type VenueRow = { id: number; name: string; address: string | null; row_version: number; deleted_at: string | null };

export const editionKeys = {
  all: ["editions"] as const,
  one: (id: number) => ["editions", id] as const,
  categories: (id: number) => ["editions", id, "categories"] as const,
  venues: ["venues"] as const,
};

export function useEditions() {
  return useQuery({ queryKey: editionKeys.all, queryFn: () => api.get<Paged<Edition>>("/editions").then((r) => r.items) });
}

export function useEdition(id: number) {
  return useQuery({ queryKey: editionKeys.one(id), queryFn: () => api.get<Edition>(`/editions/${id}`), enabled: !!id });
}

export function useEditionCategories(id: number | null) {
  return useQuery({
    queryKey: editionKeys.categories(id ?? 0),
    queryFn: () => api.get<Category[]>(`/editions/${id}/categories`),
    enabled: !!id,
  });
}

export function useVenueRows() {
  return useQuery({ queryKey: editionKeys.venues, queryFn: () => api.get<Paged<VenueRow>>("/venues").then((r) => r.items) });
}
