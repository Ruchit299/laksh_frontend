import { useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, ApiError } from "@/api/client";

export interface Me {
  user: { id: number; email: string; full_name: string; must_change_password: boolean };
  roles: Array<{ role: string; edition_id: number | null }>;
  permissions: Record<string, "full" | "scoped">;
  scopes: Array<{ edition_id: number; round_id: number | null; category_id: number | null; session_id: number | null }>;
  editions: Array<{ id: number; name: string; season_no: number; status: string }>;
  categories: Array<{ id: number; edition_id: number; code: string; name: string }>;
}

export const ME_KEY = ["auth", "me"] as const;

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api.get<Me>("/auth/me");
      } catch (e) {
        if (e instanceof ApiError && (e.code === "NOT_AUTHENTICATED" || e.code === "SESSION_EXPIRED")) return null;
        if (e instanceof ApiError && e.code === "PASSWORD_CHANGE_REQUIRED") return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 3,
  });
}

/** Permission helper used by guards and PermissionGate (the server enforces the same rules). */
export function can(me: Me | null | undefined, perm: string): boolean {
  return !!me?.permissions?.[perm];
}

export function canAny(me: Me | null | undefined, perms: string[]): boolean {
  return perms.some((p) => can(me, p));
}

export function useSetMe() {
  const qc = useQueryClient();
  return (me: Me | null) => qc.setQueryData(ME_KEY, me);
}

/* --------------------------------------------------- selected edition (per-viewer convenience) */
const EDITION_KEY = "laksh.edition";

function readEdition(): number | null {
  try {
    const v = localStorage.getItem(EDITION_KEY);
    return v ? Number(v) : null;
  } catch {
    return null;
  }
}

interface EditionState {
  editionId: number | null;
  setEdition: (id: number | null) => void;
}

export const useEditionStore = create<EditionState>((set) => ({
  editionId: readEdition(),
  setEdition: (id) => {
    try {
      if (id) localStorage.setItem(EDITION_KEY, String(id));
      else localStorage.removeItem(EDITION_KEY);
    } catch {
      /* storage unavailable: keep in memory */
    }
    set({ editionId: id });
  },
}));

/** Current edition id: the stored choice if still valid, else the ACTIVE edition, else the newest. */
export function useEditionId(): number | null {
  const { data: me } = useMe();
  const stored = useEditionStore((s) => s.editionId);
  if (!me) return null;
  if (stored && me.editions.some((e) => e.id === stored)) return stored;
  const active = me.editions.find((e) => e.status === "ACTIVE");
  return active?.id ?? me.editions[0]?.id ?? null;
}

export function useCategories(editionId: number | null) {
  const { data: me } = useMe();
  return (me?.categories ?? []).filter((c) => c.edition_id === editionId);
}
