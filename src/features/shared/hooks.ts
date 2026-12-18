import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { api, errorMessage, type Paged } from "@/api/client";
import { toast } from "@/components/overlays";

/** Shared lightweight API types used by several feature modules. */
export interface Round {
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
  row_version?: number;
}

export interface Venue {
  id: number;
  name: string;
  address?: string | null;
}

export function useRounds(editionId: number | null) {
  return useQuery({
    queryKey: ["rounds", editionId],
    queryFn: () => api.get<Round[] | Paged<Round>>(`/editions/${editionId}/rounds`).then((r) => (Array.isArray(r) ? r : r.items)),
    enabled: !!editionId,
  });
}

export function useVenues() {
  return useQuery({
    queryKey: ["venues"],
    queryFn: () => api.get<Venue[] | Paged<Venue>>("/venues").then((r) => (Array.isArray(r) ? r : r.items)),
  });
}

/** Mutation with toast + invalidation boilerplate. */
export function useApiMutation<TVars, TRes = unknown>(
  fn: (v: TVars) => Promise<TRes>,
  opts: { invalidate?: QueryKey[]; success?: string | ((r: TRes) => string); onSuccess?: (r: TRes, v: TVars) => void; silentError?: boolean } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      opts.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      if (opts.success) toast.success(typeof opts.success === "function" ? opts.success(r) : opts.success);
      opts.onSuccess?.(r, v);
    },
    onError: (e) => {
      if (!opts.silentError) toast.error(errorMessage(e));
    },
  });
}
