import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderPage } from "@/features/admin/testUtils";
import AuditPage, { diffSnapshots } from "./AuditPage";

afterEach(() => vi.restoreAllMocks());

const ROW = {
  id: 1, edition_id: 1, actor_id: 1, actor_name: "Admin", action: "UPDATE", entity: "user", entity_id: "7",
  before: { full_name: "Old Name", status: "ACTIVE" }, after: { full_name: "New Name", status: "ACTIVE" },
  reason: "typo", request_id: "r-1", ip: "127.0.0.1", created_at: "2026-11-13T10:00:00",
};

describe("diffSnapshots", () => {
  it("marks only changed keys", () => {
    const d = diffSnapshots(ROW.before, ROW.after);
    expect(d.find((x) => x.key === "full_name")?.changed).toBe(true);
    expect(d.find((x) => x.key === "status")?.changed).toBe(false);
  });
});

describe("AuditPage", () => {
  it("opens the diff drawer with changed fields highlighted", async () => {
    mockApi((c) => {
      if (c.path.startsWith("/users")) return { body: { items: [], total: 0, page: 1, page_size: 500 } };
      if (c.path.startsWith("/audit")) return { body: { items: [ROW], total: 1, page: 1, page_size: 50 } };
    });
    renderPage(<AuditPage />);
    const u = userEvent.setup();
    await u.click(await screen.findByText("user #7"));
    const dialog = await screen.findByRole("dialog");
    const table = within(dialog).getByRole("table", { name: "Changes" });
    const changed = table.querySelectorAll("tr[data-changed]");
    expect(changed).toHaveLength(1);
    expect(within(table).getByText("New Name")).toBeInTheDocument();
    expect(within(table).queryByText("status")).not.toBeInTheDocument(); // only changed fields by default
  });
});
