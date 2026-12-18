import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { PenaltyType, Profile, RoundDetail, RoundSummary, RulesResponse } from "./types";

export const roundKeys = {
  list: (editionId: number | null) => ["rounds", editionId] as const,
  detail: (id: number) => ["round", id] as const,
  profiles: (id: number) => ["round", id, "profiles"] as const,
  rules: (id: number) => ["round", id, "penalty-rules"] as const,
};

export function useRoundList(editionId: number | null) {
  return useQuery({
    queryKey: roundKeys.list(editionId),
    queryFn: () => api.get<RoundSummary[]>(`/editions/${editionId}/rounds`),
    enabled: !!editionId,
  });
}

export function useRound(id: number) {
  return useQuery({
    queryKey: roundKeys.detail(id),
    queryFn: () => api.get<RoundDetail>(`/rounds/${id}`),
    enabled: Number.isFinite(id) && id > 0,
  });
}

export function useProfiles(id: number) {
  return useQuery({
    queryKey: roundKeys.profiles(id),
    queryFn: () => api.get<{ current: Profile | null; versions: Profile[] }>(`/rounds/${id}/scoring-profiles`),
    enabled: id > 0,
  });
}

export function usePenaltyRules(id: number) {
  return useQuery({
    queryKey: roundKeys.rules(id),
    queryFn: () => api.get<RulesResponse>(`/rounds/${id}/penalty-rules`),
    enabled: id > 0,
  });
}

export function usePenaltyTypes(editionId: number | null | undefined) {
  return useQuery({
    queryKey: ["penalty-types", editionId],
    queryFn: () => api.get<PenaltyType[]>("/penalty-types", { edition_id: editionId! }),
    enabled: !!editionId,
  });
}
