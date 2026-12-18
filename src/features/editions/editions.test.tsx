import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, paged, renderRoutes, route } from "@/features/participants/testUtils";
import EditionSettingsPage from "./EditionSettingsPage";
import EditionsPage from "./EditionsPage";

const edition = {
  id: 6, season_no: 6, name: "Laksh Season-6", year: 2026, status: "DRAFT", starts_on: null, ends_on: null,
  timezone: "Asia/Kolkata", reg_prefix: "L6", row_version: 1, created_at: "2026-11-01T00:00:00", enrollment_count: 0,
};

afterEach(() => vi.restoreAllMocks());

describe("EditionsPage", () => {
  it("lists editions and venues and activates with confirmation", async () => {
    const calls = mockApi([
      route("GET", "/api/editions", paged([edition])),
      route("GET", "/api/venues", paged([{ id: 1, name: "Gandhinagar", address: null, row_version: 1, deleted_at: null }])),
      route("POST", "/api/editions/6/activate", { ...edition, status: "ACTIVE" }),
    ]);
    renderRoutes([{ path: "/editions", element: <EditionsPage /> }], "/editions");
    expect(await screen.findByText("Laksh Season-6")).toBeInTheDocument();
    expect(await screen.findByText("Gandhinagar")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Activate" }));
    const buttons = await screen.findAllByRole("button", { name: "Activate" });
    await userEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/api/editions/6/activate")).toBe(true));
  });

  it("validates the new edition form", async () => {
    const calls = mockApi([route("GET", "/api/editions", paged([])), route("GET", "/api/venues", paged([]))]);
    renderRoutes([{ path: "/editions", element: <EditionsPage /> }], "/editions");
    await userEvent.click(await screen.findByRole("button", { name: "New edition" }));
    const name = screen.getByLabelText(/^Name/);
    await userEvent.clear(name);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("At least 2 characters")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});

describe("EditionSettingsPage", () => {
  it("saves category names", async () => {
    const cats = [
      { id: 11, edition_id: 6, code: "MALE_KSV", name: "Male - KSV", gender: "M", affiliation: "KSV", sort_order: 1 },
      { id: 12, edition_id: 6, code: "FEMALE_KSV", name: "Female - KSV", gender: "F", affiliation: "KSV", sort_order: 2 },
    ];
    const calls = mockApi([
      route("GET", "/api/editions/6/categories", cats),
      route("PUT", "/api/editions/6/categories", cats),
      route("GET", "/api/editions/6", edition),
    ]);
    renderRoutes([{ path: "/editions/:id/settings", element: <EditionSettingsPage /> }], "/editions/6/settings");
    const input = await screen.findByLabelText("Name of MALE_KSV");
    await userEvent.clear(input);
    await userEvent.type(input, "Men KSV");
    await userEvent.click(screen.getByRole("button", { name: "Save categories" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!;
    expect((put.body as { categories: Array<{ name: string }> }).categories[0].name).toBe("Men KSV");
  });
});
