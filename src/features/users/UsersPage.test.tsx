import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderPage } from "@/features/admin/testUtils";
import { ScopesEditor } from "./ScopesEditor";
import UsersPage from "./UsersPage";

afterEach(() => vi.restoreAllMocks());

const ROLES = [
  { code: "SUPER_ADMIN", name: "Super Admin", permissions: {} },
  { code: "SCORE_ENTRY", name: "Score Entry Operator", permissions: {} },
];

describe("UsersPage", () => {
  it("creates a user and shows the temporary password exactly once", async () => {
    const { calls } = mockApi((c) => {
      if (c.path.startsWith("/users/roles")) return { body: ROLES };
      if (c.method === "GET" && c.path.startsWith("/users")) return { body: { items: [], total: 0, page: 1, page_size: 50 } };
      if (c.method === "POST" && c.path === "/users")
        return {
          status: 201,
          body: { id: 9, email: "op@x.org", full_name: "Operator One", status: "ACTIVE", roles: [], scopes: [], row_version: 1, temporary_password: "Temp-Secret-123" },
        };
    });
    renderPage(<UsersPage />);
    const u = userEvent.setup();
    await u.click(await screen.findByRole("button", { name: "New user" }));
    await u.type(screen.getByLabelText(/Email/), "op@x.org");
    await u.type(screen.getByLabelText(/Full name/), "Operator One");
    await u.click(await screen.findByLabelText("Score Entry Operator"));
    await u.click(screen.getByRole("button", { name: "Create user" }));
    expect(await screen.findByLabelText("Temporary password")).toHaveTextContent("Temp-Secret-123");
    const post = calls.find((c) => c.method === "POST");
    expect(post?.body).toEqual({ email: "op@x.org", full_name: "Operator One", roles: ["SCORE_ENTRY"] });
    await u.click(screen.getByRole("button", { name: "I have handed it over" }));
    await waitFor(() => expect(screen.queryByText("Temp-Secret-123")).not.toBeInTheDocument());
  });
});

describe("ScopesEditor", () => {
  it("submits edition/round/category/session scope rows", async () => {
    mockApi((c) => {
      if (c.path === "/editions/1/rounds") return { body: [{ id: 5, seq: 1, name: "Battery Test", code: "BT", status: "OPEN" }] };
      if (c.path === "/rounds/5/sessions") return { body: [{ id: 7, venue_name: "Kadi", session_date: "2026-12-01", slot_label: "Slot 1" }] };
    });
    const onSave = vi.fn();
    renderPage(<ScopesEditor initial={[]} onSave={onSave} />);
    const u = userEvent.setup();
    await u.click(await screen.findByRole("button", { name: "Add scope" }));
    await u.selectOptions(screen.getByLabelText("Scope 1 edition"), "1");
    await screen.findByRole("option", { name: "1. Battery Test" });
    await u.selectOptions(screen.getByLabelText("Scope 1 round"), "5");
    await u.selectOptions(screen.getByLabelText("Scope 1 category"), "11");
    await screen.findByRole("option", { name: /Kadi/ });
    await u.selectOptions(screen.getByLabelText("Scope 1 session"), "7");
    await u.click(screen.getByRole("button", { name: "Save scopes" }));
    expect(onSave).toHaveBeenCalledWith([{ edition_id: 1, round_id: 5, category_id: 11, session_id: 7 }]);
  });

  it("blocks saving a scope without an edition", async () => {
    mockApi(() => undefined);
    const onSave = vi.fn();
    renderPage(<ScopesEditor initial={[]} onSave={onSave} />);
    const u = userEvent.setup();
    await u.click(await screen.findByRole("button", { name: "Add scope" }));
    expect(screen.getByRole("button", { name: "Save scopes" })).toBeDisabled();
  });
});
