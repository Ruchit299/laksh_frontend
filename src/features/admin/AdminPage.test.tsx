import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminPage, { validateSetting } from "./AdminPage";
import { makeMe, mockApi, renderPage } from "./testUtils";

afterEach(() => vi.restoreAllMocks());

const SETTINGS = {
  values: { leaderboard_refresh_seconds: 15, event_banner: "" },
  schema: {
    leaderboard_refresh_seconds: { type: "int", min: 5, max: 300, default: 15 },
    event_banner: { type: "str", max_len: 200, default: "" },
  },
};

describe("validateSetting", () => {
  it("checks integer ranges and text length", () => {
    expect(validateSetting("x", { type: "int", min: 5, max: 300, default: 15 }, "4").error).toMatch(/between 5 and 300/);
    expect(validateSetting("x", { type: "int", min: 5, max: 300, default: 15 }, "abc").error).toMatch(/whole number/);
    expect(validateSetting("x", { type: "int", min: 5, max: 300, default: 15 }, "20").value).toBe(20);
    expect(validateSetting("x", { type: "str", max_len: 3, default: "" }, "abcd").error).toMatch(/at most 3/);
  });
});

describe("AdminPage settings", () => {
  it("shows a validation error and does not send invalid values; sends only changed valid values", async () => {
    const { calls } = mockApi((c) => {
      if (c.path === "/admin/settings" && c.method === "GET") return { body: SETTINGS };
      if (c.path === "/admin/settings" && c.method === "PUT") return { body: { values: { ...SETTINGS.values, ...(c.body as { values: object }).values } } };
    });
    renderPage(<AdminPage />);
    const u = userEvent.setup();
    const input = await screen.findByLabelText(/Leaderboard Refresh Seconds/);
    await u.clear(input);
    await u.type(input, "2");
    await u.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(/between 5 and 300/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await u.clear(input);
    await u.type(input, "30");
    await u.click(screen.getByRole("button", { name: "Save settings" }));
    await vi.waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ values: { leaderboard_refresh_seconds: 30 } }));
  });

  it("shows only tabs the user is allowed to see", async () => {
    mockApi(() => ({ body: { status: "ok", database: "ok", storage: "ok" } }));
    renderPage(<AdminPage />, makeMe(["admin.backup"]));
    expect(await screen.findByRole("tab", { name: "Backup" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Storage" })).not.toBeInTheDocument();
  });
});
