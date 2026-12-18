export interface RoleGrant {
  role: string;
  edition_id: number | null;
}

export interface ScopeRow {
  id?: number;
  edition_id: number;
  round_id: number | null;
  category_id: number | null;
  session_id: number | null;
}

export interface UserRow {
  id: number;
  email: string;
  full_name: string;
  status: "ACTIVE" | "DISABLED";
  must_change_password: boolean;
  last_login_at: string | null;
  locked_until: string | null;
  row_version: number;
  created_at: string;
  roles: RoleGrant[];
  scopes: ScopeRow[];
  temporary_password?: string | null;
}

export interface RoleDef {
  code: string;
  name: string;
  permissions: Record<string, "full" | "scoped">;
}

export const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  EVENT_COORDINATOR: "Event Coordinator",
  COACH: "Coach / Reviewer",
  SCORE_ENTRY: "Score Entry Operator",
  RESULT_VIEWER: "Result Viewer",
  OBSERVER: "Read-only Observer",
};
