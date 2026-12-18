import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderPage } from "@/features/admin/testUtils";
import PenaltiesPage from "./PenaltiesPage";

afterEach(() => vi.restoreAllMocks());

describe("PenaltiesPage", () => {
  it("creates a penalty type without any value and locks effect when in use", async () => {
    const { calls } = mockApi((c) => {
      if (c.path.startsWith("/editions/1/rounds")) return { body: [] };
      if (c.path.startsWith("/penalty-types") && c.method === "GET")
        return { body: [{ id: 3, edition_id: 1, code: "MISS_TOUCH", label: "Miss touch", effect: "ADD_TIME", value_unit: "SECONDS", row_version: 1, in_use: true }] };
      if (c.path.startsWith("/penalty-aliases")) return { body: [] };
      if (c.path === "/penalty-types" && c.method === "POST") return { status: 201, body: {} };
    });
    renderPage(<PenaltiesPage />);
    const u = userEvent.setup();
    expect(await screen.findByText(/nothing is pre-filled/)).toBeInTheDocument();
    await u.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText(/Effect/)).toBeDisabled();
    await u.click(screen.getByRole("button", { name: "Cancel" }));
    await u.click(screen.getByRole("button", { name: "New penalty type" }));
    await u.type(screen.getByLabelText(/Code/), "SIDEWAYS");
    await u.type(screen.getByLabelText(/Label/), "Sideways run");
    await u.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({ code: "SIDEWAYS", label: "Sideways run", effect: "ADD_TIME", edition_id: 1 }),
    );
  });
});
