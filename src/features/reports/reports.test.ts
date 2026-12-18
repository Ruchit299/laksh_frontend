import { describe, expect, it } from "vitest";
import type { Me } from "@/auth/session";
import { REPORTS, visibleReports } from "./ReportsPage";

const me = (perms: string[]): Me => ({
  user: { id: 1, email: "x@y.z", full_name: "X", must_change_password: false },
  roles: [],
  permissions: Object.fromEntries(perms.map((p) => [p, "full" as const])),
  scopes: [],
  editions: [],
  categories: [],
});

describe("visibleReports", () => {
  it("hides the import-error report from users who cannot read import batches (viewer regression: 403 on /api/imports)", () => {
    const types = visibleReports(me(["reports.read"])).map((d) => d.type);
    expect(types).not.toContain("import-errors");
    expect(types).toContain("merit");
  });
  it("shows every report to users who can import", () => {
    expect(visibleReports(me(["reports.read", "results.import"]))).toHaveLength(REPORTS.length);
    expect(visibleReports(me(["reports.read", "participants.manage"]))).toHaveLength(REPORTS.length);
  });
});
